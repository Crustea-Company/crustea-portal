import { describe, expect, it } from "vitest";
import { rowValues } from "./bulk-sheet";
import { RH, rateInputFromValues, rateRow, rateSheetDef, rateToInput } from "./bulk-rates";
import type { ShippingRate } from "./shipments";

const rate: ShippingRate & { checked_on: string | null } = {
  id: 7,
  region: "jawa",
  origin: "Jakarta",
  destination: "Subang",
  courier: "IDE",
  service: "Idtruck",
  eta_days: null,
  price: 175000,
  discount: 0.05,
  final_price: 166250,
  notes: "Diskon 5% jika pakai Komship",
  conclusion: "recommended",
  source: null,
  checked_on: "2026-11-01",
};

describe("rateRow", () => {
  it("diskon persen disimpan sebagai pecahan; isian kosong jadi null", () => {
    const r = rateRow(rateToInput(rate));
    expect("row" in r && r.row).toMatchObject({ discount: 0.05, price: 175000, eta_days: null, conclusion: "recommended" });
  });
  it("menolak isian tidak lengkap atau salah", () => {
    const base = rateToInput(rate);
    expect(rateRow({ ...base, destination: " " })).toEqual({ problem: "Isi kota asal dan tujuan." });
    expect(rateRow({ ...base, courier: "" })).toEqual({ problem: "Isi nama ekspedisi." });
    expect(rateRow({ ...base, price: NaN })).toEqual({ problem: "Harga tidak valid." });
    expect(rateRow({ ...base, discount_pct: 100 })).toEqual({ problem: "Diskon harus 0 sampai kurang dari 100%." });
  });
});

describe("Excel tarif", () => {
  const def = rateSheetDef();

  it("ekspor lalu baca kembali menghasilkan isian yang sama", () => {
    const v = rowValues(def, rate);
    expect(v[RH.discount]).toBe("5");
    expect(v[RH.conclusion]).toBe("Rekomendasi");
    const r = rateInputFromValues(v);
    if (!("input" in r)) throw new Error(r.problems.join());
    expect(r.input).toEqual(rateToInput(rate));
  });

  it("wilayah tidak dikenal ditolak; harga kosong = tidak valid", () => {
    const v = rowValues(def, rate);
    expect(rateInputFromValues({ ...v, [RH.region]: "Bali" })).toEqual({ problems: ['Wilayah "Bali" tidak dikenal (Jawa / Luar Jawa).'] });
    const r = rateInputFromValues({ ...v, [RH.price]: "" });
    if (!("input" in r)) throw new Error("harus terbaca");
    expect(rateRow(r.input)).toEqual({ problem: "Harga tidak valid." });
  });
});
