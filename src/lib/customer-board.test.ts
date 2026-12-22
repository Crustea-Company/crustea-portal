import { describe, expect, it } from "vitest";
import {
  buildCustomerRows,
  filterCustomerRows,
  isDeal,
  matchesCustomerTab,
  sortCustomers,
  type CustLead,
  type CustomerFilter,
} from "./customer-board";

const lead = (p: Partial<CustLead>): CustLead => ({
  id: "l",
  number: "LD-1",
  customer: "PT Mina Jaya",
  customer_id: "1",
  stage: "lead",
  lead_date: "2026-01-01",
  contact: null,
  location: null,
  value: 0,
  closed_on: null,
  paid_on: null,
  lost_reason: null,
  sales_id: "s1",
  sales_name: "Dian",
  ...p,
});

const customers = [
  { id: "1", name: "PT Royal Korindah", note: "PLTS Atap", created_at: "2026-01-01T00:00:00Z" },
  { id: "2", name: "Koperasi Udang", note: null, created_at: "2026-02-01T00:00:00Z" },
  { id: "3", name: "Bapak Andi", note: null, created_at: "2026-03-01T00:00:00Z" },
  { id: "4", name: "CV Batal", note: null, created_at: "2026-04-01T00:00:00Z" },
];

const rows = buildCustomerRows(
  customers,
  [
    lead({ id: "a", customer: "PT Royal Korindah", stage: "paid", value: 187_000_000, lead_date: "2026-07-01", closed_on: "2026-11-01", paid_on: "2026-11-05", contact: "0812", location: "Purbalingga" }),
    // Lead salah input yang sempat closing (closed_on terisi) lalu ditandai Gagal — TIDAK boleh masuk total pembelian.
    lead({ id: "a-lost", customer: "PT Royal Korindah", stage: "lost", value: 62_000_000, lead_date: "2026-11-20", closed_on: "2026-11-20", lost_reason: "Salah input" }),
    lead({ id: "b", customer: "PT. Royal Korindah", stage: "negotiation", value: 2_000_000, lead_date: "2026-10-01" }),
    lead({ id: "c", customer_id: "2", customer: "Koperasi Udang", stage: "quotation", value: 7_000_000, sales_id: "s2", sales_name: "Reza" }),
    lead({ id: "d", customer_id: "2", customer: "Koperasi Udang", stage: "lost", value: 9_000_000 }),
    lead({ id: "e", customer_id: "4", customer: "CV Batal", stage: "lost", value: 50_000_000, lead_date: "2026-04-01", closed_on: "2026-05-01", lost_reason: "Batal sepihak" }),
  ],
  [],
  [
    {
      id: "s",
      number: "KR-1",
      purpose: "Kirim aerator",
      stage: "done",
      ship_date: "2026-12-01",
      receiver_name: "Royal Korindah",
      receiver_location: "Purbalingga",
      customer_id: "1",
      created_at: "2026-11-20T00:00:00Z",
    },
  ],
  [],
  new Set(["1"]),
);

const noFilter: CustomerFilter = { q: "", sales: "", leadStage: "", activity: "", duplicateOnly: false };

describe("buildCustomerRows", () => {
  it("menghitung hanya pembelian sah dan mengabaikan lead gagal (meski pernah closing)", () => {
    const [royal, kop, andi, batal] = rows;
    expect(royal).toMatchObject({
      dealCount: 1,
      dealValue: 187_000_000,
      openCount: 1,
      openValue: 2_000_000,
      lostCount: 1,
      activeTotal: 3, // 2 lead aktif + 1 kiriman
      total: 4,
      lastActivity: "2026-12-01",
    });
    expect(royal.latestDeal?.id).toBe("a");
    expect(royal.latestOpen?.id).toBe("b");
    expect(royal.activeLeads.map((l) => l.id)).toEqual(["b", "a"]);
    expect(royal.lostLeads.map((l) => l.id)).toEqual(["a-lost"]);
    expect(royal.aliases).toEqual(["PT. Royal Korindah", "Royal Korindah"]);
    expect(royal.locations).toEqual(["Purbalingga"]);

    expect(kop).toMatchObject({ dealCount: 0, openValue: 7_000_000, lostCount: 1, salesNames: ["Reza"] });
    expect(andi).toMatchObject({ total: 0, activeTotal: 0, lastActivity: "2026-03-01" });
    expect(batal).toMatchObject({ dealCount: 0, dealValue: 0, openCount: 0, lostCount: 1, activeTotal: 0 });
  });

  it("lead gagal tidak pernah dihitung sebagai pembelian", () => {
    expect(isDeal({ stage: "lost" })).toBe(false);
    expect(isDeal({ stage: "won" })).toBe(true);
    expect(isDeal({ stage: "paid" })).toBe(true);
    expect(isDeal({ stage: "negotiation" })).toBe(false);
  });
});

describe("tab, filter, urutan", () => {
  it("mengelompokkan per tab secara bersih (pelanggan gagal tidak masuk Sudah beli)", () => {
    const ids = (t: Parameters<typeof matchesCustomerTab>[1]) => rows.filter((c) => matchesCustomerTab(c, t)).map((c) => c.id);
    expect(ids("beli")).toEqual(["1"]);
    expect(ids("prospek")).toEqual(["2"]);
    expect(ids("kiriman")).toEqual(["1"]);
    expect(ids("arsip")).toEqual(["3", "4"]);
  });

  it("menyaring kata kunci (termasuk alasan gagal), PIC, tahap, aktivitas, dan nama mirip", () => {
    const f = (p: Partial<CustomerFilter>) => filterCustomerRows(rows, { ...noFilter, ...p }, "2026-12-14").map((c) => c.id);
    expect(f({ q: "purbalingga" })).toEqual(["1"]);
    expect(f({ q: "salah input" })).toEqual(["1"]);
    expect(f({ q: "KR-1" })).toEqual(["1"]);
    expect(f({ sales: "s2" })).toEqual(["2"]);
    expect(f({ leadStage: "lost" })).toEqual(["1", "2", "4"]);
    expect(f({ activity: "30" })).toEqual(["1"]);
    expect(f({ duplicateOnly: true })).toEqual(["1"]);
  });

  it("mengurutkan", () => {
    expect(sortCustomers(rows, "az").map((c) => c.id)).toEqual(["3", "4", "2", "1"]);
    expect(sortCustomers(rows, "nilai")[0].id).toBe("1");
    expect(sortCustomers(rows, "pipeline")[0].id).toBe("2");
    expect(sortCustomers(rows, "lama")[0].id).toBe("2");
    const withUpdated = rows.map((r) => ({
      ...r,
      lastUpdated: r.id === "3" ? "2026-12-22T11:00:00Z" : r.id === "1" ? "2026-12-21T09:00:00Z" : "2026-12-01T00:00:00Z",
    }));
    expect(sortCustomers(withUpdated, "diperbarui").slice(0, 2).map((c) => c.id)).toEqual(["3", "1"]);
  });
});
