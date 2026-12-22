"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SHIPMENT_COLUMNS, canManageShipments, toShipment, validItemQty, validRupiah, type PaidBy, type Shipment, type ShipmentItem, type ShipmentOption, type ShipmentStage } from "@/lib/shipments";
import { rowValues, sameValue, type ApplyResult, type RowValues } from "@/lib/bulk-sheet";
import { shipmentInputFromValues, shipmentSheetDef, type ShipmentSheetOp } from "@/lib/bulk-shipments";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import {
  precheckModuleAttachments,
  syncModuleAttachments,
  trashModuleAttachmentsForRecord,
} from "@/lib/module-attachments-server";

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
  paid_by?: PaidBy | "";
  notes: string;
  // Hanya dari impor Excel: data logistik (ekspedisi, resi, ongkir, nota). Tidak dikirim form biasa.
  logistics?: ShipmentLogistics;
};

export type ShipmentLogistics = {
  courier: string;
  tracking_no: string;
  shipping_cost: number | null;
  extra_cost: number | null;
  paid_by: PaidBy | "";
  payer_name: string;
  nota_url: string;
  handover_url: string;
};

const t = (s: string) => s.trim() || null;
const friendly = (msg: string) =>
  msg.includes("row-level") || msg.includes("permission") ? "Anda tidak berhak mengubah pengiriman ini." : msg;

function revalidate(id?: string) {
  revalidatePath("/pengiriman");
  revalidatePath("/stok");
  revalidatePath("/aset");
  revalidatePath("/penjualan");
  if (id) {
    revalidatePath(`/pengiriman/${id}`);
    revalidatePath(`/pengiriman/${id}/lampiran`);
  }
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
    if (!validItemQty(it.qty))
      return { ok: false, message: `Alat ${i + 1}: jumlah maksimal 2 angka di belakang koma (mis. 1,5).` };
    if (it.asset_id && it.stock_item_id) return { ok: false, message: `Alat ${i + 1}: pilih aset atau barang stok, bukan keduanya.` };
    if (it.deduct_stock && !(it.stock_item_id && it.qty && Number.isInteger(it.qty)))
      return { ok: false, message: `Alat ${i + 1}: untuk mengurangi stok, pilih barang stok dan isi jumlah bulat.` };
  }
  if (!t(input.receiver_name) || !t(input.receiver_location)) return { ok: false, message: "Isi nama dan lokasi penerima." };
  if (input.ship_date && !/^\d{4}-\d{2}-\d{2}$/.test(input.ship_date)) return { ok: false, message: "Tanggal kirim tidak valid." };
  if (input.weight !== null && !(input.weight >= 0)) return { ok: false, message: "Berat tidak valid." };
  if (input.logistics && !(validRupiah(input.logistics.shipping_cost) && validRupiah(input.logistics.extra_cost)))
    return { ok: false, message: "Ongkir dan biaya tambahan harus rupiah bulat (tanpa angka di belakang koma)." };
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
    ...(input.paid_by !== undefined ? { paid_by: input.paid_by || null } : {}),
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
  // Baris lama membawa id-nya agar diubah di tempat (tanda "stok sudah dipotong" tetap); lihat migrasi 053.
  const itemRows = items.map((it) => ({
    id: it.id ?? null,
    name: it.name.trim(),
    qty: it.qty,
    unit: it.unit?.trim() || null,
    asset_id: it.asset_id || null,
    stock_item_id: it.stock_item_id || null,
    // Untuk kiriman penjualan (lead), produk lead dipotong otomatis oleh trigger saat Dalam perjalanan
    // (migrasi 094) walau deduct_stock = false; centang deduct_stock tetap diteruskan bila diatur pengelola.
    deduct_stock: !!it.stock_item_id && !!it.deduct_stock,
  }));

  // Data kiriman + daftar alat disimpan dalam satu transaksi (berhasil semua atau batal semua).
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_shipment", { p_id: id, p_row: row, p_items: itemRows });
  // Pesan database ditampilkan apa adanya (mis. alasan alat terkunci); penolakan RLS diterjemahkan friendly().
  if (error) return { ok: false, message: friendly(error.message) };
  const sid = (data as string | null) ?? id;
  if (!sid) return { ok: false, message: "Pengiriman gagal disimpan." };
  revalidate(sid);
  return { ok: true, id: sid };
}

export async function changeShipmentStage(
  id: string,
  to: ShipmentStage,
  note: string,
  data: Record<string, unknown> | null,
  attachments?: ModuleAttachmentInput[],
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const attList = attachments ?? null;
  if (to === "done" && attList && !canManageShipments(me)) {
    return { ok: false, message: "Nota ongkir hanya boleh diisi oleh pengelola pengiriman (TechOps, F&A, Admin, CEO)." };
  }
  if (attList && attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return check;
  }

  // Pastikan payload RPC tetap kompatibel dengan validasi nota_url wajib (bila bukan ongkir customer)
  // meski pengguna mengunggah file Google Drive tanpa menempel link eksternal.
  let payload: Record<string, unknown> | null = data ? { ...data } : null;
  if (to === "done" && attList && attList.length > 0) {
    const existingUrl = typeof payload?.nota_url === "string" ? payload.nota_url.trim() : "";
    if (!existingUrl) {
      const firstLink = attList.find((a): a is Extract<ModuleAttachmentInput, { kind: "link" }> => a.kind === "link");
      const firstDrive = attList.find((a): a is Extract<ModuleAttachmentInput, { kind: "gdrive" }> => a.kind === "gdrive");
      const fallbackUrl = firstLink?.url ?? (firstDrive ? `/api/drive/file/${firstDrive.drive_upload_id}` : "");
      if (fallbackUrl) payload = { ...(payload ?? {}), nota_url: fallbackUrl };
    }
  } else if (to === "received" && attList && attList.length > 0) {
    const existingUrl = typeof payload?.handover_url === "string" ? payload.handover_url.trim() : "";
    if (!existingUrl) {
      const firstLink = attList.find((a): a is Extract<ModuleAttachmentInput, { kind: "link" }> => a.kind === "link");
      const firstDrive = attList.find((a): a is Extract<ModuleAttachmentInput, { kind: "gdrive" }> => a.kind === "gdrive");
      const fallbackUrl = firstLink?.url ?? (firstDrive ? `/api/drive/file/${firstDrive.drive_upload_id}` : "");
      if (fallbackUrl) payload = { ...(payload ?? {}), handover_url: fallbackUrl };
    }
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("change_shipment_stage", {
    p_id: id,
    p_to: to,
    p_note: note.trim() || null,
    p_data: payload,
  });
  if (error) return { ok: false, message: error.message };

  if (attList !== null && (to === "received" || to === "done")) {
    const { data: meta } = await supabase
      .from("shipments")
      .select("number, purpose")
      .eq("id", id)
      .maybeSingle();
    const purpose = to === "done" ? "nota" : "handover";
    const label = to === "done" ? "Nota Ongkir" : "Serah Terima";
    const folderTitle =
      [meta?.number, label, meta?.purpose].filter(Boolean).join(" - ") || `${label} ${id}`;
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "shipment",
      recordId: id,
      purpose,
      list: attList,
      replace: true,
      folderTitle,
    });
    if (!syncRes.ok) {
      revalidate(id);
      return { ok: false, message: `Tahap tersimpan, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
  }

  revalidate(id);
  return { ok: true };
}

// Tambah atau perbarui lampiran bukti serah terima / nota ongkir susulan pada pengiriman.
export async function saveShipmentAttachments(
  id: string,
  purpose: "handover" | "nota",
  list: ModuleAttachmentInput[],
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (purpose === "nota" && !canManageShipments(me)) {
    return { ok: false, message: "Nota ongkir hanya boleh dikelola oleh pengelola pengiriman (TechOps, F&A, Admin, CEO)." };
  }

  const check = await precheckModuleAttachments(list, me.id);
  if (!check.ok) return check;

  const supabase = await createClient();
  const { data: meta } = await supabase
    .from("shipments")
    .select("id, number, purpose, requested_by")
    .eq("id", id)
    .maybeSingle();
  if (!meta) return { ok: false, message: "Pengiriman tidak ditemukan." };
  if (purpose === "handover" && meta.requested_by !== me.id && !canManageShipments(me)) {
    return { ok: false, message: "Anda tidak berhak mengubah bukti serah terima pengiriman ini." };
  }

  const label = purpose === "nota" ? "Nota Ongkir" : "Serah Terima";
  const folderTitle = [meta.number, label, meta.purpose].filter(Boolean).join(" - ") || `${label} ${id}`;
  const syncRes = await syncModuleAttachments(supabase, {
    employeeId: me.id,
    module: "shipment",
    recordId: id,
    purpose,
    list,
    replace: true,
    folderTitle,
  });
  if (!syncRes.ok) return syncRes;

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
  await trashModuleAttachmentsForRecord("shipment", id);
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
  // Sama dengan tombol Excel di halaman: hanya TechOps, F&A, admin, CEO (ongkir & nota juga dijaga database, migrasi 054).
  if (!canManageShipments(me)) return { ok: false, message: "Impor Excel pengiriman hanya untuk TechOps, F&A, admin, dan CEO." };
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
