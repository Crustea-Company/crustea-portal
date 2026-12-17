import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { pushConfigured, sendPush, type PushDevice } from "@/lib/push";
import { planPushes, type PendingNotification } from "@/lib/push-plan";
import { flushWhatsAppOutbox, type WaFlushSummary } from "@/lib/wa-flush";
import { runWhatsAppBriefs, type WaBriefRunSummary } from "@/lib/wa-brief-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Penjadwal notifikasi (dipanggil tiap 5 menit oleh pg_cron Supabase, lihat
// scripts/sekali-jalan/2026-12-03-jadwal-notifikasi.sql). Publik di middleware (tanpa sesi login),
// tetapi wajib header "Authorization: Bearer <CRON_SECRET>".
//   1. sync_all_notifications(): buat notifikasi waktu (pengingat, deadline, SLA, acara) untuk semua karyawan.
//   2. Notifikasi baru (< 24 jam, belum dikirim) -> kirim ke semua perangkat pemiliknya (push-plan.ts).
//      Pemilik nonaktif (sudah keluar) tidak pernah dikirimi (audit P-20; migrasi 061 juga mencegah
//      notifikasi baru untuk mereka).
const WINDOW_MS = 24 * 60 * 60 * 1000;
const BATCH = 1000;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function sha(s: string) {
  return createHash("sha256").update(s).digest();
}

// Bandingkan rahasia tanpa membocorkan panjang/isi lewat waktu proses.
function authorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return given.length > 0 && timingSafeEqual(sha(given), sha(secret));
}

async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret.length < 32) return json({ error: "CRON_SECRET belum diatur di server (minimal 32 karakter)." }, 503);
  if (!authorized(req, secret)) return json({ error: "Tidak berhak." }, 401);

  const sb = createServiceClient();
  if (!sb) return json({ error: "SUPABASE_SECRET_KEY belum diatur di server." }, 503);

  const now = new Date();
  const sync = await sb.rpc("sync_all_notifications");
  if (sync.error) {
    console.error("sync_all_notifications:", sync.error.message);
    return json({ error: `Gagal membuat notifikasi: ${sync.error.message}` }, 503);
  }

  const runWa = async (): Promise<{ outbox: WaFlushSummary; brief: WaBriefRunSummary }> => {
    let outbox: WaFlushSummary;
    try {
      outbox = await flushWhatsAppOutbox(sb, now, { budgetMs: 14_000 });
    } catch (e) {
      console.error("flushWhatsAppOutbox:", (e as Error).message);
      outbox = {
        configured: true,
        batches: 0,
        sentGroups: 0,
        sentItems: 0,
        failedGroups: 0,
        deferredGroups: 0,
        skippedItems: 0,
        error: (e as Error).message,
      };
    }

    let brief: WaBriefRunSummary;
    try {
      brief = await runWhatsAppBriefs(sb, now, { budgetMs: 12_000 });
    } catch (e) {
      console.error("runWhatsAppBriefs:", (e as Error).message);
      brief = {
        configured: true,
        slot: null,
        sentGroups: 0,
        emptyGroups: 0,
        alreadySentGroups: 0,
        failedGroups: 0,
        error: (e as Error).message,
      };
    }

    return { outbox, brief };
  };

  if (!pushConfigured()) {
    const whatsapp = await runWa();
    return json({
      created: sync.data ?? 0,
      push: "VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY belum diatur: notifikasi perangkat tidak dikirim.",
      whatsapp,
    });
  }

  const pending = await sb
    .from("notifications")
    .select(
      "id, employee_id, kind, title, created_at, read_at, task_id, request_id, link, dedupe_key, task:tasks(code, dept_code, deadline), actor:employees!notifications_actor_id_fkey(full_name), owner:employees!notifications_employee_id_fkey(is_active)",
    )
    .is("pushed_at", null)
    .gte("created_at", new Date(now.getTime() - WINDOW_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(BATCH);
  if (pending.error) return json({ error: `Gagal membaca notifikasi: ${pending.error.message}` }, 503);

  const rows = (pending.data ?? []) as unknown as PendingNotification[];
  const first = planPushes(rows, now);
  const toClaim = [...first.skip, ...first.messages.flatMap((m) => m.ids)];

  // Tandai dulu (hanya yang masih kosong), baru kirim: dua panggilan yang bertabrakan tidak mengirim dua kali.
  // Per 200 id supaya alamat permintaan ke database tidak terlalu panjang.
  const claimed = new Set<number>();
  for (let i = 0; i < toClaim.length; i += 200) {
    const upd = await sb
      .from("notifications")
      .update({ pushed_at: now.toISOString() })
      .in("id", toClaim.slice(i, i + 200))
      .is("pushed_at", null)
      .select("id");
    if (upd.error) return json({ error: `Gagal menandai notifikasi: ${upd.error.message}` }, 503);
    for (const r of upd.data ?? []) claimed.add(r.id as number);
  }
  const plan = planPushes(
    rows.filter((r) => claimed.has(r.id)),
    now,
  );

  const people = [...new Set(plan.messages.map((m) => m.employeeId))];
  const devicesOf = new Map<string, PushDevice[]>();
  if (people.length) {
    // Hanya perangkat milik karyawan aktif (dicek ulang di sini: bisa dinonaktifkan sesaat sebelumnya).
    const subs = await sb
      .from("push_subscriptions")
      .select("id, employee_id, endpoint, p256dh, auth, employees!inner(is_active)")
      .in("employee_id", people)
      .eq("employees.is_active", true);
    if (subs.error) return json({ error: `Gagal membaca perangkat: ${subs.error.message}` }, 503);
    for (const s of subs.data ?? []) {
      const list = devicesOf.get(s.employee_id as string) ?? [];
      list.push({ id: s.id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth } as PushDevice);
      devicesOf.set(s.employee_id as string, list);
    }
  }

  const jobs = plan.messages.flatMap((m) =>
    (devicesOf.get(m.employeeId) ?? []).map(async (d) => ({
      device: d.id,
      result: await sendPush(d, { title: m.title, body: m.body, url: m.url, tag: m.tag }, m.ttl),
    })),
  );
  const results = await Promise.all(jobs);
  const ok = [...new Set(results.filter((r) => r.result === "ok").map((r) => r.device))];
  const gone = [...new Set(results.filter((r) => r.result === "gone").map((r) => r.device))];

  await Promise.all([
    ok.length ? sb.from("push_subscriptions").update({ last_ok_at: now.toISOString() }).in("id", ok) : null,
    gone.length ? sb.from("push_subscriptions").delete().in("id", gone) : null,
  ]);

  const whatsapp = await runWa();

  return json({
    created: sync.data ?? 0,
    messages: plan.messages.length,
    sent: results.filter((r) => r.result === "ok").length,
    failed: results.filter((r) => r.result === "error").length,
    removedDevices: gone.length,
    held: first.held.length,
    whatsapp,
  });
}

export async function GET(req: NextRequest) {
  return run(req);
}

export async function POST(req: NextRequest) {
  return run(req);
}
