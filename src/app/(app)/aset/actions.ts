"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { getCurrentEmployee } from "@/lib/auth";
import { ASSET_CATEGORIES, ASSET_COLUMNS, canManageAssets, toAsset, type Asset, type AssetCategory } from "@/lib/sales";
import {
  isConnectionType,
  isDataPlanPayer,
  isOwnershipType,
  normalizeCustomFields,
  type AssetCustomField,
  type ConnectionType,
  type DataPlanPayer,
  type OwnershipType,
} from "@/lib/asset-iot";
import { rowValues, sameValue, type ApplyResult, type RowValues } from "@/lib/bulk-sheet";
import { assetInputFromValues, assetSheetDef, type AssetSheetOp } from "@/lib/bulk-assets";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import { precheckModuleAttachments, syncModuleAttachments } from "@/lib/module-attachments-server";

type Result = { ok: true; id: string } | { ok: false; message: string };
type SimpleResult = { ok: true } | { ok: false; message: string };

export type AssetInput = {
  name: string;
  category: AssetCategory;
  product_code?: string; // opsional, merujuk ke products.code (migrasi 123)
  received_on: string;
  location: string;
  holder: string;
  holder_id?: string; // pemegang karyawan ("" = bukan karyawan); tidak diisi = tidak diubah (mis. impor Excel)
  value: number;
  useful_life_months: number;
  reference: string;
  notes: string;
  // Paket C (migrasi 111): perangkat IoT, SIM/kuota, & kepemilikan (opsional agar impor Excel lama tetap jalan).
  device_uid?: string;
  connection_type?: ConnectionType | "";
  sim_number?: string;
  sim_operator?: string;
  data_plan_expires_on?: string;
  data_plan_payer?: DataPlanPayer | "";
  ownership_type?: OwnershipType | "";
  // Migrasi 124: Garansi (+6 bln otomatis), IMEI, vendor pemasang (HSP), & kolom bebas perangkat.
  imei?: string;
  warranty_expires_on?: string;
  vendor_name?: string;
  custom_fields?: AssetCustomField[];
};

function revalidateAsset(id?: string) {
  revalidatePath("/aset");
  revalidatePath("/");
  if (id) {
    revalidatePath(`/aset/${id}`);
    revalidatePath(`/aset/${id}/lampiran`);
  }
}

// Serah terima aset baru atau ubah data aset (TechOps / Finance / BDS / Admin). Status hanya lewat changeAssetStatus.
export async function saveAsset(
  input: AssetInput,
  id: string | null,
  attachments?: ModuleAttachmentInput[],
): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (attachments !== undefined && attachments.length > 0) {
    const check = await precheckModuleAttachments(attachments, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const baseRow = {
    name: input.name.trim(),
    category: input.category,
    received_on: input.received_on,
    location: input.location.trim() || null,
    holder: input.holder.trim() || null,
    ...(input.holder_id === undefined ? {} : { holder_id: input.holder_id || null }),
    value: input.value > 0 ? input.value : null,
    useful_life_months: input.useful_life_months > 0 ? input.useful_life_months : null,
    reference: input.reference.trim() || null,
    notes: input.notes.trim() || null,
  };
  if (!baseRow.name) return { ok: false, message: "Nama aset belum diisi." };
  if (!(baseRow.category in ASSET_CATEGORIES)) return { ok: false, message: "Pilih kategori aset." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseRow.received_on) || baseRow.received_on > todayJakarta()) {
    return { ok: false, message: "Tanggal serah terima belum diisi atau di masa depan." };
  }

  const hasIotPayload =
    input.device_uid !== undefined ||
    input.connection_type !== undefined ||
    input.sim_number !== undefined ||
    input.data_plan_expires_on !== undefined ||
    input.ownership_type !== undefined;

  const hasWarrantyPayload =
    input.imei !== undefined ||
    input.warranty_expires_on !== undefined ||
    input.vendor_name !== undefined ||
    input.custom_fields !== undefined;

  const hasProductPayload = input.product_code !== undefined;
  const productCode = input.product_code?.trim() || null;

  const iotRow: Record<string, unknown> = {};
  if (hasIotPayload) {
    const exp = input.data_plan_expires_on?.trim() || null;
    if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) {
      return { ok: false, message: "Tanggal habis paket data tidak valid." };
    }
    iotRow.device_uid = input.device_uid?.trim() || null;
    iotRow.connection_type = isConnectionType(input.connection_type) ? input.connection_type : null;
    iotRow.sim_number = input.sim_number?.trim() || null;
    iotRow.sim_operator = input.sim_operator?.trim() || null;
    iotRow.data_plan_expires_on = exp;
    iotRow.data_plan_payer = isDataPlanPayer(input.data_plan_payer) ? input.data_plan_payer : null;
    iotRow.ownership_type = isOwnershipType(input.ownership_type) ? input.ownership_type : null;
  }

  const warrantyRow: Record<string, unknown> = {};
  if (hasWarrantyPayload) {
    const wExp = input.warranty_expires_on?.trim() || null;
    if (wExp && !/^\d{4}-\d{2}-\d{2}$/.test(wExp)) {
      return { ok: false, message: "Tanggal habis garansi tidak valid." };
    }
    if (input.imei !== undefined) warrantyRow.imei = input.imei.trim() || null;
    if (input.warranty_expires_on !== undefined) warrantyRow.warranty_expires_on = wExp;
    if (input.vendor_name !== undefined) warrantyRow.vendor_name = input.vendor_name.trim() || null;
    if (input.custom_fields !== undefined) warrantyRow.custom_fields = normalizeCustomFields(input.custom_fields);
  }

  const productRow: Record<string, unknown> = hasProductPayload ? { product_code: productCode } : {};
  const row = { ...baseRow, ...iotRow, ...productRow, ...warrantyRow };
  const supabase = await createClient();
  const runWrite = async (payload: Record<string, unknown>) =>
    id
      ? await supabase.from("assets").update(payload).eq("id", id).select("id, code")
      : await supabase.from("assets").insert(payload).select("id, code");

  let { data, error } = await runWrite(row);
  if (error && error.code === "42703" && (hasIotPayload || hasProductPayload || hasWarrantyPayload)) {
    const missingWarranty = /(imei|warranty_expires_on|vendor_name|custom_fields)/i.test(error.message ?? "");
    if (missingWarranty) {
      const usedWarranty =
        Boolean(warrantyRow.imei) ||
        Boolean(warrantyRow.warranty_expires_on) ||
        Boolean(warrantyRow.vendor_name) ||
        (Array.isArray(warrantyRow.custom_fields) && warrantyRow.custom_fields.length > 0);
      if (usedWarranty) {
        return {
          ok: false,
          message: "Kolom Garansi/IMEI/Vendor/Kolom Bebas belum tersedia di database. Jalankan migrasi 124 di Supabase terlebih dahulu.",
        };
      }
      const retry = await runWrite({ ...baseRow, ...iotRow, ...productRow });
      data = retry.data;
      error = retry.error;
    }
    if (error && error.code === "42703" && /product_code/i.test(error.message ?? "")) {
      if (productCode) {
        return {
          ok: false,
          message: "Kolom Produk / Model belum tersedia di database. Jalankan migrasi 123 di Supabase terlebih dahulu.",
        };
      }
      const retry = await runWrite({ ...baseRow, ...iotRow });
      data = retry.data;
      error = retry.error;
    }
    if (error && error.code === "42703" && hasIotPayload) {
      const usedIot = Object.values(iotRow).some((v) => v !== null);
      if (usedIot) {
        return {
          ok: false,
          message: "Kolom perangkat IoT/SIM belum tersedia di database. Jalankan migrasi 111 di Supabase terlebih dahulu.",
        };
      }
      const retry = await runWrite(baseRow);
      data = retry.data;
      error = retry.error;
    }
  }
  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };
  if (!data?.length) return { ok: false, message: "Hanya TechOps, Finance, BDS, atau Admin yang bisa mengubah data aset." };
  const savedId = data[0].id as string;
  const savedCode = (data[0].code as string | null) ?? null;

  if (attachments !== undefined) {
    const folderTitle = [savedCode, row.name].filter(Boolean).join(" - ") || savedId;
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "asset",
      recordId: savedId,
      purpose: "proof",
      list: attachments,
      replace: true,
      folderTitle,
    });
    if (!syncRes.ok) {
      revalidateAsset(savedId);
      return { ok: false, message: `Data aset tersimpan, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
  }

  revalidateAsset(savedId);
  return { ok: true, id: savedId };
}

// Kelola foto / dokumen umum aset langsung dari halaman detail aset.
export async function saveAssetAttachments(
  id: string,
  list: ModuleAttachmentInput[],
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageAssets(me)) {
    return { ok: false, message: "Hanya TechOps, Finance, BDS, atau Admin yang boleh mengubah dokumen aset." };
  }
  const check = await precheckModuleAttachments(list, me.id);
  if (!check.ok) return check;

  const supabase = await createClient();
  const { data: asset } = await supabase.from("assets").select("id, code, name").eq("id", id).maybeSingle();
  if (!asset) return { ok: false, message: "Aset tidak ditemukan." };

  const folderTitle = [asset.code, asset.name].filter(Boolean).join(" - ") || id;
  const syncRes = await syncModuleAttachments(supabase, {
    employeeId: me.id,
    module: "asset",
    recordId: id,
    purpose: "proof",
    list,
    replace: true,
    folderTitle,
  });
  if (!syncRes.ok) return syncRes;

  revalidateAsset(id);
  return { ok: true };
}

export async function changeAssetStatus(
  id: string,
  to: string,
  note: string,
  data: Record<string, unknown> | null,
): Promise<SimpleResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_asset_status", { p_id: id, p_to: to, p_note: note.trim() || null, p_data: data });
  if (error) return { ok: false, message: error.message };
  revalidateAsset(id);
  return { ok: true };
}

export async function addAssetLog(
  id: string,
  action: "maintenance" | "opname" | "note",
  note: string,
  doneOn: string,
  attachments?: ModuleAttachmentInput[],
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!note.trim()) return { ok: false, message: "Keterangan wajib diisi." };

  const attList = attachments ?? [];
  if (attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return check;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_asset_log", { p_id: id, p_action: action, p_note: note.trim(), p_done_on: doneOn || null });
  if (error) return { ok: false, message: error.message };

  if (attList.length > 0) {
    const [assetRes, evRes] = await Promise.all([
      supabase.from("assets").select("code, name").eq("id", id).maybeSingle(),
      supabase
        .from("asset_events")
        .select("id")
        .eq("asset_id", id)
        .eq("actor", me.id)
        .eq("action", action)
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const eventId = evRes.data?.id as number | undefined;
    const purpose = eventId ? `event:${eventId}` : `event:${doneOn || todayJakarta()}`;
    const actionLabel = action === "maintenance" ? "Pemeliharaan" : action === "opname" ? "Opname" : "Catatan";
    const folderTitle =
      [assetRes.data?.code, actionLabel, assetRes.data?.name].filter(Boolean).join(" - ") || `${actionLabel} ${id}`;
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "asset",
      recordId: id,
      purpose,
      list: attList,
      replace: true,
      folderTitle,
    });
    if (!syncRes.ok) {
      revalidateAsset(id);
      return { ok: false, message: `Catatan aset tersimpan, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
  }

  revalidateAsset(id);
  return { ok: true };
}

// Catat riwayat tukar komponen / nomor seri part pada aset (migrasi 124).
export async function addAssetComponentSwap(input: {
  assetId: string;
  swappedOn: string;
  componentName: string;
  oldSerial?: string;
  newSerial?: string;
  vendorName?: string;
  ticketId?: string;
  note?: string;
}): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageAssets(me)) {
    return { ok: false, message: "Hanya TechOps, Finance, BDS, atau Admin yang boleh mencatat tukar komponen." };
  }
  const comp = input.componentName.trim();
  if (!comp) return { ok: false, message: "Nama komponen wajib diisi." };
  const date = input.swappedOn.trim() || todayJakarta();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayJakarta()) {
    return { ok: false, message: "Tanggal tukar komponen tidak valid atau di masa depan." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("asset_component_swaps").insert({
    asset_id: input.assetId,
    swapped_on: date,
    component_name: comp,
    old_serial: input.oldSerial?.trim() || null,
    new_serial: input.newSerial?.trim() || null,
    vendor_name: input.vendorName?.trim() || null,
    ticket_id: input.ticketId?.trim() || null,
    note: input.note?.trim() || null,
    created_by: me.id,
  });

  if (error) {
    if (error.code === "42P01") {
      return {
        ok: false,
        message: "Tabel riwayat tukar komponen belum tersedia. Jalankan migrasi 124 di Supabase terlebih dahulu.",
      };
    }
    return { ok: false, message: `Gagal menyimpan riwayat komponen: ${error.message}` };
  }

  revalidateAsset(input.assetId);
  if (input.ticketId) revalidatePath(`/penjualan/tiket/${input.ticketId}`);
  return { ok: true };
}

export async function deleteAssetComponentSwap(assetId: string, swapId: number): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageAssets(me)) {
    return { ok: false, message: "Hanya TechOps, Finance, BDS, atau Admin yang boleh menghapus riwayat komponen." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("asset_component_swaps")
    .delete()
    .eq("id", swapId)
    .eq("asset_id", assetId);

  if (error) return { ok: false, message: `Gagal menghapus: ${error.message}` };
  revalidateAsset(assetId);
  return { ok: true };
}

// ---------- Impor Excel: aset (ekspor-ubah-impor massal) ----------
// Memakai saveAsset yang sama dengan form; hak ubah dijaga database (TechOps/Finance/BDS/admin). Status & hapus tidak bisa lewat file.

export async function fetchAssetsForSheet(ids: string[]): Promise<{ ok: true; assets: Asset[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const list = [...new Set(ids.filter(Boolean))];
  const supabase = await createClient();
  const assets: Asset[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const { data, error } = await supabase.from("assets").select(ASSET_COLUMNS).in("id", list.slice(i, i + 100));
    if (error) return { ok: false, message: `Gagal memuat aset: ${error.message}` };
    assets.push(...(data as unknown as Record<string, unknown>[]).map(toAsset));
  }
  return { ok: true, assets };
}

export async function applyAssetSheet(ops: AssetSheetOp[]): Promise<{ ok: true; results: ApplyResult[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (ops.length > 25) return { ok: false, message: "Terlalu banyak sekaligus (maks. 25 per kiriman)." };
  const def = assetSheetDef();
  const cur = await fetchAssetsForSheet(ops.filter((o) => o.id).map((o) => o.id));
  if (!cur.ok) return cur;
  const byId = new Map(cur.assets.map((a) => [a.id, a]));
  const kindOf = (col: string) => def.columns.find((c) => c.header === col)?.kind ?? "text";

  const results = await Promise.all(
    ops.map(async (op): Promise<ApplyResult> => {
      const res = (status: ApplyResult["status"], message: string): ApplyResult => ({ id: op.id, line: op.line, label: op.label, status, message });
      try {
        let v: RowValues;
        if (op.op === "add") {
          v = {};
          for (const c of def.columns) v[c.header] = c.kind === "bool" ? "Tidak" : "";
        } else {
          const a = byId.get(op.id);
          if (!a) return res("skipped", "Aset sudah tidak ada atau tidak bisa Anda lihat.");
          v = rowValues(def, a);
          const stale = op.changes.find((ch) => !sameValue(kindOf(ch.col), v[ch.col] ?? "", ch.from));
          if (stale) return res("skipped", `Bentrok: kolom ${stale.col} sudah berubah di aplikasi sejak pratinjau.`);
        }
        for (const ch of op.changes) v[ch.col] = ch.to;
        const parsed = assetInputFromValues(v);
        if (!("input" in parsed)) return res("failed", parsed.problems.join(" "));
        const r = await saveAsset(parsed.input, op.op === "add" ? null : op.id);
        if (!r.ok) return res(r.message.includes("Hanya TechOps") ? "skipped" : "failed", r.message);
        return res("ok", op.op === "add" ? "Ditambahkan." : "Diubah.");
      } catch (e) {
        return res("failed", e instanceof Error ? e.message : "Kesalahan tak terduga.");
      }
    }),
  );
  return { ok: true, results };
}
