"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { parseLogForm } from "@/lib/work-log-form";
import type { TaskWorkLog } from "@/lib/task-logs";

export type FormState = { ok: boolean; message: string } | null;

export type QuickTaskLogResult =
  | { ok: true; message: string; log: TaskWorkLog }
  | { ok: false; message: string };

// Catat log kerja cepat langsung dari halaman Tugas (terhubung otomatis ke task_id).
export async function quickAddTaskWorkLog(input: {
  taskId: string;
  kpiItemId?: number | null;
  logDate: string;
  hours: number;
  minutes: number;
  activity: string;
  proof: string;
}): Promise<QuickTaskLogResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const fd = new FormData();
  fd.set("log_date", input.logDate);
  fd.set("hours", String(input.hours));
  fd.set("minutes", String(input.minutes));
  fd.set("activity", input.activity);
  fd.set("proof", input.proof);
  fd.set("task_id", input.taskId);
  if (input.kpiItemId != null) fd.set("kpi_item_id", String(input.kpiItemId));

  const parsed = parseLogForm(fd, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_logs")
    .insert({ employee_id: me.id, ...parsed.values })
    .select("id, task_id, employee_id, log_date, activity, minutes, proof, is_correction")
    .single();

  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  revalidatePath("/kpi");
  revalidatePath("/");

  const log = data as unknown as TaskWorkLog;
  return {
    ok: true,
    log,
    message: log.is_correction
      ? "Log tersimpan sebagai koreksi (periode sudah dikunci)."
      : "Log kerja tersimpan dan terhubung ke tugas.",
  };
}

export async function addWorkLog(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const parsed = parseLogForm(formData, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const supabase = await createClient();
  // period_month dan is_correction diisi otomatis oleh trigger di database.
  const { data, error } = await supabase
    .from("work_logs")
    .insert({ employee_id: me.id, ...parsed.values })
    .select("is_correction")
    .single();

  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/kpi");
  return {
    ok: true,
    message: data.is_correction
      ? "Tersimpan sebagai koreksi, karena ketercapaian periode ini sudah dikunci. Nilai yang sudah dikunci tidak berubah."
      : "Log kerja tersimpan.",
  };
}

export async function updateWorkLog(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const id = String(formData.get("id") ?? "");
  const parsed = parseLogForm(formData, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const supabase = await createClient();
  // Database hanya mengizinkan mengubah log milik sendiri di periode yang belum ditutup,
  // dan menolak kalau tanggal baru dipindah ke periode yang sudah ditutup.
  const { data, error } = await supabase
    .from("work_logs")
    .update(parsed.values)
    .eq("id", id)
    .eq("employee_id", me.id)
    .select("id");

  if (error) {
    return {
      ok: false,
      message:
        error.code === "42501"
          ? "Tanggal baru masuk ke periode yang sudah ditutup. Catat sebagai log baru (koreksi) bila perlu."
          : `Gagal menyimpan: ${error.message}`,
    };
  }
  if (!data || data.length === 0) {
    return { ok: false, message: "Log ini tidak bisa diubah (periodenya sudah ditutup)." };
  }

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/kpi");
  return { ok: true, message: "Perubahan tersimpan." };
}

// ---------- Koreksi oleh admin (wajib alasan, tercatat di audit_log) ----------
// Dipakai untuk log milik orang lain dan untuk log di periode yang sudah ditutup.
// Snapshot periode tidak berubah.

export async function adminUpdateWorkLog(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };

  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!reason) return { ok: false, message: "Alasan wajib diisi." };
  const parsed = parseLogForm(formData, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_work_log", {
    p_id: id,
    p_log_date: parsed.values.log_date,
    p_activity: parsed.values.activity,
    p_minutes: parsed.values.minutes,
    p_proof: parsed.values.proof,
    p_reason: reason,
  });
  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/admin");
  return { ok: true, message: "Koreksi tersimpan dan tercatat di riwayat perubahan." };
}

export async function adminDeleteWorkLog(
  id: string,
  reason: string,
): Promise<{ ok: boolean; message?: string }> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!reason.trim()) return { ok: false, message: "Alasan wajib diisi." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_work_log", { p_id: id, p_reason: reason.trim() });
  if (error) return { ok: false, message: `Gagal menghapus: ${error.message}` };

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/admin");
  return { ok: true };
}

// Hapus log MILIK SENDIRI di periode yang belum ditutup. Log orang lain (juga oleh admin) hanya
// lewat adminDeleteWorkLog yang wajib alasan (audit S-1; database ikut menolak sejak migrasi 062).
export async function deleteWorkLog(id: string): Promise<{ ok: boolean; message?: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_logs")
    .delete()
    .eq("id", id)
    .eq("employee_id", me.id)
    .select("id");
  if (error) return { ok: false, message: `Gagal menghapus: ${error.message}` };
  if (!data || data.length === 0) {
    return { ok: false, message: "Log ini tidak bisa dihapus (periodenya sudah ditutup)." };
  }
  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  return { ok: true };
}
