// Fungsi murni & konstanta untuk Modul Cuti, Izin, & Sakit (/cuti-lembur).
// Tanpa akses database agar aman dipakai di browser ("use client") maupun diuji Vitest.

import type { Employee } from "./auth";

export type LeaveType = "annual" | "sick" | "special" | "unpaid";

export type LeaveStatus =
  | "submitted"
  | "head_approved"
  | "approved"
  | "needs_revision"
  | "rejected"
  | "cancelled";

export const LEAVE_TYPES: LeaveType[] = ["annual", "sick", "special", "unpaid"];

export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  annual: "Cuti Tahunan",
  sick: "Sakit",
  special: "Izin Khusus",
  unpaid: "Izin Pribadi (Tanpa Gaji)",
};

export const LEAVE_TYPE_HINT: Record<LeaveType, string> = {
  annual: "Mengurangi jatah cuti tahunan Anda.",
  sick: "Tidak memotong jatah cuti. Wajib unggah surat dokter bila lebih dari 1 hari kerja.",
  special: "Menikah, duka keluarga, melahirkan/istri melahirkan, dsb. Tidak memotong jatah cuti.",
  unpaid: "Keperluan pribadi di luar jatah cuti. Tidak memotong kuota cuti tahunan.",
};

export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  submitted: "Menunggu Atasan",
  head_approved: "Menunggu HR (CA)",
  approved: "Disetujui",
  needs_revision: "Perlu Perbaikan",
  rejected: "Ditolak",
  cancelled: "Dibatalkan",
};

export const LEAVE_STATUS_STYLE: Record<LeaveStatus, string> = {
  submitted: "bg-amber-100 text-amber-900",
  head_approved: "bg-sky-100 text-sky-900",
  approved: "bg-brand-100 text-brand-900",
  needs_revision: "bg-orange-100 text-orange-900",
  rejected: "bg-red-100 text-red-700",
  cancelled: "bg-slate-100 text-slate-600",
};

export const LEAVE_ACTION_LABEL: Record<string, string> = {
  submitted: "Mengajukan cuti/izin",
  resubmitted: "Mengirim ulang setelah perbaikan",
  head_approved: "Disetujui atasan",
  approved: "Disetujui HR (Corporate Affairs)",
  needs_revision: "Meminta perbaikan",
  rejected: "Menolak pengajuan",
  cancelled: "Membatalkan pengajuan",
};

export type LeaveRequestRow = {
  id: string;
  number: string;
  employee_id: string;
  dept_code: string | null;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  work_days: number;
  reason: string;
  backup_id: string | null;
  approver_id: string | null;
  status: LeaveStatus;
  status_since: string;
  head_decided_by: string | null;
  head_decided_at: string | null;
  hr_decided_by: string | null;
  hr_decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  employee?: { full_name: string; emp_status?: string; dept_code?: string | null } | null;
  backup?: { full_name: string } | null;
  approver?: { full_name: string } | null;
};

export type LeaveEventRow = {
  id: string;
  leave_id: string;
  actor_id: string | null;
  action: string;
  note: string | null;
  created_at: string;
  actor?: { full_name: string } | null;
};

export type ApprovedLeavePublic = {
  id: string;
  employee_id: string;
  employee_name: string;
  dept_code: string | null;
  start_date: string;
  end_date: string;
  backup_name: string | null;
};

/** Bawaan jatah cuti tahunan: PKWTT = 12 hari, PKWT & Intern = 0 (dapat diubah manual oleh HR/Admin). */
export function defaultAnnualQuota(empStatus: string | null | undefined): number {
  return empStatus === "PKWTT" ? 12 : 0;
}

/** Hitung jumlah hari kerja (Senin–Jumat, melewati hari libur `holidays`) pada rentang start..end. */
export function countLeaveWorkdays(startDate: string, endDate: string, holidays: Set<string>): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return 0;
  if (endDate < startDate) return 0;

  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const last = new Date(Date.UTC(ey, em - 1, ed));

  let count = 0;
  let guard = 0;
  while (cur <= last && guard < 400) {
    const dow = cur.getUTCDay(); // 0=Min, 6=Sab
    const iso = cur.toISOString().slice(0, 10);
    if (dow >= 1 && dow <= 5 && !holidays.has(iso)) {
      count += 1;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard += 1;
  }
  return count;
}

/** Apakah pengajuan Sakit wajib melampirkan surat dokter (> 1 hari kerja). */
export function requiresMedicalNote(leaveType: LeaveType, workDays: number): boolean {
  return leaveType === "sick" && workDays > 1;
}

/** Apakah pengguna termasuk peninjau HR (Corporate Affairs atau Admin). */
export function isHrReviewer(me: Pick<Employee, "app_role" | "dept_code">): boolean {
  return me.app_role === "admin" || me.dept_code === "CA";
}

/**
 * Siapa yang harus bertindak saat ini atas sebuah pengajuan cuti/izin.
 * Mengembalikan teks singkat tindakan untuk Beranda ("Perlu perhatian saya") & halaman tinjau, atau null.
 */
export function leaveActionFor(
  me: Pick<Employee, "id" | "app_role" | "dept_code">,
  row: Pick<LeaveRequestRow, "employee_id" | "dept_code" | "approver_id" | "status">,
): string | null {
  if (row.status === "submitted") {
    const isApprover =
      row.approver_id === me.id ||
      me.app_role === "ceo" ||
      me.app_role === "admin" ||
      (me.app_role === "head" && Boolean(row.dept_code) && row.dept_code === me.dept_code);
    if (isApprover && (row.employee_id !== me.id || me.app_role === "admin")) {
      return "Persetujuan atasan (Cuti)";
    }
    return null;
  }
  if (row.status === "head_approved") {
    if (isHrReviewer(me)) return "Verifikasi HR (Cuti)";
    return null;
  }
  return null;
}

/** Apakah pengajuan masih boleh dibatalkan oleh pengguna saat ini. */
export function canCancelLeave(
  me: Pick<Employee, "id" | "app_role" | "dept_code">,
  row: Pick<LeaveRequestRow, "employee_id" | "status" | "start_date">,
  todayWib: string,
): boolean {
  if (row.status === "rejected" || row.status === "cancelled") return false;
  if (row.employee_id === me.id) {
    if (row.status === "approved") return row.start_date > todayWib;
    return true;
  }
  return isHrReviewer(me);
}

/** Ringkasan kuota Cuti Tahunan milik 1 karyawan pada 1 tahun. */
export function computeQuotaSummary(
  quotaDays: number,
  rows: Pick<LeaveRequestRow, "leave_type" | "start_date" | "work_days" | "status">[],
  year: number,
): { quota: number; used: number; pending: number; remaining: number; availableForNew: number } {
  let used = 0;
  let pending = 0;
  for (const r of rows) {
    if (r.leave_type !== "annual") continue;
    if (Number(r.start_date.slice(0, 4)) !== year) continue;
    if (r.status === "approved") used += r.work_days;
    else if (r.status === "submitted" || r.status === "head_approved") pending += r.work_days;
  }
  return {
    quota: quotaDays,
    used,
    pending,
    remaining: Math.max(0, quotaDays - used),
    availableForNew: Math.max(0, quotaDays - used - pending),
  };
}

/** Format judul tampilan di Kalender & Morning Brief WA (tanpa alasan pribadi / jenis medis). */
export function formatPublicLeaveLabel(row: Pick<ApprovedLeavePublic, "employee_name" | "backup_name">): string {
  const backup = row.backup_name?.trim() ? ` (Pengganti: ${row.backup_name.trim()})` : "";
  return `${row.employee_name} · Cuti/Izin${backup}`;
}
