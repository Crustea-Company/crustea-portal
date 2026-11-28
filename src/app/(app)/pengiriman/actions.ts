"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SHIPMENT_COLUMNS, toShipment, type Shipment, type ShipmentItem, type ShipmentOption, type ShipmentStage } from "@/lib/shipments";
import { rowValues, sameValue, type ApplyResult, type RowValues } from "@/lib/bulk-sheet";
import { shipmentInputFromValues, shipmentSheetDef, type ShipmentSheetOp } from "@/lib/bulk-shipments";

type Result = { ok: true; id: string } | { ok: false; message: string };
type SimpleResult = { ok: true } | { ok: false; message: string };

export type ShipmentInput = {
  purpose: string;
  lead_id: string;
  project_id: string;
  ship_date: string;
  weight: number | null;
  weight_unit: "kg" | "koli";
  sender_name: string;
  sender_phone: string;
  sender_location: string;
  sender_address: string;
  receiver_name: string;
  receiver_phone: string;
  receiver_location: string;
  receiver_address: string;
  options: ShipmentOption[];
  items: ShipmentItem[];
  notes: string;
  // Hanya dari impor Excel: data logistik (ekspedisi, resi, ongkir, nota). Tidak dikirim form biasa.
  logistics?: ShipmentLogistics;
};

export type ShipmentLogistics = {
  courier: string;
  tracking_no: string;
  shipping_cost: number | null;
  extra_cost: number | null;
  paid_by: "finance" | "employee" | "";
  payer_name: string;
  nota_url: string;
  handover_url: string;
};

const t = (s: string) => s.trim() || null;
const friendly = (msg: string) =>
  msg.includes("row-level") || msg.includes("permission") ? "Anda tidak berhak mengubah pengiriman ini." : msg;

function revalidate(id?: string) {
  revalidatePath("/pengiriman");
  revalidatePath("/aset");
  if (id) revalidatePath(`/pengiriman/${id}`);
}

// Buat permintaan pengiriman (id = null) atau ubah isinya. Tahap tidak diubah di sini.
export async function saveShipment(input: ShipmentInput, id: string | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!input.purpose.trim()) return { ok: false, message: "Isi keperluan pengiriman." };
  const items = input.items.filter((it) => it.name.trim());
  if (!items.length) return { ok: false, message: "Isi minimal satu alat yang dikirim." };
  if (items.length > 30) return { ok: false, message: "Maksimal 30 baris alat." };
  for (const [i, it] of items.entries()) {
    if (it.qty !== null && !(it.qty > 0)) return { ok: false, message: `Alat ${i + 1}: jumlah harus lebih dari 0.` };
    if (it.asset_id && it.stock_item_id) return { ok: false, message: `Alat ${i + 1}: pilih aset atau barang stok, bukan keduanya.` };
    if (it.deduct_stock && !input.lead_id && !(it.stock_item_id && it.qty && Number.isInteger(it.qty)))
      return { ok: false, message: `Alat ${i + 1}: untuk mengurangi stok, pilih barang stok dan isi jumlah bulat.` };
  }
  if (!t(input.receiver_name) || !t(input.receiver_location)) return { ok: false, message: "Isi nama dan lokasi penerima." };
  if (input.ship_date && !/^\d{4}-\d{2}-\d{2}$/.test(input.ship_date)) return { ok: false, message: "Tanggal kirim tidak valid." };
  if (input.weight !== null && !(input.weight >= 0)) return { ok: false, message: "Berat tidak valid." };
  const options = input.options
    .filter((o) => o.courier.trim())
    .map((o) => ({ courier: o.courier.trim(), service: o.service.trim(), price: Math.max(0, Math.round(o.price || 0)), eta: o.eta.trim(), note: o.note.trim() }));
  if (options.length > 6) return { ok: false, message: "Maksimal 6 opsi ongkir." };

  const row = {
    purpose: input.purpose.trim(),
    lead_id: input.lead_id || null,
    project_id: input.project_id || null,
    ship_date: input.ship_date || null,
    weight: input.weight,
    weight_unit: input.weight_unit,
    sender_name: t(input.sender_name),
    sender_phone: t(input.sender_phone),
    sender_location: t(input.sender_location),
    sender_address: t(input.sender_address),
    receiver_name: t(input.receiver_name),
    receiver_phone: t(input.receiver_phone),
    receiver_location: t(input.receiver_location),
    receiver_address: t(input.receiver_address),
    options,
    notes: t(input.notes),
    ...(input.logistics
      ? {
          courier: t(input.logistics.courier),
          tracking_no: t(input.logistics.tracking_no),
          shipping_cost: input.logistics.shipping_cost,
          extra_cost: input.logistics.extra_cost,
          paid_by: input.logistics.paid_by || null,
          payer_name: t(input.logistics.payer_name),
          nota_url: t(input.logistics.nota_url),
          handover_url: t(input.logistics.handover_url),
        }
      : {}),
  };
  const itemRows = (sid: string) =>
    items.map((it, i) => ({
      shipment_id: sid,
      name: it.name.trim(),
      qty: it.qty,
      unit: it.unit?.trim() || null,
      asset_id: it.asset_id || null,
      sort: i,
      // Kolom stok (migrasi 037) hanya dikirim bila dipakai, agar tetap jalan sebelum migrasi dijalankan.
      // Kiriman untuk lead tidak pernah mengurangi stok (sudah dikurangi saat Work order).
      ...(it.stock_item_id ? { stock_item_id: it.stock_item_id, deduct_stock: !input.lead_id && !!it.deduct_stock } : {}),
    }));

  const supabase = await createClient();
  if (id) {
    const { data, error } = await supabase.from("shipments").update(row).eq("id", id).select("id");
    if (error) return { ok: false, message: friendly(error.message) };
    if (!data?.length) return { ok: false, message: "Anda tidak berhak mengubah pengiriman ini." };
    const del = await supabase.from("shipment_items").delete().eq("shipment_id", id);
    if (del.error) return { ok: false, message: friendly(del.error.message) };
    const ins = await supabase.from("shipment_items").insert(itemRows(id));
    if (ins.error) return { ok: false, message: friendly(ins.error.message) };
    revalidate(id);
    return { ok: true, id };
  }
  const { data, error } = await supabase.from("shipments").insert(row).select("id").single();
  if (error) return { ok: false, message: friendly(error.message) };
  const sid = data.id as string;
  const ins = await supabase.from("shipment_items").insert(itemRows(sid));
  if (ins.error) return { ok: false, message: `Pengiriman tersimpan, tetapi daftar alat gagal: ${friendly(ins.error.message)}` };
  revalidate(sid);
  return { ok: true, id: sid };
}

export async function changeShipmentStage(
  id: string,
  to: ShipmentStage,
  note: string,
  data: Record<string, unknown> | null,
): Promise<SimpleResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_shipment_stage", { p_id: id, p_to: to, p_note: note.trim() || null, p_data: data });
  if (error) return { ok: false, message: error.message };
  revalidate(id);
  return { ok: true };
}

export async function addShipmentNote(id: string, note: string): Promise<SimpleResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_shipment_note", { p_id: id, p_note: note });
  if (error) return { ok: false, message: error.message };
  revalidate(id);
  return { ok: true };
}

// Hanya permintaan yang belum disetujui ongkirnya (RLS delete_shipments).
export async function deleteShipment(id: string): Promise<SimpleResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shipments").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendly(error.message) };
  if (!data?.length) return { ok: false, message: "Hanya permintaan yang belum disetujui ongkirnya yang bisa dihapus." };
  revalidate();
  return { ok: true };
}

// ---------- Impor Excel: pengiriman (ekspor-ubah-impor massal) ----------
// Memakai saveShipment yang sama dengan form; hak ubah dijaga database. Tahap & hapus tidak bisa lewat file.

export async function fetchShipmentsForSheet(ids: string[]): Promise<{ ok: true; shipments: Shipment[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const list = [...new Set(ids.filter(Boolean))];
  const supabase = await createClient();
  const shipments: Shipment[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const { data, error } = await supabase.from("shipments").select(SHIPMENT_COLUMNS).in("id", list.slice(i, i + 100));
    if (error) return { ok: false, message: `Gagal memuat pengiriman: ${error.message}` };
    shipments.push(...(data as unknown as Record<string, unknown>[]).map(toShipment));
  }
  return { ok: true, shipments };
}

export async function applyShipmentSheet(
  ops: ShipmentSheetOp[],
): Promise<{ ok: true; results: ApplyResult[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (ops.length > 25) return { ok: false, message: "Terlalu banyak sekaligus (maks. 25 per kiriman)." };
  const def = shipmentSheetDef();
  const supabase = await createClient();
  const [cur, leadRes] = await Promise.all([
    fetchShipmentsForSheet(ops.filter((o) => o.id).map((o) => o.id)),
    supabase.from("sales_leads").select("id, number"),
  ]);
  if (!cur.ok) return cur;
  const byId = new Map(cur.shipments.map((s) => [s.id, s]));
  const leadIdByNumber = new Map(((leadRes.data ?? []) as { id: string; number: string }[]).map((l) => [l.number.toUpperCase(), l.id]));
  const kindOf = (col: string) => def.columns.find((c) => c.header === col)?.kind ?? "text";

  const results: ApplyResult[] = [];
  // Berurutan: nomor K-… untuk baris baru dibuat database satu per satu.
  for (const op of ops) {
    const res = (status: ApplyResult["status"], message: string): ApplyResult => ({ id: op.id, line: op.line, label: op.label, status, message });
    try {
      let v: RowValues;
      const current = op.op === "add" ? null : (byId.get(op.id) ?? null);
      if (op.op === "add") {
        v = {};
        for (const c of def.columns) v[c.header] = "";
      } else {
        if (!current) {
          results.push(res("skipped", "Pengiriman sudah tidak ada atau tidak bisa Anda lihat."));
          continue;
        }
        if (current.stage === "done" || current.stage === "cancelled") {
          results.push(res("skipped", "Pengiriman sudah selesai atau batal; tidak bisa diubah."));
          continue;
        }
        v = rowValues(def, current);
        const stale = op.changes.find((ch) => !sameValue(kindOf(ch.col), v[ch.col] ?? "", ch.from));
        if (stale) {
          results.push(res("skipped", `Bentrok: kolom ${stale.col} sudah berubah di aplikasi sejak pratinjau.`));
          continue;
        }
      }
      for (const ch of op.changes) v[ch.col] = ch.to;
      const parsed = shipmentInputFromValues(v, { leadIdByNumber, current });
      if (!("input" in parsed)) {
        results.push(res("failed", parsed.problems.join(" ")));
        continue;
      }
      const r = await saveShipment(parsed.input, op.op === "add" ? null : op.id);
      if (!r.ok) results.push(res(r.message.includes("tidak berhak") ? "skipped" : "failed", r.message));
      else results.push(res("ok", op.op === "add" ? "Ditambahkan (Menunggu ongkir)." : "Diubah."));
    } catch (e) {
      results.push(res("failed", e instanceof Error ? e.message : "Kesalahan tak terduga."));
    }
  }
  return { ok: true, results };
}
