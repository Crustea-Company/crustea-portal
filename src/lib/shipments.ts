// Pengiriman alat (migrasi 036). Aturan alur resmi ada di database (change_shipment_stage); di sini label,
// hak tampilan, dan perhitungan bantu (cek ongkir, berat volume).

import { normalizeText } from "./search";
import type { AssetStatus } from "./sales";

type Me = { dept_code: string | null; app_role: string };

export const SHIPMENT_STAGES = ["requested", "approved", "booked", "in_transit", "received", "done"] as const;
export type ShipmentStage = (typeof SHIPMENT_STAGES)[number] | "cancelled";

export const SHIPMENT_STAGE_LABEL: Record<ShipmentStage, string> = {
  requested: "Menunggu ongkir",
  approved: "Ongkir disetujui",
  booked: "Booking",
  in_transit: "Dalam perjalanan",
  received: "Diterima",
  done: "Selesai",
  cancelled: "Batal",
};

export const SHIPMENT_STAGE_STYLE: Record<ShipmentStage, string> = {
  requested: "bg-amber-100 text-amber-800",
  approved: "bg-sky-100 text-sky-800",
  booked: "bg-sky-100 text-sky-800",
  in_transit: "bg-indigo-100 text-indigo-800",
  received: "bg-brand-100 text-brand-800",
  done: "bg-brand-700 text-white",
  cancelled: "bg-slate-200 text-slate-600",
};

export const CONDITION_LABEL = {
  good: "Baik",
  minor_damage: "Rusak ringan",
  major_damage: "Rusak berat",
  short: "Kurang jumlah",
} as const;
export type Condition = keyof typeof CONDITION_LABEL;

export const ITEM_UNITS = ["Unit", "Pcs", "Set", "Koli", "Box", "Paket"];

export type ShipmentOption = { courier: string; service: string; price: number; eta: string; note: string };

export type ShipmentItem = {
  id?: number;
  name: string;
  qty: number | null;
  unit: string | null;
  asset_id: string | null; // aset Crustea (lokasi pindah saat diterima)
  stock_item_id?: string | null; // barang stok (migrasi 037)
  deduct_stock?: boolean; // kurangi stok saat dikirim (bukan penjualan)
  stock_move_id?: number | null; // mutasi stok yang sudah dibuat
};

export type PaidBy = "finance" | "employee" | "customer";

export const PAID_BY_LABEL: Record<PaidBy, string> = {
  finance: "Dibayar F&A langsung",
  employee: "Ditalangi karyawan (reimburse)",
  customer: "Ditanggung customer",
};

export function paidByText(paidBy: PaidBy | null | undefined, payerName?: string | null): string {
  if (paidBy === "finance") return "F&A langsung";
  if (paidBy === "employee") return payerName ? `Ditalangi ${payerName}` : "Ditalangi karyawan";
  if (paidBy === "customer") return "Ditanggung customer";
  return "-";
}

// Target SLA SOP pengiriman: pemesanan ekspedisi maks. 1×24 jam.
export const SHIPMENT_BOOKING_SLA_HOURS = 24;

export function shipmentSlaStatus(
  stage: ShipmentStage,
  stageSince: string | null | undefined,
  nowMs = Date.now(),
): { targetHours: number; elapsedMs: number; overdue: boolean; label: string } | null {
  if ((stage !== "requested" && stage !== "approved") || !stageSince) return null;
  const start = Date.parse(stageSince);
  if (Number.isNaN(start)) return null;
  const limitMs = SHIPMENT_BOOKING_SLA_HOURS * 3_600_000;
  const elapsedMs = Math.max(0, nowMs - start);
  const overdue = elapsedMs > limitMs;
  const diffMin = Math.max(0, Math.floor(Math.abs(limitMs - elapsedMs) / 60_000));
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  const dur =
    hrs >= 24
      ? `${Math.floor(hrs / 24)}h ${hrs % 24}j`
      : hrs > 0
        ? mins > 0
          ? `${hrs}j ${mins}m`
          : `${hrs} jam`
        : `${mins} mnt`;
  const label = overdue ? `Lewat SLA 1×24 jam (+${dur})` : `SLA booking 1×24 jam · sisa ${dur}`;
  return { targetHours: SHIPMENT_BOOKING_SLA_HOURS, elapsedMs, overdue, label };
}

export type Shipment = {
  id: string;
  number: string;
  purpose: string;
  stage: ShipmentStage;
  stage_since: string;
  lead_id: string | null;
  project_id: string | null;
  ship_date: string | null;
  received_on: string | null;
  received_time: string | null;
  weight: number | null;
  weight_unit: "kg" | "koli";
  sender_name: string | null;
  sender_phone: string | null;
  sender_location: string | null;
  sender_address: string | null;
  receiver_name: string | null;
  receiver_phone: string | null;
  receiver_location: string | null;
  receiver_address: string | null;
  options: ShipmentOption[];
  chosen_option: number | null;
  courier: string | null;
  tracking_no: string | null;
  shipping_cost: number | null;
  extra_cost: number | null;
  total_cost: number;
  paid_by: PaidBy | null;
  payer_name: string | null;
  nota_url: string | null;
  handover_url: string | null;
  condition: Condition | null;
  notes: string | null;
  requested_by: string | null;
  created_at: string;
  updated_at?: string;
  items: ShipmentItem[];
  requester: { full_name: string } | null;
  lead: { number: string; customer: string } | null;
  project: { number: string; name: string } | null;
};

export const SHIPMENT_COLUMNS =
  "*, items:shipment_items(*), requester:employees!shipments_requested_by_fkey(full_name), lead:sales_leads(number, customer), project:aqua_projects(number, name)";

export function toShipment(row: Record<string, unknown>): Shipment {
  const s = row as unknown as Shipment & { items: (ShipmentItem & { sort: number })[] };
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    ...s,
    weight: num(row.weight),
    shipping_cost: num(row.shipping_cost),
    extra_cost: num(row.extra_cost),
    total_cost: Number(row.total_cost ?? 0),
    options: Array.isArray(row.options) ? (row.options as ShipmentOption[]) : [],
    items: [...(s.items ?? [])]
      .sort((a, b) => a.sort - b.sort)
      .map((it) => ({
        id: it.id,
        name: it.name,
        qty: num(it.qty),
        unit: it.unit,
        asset_id: it.asset_id ?? null,
        stock_item_id: it.stock_item_id ?? null,
        deduct_stock: it.deduct_stock ?? false,
        stock_move_id: it.stock_move_id ?? null,
      })),
  };
}

// Sama dengan can_manage_shipments() di database.
export const canManageShipments = (me: Me) =>
  me.dept_code === "TO" || me.dept_code === "FA" || me.app_role === "admin" || me.app_role === "ceo";
// Menyetujui ongkir: F&A, admin, CEO.
export const canApproveShipping = (me: Me) => me.dept_code === "FA" || me.app_role === "admin" || me.app_role === "ceo";

// Nota belum lengkap: barang sudah diterima tetapi tahap Selesai (nota + pembayar) belum diisi.
export const needsNota = (s: Pick<Shipment, "stage"> & { paid_by?: PaidBy | null }) =>
  s.stage === "received" && s.paid_by !== "customer";
export const isOpen = (s: Pick<Shipment, "stage">) => !["received", "done", "cancelled"].includes(s.stage);

export const SHIPMENT_TABS = {
  all: "Semua",
  open: "Berjalan",
  requested: "Menunggu ongkir",
  booked: "Booking",
  in_transit: "Dalam perjalanan",
  nota: "Nota belum lengkap",
  received: "Diterima",
  cancelled: "Batal",
} as const;
export type ShipmentTab = keyof typeof SHIPMENT_TABS;

export function inShipmentTab(tab: ShipmentTab, s: Pick<Shipment, "stage"> & { paid_by?: PaidBy | null }): boolean {
  switch (tab) {
    case "all":
      return true;
    case "open":
      return isOpen(s);
    case "requested":
      return s.stage === "requested";
    case "booked":
      return s.stage === "approved" || s.stage === "booked";
    case "in_transit":
      return s.stage === "in_transit";
    case "nota":
      return needsNota(s);
    case "received":
      return s.stage === "received" || s.stage === "done";
    case "cancelled":
      return s.stage === "cancelled";
  }
}

export const SHIPMENT_SORTS = {
  terbaru: "Nomor terbaru",
  diperbarui: "Terakhir diperbarui",
  terlama: "Nomor terlama",
  kirim: "Tanggal kirim terbaru",
  terima: "Tanggal terima terbaru",
  ongkir_besar: "Ongkir terbesar",
  ongkir_kecil: "Ongkir terkecil",
  tahap: "Tahap (paling awal dulu)",
} as const;
export type ShipmentSort = keyof typeof SHIPMENT_SORTS;

const numOf = (n: string) => Number(n.replace(/\D/g, "")) || 0;
const STAGE_RANK: Record<ShipmentStage, number> = {
  requested: 0,
  approved: 1,
  booked: 2,
  in_transit: 3,
  received: 4,
  done: 5,
  cancelled: 6,
};

// Urutkan salinan daftar; yang tanggal/ongkirnya kosong ditaruh paling bawah, seri diurutkan nomor terbaru.
export function sortShipments<
  T extends Pick<Shipment, "number" | "ship_date" | "received_on" | "total_cost" | "stage"> & {
    updated_at?: string | null;
    stage_since?: string | null;
    created_at?: string | null;
  },
>(list: T[], sort: ShipmentSort): T[] {
  const newest = (a: T, b: T) => numOf(b.number) - numOf(a.number);
  const byDate = (k: "ship_date" | "received_on") => (a: T, b: T) =>
    (a[k] ? 0 : 1) - (b[k] ? 0 : 1) || (b[k] ?? "").localeCompare(a[k] ?? "") || newest(a, b);
  const updatedKey = (s: T) => s.updated_at ?? s.stage_since ?? s.created_at ?? "";
  const cmp: Record<ShipmentSort, (a: T, b: T) => number> = {
    terbaru: newest,
    diperbarui: (a, b) => updatedKey(b).localeCompare(updatedKey(a)) || newest(a, b),
    terlama: (a, b) => -newest(a, b),
    kirim: byDate("ship_date"),
    terima: byDate("received_on"),
    ongkir_besar: (a, b) => b.total_cost - a.total_cost || newest(a, b),
    ongkir_kecil: (a, b) => (a.total_cost ? 0 : 1) - (b.total_cost ? 0 : 1) || a.total_cost - b.total_cost || newest(a, b),
    tahap: (a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage] || newest(a, b),
  };
  return [...list].sort(cmp[sort]);
}

export function itemsLabel(items: Pick<ShipmentItem, "name" | "qty">[]): string {
  return items.map((it) => (it.qty ? `${it.name} ×${new Intl.NumberFormat("id-ID").format(it.qty)}` : it.name)).join(" · ");
}

// Lead yang sudah closing: hanya ini yang bisa ditautkan ke pengiriman.
export const OPEN_SHIPMENT_STAGES = ["requested", "approved", "booked", "in_transit"] as const;

// Aset yang boleh dipilih pada pengiriman baru (tidak hilang, tidak diusulkan hapus, tidak sudah dihapus).
export function isShippableAssetStatus(status: AssetStatus): boolean {
  return status !== "lost" && status !== "disposal_proposed" && status !== "disposed";
}

// Pengiriman terakhir yang benar-benar berjalan/diterima untuk sebuah aset (mengabaikan kiriman batal).
// Diurutkan menurut tanggal terbaru (diterima -> kirim -> dibuat), lalu nomor kiriman.
export function latestAssetShipment<
  T extends {
    number: string;
    stage: ShipmentStage;
    ship_date: string | null;
    received_on: string | null;
    created_at?: string | null;
  },
>(list: T[]): T | null {
  const valid = list.filter((s) => s.stage !== "cancelled");
  if (valid.length === 0) return null;
  const dateKey = (s: T) => s.received_on || s.ship_date || (s.created_at ? s.created_at.slice(0, 10) : "");
  return [...valid].sort(
    (a, b) =>
      dateKey(b).localeCompare(dateKey(a)) ||
      (b.created_at ?? "").localeCompare(a.created_at ?? "") ||
      numOf(b.number) - numOf(a.number),
  )[0];
}

// Kekurangan stok bila jumlah yang akan dikirim melebihi stok tercatat saat ini.
export function stockShortage(qty: number | null | undefined, onHand: number): number {
  const need = Math.round(Number(qty ?? 0));
  if (!(need > 0)) return 0;
  return need > onHand ? need - onHand : 0;
}

// Sisa unit produk lead yang akan dipotong otomatis saat kiriman penjualan berangkat (aturan sama dengan SQL 094).
export function leadRemainingToDeduct(leadUnits: number, alreadyOut: number, requestedQty: number | null | undefined): number {
  const remaining = Math.max(0, Math.round(leadUnits) - Math.max(0, Math.round(alreadyOut)));
  const qty = Math.max(0, Math.round(Number(requestedQty ?? 0)));
  return Math.min(qty, remaining);
}

export const SHIPPABLE_LEAD_STAGES = ["won", "paid", "work_order", "installed", "feedback"];

// Alat dari lead penjualan: satu baris per produk, ditautkan ke barang stok produk itu (otomatis potong saat berangkat, migrasi 094).
export function itemsFromLead(
  lead: { items: { product_code: string | null; units: number }[]; notes: string | null },
  label: (it: { product_code: string | null; units: number; value: number }) => string,
  stockByProduct: Map<string, string>,
): ShipmentItem[] {
  return lead.items.map((it) => ({
    name: label({ ...it, value: 0 }),
    qty: it.units,
    unit: "Unit",
    asset_id: null,
    stock_item_id: (it.product_code && stockByProduct.get(it.product_code)) || null,
    deduct_stock: false,
  }));
}

// ---------- Cek ongkir ----------

export type ShippingRate = {
  id: number;
  region: "jawa" | "luar_jawa";
  origin: string;
  destination: string;
  courier: string;
  service: string | null;
  eta_days: string | null;
  price: number;
  discount: number | null;
  final_price: number;
  notes: string | null;
  conclusion: "recommended" | "cheapest" | null;
  source: string | null;
  checked_on?: string | null;
};

// Tarif yang cocok dengan kota asal & tujuan (semua kata harus ada, huruf besar/aksen diabaikan), termurah dulu.
export function findRates(rates: ShippingRate[], origin: string, destination: string): ShippingRate[] {
  const words = (s: string) => normalizeText(s).split(/\s+/).filter(Boolean);
  const o = words(origin);
  const d = words(destination);
  return rates
    .filter((r) => {
      const ro = normalizeText(r.origin);
      const rd = normalizeText(r.destination);
      return o.every((w) => ro.includes(w)) && d.every((w) => rd.includes(w));
    })
    .sort((a, b) => a.final_price - b.final_price);
}

// Berat volume (kg) = P × L × T (cm) / pembagi ekspedisi (umumnya 6000; Sentral & J&T Cargo 4000; JNE Trucking 5000).
export function volumetricKg(lengthCm: number, widthCm: number, heightCm: number, divisor: number): number {
  if (!(lengthCm > 0 && widthCm > 0 && heightCm > 0 && divisor > 0)) return 0;
  return Math.ceil((lengthCm * widthCm * heightCm) / divisor);
}

export const VOLUME_DIVISORS = [
  { label: "Umum: JNE, POS, TIKI, J&T, SiCepat, Wahana, Lion, REX, RPX (6000)", value: 6000 },
  { label: "JNE Trucking (5000)", value: 5000 },
  { label: "Sentral Cargo, J&T Cargo (4000)", value: 4000 },
];

// Batas angka sesuai kolom database (audit S-17, S-18): dicek di aplikasi supaya tidak muncul error database
// mentah dan tidak dibulatkan diam-diam.
// - jumlah alat: numeric(10, 2) = lebih dari 0, maks. 2 angka di belakang koma, di bawah 100 juta;
// - ongkir & biaya tambahan: bigint = rupiah bulat >= 0.
export function validItemQty(qty: number | null): boolean {
  if (qty === null) return true;
  return Number.isFinite(qty) && qty > 0 && qty < 1e8 && Math.abs(Math.round(qty * 100) - qty * 100) < 1e-6;
}

export function validRupiah(n: number | null): boolean {
  return n === null || (Number.isSafeInteger(n) && n >= 0);
}
