import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { todayJakarta } from "@/lib/format";
import type { Sprint } from "@/lib/tasks";
import {
  computeNextOccurrence,
  computeTaskDates,
  isIsoDate,
  matchSprintForDate,
  shouldSpawnToday,
  type TaskRecurrence,
} from "@/lib/task-recurrence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Penjadwal otomatis Tugas Berulang (migrasi 118).
// Dipanggil pg_cron Supabase tiap hari pukul 06.00 WIB (= 23.00 UTC, sebelum email ringkasan pagi 07.00 WIB).
// Publik di middleware (/api/cron/*), wajib "Authorization: Bearer <CRON_SECRET>".
//   - Mode uji (dry-run, tidak menulis ke DB): ?uji=1
//   - Idempotent: memanfaatkan indeks unik (recurrence_id, recurrence_occurrence_date) dan
//     RPC spawn_task_from_recurrence sehingga aman dipanggil lebih dari sekali di hari yang sama.
//   - Pengaman: bila skip_if_open = true dan kartu siklus sebelumnya belum Selesai, dilewati.
//   - Bila semua PIC di jadwal sudah nonaktif, dilewati dan dilaporkan.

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

async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret.length < 32) {
    return json({ error: "CRON_SECRET belum diatur di server (minimal 32 karakter)." }, 503);
  }
  if (!authorized(req, secret)) return json({ error: "Tidak berhak." }, 401);

  const sb = createServiceClient();
  if (!sb) return json({ error: "SUPABASE_SECRET_KEY belum diatur di server." }, 503);

  const url = new URL(req.url);
  const dryRun = url.searchParams.get("uji") === "1";
  const today = todayJakarta();

  const [recRes, holRes, sprintsRes, activeEmpRes] = await Promise.all([
    sb
      .from("task_recurrences")
      .select("*")
      .eq("is_active", true)
      .neq("frequency", "after_completion")
      .lte("next_run_on", today)
      .order("next_run_on")
      .order("created_at"),
    sb.from("holidays").select("date").gte("date", today),
    sb.from("sprints").select("id, name, start_date, end_date").order("id"),
    sb.from("employees").select("id").eq("is_active", true),
  ]);

  if (recRes.error) {
    if (/relation .*task_recurrences.* does not exist/i.test(recRes.error.message)) {
      return json({ today, dryRun, skipped: "Tabel task_recurrences belum ada (jalankan migrasi 118)." });
    }
    return json({ error: `Gagal membaca jadwal tugas rutin: ${recRes.error.message}` }, 503);
  }
  if (holRes.error) return json({ error: `Gagal membaca hari libur: ${holRes.error.message}` }, 503);
  if (sprintsRes.error) return json({ error: `Gagal membaca periode: ${sprintsRes.error.message}` }, 503);
  if (activeEmpRes.error) return json({ error: `Gagal membaca karyawan aktif: ${activeEmpRes.error.message}` }, 503);

  const due = (recRes.data ?? []) as TaskRecurrence[];
  if (due.length === 0) {
    return json({ today, dryRun, checked: 0, created: 0, skipped: 0, errors: [] });
  }

  const holidays = new Set(((holRes.data ?? []) as { date: string }[]).map((h) => h.date));
  const sprints = (sprintsRes.data ?? []) as Sprint[];
  const activeEmps = new Set(((activeEmpRes.data ?? []) as { id: string }[]).map((e) => e.id));

  // Cek sekaligus jadwal mana yang masih punya kartu tugas terbuka (status <> 'done').
  const dueIds = due.map((r) => r.id);
  const openRes = await sb
    .from("tasks")
    .select("recurrence_id")
    .in("recurrence_id", dueIds)
    .neq("status", "done");
  if (openRes.error) {
    return json({ error: `Gagal memeriksa kartu tugas terbuka: ${openRes.error.message}` }, 503);
  }
  const hasOpenSet = new Set(
    ((openRes.data ?? []) as { recurrence_id: string | null }[])
      .map((x) => x.recurrence_id)
      .filter((x): x is string => Boolean(x)),
  );

  const summary = {
    today,
    dryRun,
    checked: due.length,
    created: 0,
    skippedOpen: 0,
    skippedNoActivePic: 0,
    deactivated: 0,
    items: [] as { id: string; title: string; action: string; occurrence?: string; taskId?: string; nextRun?: string | null }[],
    errors: [] as { id: string; title: string; message: string }[],
  };

  for (const rec of due) {
    const decision = shouldSpawnToday(rec, today, hasOpenSet.has(rec.id));
    if (!decision.spawn) {
      if (decision.reason === "open_exists") {
        summary.skippedOpen += 1;
        summary.items.push({ id: rec.id, title: rec.title, action: "skip_open" });
      } else if (decision.reason === "ended") {
        summary.deactivated += 1;
        summary.items.push({ id: rec.id, title: rec.title, action: "deactivate_ended" });
        if (!dryRun) {
          await sb
            .from("task_recurrences")
            .update({ is_active: false, next_run_on: null, updated_at: new Date().toISOString() })
            .eq("id", rec.id);
        }
      }
      continue;
    }

    const activePics = rec.pic_ids.filter((id) => activeEmps.has(id));
    if (activePics.length === 0) {
      summary.skippedNoActivePic += 1;
      summary.items.push({ id: rec.id, title: rec.title, action: "skip_no_active_pic" });
      continue;
    }

    const occDate = rec.next_run_on!;
    const dates = computeTaskDates(occDate, rec.duration_days, rec.shift_holiday, holidays);
    const sprintId = matchSprintForDate(sprints, dates.deadline);
    // Hitung siklus berikutnya setelah max(occDate, today) agar tidak menumpuk bila cron sempat tertunda beberapa hari.
    const nextAnchor = today > occDate ? today : occDate;
    const nextRun = computeNextOccurrence(rec, nextAnchor, holidays);
    const deactivate = nextRun === null && isIsoDate(rec.end_on);

    if (dryRun) {
      summary.created += 1;
      summary.items.push({
        id: rec.id,
        title: rec.title,
        action: "would_create",
        occurrence: occDate,
        nextRun,
      });
      continue;
    }

    const spawnRes = await sb.rpc("spawn_task_from_recurrence", {
      p_recurrence: rec.id,
      p_occurrence_date: occDate,
      p_start_date: dates.start_date,
      p_deadline: dates.deadline,
      p_sprint_id: sprintId,
      p_next_run_on: nextRun,
      p_deactivate: deactivate,
    });

    if (spawnRes.error) {
      summary.errors.push({ id: rec.id, title: rec.title, message: spawnRes.error.message });
      continue;
    }

    summary.created += 1;
    if (deactivate) summary.deactivated += 1;
    summary.items.push({
      id: rec.id,
      title: rec.title,
      action: "created",
      occurrence: occDate,
      taskId: spawnRes.data as string,
      nextRun,
    });
  }

  return json(summary);
}

export async function POST(req: NextRequest) {
  return run(req);
}

export async function GET(req: NextRequest) {
  return run(req);
}
