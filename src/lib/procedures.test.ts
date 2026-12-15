import { describe, expect, it } from "vitest";
import { filterProcedures, procedureKindOf, sortProcedures, type ProcedureFilterItem } from "./procedures";

const SAMPLE: ProcedureFilterItem[] = [
  { id: "1", sop_code: "FAQ-01", title: "Tentang Website", dept_code: null, sort_order: 1, updated_at: "2026-12-15T06:00:00Z" },
  { id: "2", sop_code: "SOP-PENGIRIMAN", title: "SOP Pengiriman", dept_code: "TO", sort_order: 10, updated_at: "2026-12-15T06:05:00Z" },
  { id: "3", sop_code: "APP-02", title: "Panduan: Tugas", dept_code: "CA", sort_order: 102, updated_at: "2026-12-15T04:53:00Z" },
  { id: "4", sop_code: "APP-10", title: "Panduan: Stok & Aset", dept_code: "TO", sort_order: 110, updated_at: "2026-12-15T06:07:00Z" },
  { id: "5", sop_code: null, title: "Catatan Lain", dept_code: "CA", sort_order: 50, updated_at: "2026-12-14T10:00:00Z" },
];

describe("procedureKindOf", () => {
  it("mengelompokkan kode FAQ, SOP, APP, dan lainnya", () => {
    expect(procedureKindOf("FAQ")).toBe("faq");
    expect(procedureKindOf("FAQ-01")).toBe("faq");
    expect(procedureKindOf("SOP-PERAWATAN-AERATOR")).toBe("sop");
    expect(procedureKindOf("APP-15")).toBe("app");
    expect(procedureKindOf(null)).toBe("other");
    expect(procedureKindOf("CUSTOM-1")).toBe("other");
  });
});

describe("filterProcedures", () => {
  it("menyaring berdasarkan departemen (umum vs kode dept)", () => {
    expect(filterProcedures(SAMPLE, { dept: "umum" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterProcedures(SAMPLE, { dept: "TO" }).map((r) => r.id)).toEqual(["2", "4"]);
    expect(filterProcedures(SAMPLE, { dept: "CA" }).map((r) => r.id)).toEqual(["3", "5"]);
  });

  it("menyaring kombinasi departemen dan jenis", () => {
    expect(filterProcedures(SAMPLE, { dept: "TO", kind: "sop" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterProcedures(SAMPLE, { dept: "CA", kind: "app" }).map((r) => r.id)).toEqual(["3"]);
    expect(filterProcedures(SAMPLE, { kind: "other" }).map((r) => r.id)).toEqual(["5"]);
  });
});

describe("sortProcedures", () => {
  it("mengurutkan terbaru diperbarui", () => {
    expect(sortProcedures(SAMPLE, "updated_desc").map((r) => r.id)).toEqual(["4", "2", "1", "3", "5"]);
  });

  it("mengurutkan berdasarkan kode (yang tanpa kode di bawah, angka natural)", () => {
    expect(sortProcedures(SAMPLE, "code_asc").map((r) => r.id)).toEqual(["3", "4", "1", "2", "5"]);
  });

  it("mengurutkan berdasarkan judul A-Z", () => {
    expect(sortProcedures(SAMPLE, "title_asc").map((r) => r.id)).toEqual(["5", "4", "3", "2", "1"]);
  });
});
