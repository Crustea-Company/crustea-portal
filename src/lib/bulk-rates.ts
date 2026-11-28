// Tarif ongkir: isian form & definisi file Excel (ekspor–ubah–impor massal). Fungsi murni.
import type { RowValues, SheetDef } from "./bulk-sheet";
import type { ShippingRate } from "./shipments";

export const REGION_LABEL = { jawa: "Jawa", luar_jawa: "Luar Jawa" } as const;
export const CONCLUSION_LABEL = { recommended: "Rekomendasi", cheapest: "Termurah" } as const;

export type RateInput = {
  region: "jawa" | "luar_jawa";
  origin: string;
  destination: string;
  courier: string;
  service: string;
  eta_days: string;
  price: number;
  discount_pct: number; // 0-99 (persen); disimpan sebagai pecahan
  notes: string;
  conclusion: "" | "recommended" | "cheapest";
  source: string;
  checked_on: string;
};

export function rateToInput(r: ShippingRate & { checked_on?: string | null }): RateInput {
  return {
    region: r.region,
    origin: r.origin,
    destination: r.destination,
    courier: r.courier,
    service: r.service ?? "",
    eta_days: r.eta_days ?? "",
    price: r.price,
    discount_pct: r.discount ? Math.round(r.discount * 10000) / 100 : 0,
    notes: r.notes ?? "",
    conclusion: r.conclusion ?? "",
    source: r.source ?? "",
    checked_on: r.checked_on ?? "",
  };
}

// Periksa isian; kembalikan baris siap simpan (kolom database).
export function rateRow(input: RateInput): { row: Record<string, unknown> } | { problem: string } {
  const t = (s: string) => s.trim() || null;
  if (!(input.region in REGION_LABEL)) return { problem: "Pilih wilayah (Jawa / Luar Jawa)." };
  if (!input.origin.trim() || !input.destination.trim()) return { problem: "Isi kota asal dan tujuan." };
  if (!input.courier.trim()) return { problem: "Isi nama ekspedisi." };
  if (!Number.isFinite(input.price) || input.price < 0) return { problem: "Harga tidak valid." };
  if (!Number.isFinite(input.discount_pct) || input.discount_pct < 0 || input.discount_pct >= 100)
    return { problem: "Diskon harus 0 sampai kurang dari 100%." };
  if (input.conclusion && !(input.conclusion in CONCLUSION_LABEL)) return { problem: "Kesimpulan tidak dikenal." };
  if (input.checked_on && !/^\d{4}-\d{2}-\d{2}$/.test(input.checked_on)) return { problem: "Tanggal dicek tidak valid." };
  return {
    row: {
      region: input.region,
      origin: input.origin.trim(),
      destination: input.destination.trim(),
      courier: input.courier.trim(),
      service: t(input.service),
      eta_days: t(input.eta_days),
      price: Math.round(input.price),
      discount: input.discount_pct ? Math.round(input.discount_pct * 100) / 10000 : null,
      notes: t(input.notes),
      conclusion: input.conclusion || null,
      source: t(input.source),
      checked_on: input.checked_on || null,
    },
  };
}

export const RH = {
  region: "Wilayah",
  origin: "Kota asal",
  destination: "Tujuan",
  courier: "Ekspedisi",
  service: "Layanan",
  eta: "Estimasi (hari)",
  price: "Harga",
  discount: "Diskon (%)",
  final: "Harga setelah diskon",
  conclusion: "Kesimpulan",
  notes: "Catatan",
  source: "Sumber",
  checked: "Dicek tanggal",
} as const;

type RateRow = ShippingRate & { checked_on?: string | null };

export function rateSheetDef(): SheetDef<RateRow> {
  return {
    kind: "tarif-ongkir",
    title: "Tarif ongkir",
    id: (r) => String(r.id),
    allowDelete: true,
    labelHeader: RH.destination,
    instructions: [
      "Satu baris = satu tarif (kota asal → tujuan, satu ekspedisi & layanan).",
      "Baris baru: Wilayah, Kota asal, Tujuan, Ekspedisi, dan Harga wajib. Harga dalam rupiah tanpa titik, mis. 275000.",
      "Diskon dalam persen (mis. 5 untuk 5%); Harga setelah diskon dihitung otomatis.",
      "Kesimpulan: Rekomendasi, Termurah, atau kosong.",
      "Hapus tarif: tulis HAPUS di kolom Hapus.",
      "Hanya TechOps, F&A, admin, dan CEO yang bisa mengubah tarif; yang lain dilewati saat impor.",
    ],
    columns: [
      { header: RH.region, kind: "choice", get: (r) => REGION_LABEL[r.region], choices: Object.values(REGION_LABEL), required: true, width: 12 },
      { header: RH.origin, kind: "text", get: (r) => r.origin, required: true, width: 14 },
      { header: RH.destination, kind: "text", get: (r) => r.destination, required: true, width: 28 },
      { header: RH.courier, kind: "text", get: (r) => r.courier, required: true, width: 14 },
      { header: RH.service, kind: "text", get: (r) => r.service, width: 18 },
      { header: RH.eta, kind: "text", get: (r) => r.eta_days, width: 10 },
      { header: RH.price, kind: "number", get: (r) => r.price, required: true, width: 14 },
      { header: RH.discount, kind: "number", get: (r) => (r.discount ? Math.round(r.discount * 10000) / 100 : null), width: 10 },
      { header: RH.final, kind: "number", get: (r) => r.final_price, readOnly: true, width: 16 },
      { header: RH.conclusion, kind: "choice", get: (r) => (r.conclusion ? CONCLUSION_LABEL[r.conclusion] : ""), choices: Object.values(CONCLUSION_LABEL), width: 14 },
      { header: RH.notes, kind: "text", get: (r) => r.notes, width: 30 },
      { header: RH.source, kind: "text", get: (r) => r.source, width: 30 },
      { header: RH.checked, kind: "date", get: (r) => r.checked_on, width: 14 },
    ],
  };
}

export function rateInputFromValues(v: RowValues): { input: RateInput } | { problems: string[] } {
  const region = (Object.entries(REGION_LABEL).find(([, l]) => l === v[RH.region])?.[0] ?? null) as RateInput["region"] | null;
  if (!region) return { problems: [`Wilayah "${v[RH.region] ?? ""}" tidak dikenal (Jawa / Luar Jawa).`] };
  const conclusion = (Object.entries(CONCLUSION_LABEL).find(([, l]) => l === v[RH.conclusion])?.[0] ?? "") as RateInput["conclusion"];
  return {
    input: {
      region,
      origin: v[RH.origin] ?? "",
      destination: v[RH.destination] ?? "",
      courier: v[RH.courier] ?? "",
      service: v[RH.service] ?? "",
      eta_days: v[RH.eta] ?? "",
      price: v[RH.price] === "" || v[RH.price] === undefined ? NaN : Number(v[RH.price]),
      discount_pct: Number(v[RH.discount] || 0),
      notes: v[RH.notes] ?? "",
      conclusion,
      source: v[RH.source] ?? "",
      checked_on: v[RH.checked] ?? "",
    },
  };
}

export type RateSheetOp = {
  op: "add" | "update" | "delete";
  id: string;
  line: number;
  label: string;
  changes: { col: string; from: string; to: string }[];
  baseline?: RowValues;
};
