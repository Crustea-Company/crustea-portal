import { describe, expect, it } from "vitest";
import { investorPerformance } from "./investor-performance";
import { budgetReport, normalizeLedger, profitReport } from "./project-ledger";

const params = { bonus_pct: 10, zakat_pct: 2.5, investor_pct: 65 };
const b = (id: string, kind: string, grp: string, qty: number, price: number) => ({ id, kind, grp, item: id, qty, price, amount: qty * price, sort: 1, note: null, uom: null });
const tx = (o: Record<string, unknown>) => ({ id: Math.random().toString(), status: "paid", description: "x", budget_line_id: null, ...o });

function build(transactions: unknown[]) {
  const ledger = normalizeLedger({
    // Sama dengan RAB Jepara size 60: capex 107.262.960, modal kerja 180.362.520, opex 11.571.722, pendapatan 250.250.000
    budget: [b("c", "capex", "Capex", 1, 107262960), b("w", "expense", "Modal kerja", 1, 180362520), b("o", "expense", "Opex", 1, 11571722), b("r", "income", "Pendapatan", 3850, 65000)],
    transactions,
    stockItems: [],
    stockMoves: [],
  });
  return { ledger, budget: budgetReport(ledger), profit: profitReport(ledger, params) };
}

describe("investorPerformance", () => {
  it("proyeksi ROI sama dengan RAB (balik modal 3,0 tahun)", () => {
    const { ledger, budget, profit } = build([]);
    const p = investorPerformance({ ledger, budget, profit, params, commodity: { survival_pct: 85, fcr: 1.3, cycles_per_year: 3 }, investorCapital: 0 });
    expect(Math.round(p.plannedNetPerCycle!)).toBe(51026288);
    expect(p.paybackYears!).toBeCloseTo(3.007, 2);
    expect(p.roiProjectedYear!).toBeCloseTo(0.3326, 3);
    expect(p.sr.target).toBe(0.85);
    expect(p.fcr.target).toBe(1.3);
  });

  it("realisasi SR & FCR per siklus + ROI dari modal investor", () => {
    const t = [
      tx({ tx_date: "2026-01-01", kind: "capital_in", category: "Modal", amount: 100000000 }),
      tx({ tx_date: "2026-01-02", kind: "expense", category: "Benih", amount: 10000000, cycle: 1, qty: 1000, uom: "ekor" }),
      tx({ tx_date: "2026-02-01", kind: "expense", category: "Pakan", amount: 20000000, cycle: 1, qty: 1300, uom: "kg" }),
      tx({ tx_date: "2026-04-01", kind: "income", category: "Penjualan panen", amount: 60000000, cycle: 1, qty: 1000, uom: "kg", fish_per_kg: 0.8 }),
    ];
    const { ledger, budget, profit } = build(t);
    const p = investorPerformance({ ledger, budget, profit, params, commodity: { survival_pct: 85, fcr: 1.3 }, investorCapital: 0 });
    expect(p.fcr.points[0].value).toBeCloseTo(1.3, 5);
    expect(p.sr.points[0].value).toBeCloseTo(0.8, 5);
    expect(p.capitalBasis).toBe("masuk");
    // laba bersih = 30jt - 10% - 2,5% = 26,25jt; bagian investor 65% = 17,0625jt; modal 100jt
    expect(p.roiRealized!).toBeCloseTo(0.170625, 5);
  });

  it("tanpa data: nilai kosong, bukan error", () => {
    const ledger = normalizeLedger({ budget: [], transactions: [], stockItems: [], stockMoves: [] });
    const p = investorPerformance({ ledger, budget: budgetReport(ledger), profit: profitReport(ledger, null), params: null, commodity: null, investorCapital: 0 });
    expect(p.roiProjectedYear).toBeNull();
    expect(p.roiRealized).toBeNull();
    expect(p.sr.target).toBeNull();
    expect(p.sr.average).toBeNull();
  });
});
