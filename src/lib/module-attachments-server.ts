// Pembantu server untuk membaca, menyinkronkan, dan membersihkan lampiran di tabel module_attachments.
// HANYA untuk kode server.

import type { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import {
  groupAttachedUploadsIfMultiple,
  markDriveUploadsAttached,
  trashDriveUploadsByIds,
  verifyOwnedDriveUploads,
} from "@/lib/drive-attachments";
import {
  planModuleAttachmentSync,
  validateModuleAttachments,
  type ModuleAttachmentInput,
  type ModuleAttachmentModule,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const MODULE_ATTACHMENT_COLUMNS =
  "id, module, record_id, purpose, kind, drive_upload_id, url, name, mime_type, size_bytes, uploaded_by, created_at";

// Muat lampiran dari module_attachments untuk satu atau banyak record_id (otomatis di-chunk per 150 id).
export async function loadModuleAttachments(
  supabase: Supabase,
  input: {
    module: ModuleAttachmentModule;
    recordIds: string[];
    purpose?: string;
  },
): Promise<ModuleAttachmentRow[]> {
  const unique = [...new Set(input.recordIds.filter(Boolean))];
  if (unique.length === 0) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 150) {
    chunks.push(unique.slice(i, i + 150));
  }

  const results = await Promise.all(
    chunks.map(async (ids) => {
      let query = supabase
        .from("module_attachments")
        .select(MODULE_ATTACHMENT_COLUMNS)
        .eq("module", input.module)
        .in("record_id", ids)
        .order("created_at");
      if (input.purpose) query = query.eq("purpose", input.purpose);
      const { data } = await query;
      return (data ?? []) as unknown as ModuleAttachmentRow[];
    }),
  );

  return results.flat();
}

// Kelompokkan array lampiran berdasarkan record_id (dengan bentuk Record biasa agar aman dikirim ke komponen klien).
export function groupAttachmentsByRecord(rows: ModuleAttachmentRow[]): Record<string, ModuleAttachmentRow[]> {
  const out: Record<string, ModuleAttachmentRow[]> = {};
  for (const row of rows) {
    const bucket = out[row.record_id];
    if (bucket) bucket.push(row);
    else out[row.record_id] = [row];
  }
  return out;
}

// Validasi awal sebelum menulis transaksi induk agar error gagal cepat (sebelum insert/update utama).
export async function precheckModuleAttachments(
  list: ModuleAttachmentInput[],
  employeeId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const err = validateModuleAttachments(list);
  if (err) return { ok: false, message: err };

  const driveIds = list
    .filter((a): a is Extract<ModuleAttachmentInput, { kind: "gdrive" }> => a.kind === "gdrive")
    .map((a) => a.drive_upload_id);
  if (driveIds.length === 0) return { ok: true };

  // Cek kepemilikan hanya untuk upload baru yang masih pending (atau milik sendiri);
  // untuk edit record yang lampirannya diunggah orang lain sebelumnya, tetap diizinkan bila sudah tersimpan di module_attachments.
  const svc = createServiceClient();
  if (!svc) return { ok: false, message: "Konfigurasi server belum lengkap (SUPABASE_SECRET_KEY)." };
  const { data: existingMeta } = await svc
    .from("drive_uploads")
    .select("id, status, uploaded_by")
    .in("id", driveIds);
  const metaMap = new Map((existingMeta ?? []).map((r) => [r.id as string, r]));
  const needOwnerCheck: string[] = [];
  for (const id of driveIds) {
    const row = metaMap.get(id);
    if (!row || row.status === "trashed") {
      return { ok: false, message: "Salah satu file yang diunggah sudah tidak tersedia. Silakan unggah ulang." };
    }
    if (row.status === "pending") needOwnerCheck.push(id);
  }
  if (needOwnerCheck.length > 0) {
    return verifyOwnedDriveUploads(needOwnerCheck, employeeId);
  }
  return { ok: true };
}

// Sinkronkan lampiran di module_attachments untuk (module, recordId, purpose):
// hapus yang dibuang (dan pindahkan ke Trash Drive), tambah yang baru, tandai attached,
// dan kelompokkan otomatis ke 1 sub-folder di Drive apabila > 1 file Drive.
export async function syncModuleAttachments(
  supabase: Supabase,
  input: {
    employeeId: string;
    module: ModuleAttachmentModule;
    recordId: string;
    purpose: string;
    list: ModuleAttachmentInput[];
    replace?: boolean;
    sublabel?: string | null;
    folderTitle: string;
  },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const validationErr = validateModuleAttachments(input.list);
  if (validationErr) return { ok: false, message: validationErr };

  const { data: existingData, error: readErr } = await supabase
    .from("module_attachments")
    .select("id, kind, drive_upload_id, url")
    .eq("module", input.module)
    .eq("record_id", input.recordId)
    .eq("purpose", input.purpose);
  if (readErr) return { ok: false, message: readErr.message };

  const existing = (existingData ?? []) as {
    id: string;
    kind: "gdrive" | "link";
    drive_upload_id: string | null;
    url: string | null;
  }[];

  const plan = planModuleAttachmentSync(existing, input.list, input.replace ?? true);

  const newDriveIds = plan.add
    .filter((a): a is Extract<ModuleAttachmentInput, { kind: "gdrive" }> => a.kind === "gdrive")
    .map((a) => a.drive_upload_id);

  if (newDriveIds.length > 0) {
    const own = await verifyOwnedDriveUploads(newDriveIds, input.employeeId);
    if (!own.ok) return own;
  }

  // Ambil metadata akurat (mime_type, size_bytes, name) dari drive_uploads untuk baris baru.
  const driveMeta = new Map<string, { name: string; mime_type: string; size_bytes: number }>();
  if (newDriveIds.length > 0) {
    const svc = createServiceClient();
    if (svc) {
      const { data: metaRows } = await svc
        .from("drive_uploads")
        .select("id, name, mime_type, size_bytes")
        .in("id", newDriveIds);
      for (const m of metaRows ?? []) {
        driveMeta.set(m.id as string, {
          name: String(m.name ?? "lampiran"),
          mime_type: String(m.mime_type ?? "application/octet-stream"),
          size_bytes: Number(m.size_bytes ?? 0),
        });
      }
    }
  }

  if (plan.removeIds.length > 0) {
    const { error: delErr } = await supabase.from("module_attachments").delete().in("id", plan.removeIds);
    if (delErr) {
      return {
        ok: false,
        message: delErr.message.includes("row-level")
          ? "Anda tidak berhak menghapus salah satu lampiran."
          : delErr.message,
      };
    }
    if (plan.removeDriveUploadIds.length > 0) {
      await trashDriveUploadsByIds(plan.removeDriveUploadIds);
    }
  }

  if (plan.add.length > 0) {
    const { error: insErr } = await supabase.from("module_attachments").insert(
      plan.add.map((a) => {
        if (a.kind === "gdrive") {
          const meta = driveMeta.get(a.drive_upload_id);
          return {
            module: input.module,
            record_id: input.recordId,
            purpose: input.purpose,
            kind: "gdrive",
            drive_upload_id: a.drive_upload_id,
            name: meta?.name ?? a.name,
            mime_type: meta?.mime_type ?? a.mime_type ?? null,
            size_bytes: meta?.size_bytes ?? a.size_bytes ?? null,
          };
        }
        return {
          module: input.module,
          record_id: input.recordId,
          purpose: input.purpose,
          kind: "link",
          url: a.url.trim(),
          name: (a.name ?? "").trim() || a.url.trim(),
        };
      }),
    );
    if (insErr) {
      return {
        ok: false,
        message: insErr.message.includes("row-level")
          ? "Anda tidak berhak menambahkan lampiran di bagian ini."
          : insErr.message,
      };
    }

    if (newDriveIds.length > 0) {
      await markDriveUploadsAttached({
        uploadIds: newDriveIds,
        module: input.module,
        recordId: input.recordId,
        purpose: input.purpose,
      });

      await groupAttachedUploadsIfMultiple({
        module: input.module,
        recordId: input.recordId,
        purpose: input.purpose,
        sublabel: input.sublabel,
        folderTitle: input.folderTitle,
      });
    }
  }

  return { ok: true };
}

// Bersihkan semua lampiran module_attachments + pindahkan file Drive ke Trash saat entri induk dihapus.
export async function trashModuleAttachmentsForRecord(
  module: ModuleAttachmentModule,
  recordId: string,
  purpose?: string,
): Promise<void> {
  const svc = createServiceClient();
  if (!svc) return;

  let query = svc
    .from("module_attachments")
    .select("id, drive_upload_id")
    .eq("module", module)
    .eq("record_id", recordId);
  if (purpose) query = query.eq("purpose", purpose);

  const { data } = await query;
  const rows = data ?? [];
  if (rows.length === 0) return;

  const ids = rows.map((r) => r.id as string);
  const driveIds = rows.map((r) => r.drive_upload_id as string | null).filter((x): x is string => Boolean(x));

  await svc.from("module_attachments").delete().in("id", ids);
  if (driveIds.length > 0) {
    await trashDriveUploadsByIds(driveIds);
  }
}
