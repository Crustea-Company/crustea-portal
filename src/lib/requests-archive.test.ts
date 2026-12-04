import { describe, expect, it } from "vitest";
import { ARCHIVE_STATUSES, OPEN_NOT_IN, OPEN_PAID_OR, isArchived, type RequestKind, type RequestStatus } from "./requests";

// Halaman Review F&A: yang bukan arsip dimuat semua; arsip hanya dihitung + N terbaru (audit P-9).
describe("isArchived", () => {
  const cases: [RequestKind, RequestStatus, boolean][] = [
    ["reimburse", "submitted", false],
    ["payment", "ceo_review", false],
    ["reimburse", "paid", true],
    ["payment", "paid", true],
    ["commission", "paid", true],
    ["travel", "paid", false], // uang muka dicairkan: masih menunggu FPTD + Selesai
    ["procurement", "paid", false], // dibayar ke vendor: masih menunggu registrasi + Selesai
    ["travel", "completed", true],
    ["procurement", "completed", true],
    ["payment", "rejected", true],
    ["aqua_plan", "approved", false],
    ["payment", "needs_revision", false],
  ];
  it.each(cases)("%s %s -> arsip %s", (kind, status, archived) => {
    expect(isArchived({ kind, status })).toBe(archived);
  });

  it("filter PostgREST memakai aturan yang sama", () => {
    // Bukan arsip = status bukan completed/rejected DAN (status bukan paid ATAU jenis dinas/pengadaan).
    const parse = (s: string) => s.replace(/[()]/g, "").split(",");
    const notIn = parse(OPEN_NOT_IN);
    const paidKinds = OPEN_PAID_OR.match(/kind\.in\.\(([^)]*)\)/)![1].split(",");
    expect(OPEN_PAID_OR.startsWith("status.neq.paid,")).toBe(true);
    const viaFilter = (kind: RequestKind, status: RequestStatus) =>
      !(!notIn.includes(status) && (status !== "paid" || paidKinds.includes(kind)));
    for (const [kind, status] of cases) expect(viaFilter(kind, status)).toBe(isArchived({ kind, status }));
    expect([...ARCHIVE_STATUSES].sort()).toEqual(["completed", "paid", "rejected"]);
  });
});
