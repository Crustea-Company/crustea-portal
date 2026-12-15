import { describe, expect, it } from "vitest";
import {
  assetItems,
  byWaitingLongest,
  feedbackItems,
  leadItems,
  leadStagesFor,
  projectIncomeItems,
  queuesFor,
  shipmentItems,
} from "@/lib/attention";

const fa = { id: "f", dept_code: "FA", app_role: "staff" };
const faHead = { id: "fh", dept_code: "FA", app_role: "head" };
const ceo = { id: "c", dept_code: "MGT", app_role: "ceo" };
const cmo = { id: "m", dept_code: "BDS", app_role: "head" };
const to = { id: "t", dept_code: "TO", app_role: "staff" };
const ca = { id: "a", dept_code: "CA", app_role: "staff" };
const admin = { id: "ad", dept_code: "MGT", app_role: "admin" };
const staff = { id: "s", dept_code: "DM", app_role: "staff" };

describe("queuesFor", () => {
  it("staf biasa tidak memuat antrian apa pun", () => {
    expect(queuesFor(staff)).toEqual({ shipments: false, assets: false, feedback: false, leadStages: [], projects: false });
  });
  it("admin tidak dihitung (peran cadangan tidak meramaikan Beranda)", () => {
    expect(queuesFor(admin).feedback).toBe(false);
    expect(queuesFor(admin).shipments).toBe(false);
  });
});

describe("antrian menunggu saya", () => {
  const ship = [
    { id: "1", number: "K-1", purpose: "Instalasi", stage_since: "2026-12-01T00:00:00Z", receiver_name: "PT A", paid_by: "finance" as const },
    { id: "2", number: "K-2", purpose: "Kirim customer", stage_since: "2026-12-01T00:00:00Z", receiver_name: "PT B", paid_by: "customer" as const },
  ];
  it("ongkir: F&A dan CEO, lewati ongkir customer, tandai lewat SLA 24 jam", () => {
    const withinSla = Date.parse("2026-12-01T10:00:00Z");
    const overSla = Date.parse("2026-12-02T05:00:00Z");
    expect(shipmentItems(fa, ship, withinSla)).toHaveLength(1);
    expect(shipmentItems(fa, ship, withinSla)[0].late).toBe(false);
    expect(shipmentItems(ceo, ship, withinSla)[0].badge).toBe("Setujui ongkir");
    expect(shipmentItems(fa, ship, overSla)[0].late).toBe(true);
    expect(shipmentItems(fa, ship, overSla)[0].badge).toContain("lewat SLA 24 jam");
    expect(shipmentItems(to, ship, withinSla)).toEqual([]);
  });

  const asset = [{ id: "a", code: "AS-1", name: "Blower", status_since: "2026-12-01", disposal_ceo_at: null, disposal_fa_at: "2026-12-02" }];
  it("usul hapus aset: CEO yang belum menyetujui; Head F&A yang sudah menyetujui tidak muncul lagi", () => {
    expect(assetItems(ceo, asset)[0].badge).toBe("Setujui hapus (CEO)");
    expect(assetItems(faHead, asset)).toEqual([]);
    expect(assetItems(fa, asset)).toEqual([]);
  });

  it("masukan baru hanya untuk Corporate Affairs dan tanpa isi/pengirim", () => {
    const rows = [{ id: "m", number: "MS-1", category: "keluhan" as const, status_since: "2026-12-01" }];
    expect(feedbackItems(staff, rows)).toEqual([]);
    const items = feedbackItems(ca, rows);
    expect(items).toHaveLength(1);
    expect(JSON.stringify(items)).not.toMatch(/sender|body|subject/);
  });

  const leads = [
    { id: "q", number: "L-1", customer: "A", stage: "quotation" as const, stage_since: "2026-12-01T08:00:00Z" },
    { id: "w", number: "L-2", customer: "B", stage: "won" as const, stage_since: "2026-12-01T08:00:00Z" },
    { id: "p", number: "L-3", customer: "C", stage: "paid" as const, stage_since: "2026-12-01T08:00:00Z" },
    { id: "o", number: "L-4", customer: "D", stage: "work_order" as const, stage_since: "2026-12-01T08:00:00Z" },
  ];
  it("langkah lead menurut peran (termasuk Quotation Finance & SLA 3 jam)", () => {
    const within3h = Date.parse("2026-12-01T09:30:00Z");
    const over3h = Date.parse("2026-12-01T12:00:00Z");
    expect(leadStagesFor(cmo)).toEqual(["quotation"]);
    expect(leadStagesFor(fa)).toEqual(["quotation", "won"]);
    expect(leadItems(cmo, leads, within3h).map((i) => i.key)).toEqual(["lead-q"]);
    const faOk = leadItems(fa, leads, within3h);
    expect(faOk.map((i) => i.badge)).toEqual(["Buat quotation (SLA 3 jam)", "Invoice & konfirmasi bayar (Finance)"]);
    expect(faOk[0].late).toBe(false);
    const faLate = leadItems(fa, leads, over3h);
    expect(faLate[0].late).toBe(true);
    expect(faLate[0].badge).toBe("Buat quotation · lewat SLA 3 jam");
    expect(leadItems(to, leads, within3h).map((i) => i.key)).toEqual(["lead-p", "lead-o"]);
    expect(leadItems(staff, leads, within3h)).toEqual([]);
  });

  it("dana masuk proyek: F&A, hanya yang belum punya dana masuk", () => {
    const rows = [
      { id: "1", number: "AQ-1", name: "Tambak", stage_since: "2026-12-01", revenues: [] },
      { id: "2", number: "AQ-2", name: "Kolam", stage_since: "2026-12-01", revenues: [{ id: "r" }] },
      { id: "3", number: "AQ-3", name: "Lain", stage_since: "2026-12-01", revenues: null },
    ];
    expect(projectIncomeItems(fa, rows).map((i) => i.key)).toEqual(["proj-1", "proj-3"]);
    expect(projectIncomeItems(to, rows)).toEqual([]);
  });

  it("Aquagrowth: modal di jurnal proyek sudah dihitung sebagai dana masuk (audit D-1)", () => {
    const rows = [
      { id: "1", number: "AQ-1", name: "A", type: "aquagrowth", stage_since: "2026-12-01", revenues: [], capital: [{ id: "t" }] },
      { id: "2", number: "AQ-2", name: "B", type: "aquagrowth", stage_since: "2026-12-01", revenues: [], capital: [] },
      { id: "3", number: "AQ-3", name: "C", type: "mini_ras", stage_since: "2026-12-01", revenues: [], capital: [{ id: "t" }] },
    ];
    expect(projectIncomeItems(fa, rows).map((i) => i.key)).toEqual(["proj-2", "proj-3"]);
  });

  it("yang paling lama menunggu di atas", () => {
    const sorted = byWaitingLongest([{ since: "2026-12-03" }, { since: "2026-12-01" }, { since: null }]);
    expect(sorted.map((x) => x.since)).toEqual([null, "2026-12-01", "2026-12-03"]);
  });
});
