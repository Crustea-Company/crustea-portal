import { describe, expect, it } from "vitest";
import {
  canCancelLeave,
  computeQuotaSummary,
  countLeaveWorkdays,
  defaultAnnualQuota,
  formatPublicLeaveLabel,
  leaveActionFor,
  requiresMedicalNote,
} from "./leave";

describe("leave (Cuti, Izin, & Sakit)", () => {
  it("menghitung hari kerja dengan melewati Sabtu-Minggu dan hari libur nasional", () => {
    const holidays = new Set(["2026-12-25"]); // Jumat Natal
    // Kamis 24 Des s.d. Senin 28 Des: 24 (Kamis=1), 25 (Libur), 26 (Sabtu), 27 (Minggu), 28 (Senin=2)
    expect(countLeaveWorkdays("2026-12-24", "2026-12-28", holidays)).toBe(2);
    // Hanya akhir pekan -> 0 hari kerja
    expect(countLeaveWorkdays("2026-12-26", "2026-12-27", holidays)).toBe(0);
    // Tanggal terbalik -> 0
    expect(countLeaveWorkdays("2026-12-28", "2026-12-24", holidays)).toBe(0);
  });

  it("menentukan jatah bawaan PKWTT 12 hari dan PKWT/Intern 0 hari", () => {
    expect(defaultAnnualQuota("PKWTT")).toBe(12);
    expect(defaultAnnualQuota("PKWT")).toBe(0);
    expect(defaultAnnualQuota("INTERN")).toBe(0);
  });

  it("mewajibkan surat dokter hanya untuk Sakit lebih dari 1 hari kerja", () => {
    expect(requiresMedicalNote("sick", 1)).toBe(false);
    expect(requiresMedicalNote("sick", 2)).toBe(true);
    expect(requiresMedicalNote("annual", 5)).toBe(false);
  });

  it("menghitung sisa kuota tahunan berdasarkan status disetujui & menunggu", () => {
    const summary = computeQuotaSummary(
      12,
      [
        { leave_type: "annual", start_date: "2026-03-10", work_days: 3, status: "approved" },
        { leave_type: "annual", start_date: "2026-12-28", work_days: 2, status: "submitted" },
        { leave_type: "sick", start_date: "2026-05-01", work_days: 2, status: "approved" },
        { leave_type: "annual", start_date: "2026-06-01", work_days: 4, status: "rejected" },
        { leave_type: "annual", start_date: "2025-12-01", work_days: 5, status: "approved" },
      ],
      2026,
    );
    expect(summary).toEqual({
      quota: 12,
      used: 3,
      pending: 2,
      remaining: 9,
      availableForNew: 7,
    });
  });

  it("menentukan giliran tindakan persetujuan atasan dan verifikasi HR dengan tepat", () => {
    const headBds = { id: "head-bds", app_role: "head" as const, dept_code: "BDS" };
    const hrStaff = { id: "hr-1", app_role: "staff" as const, dept_code: "CA" };
    const staffBds = { id: "staff-1", app_role: "staff" as const, dept_code: "BDS" };

    const submitted = {
      employee_id: "staff-1",
      dept_code: "BDS",
      approver_id: "head-bds",
      status: "submitted" as const,
    };
    expect(leaveActionFor(headBds, submitted)).toBe("Persetujuan atasan (Cuti)");
    expect(leaveActionFor(hrStaff, submitted)).toBeNull();
    expect(leaveActionFor(staffBds, submitted)).toBeNull();

    const headApproved = { ...submitted, status: "head_approved" as const };
    expect(leaveActionFor(headBds, headApproved)).toBeNull();
    expect(leaveActionFor(hrStaff, headApproved)).toBe("Verifikasi HR (Cuti)");
  });

  it("menjaga aturan pembatalan & privasi label publik Kalender/WA", () => {
    const staff = { id: "s1", app_role: "staff" as const, dept_code: "TO" };
    const hr = { id: "hr1", app_role: "staff" as const, dept_code: "CA" };

    // Disetujui tapi belum mulai -> pemohon boleh batal
    expect(canCancelLeave(staff, { employee_id: "s1", status: "approved", start_date: "2026-12-25" }, "2026-12-21")).toBe(true);
    // Sudah mulai hari ini -> pemohon tidak bisa batal sendiri, HR bisa
    expect(canCancelLeave(staff, { employee_id: "s1", status: "approved", start_date: "2026-12-21" }, "2026-12-21")).toBe(false);
    expect(canCancelLeave(hr, { employee_id: "s1", status: "approved", start_date: "2026-12-21" }, "2026-12-21")).toBe(true);

    expect(formatPublicLeaveLabel({ employee_name: "Budi", backup_name: "Siti" })).toBe("Budi · Cuti/Izin (Pengganti: Siti)");
    expect(formatPublicLeaveLabel({ employee_name: "Budi", backup_name: null })).toBe("Budi · Cuti/Izin");
  });
});
