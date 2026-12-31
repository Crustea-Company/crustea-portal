import { describe, expect, it } from "vitest";
import {
  allocationIssues,
  autoRealization,
  autoSalesUnitRealization,
  countedFromRevenue,
  inferSalesUnitFamily,
  isInvestorCapital,
  realization,
  type TargetSource,
} from "./kpi";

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

describe("autoSalesUnitRealization (unit otomatis dari Pipeline Penjualan)", () => {
  const q = { year: 2026, quarter: 4 };

  it("mendeteksi 5 kelompok produk teknologi untuk KPI satuan unit BDS", () => {
    expect(inferSalesUnitFamily({ dept_code: "BDS", item: "Penjualan Panel Surya (PLTS)", target_unit: "unit" })).toBe("solar");
    expect(inferSalesUnitFamily({ dept_code: "BDS", item: "Penjualan Brush Aerator", target_unit: "unit" })).toBe("brush");
    expect(inferSalesUnitFamily({ dept_code: "BDS", item: "Penjualan Mini Aerator", target_unit: "unit" })).toBe("mini");
    expect(inferSalesUnitFamily({ dept_code: "BDS", item: "Penjualan EBII System", target_unit: "unit" })).toBe("ebii");
    expect(inferSalesUnitFamily({ dept_code: "BDS", item: "Penjualan Smart Energy", target_unit: "unit" })).toBe("smart_energy");
    expect(inferSalesUnitFamily({ dept_code: "BDS", item: "Penjualan Krasty Food", target_unit: "toples" })).toBeNull();
    expect(inferSalesUnitFamily({ dept_code: "TO", item: "Produksi Brush Aerator", target_unit: "unit" })).toBeNull();
  });

  it("menghitung unit lunas & DP tanpa hitung ganda dan mengecualikan lead Gagal", () => {
    const kpiBrush = { id: 10, dept_code: "BDS", item: "Penjualan Brush Aerator", target_unit: "unit" };
    const kpiSmart = { id: 11, dept_code: "BDS", item: "Penjualan Smart Energy", target_unit: "unit" };
    const kpiSolar = { id: 12, dept_code: "BDS", item: "Penjualan Panel Surya (PLTS)", target_unit: "unit" };

    const leadAzril = {
      id: "l-1",
      customer: "Mas Azril",
      value: 16000000,
      units: 4,
      product_code: "aerator-brush-3f",
      items: [
        { product_code: "aerator-brush-3f", units: 2, value: 8000000 },
        { product_code: "smart-energy", units: 2, value: 8000000 },
      ],
      notes: null,
      stage: "feedback",
      paid_on: "2026-12-14",
    };
    const leadDp = {
      id: "l-2",
      customer: "PT Tambak Jaya",
      value: 20000000,
      units: 3,
      product_code: "aerator-brush-1f",
      items: [{ product_code: "aerator-brush-1f", units: 3, value: 20000000 }],
      notes: null,
      stage: "won",
      paid_on: null,
    };
    const leadLost = {
      id: "l-3",
      customer: "Batal",
      value: 10000000,
      units: 5,
      product_code: "aerator-brush-1f",
      items: [{ product_code: "aerator-brush-1f", units: 5, value: 10000000 }],
      notes: null,
      stage: "lost",
      paid_on: "2026-11-10",
    };

    const revenues = [
      { status: "paid" as const, lead_links: [{ lead: leadAzril }] },
      { status: "paid" as const, lead_links: [{ lead: leadDp }] },
      { status: "unpaid" as const, lead_links: [{ lead: { ...leadDp, id: "l-4", customer: "Belum Bayar" } }] },
    ];

    // leadAzril muncul di revenues DAN di leads -> harus dihitung sekali saja (2 lunas + 3 DP = 5).
    expect(autoSalesUnitRealization(kpiBrush, q, revenues, [leadAzril, leadLost])).toMatchObject({
      value: 5,
      auto: true,
      auto_source: "sales",
      note: "2 unit lunas · 3 unit (DP) · Mas Azril, PT Tambak Jaya",
    });
    expect(autoSalesUnitRealization(kpiSmart, q, revenues, [leadAzril])).toMatchObject({
      value: 2,
      auto: true,
      auto_source: "sales",
      note: "2 unit lunas · Mas Azril",
    });
    expect(autoSalesUnitRealization(kpiSolar, q, revenues, [leadAzril])).toMatchObject({
      value: 0,
      auto: true,
      auto_source: "sales",
      note: "Belum ada penjualan lunas/DP di kuartal ini",
    });
  });

  it("otomatis mengenali varian produk baru & sewa lanjutan Komdigi serta mendukung scope tahunan", () => {
    const kpiEbii = { id: 20, dept_code: "BDS", item: "Penjualan EBII System", target_unit: "unit" };
    const kpiBrush = { id: 21, dept_code: "BDS", item: "Penjualan Brush Aerator", target_unit: "unit" };
    const kpiMini = { id: 22, dept_code: "BDS", item: "Penjualan Mini Aerator", target_unit: "unit" };
    const kpiSolar = { id: 23, dept_code: "BDS", item: "Penjualan Panel Surya (PLTS)", target_unit: "unit" };

    const leadEbiiHighEnd = {
      id: "l-ebii",
      customer: "Arief (PT. Nusa Vannamei Shrimp)",
      value: 32200000,
      units: 1,
      product_code: "ebii-system-high-end-permanen-mw24f30v",
      items: [{ product_code: "ebii-system-high-end-permanen-mw24f30v", units: 1, value: 32200000 }],
      notes: null,
      stage: "won",
      paid_on: null,
    };
    const leadSewaBrush = {
      id: "l-sewa-b",
      customer: "Wahyuni",
      value: 1800000,
      units: 1,
      product_code: "sewa-lanjutan-brush-aerator-komdigi-my7bqw4u",
      items: [{ product_code: "sewa-lanjutan-brush-aerator-komdigi-my7bqw4u", units: 1, value: 1800000 }],
      notes: null,
      stage: "installed",
      paid_on: "2026-12-20",
    };
    const leadSewaMini = {
      id: "l-sewa-m",
      customer: "Pak Parman",
      value: 800000,
      units: 2,
      product_code: "sewa-lanjutan-mini-aerator-komdigi-my7brui1",
      items: [{ product_code: "sewa-lanjutan-mini-aerator-komdigi-my7brui1", units: 2, value: 800000 }],
      notes: null,
      stage: "installed",
      paid_on: "2026-12-22",
    };

    const revenues = [{ status: "paid" as const, lead_links: [{ lead: leadEbiiHighEnd }] }];

    expect(autoSalesUnitRealization(kpiEbii, q, revenues, [], "year")).toMatchObject({
      value: 1,
      auto: true,
      auto_source: "sales",
      note: "Akumulasi 2026 · 1 unit (DP) · Arief (PT. Nusa Vannamei Shrimp)",
    });
    expect(autoSalesUnitRealization(kpiBrush, q, [], [leadSewaBrush], "year")).toMatchObject({
      value: 1,
      auto: true,
      auto_source: "sales",
      note: "Akumulasi 2026 · 1 unit lunas · Wahyuni",
    });
    expect(autoSalesUnitRealization(kpiMini, q, [], [leadSewaMini], "year")).toMatchObject({
      value: 2,
      auto: true,
      auto_source: "sales",
      note: "Akumulasi 2026 · 2 unit lunas · Pak Parman",
    });
    expect(autoSalesUnitRealization(kpiSolar, q, [], [], "year")).toMatchObject({
      value: 0,
      auto: true,
      auto_source: "sales",
      note: "Belum ada penjualan lunas/DP di tahun 2026",
    });
  });
});
