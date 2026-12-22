import { describe, expect, it } from "vitest";
import {
  SALES_DOC_GROUPS,
  buildLeadDriveSublabel,
  canDeleteSalesDoc,
  canUploadSalesDoc,
  computeSalesDocSummary,
  salesDocGroupForStage,
} from "./sales-docs";

describe("buildLeadDriveSublabel & salesDocGroupForStage", () => {
  it("menyusun nama folder lead [No. Lead - Nama Customer]", () => {
    expect(buildLeadDriveSublabel("LD-2026-001", "Tambak Pak Budi")).toBe("LD-2026-001 - Tambak Pak Budi");
    expect(buildLeadDriveSublabel(null, "Tambak Pak Budi")).toBe("Tambak Pak Budi");
    expect(buildLeadDriveSublabel("LD-2026-001", "")).toBe("LD-2026-001");
  });

  it("memetakan semua tahap pipeline ke kelompok dokumen yang tepat", () => {
    expect(salesDocGroupForStage("site_visit")).toBe("site_visit");
    expect(salesDocGroupForStage("stock_checked")).toBe("site_visit");
    expect(salesDocGroupForStage("quotation")).toBe("quotation");
    expect(salesDocGroupForStage("quotation_approved")).toBe("quotation");
    expect(salesDocGroupForStage("negotiation")).toBe("quotation");
    expect(salesDocGroupForStage("contract")).toBe("contract");
    expect(salesDocGroupForStage("won")).toBe("won");
    expect(salesDocGroupForStage("paid")).toBe("paid");
    expect(salesDocGroupForStage("work_order")).toBe("work_order");
    expect(salesDocGroupForStage("installed")).toBe("installed");
    expect(salesDocGroupForStage("feedback")).toBe("feedback");
    expect(SALES_DOC_GROUPS).toHaveLength(8);
  });
});

describe("canUploadSalesDoc & canDeleteSalesDoc", () => {
  const lead = { sales_id: "emp-owner" };

  it("mengizinkan unggah untuk Order Owner, BDS/CMO, FA, TO, CA, Admin, dan CEO", () => {
    expect(canUploadSalesDoc({ id: "emp-owner", dept_code: "AQ", app_role: "staff" }, lead)).toBe(true);
    expect(canUploadSalesDoc({ id: "emp-bds", dept_code: "BDS", app_role: "staff" }, lead)).toBe(true);
    expect(canUploadSalesDoc({ id: "emp-cmo", dept_code: "BDS", app_role: "head" }, lead)).toBe(true);
    expect(canUploadSalesDoc({ id: "emp-fa", dept_code: "FA", app_role: "staff" }, lead)).toBe(true);
    expect(canUploadSalesDoc({ id: "emp-to", dept_code: "TO", app_role: "staff" }, lead)).toBe(true);
    expect(canUploadSalesDoc({ id: "emp-ca", dept_code: "CA", app_role: "staff" }, lead)).toBe(true);
    expect(canUploadSalesDoc({ id: "emp-admin", dept_code: "CA", app_role: "admin" }, lead)).toBe(true);
    expect(canUploadSalesDoc({ id: "emp-ceo", dept_code: "MGT", app_role: "ceo" }, lead)).toBe(true);
  });

  it("menolak unggah untuk staf departemen lain (mis. AQ/DM) yang bukan Order Owner", () => {
    expect(canUploadSalesDoc({ id: "emp-aq", dept_code: "AQ", app_role: "staff" }, lead)).toBe(false);
    expect(canUploadSalesDoc({ id: "emp-dm", dept_code: "DM", app_role: "staff" }, lead)).toBe(false);
  });

  it("mengizinkan hapus hanya untuk pengunggah sendiri, CMO (Head BDS), CEO, atau Admin", () => {
    expect(canDeleteSalesDoc({ id: "emp-up", dept_code: "FA", app_role: "staff" }, "emp-up")).toBe(true);
    expect(canDeleteSalesDoc({ id: "emp-other", dept_code: "FA", app_role: "staff" }, "emp-up")).toBe(false);
    expect(canDeleteSalesDoc({ id: "emp-bds", dept_code: "BDS", app_role: "staff" }, "emp-up")).toBe(false);
    expect(canDeleteSalesDoc({ id: "emp-cmo", dept_code: "BDS", app_role: "head" }, "emp-up")).toBe(true);
    expect(canDeleteSalesDoc({ id: "emp-ceo", dept_code: "MGT", app_role: "ceo" }, "emp-up")).toBe(true);
    expect(canDeleteSalesDoc({ id: "emp-admin", dept_code: "CA", app_role: "admin" }, "emp-up")).toBe(true);
  });
});

describe("computeSalesDocSummary", () => {
  it("menghitung kelengkapan tahap utama dan menandai kontrak sebagai opsional", () => {
    const summary = computeSalesDocSummary(
      { stage: "won", closed_on: "2026-12-20", paid_on: null },
      [{ purpose: "site_visit" }, { purpose: "quotation" }, { purpose: "quotation" }],
    );

    // Tahap utama yang sudah dicapai pada 'won': site_visit, quotation, won, paid (4 tahap; contract opsional)
    expect(summary.totalFiles).toBe(3);
    expect(summary.totalExpected).toBe(4);
    expect(summary.filledExpected).toBe(2);
    expect(summary.percent).toBe(50);

    const byKey = Object.fromEntries(summary.groups.map((g) => [g.def.key, g.status]));
    expect(byKey.site_visit).toBe("filled");
    expect(byKey.quotation).toBe("filled");
    expect(byKey.contract).toBe("optional");
    expect(byKey.won).toBe("recommended");
    expect(byKey.paid).toBe("recommended");
    expect(byKey.work_order).toBe("upcoming");
  });

  it("tetap menghitung Work Order & Instalasi saat DP (belum lunas) sesuai migrasi 112", () => {
    const summary = computeSalesDocSummary(
      { stage: "installed", closed_on: "2026-12-10", paid_on: null },
      [
        { purpose: "site_visit" },
        { purpose: "quotation" },
        { purpose: "won" },
        { purpose: "work_order" },
        { purpose: "installed" },
      ],
    );

    // Tahap utama tercapai: site_visit, quotation, won, paid, work_order, installed (6 tahap)
    expect(summary.totalExpected).toBe(6);
    expect(summary.filledExpected).toBe(5);
    const paidGroup = summary.groups.find((g) => g.def.key === "paid");
    expect(paidGroup?.status).toBe("recommended");
  });
});
