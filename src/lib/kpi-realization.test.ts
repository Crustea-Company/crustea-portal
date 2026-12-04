import { describe, expect, it } from "vitest";
import { countedFromRevenue, realization, type TargetSource } from "./kpi";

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
