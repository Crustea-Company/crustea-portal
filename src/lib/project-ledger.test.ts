import { describe, expect, it } from "vitest";
import { normalizeLedger, profitReport, unitPriceOf } from "./project-ledger";

const tx = (o: Record<string, unknown>) => ({ id: Math.random().toString(), status: "paid", description: "x", category: "Lain", budget_line_id: null, ...o });
const ledger = (transactions: unknown[]) => normalizeLedger({ budget: [], transactions, stockItems: [], stockMoves: [] });

describe("profitReport: saldo kas (audit P-17)", () => {
  const data = ledger([
    tx({ tx_date: "2026-01-01", kind: "capital_in", amount: 100 }),
    tx({ tx_date: "2026-01-02", kind: "capital_in", amount: 50, status: "unpaid" }),
    tx({ tx_date: "2026-01-03", kind: "expense", amount: 30 }),
    tx({ tx_date: "2026-01-04", kind: "expense", amount: 20, status: "unpaid" }),
    tx({ tx_date: "2026-01-05", kind: "capex", amount: 10, status: "unpaid" }),
    tx({ tx_date: "2026-01-06", kind: "income", amount: 40 }),
    tx({ tx_date: "2026-01-07", kind: "income", amount: 25, status: "unpaid" }),
  ]);
  const r = profitReport(data, null);

  it("saldo kas hanya dari transaksi lunas", () => {
    expect(r.cashFlow).toEqual({ capitalIn: 100, income: 40, expense: 30, capex: 0 });
    expect(r.cash).toBe(110);
    expect(r.receivable).toBe(75);
    expect(r.payable).toBe(30);
    expect(r.cashIfSettled).toBe(155);
  });

  it("grafik saldo kas melewati tanggal yang hanya berisi transaksi belum lunas", () => {
    expect(r.cashByDate).toEqual([
      { date: "2026-01-01", cash: 100 },
      { date: "2026-01-03", cash: 70 },
      { date: "2026-01-06", cash: 110 },
    ]);
  });

  it("laba rugi tetap menghitung semua transaksi", () => {
    expect(r.income).toBe(65);
    expect(r.expense).toBe(50);
    expect(r.gross).toBe(15);
    expect(r.capex).toBe(10);
    expect(r.capitalIn).toBe(150);
  });

  it("semua lunas: saldo kas sama dengan saldo bila semua lunas", () => {
    const all = profitReport(ledger([tx({ tx_date: "2026-01-01", kind: "capital_in", amount: 100 }), tx({ tx_date: "2026-01-02", kind: "expense", amount: 40 })]), null);
    expect(all.cash).toBe(60);
    expect(all.cashIfSettled).toBe(60);
    expect(all.receivable + all.payable).toBe(0);
  });
});

describe("unitPriceOf (audit S-20)", () => {
  // Database: total dipertahankan bila harga satuan = round(total / jumlah, 2); jumlah x harga satuan dibulatkan = total.
  it("7 toples Rp250.000: harga satuan 35.714,29 dan totalnya kembali 250.000", () => {
    const price = unitPriceOf(250000, 7);
    expect(price).toBe(35714.29);
    expect(Math.round(7 * price)).toBe(250000);
  });

  it("pembagian pas tetap bulat", () => {
    expect(unitPriceOf(300000, 3)).toBe(100000);
  });
});
