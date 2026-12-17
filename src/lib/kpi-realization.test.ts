import { describe, expect, it } from "vitest";
import { allocationIssues, autoRealization, countedFromRevenue, isInvestorCapital, realization, type TargetSource } from "./kpi";

const t = { id: 1, year: 2026, quarter: 4, total: 1000, notes: null };
const src = (o: Partial<TargetSource>): TargetSource => ({
  id: 1, target_id: 1, name: "Penjualan", division: "Bisdev", weight: 50, target_amount: null, alloc_label: "Penjualan",
  from_sales: false, sort: 0, strategies: [], ...o,
});
const sources = [src({ id: 1, from_sales: true }), src({ id: 2, name: "Aerator", alloc_label: "Aerator" })];

describe("lead lunas dengan pendapatan tertaut (audit P-15)", () => {
  it("dihitung dari pendapatan hanya bila ada pendapatan tertaut yang Lunas", () => {
    expect(countedFromRevenue([])).toBe(false);
    expect(countedFromRevenue([{ status: "unpaid" }])).toBe(false);
    expect(countedFromRevenue([{ status: "unpaid" }, { status: "paid" }])).toBe(true);
    expect(countedFromRevenue([{ status: null }])).toBe(false);
  });

  it("pendapatan tertaut belum lunas: lead tetap masuk realisasi (tidak hilang)", () => {
    const revenues = [{ revenue_date: "2026-11-05", amount: 300, allocation: "Aerator", status: "unpaid" as const }];
    const lead = { paid_on: "2026-11-10", value: 300, linked: countedFromRevenue([{ status: "unpaid" }]) };
    const r = realization(t, sources, revenues, [lead]);
    expect(r.get("1")).toEqual([0, 300, 0]);
    expect(r.get("2")).toBeUndefined();
  });

  it("setelah pendapatannya Lunas: dihitung dari pendapatan saja (tidak dobel)", () => {
    const revenues = [{ revenue_date: "2026-11-05", amount: 300, allocation: "Aerator", status: "paid" as const }];
    const lead = { paid_on: "2026-11-10", value: 300, linked: countedFromRevenue([{ status: "paid" }]) };
    const r = realization(t, sources, revenues, [lead]);
    expect(r.get("1")).toBeUndefined();
    expect(r.get("2")).toEqual([0, 300, 0]);
  });
});

describe("dana masuk Aquagrowth = modal investor (migrasi 099)", () => {
  it("ikut dihitung ke realisasi target kuartal bersama dana proyek lain", () => {
    const aqua = [src({ id: 3, name: "Aquagrowth", division: "Aquaculture", alloc_label: "Aquagrowth" })];
    const revenues = [
      { revenue_date: "2026-10-03", amount: 500, allocation: "Aquagrowth", status: "paid" as const, project: { type: "aquagrowth" } },
      { revenue_date: "2026-10-04", amount: 200, allocation: "Aquagrowth", status: "paid" as const, project: { type: "mini_ras" } },
      { revenue_date: "2026-10-05", amount: 100, allocation: "Aquagrowth", status: "paid" as const, project: null },
    ];
    expect(isInvestorCapital(revenues[0])).toBe(true);
    expect(isInvestorCapital(revenues[1])).toBe(false);
    expect(isInvestorCapital({})).toBe(false);
    expect(realization(t, aqua, revenues, []).get("3")).toEqual([800, 0, 0]);
  });
});

describe("label alokasi yang tidak cocok (audit D-5)", () => {
  it("melaporkan pendapatan Lunas yang jatuh ke Alokasi lain", () => {
    const revenues = [
      { amount: 100, allocation: " aerator ", status: "paid" as const },
      { amount: 50, allocation: "Aerater", status: "paid" as const },
      { amount: 70, allocation: "aerater", status: "paid" as const },
      { amount: 30, allocation: null, status: "paid" as const },
      { amount: 999, allocation: "Salah", status: "unpaid" as const },
      { amount: 999, allocation: "Salah", status: "paid" as const, project: { type: "aquagrowth" } },
    ];
    expect(allocationIssues(sources, revenues)).toEqual([
      { label: "Salah", count: 1, amount: 999 },
      { label: "Aerater", count: 2, amount: 120 },
      { label: null, count: 1, amount: 30 },
    ]);
    expect(allocationIssues(sources, [])).toEqual([]);
  });
});

describe("autoRealization (audit I-5)", () => {
  const q = { year: 2026, quarter: 4 };
  const sources = [{ id: 7, alloc_label: "Aquagrowth" }, { id: 8, alloc_label: "Brush" }];
  const real = new Map([["7", [1000, 2000, 500]], ["8", [10, 0, 0]]]);

  it("menjumlah tiga bulan sumber yang labelnya sama (huruf besar/spasi diabaikan)", () => {
    expect(autoRealization({ id: 1, alloc_label: "  aquagrowth " }, q, sources, real)).toMatchObject({ value: 3500, auto: true, kpi_id: 1 });
  });

  it("tanpa label atau tanpa sumber cocok = tidak ada angka otomatis", () => {
    expect(autoRealization({ id: 1, alloc_label: null }, q, sources, real)).toBeNull();
    expect(autoRealization({ id: 1, alloc_label: "Tidak ada" }, q, sources, real)).toBeNull();
  });

  it("sumber cocok tanpa realisasi = 0", () => {
    expect(autoRealization({ id: 1, alloc_label: "Brush" }, q, sources, new Map())).toMatchObject({ value: 0 });
  });
});
