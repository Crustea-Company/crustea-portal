import { describe, expect, it } from "vitest";
import type { AfterSalesTicket } from "./after-sales";
import type { AquaProject } from "./aquaculture";
import type { RequestRow } from "./requests";
import { filterAndSortReviewRows } from "./request-review-export";
import type { Asset, StockRow } from "./sales";
import { compareTasks, type Task } from "./tasks";
import { sortShipments } from "./shipments";
import { sortAssets, sortProjects, sortRequests, sortStockRows, sortTickets } from "./list-sort";

function makeAsset(overrides: Partial<Asset> & { id: string; name: string }): Asset {
  return {
    code: null,
    category: "ebii",
    status: "placed",
    status_since: "2026-01-01T00:00:00Z",
    received_on: "2026-01-01",
    location: "Bandung",
    holder: null,
    holder_id: null,
    value: null,
    useful_life_months: null,
    reference: null,
    lead_id: null,
    notes: null,
    registered_on: null,
    disposal_ceo_at: null,
    disposal_fa_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    data_plan_expires_on: null,
    ...overrides,
  };
}

function makeProject(overrides: Partial<AquaProject> & { id: string; number: string; name: string }): AquaProject {
  return {
    type: "aquagrowth",
    location: null,
    partner: null,
    contact: null,
    source: null,
    description: null,
    estimated_value: 0,
    estimated_start: null,
    pic_id: "u1",
    stage: "opportunity",
    stage_since: "2026-01-01T00:00:00Z",
    plan_id: null,
    investors: [],
    contract_number: null,
    contract_signed_on: null,
    contract_value: null,
    cancel_reason: null,
    category: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    pic: { full_name: "Budi" },
    ...overrides,
  };
}

function makeStock(overrides: {
  id: string;
  code: string;
  name: string;
  onHand: number;
  demand?: number;
  min_qty?: number;
  updated_at?: string;
}): StockRow {
  return {
    item: {
      id: overrides.id,
      code: overrides.code,
      name: overrides.name,
      product_code: "ebii",
      unit: "unit",
      min_qty: overrides.min_qty ?? 0,
      notes: null,
      is_active: true,
      updated_at: overrides.updated_at ?? "2026-01-01T00:00:00Z",
    },
    onHand: overrides.onHand,
    demand: overrides.demand ?? 0,
  };
}

function makeTicket(overrides: Partial<AfterSalesTicket> & { id: string; number: string }): AfterSalesTicket {
  return {
    lead_id: "lead-1",
    asset_id: null,
    priority: "p2",
    level: "l1",
    status: "in_progress",
    program_label: null,
    title: "Tiket",
    symptoms: "Gejala",
    precheck: {},
    opened_by: "u1",
    assigned_to: null,
    root_cause: null,
    resolution: null,
    survey_score: null,
    survey_benefit: null,
    survey_improve: null,
    survey_at: null,
    opened_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
    closed_at: null,
    sla_category: "non_plts",
    warranty_decision: "pending",
    warranty_reason: null,
    vendor_name: null,
    wo_number: null,
    service_quote_status: "none",
    service_quote_amount: null,
    service_quote_items: [],
    service_paid_at: null,
    sla_due_on: null,
    manufacturer_claim_status: "none",
    ...overrides,
  };
}

describe("sortAssets", () => {
  const today = "2026-12-22";

  it("mengurutkan kuota SIM paling cepat habis dulu, aset tanpa kuota atau dihapus di bawah", () => {
    const assets = [
      makeAsset({ id: "no-sim", name: "Laptop", received_on: "2026-12-20", data_plan_expires_on: null }),
      makeAsset({ id: "aktif-lama", name: "EBII B", data_plan_expires_on: "2027-02-01" }),
      makeAsset({ id: "habis", name: "EBII A", data_plan_expires_on: "2026-12-19" }),
      makeAsset({ id: "h2", name: "EBII C", data_plan_expires_on: "2026-12-24" }),
      makeAsset({ id: "disposed", name: "EBII Lama", status: "disposed", data_plan_expires_on: "2026-01-01" }),
    ];
    expect(sortAssets(assets, "kuota_asc", today).map((a) => a.id)).toEqual([
      "habis",
      "h2",
      "aktif-lama",
      "no-sim",
      "disposed",
    ]);
  });

  it("mengurutkan nilai buku tertinggi dulu (memperhitungkan penyusutan garis lurus)", () => {
    const assets = [
      makeAsset({ id: "kosong", name: "Kursi", value: null }),
      makeAsset({ id: "murah", name: "Mouse", value: 500_000, useful_life_months: 12, received_on: "2026-12-01" }),
      makeAsset({ id: "susut", name: "Laptop Lama", value: 12_000_000, useful_life_months: 12, received_on: "2026-01-01" }),
      makeAsset({ id: "baru", name: "Sensor Baru", value: 5_000_000, useful_life_months: 24, received_on: "2026-12-01" }),
    ];
    expect(sortAssets(assets, "nilai_desc", today).map((a) => a.id)).toEqual(["baru", "susut", "murah", "kosong"]);
  });

  it("mengurutkan terbaru diterima, terakhir diperbarui, dan nama/kode A–Z", () => {
    const assets = [
      makeAsset({ id: "a", name: "Zebra", code: "AST-02", received_on: "2026-05-01", updated_at: "2026-12-21T10:00:00Z" }),
      makeAsset({ id: "b", name: "Alpha", code: "AST-01", received_on: "2026-11-15", updated_at: "2026-11-15T10:00:00Z" }),
      makeAsset({ id: "c", name: "Alpha", code: "AST-00", received_on: "2026-08-10", updated_at: "2026-12-22T09:00:00Z" }),
    ];
    expect(sortAssets(assets, "terbaru", today).map((a) => a.id)).toEqual(["b", "c", "a"]);
    expect(sortAssets(assets, "diperbarui", today).map((a) => a.id)).toEqual(["c", "a", "b"]);
    expect(sortAssets(assets, "nama_asc", today).map((a) => a.id)).toEqual(["c", "b", "a"]);
  });
});

describe("sortProjects", () => {
  it("mengurutkan proyek berdasarkan terbaru, terakhir diperbarui, tahap, PIC, dan nama A–Z", () => {
    const projects = [
      makeProject({ id: "p1", number: "PRJ-01", name: "Tambak Subang", stage: "execution", pic: { full_name: "Citra" }, created_at: "2026-03-01T00:00:00Z", updated_at: "2026-12-22T12:00:00Z" }),
      makeProject({ id: "p2", number: "PRJ-02", name: "Aquagrowth Cirebon", stage: "opportunity", pic: { full_name: "Andi" }, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-05T00:00:00Z" }),
      makeProject({ id: "p3", number: "PRJ-03", name: "Grant P4G", stage: "cancelled", pic: null, created_at: "2026-07-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" }),
    ];
    expect(sortProjects(projects, "terbaru").map((p) => p.id)).toEqual(["p2", "p3", "p1"]);
    expect(sortProjects(projects, "diperbarui").map((p) => p.id)).toEqual(["p1", "p3", "p2"]);
    expect(sortProjects(projects, "tahap").map((p) => p.id)).toEqual(["p2", "p1", "p3"]);
    expect(sortProjects(projects, "pic").map((p) => p.id)).toEqual(["p2", "p1", "p3"]);
    expect(sortProjects(projects, "nama_asc").map((p) => p.id)).toEqual(["p2", "p3", "p1"]);
  });
});

describe("sortStockRows", () => {
  it("mengurutkan stok paling kritis, kebutuhan pipeline, stok terbanyak, terakhir diperbarui, dan nama A–Z", () => {
    const rows = [
      makeStock({ id: "cukup", code: "S-01", name: "Baterai", onHand: 20, demand: 2, min_qty: 5, updated_at: "2026-12-01T00:00:00Z" }),
      makeStock({ id: "kurang", code: "S-02", name: "EBII Pro", onHand: 3, demand: 10, min_qty: 2, updated_at: "2026-12-10T00:00:00Z" }),
      makeStock({ id: "minus", code: "S-03", name: "Kabel Sensor", onHand: -2, demand: 0, min_qty: 5, updated_at: "2026-12-05T00:00:00Z" }),
      makeStock({ id: "habis", code: "S-04", name: "Aerator Mini", onHand: 0, demand: 0, min_qty: 2, updated_at: "2026-12-20T00:00:00Z" }),
      makeStock({ id: "tipis", code: "S-05", name: "Panel Surya", onHand: 2, demand: 1, min_qty: 3, updated_at: "2026-12-15T00:00:00Z" }),
    ];
    const lastMove = new Map<string, string>([["cukup", "2026-12-22T11:00:00Z"]]);

    expect(sortStockRows(rows, "kritis").map((r) => r.item.id)).toEqual([
      "minus",
      "kurang",
      "habis",
      "tipis",
      "cukup",
    ]);
    expect(sortStockRows(rows, "kebutuhan_desc").map((r) => r.item.id)).toEqual([
      "kurang",
      "cukup",
      "tipis",
      "minus",
      "habis",
    ]);
    expect(sortStockRows(rows, "stok_desc").map((r) => r.item.id)).toEqual([
      "cukup",
      "kurang",
      "tipis",
      "habis",
      "minus",
    ]);
    expect(sortStockRows(rows, "diperbarui", lastMove).map((r) => r.item.id)).toEqual([
      "cukup",
      "habis",
      "tipis",
      "kurang",
      "minus",
    ]);
    expect(sortStockRows(rows, "nama_asc").map((r) => r.item.id)).toEqual([
      "habis",
      "cukup",
      "kurang",
      "minus",
      "tipis",
    ]);
  });
});

describe("sortTickets", () => {
  it("mengurutkan tiket berdasarkan SLA terlama, prioritas P1→P3, terbaru masuk, dan terakhir diperbarui", () => {
    const tickets = [
      makeTicket({ id: "t1", number: "TKT-01", priority: "p3", status: "in_progress", opened_at: "2026-12-01T08:00:00Z", updated_at: "2026-12-21T08:00:00Z" }),
      makeTicket({ id: "t2", number: "TKT-02", priority: "p1", status: "new", opened_at: "2026-12-20T08:00:00Z", updated_at: "2026-12-20T09:00:00Z" }),
      makeTicket({ id: "t3", number: "TKT-03", priority: "p2", status: "waiting_customer", opened_at: "2026-12-10T08:00:00Z", updated_at: "2026-12-22T10:00:00Z" }),
      makeTicket({ id: "t4", number: "TKT-04", priority: "p1", status: "closed", opened_at: "2026-11-01T08:00:00Z", updated_at: "2026-12-19T08:00:00Z" }),
    ];

    expect(sortTickets(tickets, "sla").map((t) => t.id)).toEqual(["t1", "t3", "t2", "t4"]);
    expect(sortTickets(tickets, "prioritas").map((t) => t.id)).toEqual(["t2", "t3", "t1", "t4"]);
    expect(sortTickets(tickets, "terbaru").map((t) => t.id)).toEqual(["t2", "t3", "t1", "t4"]);
    expect(sortTickets(tickets, "diperbarui").map((t) => t.id)).toEqual(["t3", "t1", "t2", "t4"]);
  });
});

function makeRequest(overrides: Partial<RequestRow> & { id: string; number: string }): RequestRow {
  return {
    kind: "reimburse",
    requester_id: "u1",
    dept_code: "CA",
    title: "Pengajuan",
    amount: 100_000,
    status: "submitted",
    status_since: "2026-12-01T08:00:00Z",
    sla_due: null,
    submitted_at: "2026-12-01T08:00:00Z",
    paid_on: null,
    assigner_id: null,
    st_number: null,
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    data: {},
    ...overrides,
  };
}

describe("sortRequests & Review F&A updated sort", () => {
  it("mengurutkan pengajuan berdasarkan terbaru, terakhir diperbarui, nominal terbesar, dan status", () => {
    const reqs = [
      makeRequest({ id: "r1", number: "RB-01", amount: 250_000, status: "paid", submitted_at: "2026-12-01T08:00:00Z", updated_at: "2026-12-22T09:00:00Z" }),
      makeRequest({ id: "r2", number: "RB-02", amount: 1_500_000, status: "submitted", submitted_at: "2026-12-10T08:00:00Z", updated_at: "2026-12-10T08:00:00Z" }),
      makeRequest({ id: "r3", number: "RB-03", amount: 500_000, status: "in_review", submitted_at: "2026-12-20T08:00:00Z", updated_at: "2026-12-21T08:00:00Z" }),
    ];
    expect(sortRequests(reqs, "terbaru").map((r) => r.id)).toEqual(["r3", "r2", "r1"]);
    expect(sortRequests(reqs, "diperbarui").map((r) => r.id)).toEqual(["r1", "r3", "r2"]);
    expect(sortRequests(reqs, "nominal_desc").map((r) => r.id)).toEqual(["r2", "r3", "r1"]);
    expect(sortRequests(reqs, "status").map((r) => r.id)).toEqual(["r2", "r3", "r1"]);
    expect(filterAndSortReviewRows(reqs, "", "updated", "desc").map((r) => r.id)).toEqual(["r1", "r3", "r2"]);
  });
});

describe("compareTasks updated", () => {
  it("mengurutkan tugas berdasarkan terakhir diperbarui", () => {
    const base: Task = {
      id: "1",
      code: "CA-01",
      dept_code: "CA",
      title: "Tugas",
      workstream: null,
      output: null,
      status: "on_going",
      start_date: null,
      deadline: null,
      is_priority: false,
      sprint_id: null,
      notes: null,
      created_at: "2026-12-01T08:00:00Z",
      updated_at: "2026-12-01T08:00:00Z",
      task_people: [],
    };
    const tasks: Task[] = [
      { ...base, id: "a", code: "CA-01", updated_at: "2026-12-10T08:00:00Z" },
      { ...base, id: "b", code: "CA-02", updated_at: "2026-12-22T15:00:00Z" },
      { ...base, id: "c", code: "CA-03", updated_at: "2026-12-15T10:00:00Z" },
    ];
    expect([...tasks].sort((x, y) => compareTasks(x, y, "updated", "asc")).map((t) => t.id)).toEqual(["b", "c", "a"]);
    expect([...tasks].sort((x, y) => compareTasks(x, y, "updated", "desc")).map((t) => t.id)).toEqual(["a", "c", "b"]);
  });
});

describe("sortShipments diperbarui", () => {
  it("mengurutkan pengiriman berdasarkan terakhir diperbarui", () => {
    const list = [
      { number: "K-010", ship_date: null, received_on: null, total_cost: 0, stage: "requested" as const, updated_at: "2026-12-10T08:00:00Z" },
      { number: "K-002", ship_date: null, received_on: null, total_cost: 0, stage: "in_transit" as const, updated_at: "2026-12-22T14:00:00Z" },
      { number: "K-015", ship_date: null, received_on: null, total_cost: 0, stage: "done" as const, updated_at: "2026-12-20T09:00:00Z" },
    ];
    expect(sortShipments(list, "diperbarui").map((s) => s.number)).toEqual(["K-002", "K-015", "K-010"]);
  });
});
