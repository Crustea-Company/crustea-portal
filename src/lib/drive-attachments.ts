// Pembantu server untuk menautkan dan membersihkan katalog drive_uploads lintas 6 modul.
// HANYA untuk kode server.

import { groupDriveFilesIntoSubfolder, trashGoogleDriveFile } from "@/lib/gdrive";
import { buildFolderSegments, sanitizeSegment, type DriveModule } from "@/lib/gdrive-rules";
import { todayJakarta } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/service";

const DRIVE_FILE_URL_RE =
  /\/api\/drive\/file\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[?#].*)?$/i;

export function extractDriveUploadIdFromUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = value.trim().match(DRIVE_FILE_URL_RE);
  return m ? m[1] : null;
}

// Periksa bahwa semua uploadId benar milik karyawan tersebut dan belum dihapus.
export async function verifyOwnedDriveUploads(
  uploadIds: string[],
  employeeId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const unique = [...new Set(uploadIds.filter(Boolean))];
  if (unique.length === 0) return { ok: true };

  const svc = createServiceClient();
  if (!svc) return { ok: false, message: "Konfigurasi server belum lengkap (SUPABASE_SECRET_KEY)." };

  const { data, error } = await svc
    .from("drive_uploads")
    .select("id, uploaded_by, status")
    .in("id", unique);
  if (error) return { ok: false, message: `Gagal memverifikasi lampiran: ${error.message}` };

  const found = new Map((data ?? []).map((r) => [r.id as string, r]));
  for (const id of unique) {
    const row = found.get(id);
    if (!row || row.status === "trashed") {
      return { ok: false, message: "Salah satu file yang diunggah sudah tidak tersedia. Silakan unggah ulang." };
    }
    if (row.uploaded_by !== employeeId) {
      return { ok: false, message: "Lampiran tidak valid (bukan milik pengunggah)." };
    }
  }
  return { ok: true };
}

// Tandai file di drive_uploads sebagai terikat ke satu transaksi agar tidak dibersihkan sebagai file sementara
// dan aturan RLS modul bisa mengecek izin bacanya.
export async function markDriveUploadsAttached(input: {
  uploadIds: string[];
  module: DriveModule;
  recordId: string;
  purpose: string;
}): Promise<void> {
  const unique = [...new Set(input.uploadIds.filter(Boolean))];
  if (unique.length === 0) return;

  const svc = createServiceClient();
  if (!svc) return;

  await svc
    .from("drive_uploads")
    .update({
      status: "attached",
      module: input.module,
      record_id: input.recordId,
      purpose: input.purpose,
    })
    .in("id", unique)
    .neq("status", "trashed");
}

// Jika sebuah transaksi memiliki > 1 file Google Drive untuk kategori yang sama,
// kelompokkan otomatis ke dalam 1 sub-folder khusus di Google Drive (mis. "RB-2026-0042 - Beli Pakan").
export async function groupAttachedUploadsIfMultiple(input: {
  module: DriveModule;
  recordId: string;
  purpose: string;
  sublabel?: string | null;
  folderTitle: string;
}): Promise<void> {
  // Dokumen pipeline penjualan sudah langsung ditempatkan di folder khusus
  // "Penjualan / Tahun / [No. Lead - Customer] / [Tahap]", jadi tidak perlu sub-folder tambahan lagi.
  if (input.module === "sales_lead") return;

  const svc = createServiceClient();
  if (!svc) return;

  const { data } = await svc
    .from("drive_uploads")
    .select("id, drive_file_id")
    .eq("module", input.module)
    .eq("record_id", input.recordId)
    .eq("purpose", input.purpose)
    .eq("status", "attached");

  const rows = data ?? [];
  if (rows.length < 2) return;

  const parentSegments = buildFolderSegments({
    module: input.module,
    dateYmd: todayJakarta(),
    sublabel: input.sublabel,
    purpose: input.purpose,
  });
  const subfolderName = sanitizeSegment(input.folderTitle, "Lampiran", 65);
  const res = await groupDriveFilesIntoSubfolder({
    driveFileIds: rows.map((r) => r.drive_file_id as string),
    parentSegments,
    subfolderName,
  });
  if (res.ok) {
    await svc
      .from("drive_uploads")
      .update({ folder_path: res.folderPath })
      .in(
        "id",
        rows.map((r) => r.id as string),
      );
  }
}

// Pindahkan daftar file Google Drive ke Trash (Sampah) dan tandai status = 'trashed'.
export async function trashDriveUploadsByIds(uploadIds: string[]): Promise<void> {
  const unique = [...new Set(uploadIds.filter(Boolean))];
  if (unique.length === 0) return;

  const svc = createServiceClient();
  if (!svc) return;

  const { data } = await svc
    .from("drive_uploads")
    .select("id, drive_file_id, status")
    .in("id", unique)
    .neq("status", "trashed");

  const nowIso = new Date().toISOString();
  await Promise.all(
    (data ?? []).map(async (row) => {
      const res = await trashGoogleDriveFile(row.drive_file_id as string);
      if (res.ok) {
        await svc
          .from("drive_uploads")
          .update({ status: "trashed", trashed_at: nowIso })
          .eq("id", row.id);
      }
    }),
  );
}
