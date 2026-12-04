import { describe, expect, it } from "vitest";
import { cancelModeOf } from "@/lib/requests";

// Aturan audit S-9 (keputusan Athar 4 Des 2026): pemohon menarik saat Perlu perbaikan;
// Head F&A/admin/CEO membatalkan PR yang sudah PO terbit / Retur. Sama dengan cancel_request (migrasi 068).
const staff = { id: "s", dept_code: "BDS", app_role: "staff" };
const faHead = { id: "f", dept_code: "FA", app_role: "head" };
const faStaff = { id: "fs", dept_code: "FA", app_role: "staff" };
const ceo = { id: "c", dept_code: "MGT", app_role: "ceo" };
const admin = { id: "a", dept_code: "CA", app_role: "admin" };

describe("cancelModeOf", () => {
  it("pemohon menarik pengajuannya sendiri saat Perlu perbaikan (semua jenis)", () => {
    expect(cancelModeOf(staff, { kind: "reimburse", status: "needs_revision", requester_id: "s" })).toBe("withdraw");
    expect(cancelModeOf(staff, { kind: "procurement", status: "needs_revision", requester_id: "s" })).toBe("withdraw");
  });

  it("bukan pemohon / status lain tidak bisa menarik", () => {
    expect(cancelModeOf(staff, { kind: "reimburse", status: "needs_revision", requester_id: "x" })).toBeNull();
    expect(cancelModeOf(staff, { kind: "reimburse", status: "submitted", requester_id: "s" })).toBeNull();
  });

  it("Head F&A, CEO, admin membatalkan PR di PO terbit / Retur", () => {
    for (const me of [faHead, ceo, admin]) {
      expect(cancelModeOf(me, { kind: "procurement", status: "po_issued", requester_id: "s" })).toBe("cancel_po");
      expect(cancelModeOf(me, { kind: "procurement", status: "returned", requester_id: "s" })).toBe("cancel_po");
    }
  });

  it("staf F&A, tahap lain, atau jenis lain tidak bisa membatalkan", () => {
    expect(cancelModeOf(faStaff, { kind: "procurement", status: "po_issued", requester_id: "s" })).toBeNull();
    expect(cancelModeOf(faHead, { kind: "procurement", status: "received", requester_id: "s" })).toBeNull();
    expect(cancelModeOf(faHead, { kind: "payment", status: "approved", requester_id: "s" })).toBeNull();
  });
});
