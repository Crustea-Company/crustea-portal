import { describe, expect, it } from "vitest";
import { budgetFromRab, normalizeLedger, projectStockByProduct, profitReport, rabBudgetDiff, unitPriceOf, type BudgetLine } from "./project-ledger";
import type { RabData } from "./aquaculture";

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

// Audit D-7: anggaran = salinan sekali dari RAB; selisih dengan RAB yang direvisi ditampilkan + "Perbarui dari RAB".
describe("rabBudgetDiff", () => {
  const rab = {
    capex: [{ desc: "Kolam terpal", qty: 2, volume: 1, uom: "unit", price: 1_500_000 }],
    workcap: [{ desc: "Pakan", qty: 100, uom: "kg", price: 12_000 }],
    opex: [{ desc: "Listrik", qty: 6, uom: "bulan", price: 200_000 }],
    revenue: [{ commodity: "Lele", desc: "Panen 1", qty: 500, uom: "kg", price: 20_000 }],
  } as unknown as RabData;
  const fromRab = budgetFromRab(rab);
  const asBudget = (rows: typeof fromRab): BudgetLine[] =>
    rows.map((r, i) => ({ ...r, id: `b${i}`, amount: Math.round(r.qty * r.price) }));

  it("anggaran hasil salinan RAB = tanpa selisih (huruf besar/spasi diabaikan, catatan & urutan tidak dibandingkan)", () => {
    const budget = asBudget(fromRab).map((b) => ({ ...b, item: `  ${b.item.toUpperCase()} `, note: "ubah", sort: 999 }));
    const d = rabBudgetDiff(budget, fromRab);
    expect(d).toEqual({ added: [], changed: [], extra: [], key: "" });
  });

  it("RAB direvisi: pos baru, jumlah/harga berubah, pos yang hilang dari RAB hanya dilaporkan", () => {
    const budget = [
      ...asBudget(fromRab),
      { id: "m1", kind: "expense", grp: "Opex", item: "Bensin (manual)", note: null, qty: 1, uom: null, price: 50_000, amount: 50_000, sort: 5 },
    ] as BudgetLine[];
    const revised = budgetFromRab({
      ...rab,
      workcap: [
        { desc: "Pakan", qty: 120, uom: "kg", price: 12_000 },
        { desc: "Vitamin", qty: 3, uom: "botol", price: 45_000 },
      ],
      opex: [],
    } as unknown as RabData);
    const d = rabBudgetDiff(budget, revised);
    expect(d.added.map((r) => r.item)).toEqual(["Vitamin"]);
    expect(d.changed.map((c) => [c.line.item, c.line.qty, c.rab.qty])).toEqual([["Pakan", 100, 120]]);
    expect(d.extra.map((b) => b.item)).toEqual(["Bensin (manual)", "Listrik"]);
    expect(d.key).not.toBe("");
    // Sidik berubah bila selisihnya berubah (tombol ditolak bila halaman sudah basi).
    expect(rabBudgetDiff(budget, budgetFromRab({ ...rab, workcap: [{ desc: "Pakan", qty: 130, uom: "kg", price: 12_000 }] } as unknown as RabData)).key).not.toBe(d.key);
  });

  it("nama pos kembar dicocokkan berurutan; satuan berbeda = berubah", () => {
    const rows = budgetFromRab({ capex: [], workcap: [], opex: [{ desc: "Gaji", qty: 1, uom: "bulan", price: 1_000 }, { desc: "Gaji", qty: 1, uom: "bulan", price: 2_000 }], revenue: [] } as unknown as RabData);
    const budget = asBudget(rows);
    expect(rabBudgetDiff(budget, rows).key).toBe("");
    const d = rabBudgetDiff(budget, rows.map((r, i) => (i === 1 ? { ...r, uom: "bln" } : r)));
    expect(d.changed.map((c) => c.line.id)).toEqual(["b1"]);
  });
});

describe("projectStockByProduct (audit D-2)", () => {
  const base = { size: "50g", unit: "toples", plan_qty: 0, sale_price: 25000, sort: 0, project_id: "p1", project: "PL-001 Krasty Food" };
  const items = [
    { ...base, id: "a", kind: "product" as const, name: "Original", product_code: "krasty-ori" },
    { ...base, id: "b", kind: "product" as const, name: "Pedas", product_code: null },
    { ...base, id: "c", kind: "material" as const, name: "Udang", size: null, unit: "kg", product_code: null },
  ];
  const mv = (id: number, item_id: string, kind: "pack" | "sold", qty: number) =>
    ({ id, item_id, move_date: "2026-12-01", kind, qty, material_item_id: null, material_qty: null }) as never;

  it("hanya produk jadi yang punya kode; saldo = packing - terjual", () => {
    const map = projectStockByProduct(items, [mv(1, "a", "pack", 10), mv(2, "a", "sold", 3), mv(3, "b", "pack", 5)]);
    expect([...map.keys()]).toEqual(["krasty-ori"]);
    expect(map.get("krasty-ori")).toEqual([{ project: "PL-001 Krasty Food", projectId: "p1", label: "Original 50g", unit: "toples", balance: 7 }]);
  });
});
