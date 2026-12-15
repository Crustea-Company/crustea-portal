// Definisi file Excel untuk Pengiriman alat (ekspor–ubah–impor massal). Fungsi murni.
// Tahap TIDAK bisa diubah lewat file (ada alur & persetujuan ongkir); pengiriman tidak bisa dihapus lewat file.
// Satu baris = satu pengiriman; kolom Alat berisi semua alat, dipisah titik koma: "EBII x1 Unit; Mini Aerator x4 Unit".
import { normalizeText } from "./search";
import type { RowValues, SheetDef } from "./bulk-sheet";
import { CONDITION_LABEL, SHIPMENT_STAGE_LABEL, validItemQty, validRupiah, type PaidBy, type Shipment, type ShipmentItem } from "./shipments";
import type { ShipmentInput } from "@/app/(app)/pengiriman/actions";

export const SH = {
  number: "Nomor",
  stage: "Tahap",
  purpose: "Keperluan",
  items: "Alat",
  lead: "No. lead",
  weight: "Berat",
  weightUnit: "Satuan berat",
  shipDate: "Tanggal kirim",
  senderName: "Pengirim",
  senderPhone: "HP pengirim",
  senderLocation: "Lokasi pengirim",
  senderAddress: "Alamat pengirim",
  receiverName: "Penerima",
  receiverPhone: "HP penerima",
  receiverLocation: "Lokasi penerima",
  receiverAddress: "Alamat penerima",
  courier: "Ekspedisi",
  tracking: "No. resi",
  cost: "Ongkir",
  extra: "Biaya tambahan",
  paidBy: "Dibayar oleh",
  payer: "Yang menalangi",
  nota: "Link nota",
  handover: "Link serah terima",
  receivedOn: "Tanggal terima",
  condition: "Kondisi",
  notes: "Catatan",
} as const;

const PAID_BY: Record<PaidBy, string> = {
  finance: "F&A langsung",
  employee: "Ditalangi karyawan",
  customer: "Ditanggung customer",
};

const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace(".", ","));

// Alat -> teks: "EBII x1 Unit; Mini Aerator x4 Unit; Alat Demo".
export function itemsToText(items: Pick<ShipmentItem, "name" | "qty" | "unit">[]): string {
  return items
    .map((it) => (it.qty ? `${it.name} x${fmtQty(it.qty)}${it.unit ? ` ${it.unit}` : ""}` : it.name))
    .join("; ");
}

// Teks -> alat. Pemisah ";" atau baris baru; jumlah ditulis "x4" / "×4" (boleh desimal "x1,5"), satuan sesudahnya.
export function parseItems(textValue: string): { items: { name: string; qty: number | null; unit: string | null }[]; problems: string[] } {
  const problems: string[] = [];
  const items = textValue
    .split(/[;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(.*?)\s+[x×]\s*(\d+(?:[.,]\d+)?)\s*(.*)$/i);
      if (!m) return { name: part, qty: null, unit: null };
      const qty = Number(m[2].replace(",", "."));
      if (!m[1].trim()) problems.push(`Alat "${part}": nama kosong.`);
      if (qty > 0 && !validItemQty(qty)) problems.push(`Alat "${part}": jumlah maksimal 2 angka di belakang koma.`);
      return { name: m[1].trim(), qty: qty > 0 ? qty : null, unit: m[3].trim() || null };
    });
  if (!items.length) problems.push("Kolom Alat kosong.");
  return { items, problems };
}

export function shipmentSheetDef(): SheetDef<Shipment> {
  return {
    kind: "pengiriman",
    title: "Pengiriman alat",
    id: (s) => s.id,
    allowDelete: false,
    labelHeader: SH.purpose,
    instructions: [
      "Satu baris = satu pengiriman. Kolom Alat berisi semua alat, dipisah titik koma, jumlah ditulis x: EBII x1 Unit; Mini Aerator x4 Unit.",
      "Baris baru = permintaan pengiriman baru (tahap Menunggu ongkir). Keperluan, Alat, Penerima, dan Lokasi penerima wajib. Nomor K-… dibuat otomatis.",
      "Tahap, Tanggal terima, dan Kondisi TIDAK bisa diubah lewat file (ada persetujuan ongkir F&A dan serah terima); ubah di halaman pengiriman. Pengiriman tidak bisa dihapus lewat file.",
      "Pengiriman yang sudah Selesai atau Batal tidak bisa diubah (dilewati saat impor).",
      "No. lead diisi nomor lead penjualan yang sudah closing (mis. LD-2026-041) bila kiriman untuk penjualan; kosong = tidak terkait. Stok produk lead dipotong otomatis saat kiriman berangkat (tidak dobel dengan Work order).",
      "Bila kolom Alat diubah, tautan ke aset Crustea / barang stok tetap dipertahankan untuk alat yang namanya sama. Tautan baru dipilih di halaman pengiriman.",
      "Yang boleh mengubah: peminta pengiriman, TechOps, F&A, admin, CEO; yang lain dilewati saat impor.",
    ],
    columns: [
      { header: SH.number, kind: "text", get: (s) => s.number, readOnly: true, width: 10 },
      { header: SH.stage, kind: "text", get: (s) => SHIPMENT_STAGE_LABEL[s.stage], readOnly: true, width: 18 },
      { header: SH.purpose, kind: "text", get: (s) => s.purpose, required: true, width: 30 },
      { header: SH.items, kind: "text", get: (s) => itemsToText(s.items), required: true, width: 36 },
      { header: SH.lead, kind: "text", get: (s) => s.lead?.number, width: 14 },
      { header: SH.weight, kind: "number", get: (s) => s.weight, width: 10 },
      { header: SH.weightUnit, kind: "choice", get: (s) => s.weight_unit, choices: ["kg", "koli"], width: 10 },
      { header: SH.shipDate, kind: "date", get: (s) => s.ship_date, width: 14 },
      { header: SH.senderName, kind: "text", get: (s) => s.sender_name, width: 20 },
      { header: SH.senderPhone, kind: "text", get: (s) => s.sender_phone, width: 16 },
      { header: SH.senderLocation, kind: "text", get: (s) => s.sender_location, width: 22 },
      { header: SH.senderAddress, kind: "text", get: (s) => s.sender_address, width: 36 },
      { header: SH.receiverName, kind: "text", get: (s) => s.receiver_name, required: true, width: 20 },
      { header: SH.receiverPhone, kind: "text", get: (s) => s.receiver_phone, width: 16 },
      { header: SH.receiverLocation, kind: "text", get: (s) => s.receiver_location, required: true, width: 22 },
      { header: SH.receiverAddress, kind: "text", get: (s) => s.receiver_address, width: 36 },
      { header: SH.courier, kind: "text", get: (s) => s.courier, width: 24 },
      { header: SH.tracking, kind: "text", get: (s) => s.tracking_no, width: 18 },
      { header: SH.cost, kind: "number", get: (s) => s.shipping_cost, width: 14 },
      { header: SH.extra, kind: "number", get: (s) => s.extra_cost, width: 14 },
      { header: SH.paidBy, kind: "choice", get: (s) => (s.paid_by ? PAID_BY[s.paid_by] : ""), choices: Object.values(PAID_BY), width: 18 },
      { header: SH.payer, kind: "text", get: (s) => s.payer_name, width: 18 },
      { header: SH.nota, kind: "text", get: (s) => s.nota_url, width: 30 },
      { header: SH.handover, kind: "text", get: (s) => s.handover_url, width: 30 },
      { header: SH.receivedOn, kind: "date", get: (s) => s.received_on, readOnly: true, width: 14 },
      { header: SH.condition, kind: "text", get: (s) => (s.condition ? CONDITION_LABEL[s.condition] : ""), readOnly: true, width: 14 },
      { header: SH.notes, kind: "text", get: (s) => s.notes, width: 36 },
    ],
  };
}

export type ShipmentSheetCtx = {
  leadIdByNumber: Map<string, string>; // kunci = nomor lead huruf besar
  current: Shipment | null; // data terkini (null untuk baris baru)
};

// Nilai satu baris (sudah digabung dengan perubahan) -> input saveShipment.
export function shipmentInputFromValues(v: RowValues, ctx: ShipmentSheetCtx): { input: ShipmentInput } | { problems: string[] } {
  const problems: string[] = [];
  const s = ctx.current;
  const textItems = v[SH.items] ?? "";
  let items: ShipmentItem[];
  if (s && textItems === itemsToText(s.items)) {
    items = s.items; // tidak diubah: tautan aset tetap
  } else {
    const parsed = parseItems(textItems);
    problems.push(...parsed.problems);
    // Alat yang namanya sama memakai baris lamanya (id: tautan aset / barang stok dan tanda "stok sudah
    // dipotong" tetap). Tiap baris lama dipakai sekali saja.
    const prevByName = new Map<string, ShipmentItem[]>();
    for (const it of s?.items ?? []) {
      const key = normalizeText(it.name);
      prevByName.set(key, [...(prevByName.get(key) ?? []), it]);
    }
    items = parsed.items.map((it) => {
      const prev = prevByName.get(normalizeText(it.name))?.shift();
      return {
        ...it,
        ...(prev?.id !== undefined ? { id: prev.id } : {}),
        asset_id: prev?.asset_id ?? null,
        stock_item_id: prev?.stock_item_id ?? null,
        deduct_stock: prev?.deduct_stock ?? false,
      };
    });
  }
  const leadNo = (v[SH.lead] ?? "").trim().toUpperCase();
  const leadId = leadNo ? ctx.leadIdByNumber.get(leadNo) : "";
  if (leadNo && !leadId) problems.push(`No. lead "${leadNo}" tidak ditemukan.`);
  const paidKey = (Object.entries(PAID_BY).find(([, l]) => l === v[SH.paidBy])?.[0] ?? "") as PaidBy | "";
  const num = (h: string) => (v[h] === "" || v[h] === undefined ? null : Number(v[h]));
  const weight = num(SH.weight);
  if (weight !== null && !(weight >= 0)) problems.push("Berat tidak valid.");
  for (const h of [SH.cost, SH.extra]) {
    const n = num(h);
    if (n !== null && !(n >= 0)) problems.push(`${h} tidak valid.`);
    else if (!validRupiah(n)) problems.push(`${h} harus rupiah bulat (tanpa angka di belakang koma).`);
  }
  if (problems.length) return { problems };
  return {
    input: {
      purpose: v[SH.purpose] ?? "",
      lead_id: leadId ?? "",
      project_id: s?.project_id ?? "",
      ship_date: v[SH.shipDate] ?? "",
      weight,
      weight_unit: v[SH.weightUnit] === "koli" ? "koli" : "kg",
      sender_name: v[SH.senderName] ?? "",
      sender_phone: v[SH.senderPhone] ?? "",
      sender_location: v[SH.senderLocation] ?? "",
      sender_address: v[SH.senderAddress] ?? "",
      receiver_name: v[SH.receiverName] ?? "",
      receiver_phone: v[SH.receiverPhone] ?? "",
      receiver_location: v[SH.receiverLocation] ?? "",
      receiver_address: v[SH.receiverAddress] ?? "",
      options: s?.options.map((o) => ({ courier: o.courier ?? "", service: o.service ?? "", price: Number(o.price) || 0, eta: o.eta ?? "", note: o.note ?? "" })) ?? [],
      items,
      notes: v[SH.notes] ?? "",
      logistics: {
        courier: v[SH.courier] ?? "",
        tracking_no: v[SH.tracking] ?? "",
        shipping_cost: num(SH.cost),
        extra_cost: num(SH.extra),
        paid_by: paidKey,
        payer_name: v[SH.payer] ?? "",
        nota_url: v[SH.nota] ?? "",
        handover_url: v[SH.handover] ?? "",
      },
    },
  };
}

export type ShipmentSheetOp = {
  op: "add" | "update";
  id: string; // "" untuk baris baru
  line: number;
  label: string;
  changes: { col: string; from: string; to: string }[];
};
