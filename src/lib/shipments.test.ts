import { describe, expect, it } from "vitest";
import {
  findRates,
  inShipmentTab,
  isShippableAssetStatus,
  itemsFromLead,
  itemsLabel,
  latestAssetShipment,
  leadRemainingToDeduct,
  paidByText,
  shipmentSlaStatus,
  sortShipments,
  stockShortage,
  toShipment,
  validItemQty,
  validRupiah,
  volumetricKg,
  type ShippingRate,
} from "./shipments";

const rate = (p: Partial<ShippingRate>): ShippingRate => ({
  id: 1,
  region: "jawa",
  origin: "Jakarta",
  destination: "Indramayu",
  courier: "JNE",
  service: "JTR",
  eta_days: "4",
  price: 275000,
  discount: null,
  final_price: 275000,
  notes: null,
  conclusion: null,
  source: null,
  ...p,
});

describe("findRates", () => {
  const rates = [
    rate({ id: 1, final_price: 275000 }),
    rate({ id: 2, courier: "REX", final_price: 250000 }),
    rate({ id: 3, destination: "Bandung Barat", final_price: 60000 }),
    rate({ id: 4, origin: "Semarang", destination: "Demak", final_price: 90000 }),
  ];

  it("cocokkan asal & tujuan tanpa peduli huruf besar, termurah dulu", () => {
    expect(findRates(rates, "jakarta", "INDRAMAYU").map((r) => r.id)).toEqual([2, 1]);
  });

  it("semua kata harus ada; asal kosong = semua asal", () => {
    expect(findRates(rates, "", "bandung").map((r) => r.id)).toEqual([3]);
    expect(findRates(rates, "jakarta", "bandung timur")).toEqual([]);
    expect(findRates(rates, "", "demak").map((r) => r.id)).toEqual([4]);
  });
});

describe("berat volume", () => {
  it("aerator mini 50 × 40 × 60 cm, pembagi 6000 = 20 kg; 4000 = 30 kg", () => {
    expect(volumetricKg(50, 40, 60, 6000)).toBe(20);
    expect(volumetricKg(50, 40, 60, 4000)).toBe(30);
  });
  it("dibulatkan ke atas; isian kosong = 0", () => {
    expect(volumetricKg(10, 10, 61, 6000)).toBe(2);
    expect(volumetricKg(0, 40, 60, 6000)).toBe(0);
  });
});

describe("tab & label", () => {
  it("tab Booking memuat ongkir disetujui; Diterima memuat selesai; nota belum lengkap = diterima", () => {
    expect(inShipmentTab("booked", { stage: "approved" })).toBe(true);
    expect(inShipmentTab("received", { stage: "done" })).toBe(true);
    expect(inShipmentTab("nota", { stage: "received" })).toBe(true);
    expect(inShipmentTab("nota", { stage: "received", paid_by: "customer" })).toBe(false);
    expect(inShipmentTab("nota", { stage: "done" })).toBe(false);
    expect(inShipmentTab("open", { stage: "in_transit" })).toBe(true);
    expect(inShipmentTab("open", { stage: "cancelled" })).toBe(false);
  });

  it("label alat dengan jumlah", () => {
    expect(itemsLabel([{ name: "EBII", qty: 1 }, { name: "Alat Demo", qty: null }])).toBe("EBII ×1 · Alat Demo");
  });

  it("toShipment: angka dari database jadi number, alat diurutkan", () => {
    const s = toShipment({
      shipping_cost: "308800",
      extra_cost: null,
      total_cost: "308800",
      weight: "61.60",
      options: null,
      items: [
        { id: 2, name: "B", qty: "1", unit: "Unit", asset_id: null, sort: 1 },
        { id: 1, name: "A", qty: "4", unit: "Unit", asset_id: null, sort: 0 },
      ],
    });
    expect(s.shipping_cost).toBe(308800);
    expect(s.weight).toBe(61.6);
    expect(s.options).toEqual([]);
    expect(s.items.map((i) => [i.name, i.qty])).toEqual([
      ["A", 4],
      ["B", 1],
    ]);
  });
});

describe("itemsFromLead", () => {
  it("satu baris per produk, tertaut ke barang stok produk itu, tidak memotong stok", () => {
    const items = itemsFromLead(
      { items: [{ product_code: "MINI", units: 4 }, { product_code: null, units: 1 }], notes: null },
      (it) => (it.product_code === "MINI" ? "Aerator Mini" : "Produk lain"),
      new Map([["MINI", "st-mini"]]),
    );
    expect(items).toEqual([
      { name: "Aerator Mini", qty: 4, unit: "Unit", asset_id: null, stock_item_id: "st-mini", deduct_stock: false },
      { name: "Produk lain", qty: 1, unit: "Unit", asset_id: null, stock_item_id: null, deduct_stock: false },
    ]);
  });
});

describe("sortShipments", () => {
  const rows = [
    { number: "K-009", ship_date: "2026-08-13", received_on: "2026-08-13", total_cost: 100000, stage: "done" as const },
    { number: "K-010", ship_date: null, received_on: null, total_cost: 0, stage: "requested" as const },
    { number: "K-100", ship_date: "2026-10-05", received_on: null, total_cost: 2500000, stage: "in_transit" as const },
    { number: "K-022", ship_date: "2026-10-01", received_on: "2026-10-03", total_cost: 0, stage: "received" as const },
  ];
  const nums = (sort: Parameters<typeof sortShipments>[1]) => sortShipments(rows, sort).map((r) => r.number);

  it("nomor diurutkan sebagai angka (K-100 sesudah K-022)", () => {
    expect(nums("terbaru")).toEqual(["K-100", "K-022", "K-010", "K-009"]);
    expect(nums("terlama")).toEqual(["K-009", "K-010", "K-022", "K-100"]);
  });
  it("tanggal terbaru dulu, yang kosong di bawah", () => {
    expect(nums("kirim")).toEqual(["K-100", "K-022", "K-009", "K-010"]);
    expect(nums("terima")).toEqual(["K-022", "K-009", "K-100", "K-010"]);
  });
  it("ongkir: terkecil menaruh yang kosong di bawah; tahap paling awal dulu", () => {
    expect(nums("ongkir_besar")).toEqual(["K-100", "K-009", "K-022", "K-010"]);
    expect(nums("ongkir_kecil")).toEqual(["K-009", "K-100", "K-022", "K-010"]);
    expect(nums("tahap")).toEqual(["K-010", "K-100", "K-022", "K-009"]);
  });
  it("tidak mengubah daftar aslinya", () => {
    sortShipments(rows, "terlama");
    expect(rows[0].number).toBe("K-009");
  });
});

// Audit S-17, S-18: batas angka sesuai kolom database.
describe("validItemQty / validRupiah", () => {
  it("jumlah alat: > 0, maks. 2 angka di belakang koma", () => {
    expect(validItemQty(null)).toBe(true);
    expect(validItemQty(1)).toBe(true);
    expect(validItemQty(1.1)).toBe(true);
    expect(validItemQty(2.55)).toBe(true);
    expect(validItemQty(1.555)).toBe(false);
    expect(validItemQty(0)).toBe(false);
    expect(validItemQty(1e9)).toBe(false);
  });
  it("ongkir: rupiah bulat >= 0", () => {
    expect(validRupiah(null)).toBe(true);
    expect(validRupiah(25000)).toBe(true);
    expect(validRupiah(25000.5)).toBe(false);
    expect(validRupiah(-1)).toBe(false);
  });
});

describe("penanggung ongkir & SLA booking 24 jam", () => {
  it("paidByText mendukung F&A, karyawan, dan customer", () => {
    expect(paidByText("finance")).toBe("F&A langsung");
    expect(paidByText("employee", "Imam")).toBe("Ditalangi Imam");
    expect(paidByText("customer")).toBe("Ditanggung customer");
    expect(paidByText(null)).toBe("-");
  });

  it("SLA booking 1×24 jam pada tahap requested/approved", () => {
    const start = "2026-12-15T01:00:00Z";
    const ok = shipmentSlaStatus("requested", start, Date.parse("2026-12-15T10:00:00Z"));
    expect(ok?.overdue).toBe(false);
    expect(ok?.label).toContain("SLA booking 1×24 jam");
    const late = shipmentSlaStatus("approved", start, Date.parse("2026-12-16T05:00:00Z"));
    expect(late?.overdue).toBe(true);
    expect(late?.label).toContain("Lewat SLA 1×24 jam");
    expect(shipmentSlaStatus("in_transit", start, Date.parse("2026-12-20T00:00:00Z"))).toBeNull();
  });
});

describe("penyelarasan stok & aset pengiriman (migrasi 094)", () => {
  it("hanya aset layak kirim yang ditawarkan di form pengiriman baru", () => {
    expect(isShippableAssetStatus("received")).toBe(true);
    expect(isShippableAssetStatus("registered")).toBe(true);
    expect(isShippableAssetStatus("placed")).toBe(true);
    expect(isShippableAssetStatus("damaged")).toBe(true);
    expect(isShippableAssetStatus("lost")).toBe(false);
    expect(isShippableAssetStatus("disposal_proposed")).toBe(false);
    expect(isShippableAssetStatus("disposed")).toBe(false);
  });

  it("stockShortage menghitung kekurangan stok terhadap stok tercatat", () => {
    expect(stockShortage(2, 5)).toBe(0);
    expect(stockShortage(5, 5)).toBe(0);
    expect(stockShortage(7, 5)).toBe(2);
    expect(stockShortage(1, -2)).toBe(3);
    expect(stockShortage(null, 0)).toBe(0);
  });

  it("leadRemainingToDeduct memotong bertahap tanpa pernah melebihi jatah lead", () => {
    // Pesanan 4 unit, kirim tahap 1 (2 unit) -> potong 2; tahap 2 (2 unit) -> potong 2; tahap 3 (1 unit) -> 0.
    expect(leadRemainingToDeduct(4, 0, 2)).toBe(2);
    expect(leadRemainingToDeduct(4, 2, 2)).toBe(2);
    expect(leadRemainingToDeduct(4, 4, 1)).toBe(0);
    // Kirim 5 unit padahal di lead 4 -> otomatis hanya potong 4.
    expect(leadRemainingToDeduct(4, 0, 5)).toBe(4);
  });

  it("latestAssetShipment memilih kiriman terbaru yang tidak batal", () => {
    expect(latestAssetShipment([])).toBeNull();
    expect(
      latestAssetShipment([
        { number: "K-010", stage: "cancelled", ship_date: "2026-12-10", received_on: null, created_at: "2026-12-10T01:00:00Z" },
      ]),
    ).toBeNull();

    const list = [
      { number: "K-010", stage: "done" as const, ship_date: "2026-12-01", received_on: "2026-12-03", created_at: "2026-12-01T01:00:00Z" },
      { number: "K-012", stage: "cancelled" as const, ship_date: "2026-12-15", received_on: null, created_at: "2026-12-15T01:00:00Z" },
      { number: "K-011", stage: "received" as const, ship_date: "2026-12-05", received_on: "2026-12-08", created_at: "2026-12-05T01:00:00Z" },
    ];
    expect(latestAssetShipment(list)?.number).toBe("K-011");

    const withActive = [
      ...list,
      { number: "K-013", stage: "requested" as const, ship_date: null, received_on: null, created_at: "2026-12-16T01:00:00Z" },
    ];
    expect(latestAssetShipment(withActive)?.number).toBe("K-013");
  });
});
