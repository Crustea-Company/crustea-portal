import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { Employee } from "@/lib/auth";
import { emailConfigured, sendEmail } from "@/lib/email";
import { sendQueued } from "@/lib/email-queue";
import {
  buildDigest,
  eventRelevantTo,
  hasActivePush,
  isWorkday,
  jakartaDay,
  PUSH_ACTIVE_DAYS,
  type Digest,
  type DigestEvent,
} from "@/lib/daily-email";
import { groupFlash, siteBaseUrl } from "@/lib/reminder-brief";
import { buildFlash, fetchFlashRows } from "@/lib/reminder-brief-data";
import { jakartaToUtc } from "@/lib/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Email ringkasan pagi (Langkah 5 docs/fase-2-3/12-kalender-reminder.md). Dipanggil pg_cron Supabase tiap
// hari kerja 07.00 WIB (= 00.00 UTC, Senin-Jumat; lihat scripts/sekali-jalan/2026-12-03-jadwal-notifikasi.sql).
// Publik di middleware, tetapi wajib "Authorization: Bearer <CRON_SECRET>".
//   - Penerima: karyawan aktif, daily_email = true, TANPA perangkat notifikasi aktif (notifikasi benar-benar
//     sampai di perangkat <= 14 hari lalu, last_seen_at; audit S-31).
//   - Isi = pekerjaan bertenggat (sama dengan kartu Reminder) + acara hari ini. Kosong = tidak dikirim.
//   - Libur nasional/cuti bersama (tabel holidays) dan Sabtu/Minggu: tidak dikirim.
//   - Mode uji: ?uji=1&untuk=<email karyawan> -> hanya ke satu orang itu, tanpa memeriksa hari/sakelar/perangkat,
//     tetap dibuat walau kosong. Tambahan ?kirim_ke=<email> mengirim ke alamat itu (bukan ke email karyawan),
//     HANYA bila sama dengan EMAIL_TEST_TO di server (supaya rahasia yang bocor tidak bisa mengirim isi ke luar).
//   - Tidak dobel: sebelum mengirim, ditandai di daily_email_log (migrasi 044, satu baris per orang per tanggal);
//     yang sudah bertanda hari itu dilewati, yang gagal dikirim tandanya dihapus lagi.
//   - Kirim satu per satu dengan jeda + coba ulang (email-queue.ts; Resend membatasi ~2/detik, audit P-21).
//     Yang tetap gagal atau belum sempat dikirim sebelum SEND_BUDGET_MS dihapus tandanya, lalu dikirim oleh
//     jadwal kedua 07.30 WIB (scripts/sekali-jalan/2026-12-04-jadwal-ringkasan-pagi-ulang.sql).
const SEND_BUDGET_MS = 45_000; // pg_net menunggu maks. 55 detik

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function sha(s: string) {
  return createHash("sha256").update(s).digest();
}

function authorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return given.length > 0 && timingSafeEqual(sha(given), sha(secret));
}

type EmpRow = Employee & { daily_email: boolean };
type EventRow = Omit<DigestEvent, "people"> & { calendar_event_people: { employee_id: string }[] };

async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret.length < 32) return json({ error: "CRON_SECRET belum diatur di server (minimal 32 karakter)." }, 503);
  if (!authorized(req, secret)) return json({ error: "Tidak berhak." }, 401);
  if (!emailConfigured()) return json({ error: "RESEND_API_KEY / EMAIL_FROM belum diatur di server." }, 503);

  const sb = createServiceClient();
  if (!sb) return json({ error: "SUPABASE_SECRET_KEY belum diatur di server." }, 503);

  const url = new URL(req.url);
  const test = url.searchParams.get("uji") === "1";
  const target = url.searchParams.get("untuk")?.trim().toLowerCase() ?? "";
  // Hanya mode uji: kirim ke alamat lain (mis. email akun Resend saat domain belum terverifikasi).
  const sendTo = test ? url.searchParams.get("kirim_ke")?.trim().toLowerCase() || "" : "";
  if (test && !target) return json({ error: "Mode uji butuh ?untuk=<email karyawan>." }, 400);
  if (sendTo && sendTo !== (process.env.EMAIL_TEST_TO?.trim().toLowerCase() ?? "")) {
    return json({ error: "kirim_ke hanya boleh alamat EMAIL_TEST_TO yang diatur di server." }, 400);
  }

  const now = new Date();
  const deadline = now.getTime() + SEND_BUDGET_MS;
  const today = jakartaDay(now);
  const base = siteBaseUrl();

  const holidayRes = await sb.from("holidays").select("date").eq("date", today);
  if (holidayRes.error) return json({ error: `Gagal membaca hari libur: ${holidayRes.error.message}` }, 503);
  const holidays = new Set((holidayRes.data ?? []).map((h) => h.date as string));
  if (!test && !isWorkday(today, holidays)) return json({ today, skipped: "Bukan hari kerja (akhir pekan atau libur)." });

  const [empRes, subRes, evRes] = await Promise.all([
    sb
      .from("employees")
      .select("id, email, full_name, dept_code, job_title, emp_status, app_role, ats_required, daily_email")
      .eq("is_active", true),
    // "*" supaya tetap jalan sebelum migrasi 076 (kolom last_seen_at) dijalankan.
    sb.from("push_subscriptions").select("*"),
    sb
      .from("calendar_events")
      .select("id, title, starts_at, ends_at, all_day, location, visibility, dept_code, created_by, calendar_event_people(employee_id)")
      .lt("starts_at", jakartaToUtc(shift(today, 1)))
      .or(`ends_at.gte."${jakartaToUtc(today)}",and(ends_at.is.null,starts_at.gte."${jakartaToUtc(today)}")`),
  ]);
  if (empRes.error) return json({ error: `Gagal membaca karyawan: ${empRes.error.message}` }, 503);
  if (subRes.error) return json({ error: `Gagal membaca perangkat: ${subRes.error.message}` }, 503);
  if (evRes.error) return json({ error: `Gagal membaca acara: ${evRes.error.message}` }, 503);

  const devices = new Map<string, { created_at: string; last_seen_at: string | null }[]>();
  for (const s of subRes.data ?? []) {
    const list = devices.get(s.employee_id as string) ?? [];
    list.push({ created_at: s.created_at as string, last_seen_at: (s.last_seen_at as string | null | undefined) ?? null });
    devices.set(s.employee_id as string, list);
  }
  const events: DigestEvent[] = ((evRes.data ?? []) as unknown as EventRow[]).map(({ calendar_event_people, ...ev }) => ({
    ...ev,
    people: calendar_event_people.map((p) => p.employee_id),
  }));

  let recipients = (empRes.data ?? []) as unknown as EmpRow[];
  if (test) {
    recipients = recipients.filter((e) => e.email.toLowerCase() === target);
    if (!recipients.length) return json({ error: "Email itu bukan karyawan aktif." }, 404);
  }

  const withPush = recipients.filter((e) => hasActivePush(devices.get(e.id) ?? [], now)).length;
  const eligible = test ? recipients : recipients.filter((e) => e.daily_email && !hasActivePush(devices.get(e.id) ?? [], now));

  // 1. Susun email tiap orang (belum dikirim). Data Reminder dimuat SEKALI untuk semua (audit S-33),
  //    lalu disaring per orang dengan aturan yang sama dengan kartu Reminder (buildFlash, cakupan "saya").
  type Built = { emp: EmpRow; digest: Digest | null; error?: string };
  let flashRows: Awaited<ReturnType<typeof fetchFlashRows>> | null = null;
  if (eligible.length) {
    try {
      flashRows = await fetchFlashRows(sb, today);
    } catch (e) {
      // Jangan kirim email "tidak ada tenggat" bila datanya gagal dibaca; jadwal 07.30 mencoba lagi.
      return json({ error: (e as Error).message }, 503);
    }
  }
  const built = eligible.map((emp): Built => {
    try {
      const items = buildFlash(flashRows!, { me: emp, today, scope: { mine: emp.id } });
      const digest = buildDigest({
        name: emp.full_name,
        today,
        groups: groupFlash(items, today),
        events: events.filter((ev) => eventRelevantTo(ev, emp)),
        baseUrl: base,
        force: test,
      });
      return { emp, digest };
    } catch (e) {
      console.error("ringkasan-pagi:", emp.id, (e as Error).message);
      return { emp, digest: null, error: (e as Error).message };
    }
  });
  const ready = built.filter((b) => b.digest);

  // 2. Tandai dulu (hanya yang belum bertanda hari ini), baru kirim. Mode uji tidak ditandai.
  let claimed = new Set(ready.map((b) => b.emp.id));
  if (!test && ready.length) {
    const ins = await sb
      .from("daily_email_log")
      .upsert(
        ready.map((b) => ({ employee_id: b.emp.id, day: today })),
        { onConflict: "employee_id,day", ignoreDuplicates: true },
      )
      .select("employee_id");
    if (ins.error) {
      const missing = ins.error.message.includes("daily_email_log");
      return json({ error: missing ? "Migrasi 044 belum dijalankan (tabel daily_email_log)." : `Gagal menandai: ${ins.error.message}` }, 503);
    }
    claimed = new Set((ins.data ?? []).map((r) => r.employee_id as string));
  }

  // 3. Kirim satu per satu; yang gagal/belum sempat dihapus tandanya supaya dicoba jadwal berikutnya.
  const results: string[] = built.map((b) =>
    b.error ? (test ? `error: ${b.error}` : "error") : !b.digest ? "empty" : !claimed.has(b.emp.id) ? "already" : "",
  );
  const queue = built.flatMap((b, i) => (results[i] === "" ? [{ b, i }] : []));
  const sent = await sendQueued(queue.length, {
    send: (k) => sendEmail({ to: sendTo || queue[k].b.emp.email, ...queue[k].b.digest! }),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    deadline,
  });
  sent.forEach((r, k) => {
    const { b, i } = queue[k];
    if (r.status === "sent") results[i] = "sent";
    else if (r.status === "deferred") results[i] = "deferred";
    else {
      console.error("ringkasan-pagi:", b.emp.id, r.message);
      results[i] = test ? `error: ${r.message}` : "error";
    }
  });
  const failedIds = built
    .filter((b, i) => claimed.has(b.emp.id) && (results[i].startsWith("error") || results[i] === "deferred"))
    .map((b) => b.emp.id);
  if (!test && failedIds.length) {
    await sb.from("daily_email_log").delete().eq("day", today).in("employee_id", failedIds);
  }

  const count = (k: string) => results.filter((r) => r === k).length;
  return json({
    today,
    mode: test ? "uji" : "harian",
    candidates: eligible.length,
    sent: count("sent"),
    empty: count("empty"),
    alreadySent: count("already"),
    failed: results.filter((r) => r.startsWith("error")).length,
    deferred: count("deferred"),
    ...(test ? { detail: results } : { skippedBecausePush: withPush, pushWindowDays: PUSH_ACTIVE_DAYS }),
  });
}

function shift(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  return run(req);
}

export async function POST(req: NextRequest) {
  return run(req);
}
