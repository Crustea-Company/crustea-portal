"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { parseLogForm } from "@/lib/work-log-form";
import {
  MAX_PINNED_SHORTCUTS,
  computeElapsedSeconds,
  shortcutKeyOf,
  type ActivityShortcutItem,
  type WorkTimerSnapshot,
} from "@/lib/work-timer";
import { loadActiveWorkTimer, loadActivityShortcuts } from "@/lib/work-timer-server";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import { precheckModuleAttachments, syncModuleAttachments } from "@/lib/module-attachments-server";

export type TimerActionResult =
  | { ok: true; timer: WorkTimerSnapshot | null; message?: string }
  | { ok: false; message: string; existing?: WorkTimerSnapshot | null };

export type ShortcutActionResult =
  | { ok: true; shortcuts: ActivityShortcutItem[]; message: string }
  | { ok: false; message: string };

function friendlyTimerDbError(error: { code?: string; message: string }): string {
  if (error.code === "42P01" || error.message.includes("work_log_timers") || error.message.includes("work_log_shortcuts")) {
    return "Fitur Timer & Pintasan butuh aktivasi tabel database (migrasi 105) di Supabase terlebih dahulu.";
  }
  return `Gagal memproses timer: ${error.message}`;
}

export async function fetchActiveWorkTimer(): Promise<{ ok: true; timer: WorkTimerSnapshot | null } | { ok: false }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false };
  const supabase = await createClient();
  const timer = await loadActiveWorkTimer(supabase, me.id);
  return { ok: true, timer };
}

export async function startWorkTimer(input?: {
  activity?: string;
  taskId?: string | null;
  projectId?: string | null;
  kpiItemId?: number | null;
  forceReplace?: boolean;
}): Promise<TimerActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const existing = await loadActiveWorkTimer(supabase, me.id);
  if (existing && !input?.forceReplace) {
    return {
      ok: false,
      existing,
      message: "Masih ada timer kerja yang sedang aktif. Selesaikan atau batalkan timer tersebut dulu.",
    };
  }

  const nowIso = new Date().toISOString();
  const payload = {
    employee_id: me.id,
    activity: (input?.activity ?? "").trim().slice(0, 500),
    task_id: input?.taskId || null,
    project_id: input?.projectId || null,
    kpi_item_id: input?.kpiItemId ?? null,
    started_at: nowIso,
    running_since: nowIso,
    accumulated_seconds: 0,
    updated_at: nowIso,
  };

  const { error } = await supabase
    .from("work_log_timers")
    .upsert(payload, { onConflict: "employee_id" });

  if (error) return { ok: false, message: friendlyTimerDbError(error) };

  const fresh = await loadActiveWorkTimer(supabase, me.id);
  return { ok: true, timer: fresh, message: "Timer kerja dimulai." };
}

export async function pauseWorkTimer(): Promise<TimerActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const current = await loadActiveWorkTimer(supabase, me.id);
  if (!current) return { ok: true, timer: null };
  if (!current.running_since) return { ok: true, timer: current };

  const nowMs = Date.now();
  const totalSec = Math.min(864000, computeElapsedSeconds(current, nowMs));
  const { error } = await supabase
    .from("work_log_timers")
    .update({
      accumulated_seconds: totalSec,
      running_since: null,
      updated_at: new Date(nowMs).toISOString(),
    })
    .eq("employee_id", me.id);

  if (error) return { ok: false, message: friendlyTimerDbError(error) };

  const fresh = await loadActiveWorkTimer(supabase, me.id);
  return { ok: true, timer: fresh };
}

export async function resumeWorkTimer(): Promise<TimerActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const current = await loadActiveWorkTimer(supabase, me.id);
  if (!current) return { ok: false, message: "Tidak ada timer aktif untuk dilanjutkan." };
  if (current.running_since) return { ok: true, timer: current };

  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from("work_log_timers")
    .update({ running_since: nowIso, updated_at: nowIso })
    .eq("employee_id", me.id);

  if (error) return { ok: false, message: friendlyTimerDbError(error) };

  const fresh = await loadActiveWorkTimer(supabase, me.id);
  return { ok: true, timer: fresh };
}

export async function discardWorkTimer(): Promise<TimerActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { error } = await supabase.from("work_log_timers").delete().eq("employee_id", me.id);
  if (error) return { ok: false, message: friendlyTimerDbError(error) };
  return { ok: true, timer: null, message: "Timer dibatalkan." };
}

export async function finishWorkTimer(input: {
  logDate: string;
  hours: number;
  minutes: number;
  activity: string;
  taskId?: string | null;
  projectId?: string | null;
  kpiItemId?: number | null;
  proof: string;
  attachments?: ModuleAttachmentInput[];
}): Promise<TimerActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const attList = input.attachments ?? [];
  if (attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const fd = new FormData();
  fd.set("log_date", input.logDate);
  fd.set("hours", String(input.hours));
  fd.set("minutes", String(input.minutes));
  fd.set("activity", input.activity);
  fd.set("proof", input.proof);
  if (input.taskId) fd.set("task_id", input.taskId);
  if (input.projectId) fd.set("project_id", input.projectId);
  if (input.kpiItemId != null) fd.set("kpi_item_id", String(input.kpiItemId));

  const parsed = parseLogForm(fd, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const supabase = await createClient();
  const { data: logRow, error: logErr } = await supabase
    .from("work_logs")
    .insert({ employee_id: me.id, ...parsed.values })
    .select("id, is_correction")
    .single();

  if (logErr || !logRow) {
    return { ok: false, message: `Gagal menyimpan log kerja: ${logErr?.message ?? "tidak diketahui"}` };
  }

  let attWarning = "";
  if (attList.length > 0) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "work_log",
      recordId: String(logRow.id),
      purpose: "proof",
      list: attList,
      replace: true,
      folderTitle: `${parsed.values.log_date} - ${parsed.values.activity}`,
    });
    if (!syncRes.ok) {
      attWarning = ` (Lampiran gagal disimpan: ${syncRes.message})`;
    }
  }

  // Hapus timer setelah log berhasil dicatat.
  await supabase.from("work_log_timers").delete().eq("employee_id", me.id);

  revalidatePath("/");
  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  revalidatePath("/kpi");

  return {
    ok: true,
    timer: null,
    message:
      (logRow.is_correction
        ? "Log tersimpan sebagai koreksi (periode sudah dikunci)."
        : "Log kerja berhasil disimpan dari timer.") + attWarning,
  };
}

export async function togglePinActivityShortcut(input: {
  pinnedId: string | null;
  activity: string;
  defaultMinutes: number | null;
  taskId: string | null;
  projectId: string | null;
  kpiItemId: number | null;
}): Promise<ShortcutActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  if (input.pinnedId) {
    const { error } = await supabase
      .from("work_log_shortcuts")
      .delete()
      .eq("id", input.pinnedId)
      .eq("employee_id", me.id);
    if (error) return { ok: false, message: friendlyTimerDbError(error) };
    const shortcuts = await loadActivityShortcuts(supabase, me.id);
    revalidatePath("/");
    revalidatePath("/log-kerja");
    return { ok: true, shortcuts, message: "Pintasan dilepas dari favorit." };
  }

  const activity = input.activity.trim();
  if (!activity) return { ok: false, message: "Aktivitas tidak boleh kosong." };

  const currentList = await loadActivityShortcuts(supabase, me.id);
  const pinnedList = currentList.filter((s) => s.source === "pinned");
  const targetKey = shortcutKeyOf({
    activity,
    task_id: input.taskId,
    project_id: input.projectId,
    kpi_item_id: input.kpiItemId,
  });
  if (pinnedList.some((p) => p.key === targetKey)) {
    return { ok: true, shortcuts: currentList, message: "Sudah ada di daftar favorit." };
  }
  if (pinnedList.length >= MAX_PINNED_SHORTCUTS) {
    return {
      ok: false,
      message: `Maksimal ${MAX_PINNED_SHORTCUTS} pintasan favorit. Lepas salah satu dulu untuk menambah yang baru.`,
    };
  }

  const mins =
    input.defaultMinutes != null && input.defaultMinutes > 0 && input.defaultMinutes <= 1440
      ? Math.round(input.defaultMinutes)
      : null;

  const { error } = await supabase.from("work_log_shortcuts").insert({
    employee_id: me.id,
    activity: activity.slice(0, 500),
    default_minutes: mins,
    task_id: input.taskId || null,
    project_id: input.projectId || null,
    kpi_item_id: input.kpiItemId ?? null,
  });

  if (error) return { ok: false, message: friendlyTimerDbError(error) };

  const shortcuts = await loadActivityShortcuts(supabase, me.id);
  revalidatePath("/");
  revalidatePath("/log-kerja");
  return { ok: true, shortcuts, message: "Disematkan ke pintasan favorit." };
}
