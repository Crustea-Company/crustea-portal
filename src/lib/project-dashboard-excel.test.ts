import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildDashboardFileName, buildDashboardWorkbook, type DashboardExportInput } from "./project-dashboard-excel";
import type { LedgerData } from "./project-ledger";

function sampleLedger(withStock: boolean): LedgerData {
  return {
    budget: [
      { id: "b1", kind: "capex", grp: "Capex", item: "Kolam Terpal", note: null, qty: 2, uom: "unit", price: 5_000_000, amount: 10_000_000, sort: 10 },
      { id: "b2", kind: "expense", grp: "Opex", item: "Pakan Nila", note: null, qty: 10, uom: "sak", price: 400_000, amount: 4_000_000, sort: 20 },
      { id: "b3", kind: "income", grp: "Pendapatan", item: "Panen Nila", note: null, qty: 500, uom: "kg", price: 30_000, amount: 15_000_000, sort: 30 },
    ],
    transactions: [
      {
        id: "t1",
        tx_date: "2026-10-01",
        kind: "capital_in",
        category: "Modal investor",
        budget_line_id: null,
        description: "Setoran modal awal",
        qty: null,
        uom: null,
        unit_price: null,
        amount: 20_000_000,
        cycle: null,
        pond: null,
        kg_per_sack: null,
        fish_per_kg: null,
        status: "paid",
        proof: "https://drive.google.com/internal-proof-secret",
        note: "CATATAN_RAHASIA_INTERNAL",
        creator: { full_name: "Athar Internal" },
      },
      {
        id: "t2",
        tx_date: "2026-10-05",
        kind: "capex",
        category: "Kolam & konstruksi",
        budget_line_id: "b1",
        description: "Beli 2 unit kolam",
        qty: 2,
        uom: "unit",
        unit_price: 4_800_000,
        amount: 9_600_000,
        cycle: null,
        pond: "K1",
        kg_per_sack: null,
        fish_per_kg: null,
        status: "paid",
        proof: null,
        note: null,
        creator: { full_name: "Athar Internal" },
      },
      {
        id: "t3",
        tx_date: "2026-10-12",
        kind: "expense",
        category: "Pakan",
        budget_line_id: "b2",
        description: "Pakan tahap 1",
        qty: 6,
        uom: "sak",
        unit_price: 400_000,
        amount: 2_400_000,
        cycle: 1,
        pond: "K1",
        kg_per_sack: 30,
        fish_per_kg: null,
        status: "paid",
      },
      {
        id: "t4",
        tx_date: "2026-11-01",
        kind: "expense",
        category: "Lain-lain",
        budget_line_id: null,
        description: "Biaya tak terduga",
        qty: 1,
        uom: "paket",
        unit_price: 500_000,
        amount: 500_000,
        cycle: 1,
        pond: null,
        kg_per_sack: null,
        fish_per_kg: null,
        status: "unpaid",
      },
      {
        id: "t5",
        tx_date: "2026-11-20",
        kind: "income",
        category: "Penjualan panen",
        budget_line_id: "b3",
        description: "Panen parsial 1",
        qty: 400,
        uom: "kg",
        unit_price: 30_000,
        amount: 12_000_000,
        cycle: 1,
        pond: "K1",
        kg_per_sack: null,
        fish_per_kg: 4,
        status: "paid",
      },
    ],
    stockItems: withStock
      ? [
          { id: "s1", kind: "material", name: "Pakan Apung", size: null, unit: "kg", plan_qty: 200, sale_price: 0, sort: 10 },
          { id: "s2", kind: "product", name: "Nila Fillet", size: "500g", unit: "pack", plan_qty: 100, sale_price: 45_000, sort: 20, product_code: "NF-500" },
        ]
      : [],
    stockMoves: withStock
      ? [
          {
            id: 1,
            item_id: "s1",
            move_date: "2026-10-12",
            kind: "in",
            qty: 180,
            material_item_id: null,
            material_qty: null,
            channel: "Supplier A",
            reference: "INV-INTERNAL-001",
            note: "MUTASI_RAHASIA",
            creator: { full_name: "Athar Internal" },
          },
          {
            id: 2,
            item_id: "s2",
            move_date: "2026-11-21",
            kind: "pack",
            qty: 20,
            material_item_id: "s1",
            material_qty: 30,
          },
        ]
      : [],
  };
}

function makeInput(mode: "internal" | "investor", withStock: boolean): DashboardExportInput {
  return {
    mode,
    exportedAt: "2026-12-29",
    recipientLabel: mode === "investor" ? "Pak Alek" : null,
    project: {
      number: "PRJ-2026-001",
      name: "Aquagrowth Serang",
      type: "aquagrowth",
      category: "Aquagrowth",
      stage: "execution",
      location: "Serang, Banten",
      contractSignedOn: "2026-09-15",
      investorCapital: 87_000_000,
      investorCount: 1,
    },
    ledger: sampleLedger(withStock),
    params: { bonus_pct: 5, zakat_pct: 2.5, investor_pct: 70 },
    commodity: { survival_pct: 85, fcr: 1.3, cycles_per_year: 2 },
    attachmentsByTx: mode === "internal" ? { t1: ["https://internal.crustea.id/api/lampiran/1"] } : undefined,
  };
}

describe("buildDashboardFileName", () => {
  it("membentuk nama file rapi untuk versi internal dan investor", () => {
    expect(buildDashboardFileName({ number: "PRJ-01", name: "Aquagrowth Serang!" }, "internal", "2026-12-29")).toBe(
      "Dashboard-Realisasi-PRJ-01-Aquagrowth-Serang-2026-12-29.xlsx",
    );
    expect(buildDashboardFileName({ number: "PRJ-01", name: "Aquagrowth Serang!" }, "investor", "2026-12-29")).toBe(
      "Dashboard-Realisasi-PRJ-01-Aquagrowth-Serang-2026-12-29-Investor.xlsx",
    );
  });
});

describe("buildDashboardWorkbook", () => {
  it("membuat 5 sheet saat proyek punya stok dan 4 sheet saat tidak punya stok", async () => {
    const bufWithStock = await buildDashboardWorkbook(makeInput("internal", true));
    const wb1 = new ExcelJS.Workbook();
    await wb1.xlsx.load(bufWithStock);
    expect(wb1.worksheets.map((w) => w.name)).toEqual([
      "Dashboard",
      "Anggaran vs Realisasi",
      "Laba Rugi & Arus Kas",
      "Jurnal Transaksi",
      "Stok",
    ]);

    const bufNoStock = await buildDashboardWorkbook(makeInput("internal", false));
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(bufNoStock);
    expect(wb2.worksheets.map((w) => w.name)).toEqual([
      "Dashboard",
      "Anggaran vs Realisasi",
      "Laba Rugi & Arus Kas",
      "Jurnal Transaksi",
    ]);
  });

  it("menyertakan kolom internal pada mode internal dan membersihkannya total pada mode investor", async () => {
    const bufInternal = await buildDashboardWorkbook(makeInput("internal", true));
    const wbInt = new ExcelJS.Workbook();
    await wbInt.xlsx.load(bufInternal);
    const jInt = wbInt.getWorksheet("Jurnal Transaksi")!;
    const headersInt = (jInt.getRow(5).values as unknown[]).slice(1);
    expect(headersInt).toContain("Bukti");
    expect(headersInt).toContain("Catatan");
    expect(headersInt).toContain("Dicatat Oleh");
    expect(String(jInt.getRow(6).getCell(17).value)).toContain("CATATAN_RAHASIA_INTERNAL");

    const bufInvestor = await buildDashboardWorkbook(makeInput("investor", true));
    const wbInv = new ExcelJS.Workbook();
    await wbInv.xlsx.load(bufInvestor);
    const jInv = wbInv.getWorksheet("Jurnal Transaksi")!;
    const headersInv = (jInv.getRow(5).values as unknown[]).slice(1);
    expect(headersInv).not.toContain("Bukti");
    expect(headersInv).not.toContain("Catatan");
    expect(headersInv).not.toContain("Dicatat Oleh");

    // Pastikan tidak ada satu pun sel di seluruh workbook investor yang membocorkan teks rahasia internal.
    let leaked = false;
    wbInv.worksheets.forEach((ws) => {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          const v = String(cell.value ?? "");
          if (v.includes("CATATAN_RAHASIA_INTERNAL") || v.includes("MUTASI_RAHASIA") || v.includes("INV-INTERNAL-001") || v.includes("Athar Internal")) {
            leaked = true;
          }
        });
      });
    });
    expect(leaked).toBe(false);
  });

  it("menuliskan rumus Excel hidup dengan cached result akurat serta pengaturan cetak A4 Landscape", async () => {
    const buf = await buildDashboardWorkbook(makeInput("internal", true));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);

    const dash = wb.getWorksheet("Dashboard")!;
    expect(dash.pageSetup.orientation).toBe("landscape");
    expect(dash.pageSetup.paperSize).toBe(9);
    expect(dash.views[0]?.showGridLines).toBe(false);

    // KPI Card 1 (Anggaran Biaya) di A8 menautkan ke Anggaran vs Realisasi
    const kpiBudget = dash.getCell("A8").value as { formula?: string; result?: number };
    expect(kpiBudget.formula).toContain("'Anggaran vs Realisasi'!");
    expect(kpiBudget.result).toBe(14_000_000);

    // KPI Card 2 (Realisasi Biaya = 9.6jt + 2.4jt + 0.5jt = 12.5jt) di E8
    const kpiActual = dash.getCell("E8").value as { formula?: string; result?: number };
    expect(kpiActual.formula).toContain("'Anggaran vs Realisasi'!");
    expect(kpiActual.result).toBe(12_500_000);

    // KPI Card 3 (Total Pemasukan = 12jt) di I8
    const kpiIncome = dash.getCell("I8").value as { formula?: string; result?: number };
    expect(kpiIncome.formula).toContain("'Laba Rugi & Arus Kas'!");
    expect(kpiIncome.result).toBe(12_000_000);

    // KPI Card 4 (Laba Bersih: gross = 12jt - 2.9jt = 9.1jt; bonus 5% = 455rb; zakat 2.5% = 227.5rb; net = 8.417.500)
    const kpiNet = dash.getCell("A12").value as { formula?: string; result?: number };
    expect(kpiNet.formula).toContain("'Laba Rugi & Arus Kas'!");
    expect(kpiNet.result).toBe(8_417_500);

    // KPI Card 5 (Saldo Kas Lunas = 20jt + 12jt - 9.6jt - 2.4jt = 20jt; 500rb masih unpaid)
    const kpiCash = dash.getCell("E12").value as { formula?: string; result?: number };
    expect(kpiCash.formula).toContain("'Laba Rugi & Arus Kas'!");
    expect(kpiCash.result).toBe(20_000_000);

    // KPI Card 6 (Utang Biaya Belum Lunas = 500rb)
    const kpiPayable = dash.getCell("I12").value as { formula?: string; result?: number };
    expect(kpiPayable.formula).toContain("'Laba Rugi & Arus Kas'!");
    expect(kpiPayable.result).toBe(500_000);
  });
});
