import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { Employee } from "@/lib/auth";
import { emailConfigured, sendEmail } from "@/lib/email";
import {
  buildDigest,
  eventRelevantTo,
  hasActivePush,
  isWorkday,
  jakartaDay,
  PUSH_ACTIVE_DAYS,
  type DigestEvent,
} from "@/lib/daily-email";
import { groupFlash, siteBaseUrl } from "@/lib/reminder-brief";
import { loadFlash } from "@/lib/reminder-brief-data";
import { jakartaToUtc } from "@/lib/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Email ringkasan pagi (Langkah 5 docs/fase-2-3/12-kalender-reminder.md). Dipanggil pg_cron Supabase tiap
// hari kerja 07.00 WIB (= 00.00 UTC, Senin-Jumat; lihat scripts/sekali-jalan/2026-12-03-jadwal-notifikasi.sql).
// Publik di middleware, tetapi wajib "Authorization: Bearer <CRON_SECRET>".
//   - Penerima: karyawan aktif, daily_email = true, TANPA perangkat notifikasi aktif (sukses <= 14 hari).
//   - Isi = pekerjaan bertenggat (sama dengan kartu Reminder) + acara hari ini. Kosong = tidak dikirim.
//   - Libur nasional/cuti bersama (tabel holidays) dan Sabtu/Minggu: tidak dikirim.
//   - Mode uji: ?uji=1&untuk=<email karyawan> -> hanya ke satu orang itu, tanpa memeriksa hari/sakelar/perangkat,
//     tetap dibuat walau kosong. Tambahan ?kirim_ke=<email> mengirim ke alamat itu (bukan ke email karyawan).
const CONCURRENCY = 6;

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

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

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
  const sendTo = test ? url.searchParams.get("kirim_ke")?.trim() || "" : "";
  if (test && !target) return json({ error: "Mode uji butuh ?untuk=<email karyawan>." }, 400);

  const now = new Date();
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
    sb.from("push_subscriptions").select("employee_id, created_at, last_ok_at"),
    sb
      .from("calendar_events")
      .select("id, title, starts_at, ends_at, all_day, location, visibility, dept_code, created_by, calendar_event_people(employee_id)")
      .lt("starts_at", jakartaToUtc(shift(today, 1)))
      .or(`ends_at.gte."${jakartaToUtc(today)}",and(ends_at.is.null,starts_at.gte."${jakartaToUtc(today)}")`),
  ]);
  if (empRes.error) return json({ error: `Gagal membaca karyawan: ${empRes.error.message}` }, 503);
  if (subRes.error) return json({ error: `Gagal membaca perangkat: ${subRes.error.message}` }, 503);
  if (evRes.error) return json({ error: `Gagal membaca acara: ${evRes.error.message}` }, 503);

  const devices = new Map<string, { created_at: string; last_ok_at: string | null }[]>();
  for (const s of subRes.data ?? []) {
    const list = devices.get(s.employee_id as string) ?? [];
    list.push({ created_at: s.created_at as string, last_ok_at: s.last_ok_at as string | null });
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

  const results = await mapLimit(eligible, CONCURRENCY, async (emp) => {
    try {
      const items = await loadFlash(sb, { me: emp, today, scope: { mine: emp.id } });
      const digest = buildDigest({
        name: emp.full_name,
        today,
        groups: groupFlash(items, today),
        events: events.filter((ev) => eventRelevantTo(ev, emp)),
        baseUrl: base,
        force: test,
      });
      if (!digest) return "empty" as const;
      const sent = await sendEmail({ to: sendTo || emp.email, ...digest });
      if (!sent.ok) {
        console.error("ringkasan-pagi:", emp.id, sent.message);
        return test ? (`error: ${sent.message}` as const) : ("error" as const);
      }
      return "sent" as const;
    } catch (e) {
      console.error("ringkasan-pagi:", emp.id, (e as Error).message);
      return "error" as const;
    }
  });

  const count = (k: string) => results.filter((r) => r === k).length;
  return json({
    today,
    mode: test ? "uji" : "harian",
    candidates: eligible.length,
    sent: count("sent"),
    empty: count("empty"),
    failed: results.filter((r) => r.startsWith("error")).length,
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
