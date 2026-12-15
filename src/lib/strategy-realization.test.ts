import { describe, expect, it } from "vitest";
import {
  composeStrategyNote,
  computeStrategyRealization,
  parseStrategyNote,
  type StrategyPaidLeadRow,
  type StrategyRevenueRow,
} from "./strategy-realization";

const products = [
  { code: "panel-surya-off-grid", name: "Panel Surya Off-grid (belum jasa)" },
  { code: "aerator-brush-1f", name: "Brush Aerator 1 Fasa" },
  { code: "aerator-mini", name: "Mini Aerator" },
];

const projects = [
  { id: "p-1", number: "PRJ-2026-001", name: "PLTS Cilamaya", type: "csr" as const, stage: "execution" },
  { id: "p-2", number: "PRJ-2026-002", name: "Aquagrowth Serang", type: "aquagrowth" as const, stage: "execution" },
];

describe("parseStrategyNote & composeStrategyNote", () => {
  it("menyimpan dan membaca tautan produk/proyek secara bersih dari kolom note", () => {
    const raw = composeStrategyNote("Fokus tambak Pantura", { kind: "product", code: "panel-surya-off-grid" });
    expect(raw).toContain("[auto:product:panel-surya-off-grid]");
    expect(parseStrategyNote(raw)).toEqual({
      link: { kind: "product", code: "panel-surya-off-grid" },
      cleanNote: "Fokus tambak Pantura",
    });
    expect(parseStrategyNote(composeStrategyNote("", { kind: "project", id: "p-1" }))).toEqual({
      link: { kind: "project", id: "p-1" },
      cleanNote: "",
    });
  });
});

describe("computeStrategyRealization", () => {
  const salesSource = { from_sales: true, division: "Bisdev", alloc_label: "Penjualan Teknologi" };

  it("otomatis menghitung DP Solar Panel dari penjualan tanpa perlu input manual", () => {
    const revenues: StrategyRevenueRow[] = [
      {
        id: "rev-1",
        revenue_date: "2026-12-14",
        amount: 62_271_000,
        allocation: "Penjualan Teknologi",
        status: "paid",
        description: "PT. Royal Korindah (LD-2026-063) · DP",
        lead_links: [
          {
            lead: {
              id: "lead-1",
              number: "LD-2026-063",
              customer: "PT. Royal Korindah",
              value: 187_000_000,
              units: 1,
              product_code: "panel-surya-off-grid",
              items: [{ product_code: "panel-surya-off-grid", units: 1, value: 187_000_000 }],
              notes: null,
              stage: "lead",
              paid_on: null,
            },
          },
        ],
      },
    ];

    const res = computeStrategyRealization(
      salesSource,
      { strategy: "10 unit Solar panel", note: null, realization: null, realization_note: null },
      revenues,
      [],
      products,
      projects,
    );

    expect(res.mode).toBe("auto");
    expect(res.inferred).toBe(true);
    expect(res.value).toBe(62_271_000);
    expect(res.autoSummary).toContain("1 unit (DP)");
    expect(res.autoSummary).toContain("PT. Royal Korindah");
  });

  it("membagi proporsional lead multi-produk ke strategi masing-masing tanpa dobel", () => {
    const leads: StrategyPaidLeadRow[] = [
      {
        id: "lead-2",
        number: "LD-2026-070",
        customer: "Pak Budi",
        value: 50_000_000,
        units: 6,
        product_code: "aerator-brush-1f",
        items: [
          { product_code: "aerator-brush-1f", units: 4, value: 40_000_000 },
          { product_code: "aerator-mini", units: 2, value: 10_000_000 },
        ],
        notes: null,
        stage: "paid",
        paid_on: "2026-11-15",
        linked: false,
      },
    ];

    const brush = computeStrategyRealization(
      salesSource,
      { strategy: "110 unit Brush aerator", note: null, realization: null, realization_note: null },
      [],
      leads,
      products,
      projects,
    );
    const mini = computeStrategyRealization(
      salesSource,
      { strategy: "100 unit Mini aerator", note: null, realization: null, realization_note: null },
      [],
      leads,
      products,
      projects,
    );

    expect(brush.value).toBe(40_000_000);
    expect(mini.value).toBe(10_000_000);
  });

  it("menghitung realisasi strategi proyek TechOps (CSR) dan melewati modal investor Aquagrowth", () => {
    const techSource = { from_sales: false, division: "TechOps", alloc_label: "Open Project/CSR" };
    const revenues: StrategyRevenueRow[] = [
      {
        id: "rev-csr",
        revenue_date: "2026-11-10",
        amount: 120_000_000,
        allocation: "Open Project/CSR",
        status: "paid",
        description: "PRJ-2026-001 · Termin 1",
        aqua_project_id: "p-1",
        project: { id: "p-1", number: "PRJ-2026-001", name: "PLTS Cilamaya", type: "csr" },
      },
      {
        id: "rev-aqua",
        revenue_date: "2026-11-12",
        amount: 87_000_000,
        allocation: "Aquagrowth",
        status: "paid",
        description: "Modal investor",
        aqua_project_id: "p-2",
        project: { id: "p-2", number: "PRJ-2026-002", name: "Aquagrowth Serang", type: "aquagrowth" },
      },
    ];

    const csrRes = computeStrategyRealization(
      techSource,
      { strategy: "CSR", note: "[auto:project:p-1]", realization: null, realization_note: null },
      revenues,
      [],
      products,
      projects,
    );
    expect(csrRes.mode).toBe("auto");
    expect(csrRes.inferred).toBe(false);
    expect(csrRes.value).toBe(120_000_000);

    const aquaRes = computeStrategyRealization(
      { from_sales: false, division: "Aquaculture", alloc_label: "Aquagrowth" },
      { strategy: "Aquagrowth Serang", note: "[auto:project:p-2]", realization: null, realization_note: null },
      revenues,
      [],
      products,
      projects,
    );
    expect(aquaRes.value).toBe(0);
  });

  it("nilai manual tetap dipakai jika admin mengisinya secara sadar", () => {
    const res = computeStrategyRealization(
      salesSource,
      { strategy: "10 unit Solar panel", note: null, realization: 99_000_000, realization_note: "Koreksi manual" },
      [],
      [],
      products,
      projects,
    );
    expect(res.mode).toBe("manual");
    expect(res.value).toBe(99_000_000);
  });
});
