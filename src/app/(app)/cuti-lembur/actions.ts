"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { countLeaveWorkdays, isHrReviewer, requiresMedicalNote, type LeaveType } from "@/lib/leave";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import { precheckModuleAttachments, syncModuleAttachments } from "@/lib/module-attachments-server";

export type LeaveActionRes = { ok: true; id?: string; message: string } | { ok: false; message: string };

function friendlyLeaveError(error: { code?: string; message: string }): string {
  if (
    error.code === "42P01" ||
    error.code === "42883" ||
    error.message.includes("submit_leave_request") ||
    error.message.includes("leave_requests")
  ) {
    return "Modul Cuti & Izin memerlukan aktivasi tabel database (migrasi 106) di Supabase terlebih dahulu.";
  }
  return error.message;
}

export async function submitLeaveAction(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  backupId: string | null;
  editId?: string | null;
  attachments?: ModuleAttachmentInput[];
}): Promise<LeaveActionRes> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const attList = input.attachments ?? [];
  if (attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const supabase = await createClient();
  const { data: holRows } = await supabase
    .from("holidays")
    .select("date")
    .gte("date", input.startDate)
    .lte("date", input.endDate);
  const holidays = new Set((holRows ?? []).map((h) => String(h.date)));
  const workDays = countLeaveWorkdays(input.startDate, input.endDate, holidays);

  if (workDays <= 0) {
    return {
      ok: false,
      message: "Rentang tanggal tersebut hanya jatuh pada akhir pekan atau hari libur (0 hari kerja).",
    };
  }
  if (requiresMedicalNote(input.leaveType, workDays) && attList.length === 0) {
    return {
      ok: false,
      message: "Izin Sakit lebih dari 1 hari kerja wajib melampirkan surat dokter (unggah foto/PDF atau tempel link).",
    };
  }

  const { data: leaveId, error } = await supabase.rpc("submit_leave_request", {
    p_leave_type: input.leaveType,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reason: input.reason.trim(),
    p_backup_id: input.backupId || null,
    p_edit_id: input.editId || null,
  });

  if (error || !leaveId) {
    return { ok: false, message: friendlyLeaveError(error ?? { message: "Gagal menyimpan pengajuan." }) };
  }

  const idStr = String(leaveId);
  let attNote = "";
  if (attList.length > 0 || input.editId) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "leave",
      recordId: idStr,
      purpose: "proof",
      list: attList,
      replace: true,
      folderTitle: `${input.startDate} - ${me.full_name}`,
    });
    if (!syncRes.ok) {
      attNote = ` (Lampiran gagal disimpan: ${syncRes.message})`;
    }
  }

  revalidatePath("/cuti-lembur");
  revalidatePath("/");
  revalidatePath("/kalender");

  return {
    ok: true,
    id: idStr,
    message: (input.editId ? "Pengajuan cuti/izin diperbarui dan dikirim ulang." : "Pengajuan cuti/izin berhasil dikirim.") + attNote,
  };
}

export async function decideLeaveAction(input: {
  leaveId: string;
  nextStatus: "head_approved" | "approved" | "needs_revision" | "rejected";
  note?: string;
}): Promise<LeaveActionRes> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("change_leave_status", {
    p_leave_id: input.leaveId,
    p_next_status: input.nextStatus,
    p_note: input.note?.trim() || null,
  });
  if (error) return { ok: false, message: friendlyLeaveError(error) };

  revalidatePath("/cuti-lembur");
  revalidatePath("/");
  revalidatePath("/kalender");

  const msgMap: Record<typeof input.nextStatus, string> = {
    head_approved: "Disetujui atasan dan diteruskan ke Corporate Affairs (HR).",
    approved: "Pengajuan disetujui HR dan otomatis tampil di Kalender.",
    needs_revision: "Pengajuan dikembalikan ke pemohon untuk perbaikan.",
    rejected: "Pengajuan ditolak.",
  };
  return { ok: true, message: msgMap[input.nextStatus] };
}

export async function cancelLeaveAction(leaveId: string, note?: string): Promise<LeaveActionRes> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_leave_request", {
    p_leave_id: leaveId,
    p_note: note?.trim() || null,
  });
  if (error) return { ok: false, message: friendlyLeaveError(error) };

  revalidatePath("/cuti-lembur");
  revalidatePath("/");
  revalidatePath("/kalender");

  return { ok: true, message: "Pengajuan cuti/izin dibatalkan." };
}

export async function saveLeaveQuotaAction(input: {
  employeeId: string;
  year: number;
  annualDays: number;
  note?: string;
}): Promise<LeaveActionRes> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!isHrReviewer(me)) {
    return { ok: false, message: "Hanya Corporate Affairs (HR) atau Admin yang boleh mengatur jatah cuti." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_leave_quota", {
    p_employee_id: input.employeeId,
    p_year: input.year,
    p_annual_days: input.annualDays,
    p_note: input.note?.trim() || null,
  });
  if (error) return { ok: false, message: friendlyLeaveError(error) };

  revalidatePath("/cuti-lembur");
  return { ok: true, message: "Jatah cuti tahunan diperbarui." };
}
