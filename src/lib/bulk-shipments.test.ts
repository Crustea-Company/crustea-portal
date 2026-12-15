import { describe, expect, it } from "vitest";
import { rowValues } from "./bulk-sheet";
import { SH, itemsToText, parseItems, shipmentInputFromValues, shipmentSheetDef } from "./bulk-shipments";
import { toShipment } from "./shipments";

const shipment = toShipment({
  id: "s1",
  number: "K-023",
  purpose: "Pesanan Gracielia",
  stage: "in_transit",
  lead_id: "l1",
  project_id: null,
  weight: "61.6",
  weight_unit: "kg",
  receiver_name: "Gracielia",
  receiver_location: "Getasan",
  options: [{ courier: "J&T", service: "Cargo", price: 308800, eta: "3", note: "" }],
  shipping_cost: "308800",
  extra_cost: null,
  total_cost: "308800",
  paid_by: null,
  items: [
    { id: 1, name: "Mini Aerator", qty: "4", unit: "Unit", asset_id: null, sort: 0 },
    { id: 2, name: "EBII demo", qty: "1", unit: "Unit", asset_id: "a1", sort: 1 },
    { id: 3, name: "Sampel pakan", qty: "2", unit: "Pcs", asset_id: null, stock_item_id: "st1", deduct_stock: true, sort: 2 },
  ],
  lead: { number: "LD-2026-041", customer: "Gracielia" },
});
const ctx = { leadIdByNumber: new Map([["LD-2026-041", "l1"]]), current: shipment };

describe("teks alat", () => {
  it("alat -> teks dan kembali", () => {
    const t = itemsToText(shipment.items);
    expect(t).toBe("Mini Aerator x4 Unit; EBII demo x1 Unit; Sampel pakan x2 Pcs");
    expect(parseItems(t).items).toEqual([
      { name: "Mini Aerator", qty: 4, unit: "Unit" },
      { name: "EBII demo", qty: 1, unit: "Unit" },
      { name: "Sampel pakan", qty: 2, unit: "Pcs" },
    ]);
  });

  it("tanda ×, desimal koma, tanpa jumlah, baris baru sebagai pemisah", () => {
    expect(parseItems("Kabel ×1,5 meter\nAlat Demo").items).toEqual([
      { name: "Kabel", qty: 1.5, unit: "meter" },
      { name: "Alat Demo", qty: null, unit: null },
    ]);
    expect(parseItems("  ").problems).toEqual(["Kolom Alat kosong."]);
  });
});

describe("shipmentInputFromValues", () => {
  const def = shipmentSheetDef();

  it("alat tidak diubah: tautan aset tetap; data logistik ikut", () => {
    const v = rowValues(def, shipment);
    v[SH.tracking] = "JT123";
    const r = shipmentInputFromValues(v, ctx);
    if (!("input" in r)) throw new Error(r.problems.join());
    expect(r.input.items[1].asset_id).toBe("a1");
    expect(r.input.lead_id).toBe("l1");
    expect(r.input.logistics?.tracking_no).toBe("JT123");
    expect(r.input.logistics?.shipping_cost).toBe(308800);
    expect(r.input.options).toHaveLength(1);
  });

  it("alat diubah: aset & barang stok dipertahankan untuk nama yang sama", () => {
    const v = rowValues(def, shipment);
    v[SH.items] = "ebii demo x1 Unit; Panel surya x2 Unit; Sampel Pakan x3 Pcs";
    const r = shipmentInputFromValues(v, ctx);
    if (!("input" in r)) throw new Error(r.problems.join());
    expect(r.input.items.map((i) => [i.name, i.asset_id, i.stock_item_id, i.deduct_stock])).toEqual([
      ["ebii demo", "a1", null, false],
      ["Panel surya", null, null, false],
      ["Sampel Pakan", null, "st1", true],
    ]);
    // Baris lama dipakai lagi (id sama) agar tanda "stok sudah dipotong" tidak hilang; alat baru tanpa id.
    expect(r.input.items.map((i) => i.id)).toEqual([2, undefined, 3]);
  });

  it("nama alat kembar: tiap baris lama dipakai sekali", () => {
    const v = rowValues(def, shipment);
    v[SH.items] = "Mini Aerator x4 Unit; Mini Aerator x1 Unit; Sampel pakan x2 Pcs";
    const r = shipmentInputFromValues(v, ctx);
    if (!("input" in r)) throw new Error(r.problems.join());
    expect(r.input.items.map((i) => i.id)).toEqual([1, undefined, 3]);
  });

  it("lead tidak dikenal dan angka negatif ditolak", () => {
    const v = rowValues(def, shipment);
    v[SH.lead] = "LD-2026-999";
    v[SH.cost] = "-5";
    const r = shipmentInputFromValues(v, ctx);
    expect("problems" in r && r.problems).toEqual(['No. lead "LD-2026-999" tidak ditemukan.', "Ongkir tidak valid."]);
  });

  it("ongkir desimal dan jumlah > 2 desimal ditolak di pratinjau (audit S-17, S-18)", () => {
    const v = rowValues(def, shipment);
    v[SH.cost] = "308800.5";
    v[SH.items] = "Mini Aerator x1,555 Unit";
    const r = shipmentInputFromValues(v, ctx);
    expect("problems" in r && r.problems).toEqual([
      'Alat "Mini Aerator x1,555 Unit": jumlah maksimal 2 angka di belakang koma.',
      "Ongkir harus rupiah bulat (tanpa angka di belakang koma).",
    ]);
  });

  it("baris baru: dibayar oleh dipetakan ke kode", () => {
    const v = rowValues(def, shipment);
    v[SH.paidBy] = "Ditalangi karyawan";
    v[SH.lead] = "";
    const r = shipmentInputFromValues(v, { ...ctx, current: null });
    if (!("input" in r)) throw new Error(r.problems.join());
    expect(r.input.logistics?.paid_by).toBe("employee");
    expect(r.input.lead_id).toBe("");
    expect(r.input.items.every((i) => i.asset_id === null)).toBe(true);

    const vc = rowValues(def, shipment);
    vc[SH.paidBy] = "Ditanggung customer";
    const rc = shipmentInputFromValues(vc, { ...ctx, current: null });
    if (!("input" in rc)) throw new Error(rc.problems.join());
    expect(rc.input.logistics?.paid_by).toBe("customer");
  });
});
