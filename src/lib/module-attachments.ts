// Helper bersama untuk tabel module_attachments (5 modul non-Pengajuan: Pengiriman, Proyek, Log Kerja, Aset, KPI).
// Aman diimpor baik dari browser ("use client") maupun server.

import type { AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { DRIVE_MAX_FILES_PER_SECTION, type DriveModule } from "@/lib/gdrive-rules";

export type ModuleAttachmentModule = Exclude<DriveModule, "request">;

export type ModuleAttachmentRow = {
  id: string;
  module: ModuleAttachmentModule;
  record_id: string;
  purpose: string;
  kind: "gdrive" | "link";
  drive_upload_id: string | null;
  url: string | null;
  name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by?: string | null;
  created_at?: string;
};

export type ModuleAttachmentInput =
  | {
      kind: "gdrive";
      id?: string;
      drive_upload_id: string;
      name: string;
      mime_type?: string | null;
      size_bytes?: number | null;
    }
  | {
      kind: "link";
      id?: string;
      url: string;
      name?: string;
    };

export type StoredModuleAttachment = {
  id: string;
  kind: "gdrive" | "link";
  drive_upload_id: string | null;
  url: string | null;
};

export type ModuleAttachmentSyncPlan = {
  removeIds: string[];
  removeDriveUploadIds: string[];
  add: ModuleAttachmentInput[];
};

const DRIVE_FILE_PATH_RE =
  /\/api\/drive\/file\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[?#].*)?$/i;

// UUID deterministik khusus untuk tabel ber-PK integer (kpi_items) agar cocok dengan record_id (uuid)
// pada module_attachments dan drive_uploads tanpa perlu migrasi database tambahan.
export function kpiItemRecordUuid(kpiItemId: number): string {
  const safe = Number.isFinite(kpiItemId) && kpiItemId > 0 ? Math.trunc(kpiItemId) : 0;
  const hex = safe.toString(16).padStart(12, "0").slice(-12);
  return `00000000-0000-4000-8000-${hex}`;
}

export function extractDriveIdFromHref(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = value.trim().match(DRIVE_FILE_PATH_RE);
  return m ? m[1].toLowerCase() : null;
}

export function moduleAttachmentHref(row: Pick<ModuleAttachmentRow, "kind" | "drive_upload_id" | "url">): string | null {
  if (row.kind === "gdrive" && row.drive_upload_id) {
    return `/api/drive/file/${row.drive_upload_id}`;
  }
  return row.url ?? null;
}

export function detectAttachmentMediaKind(
  name: string,
  mimeType: string | null | undefined,
): "image" | "pdf" | "video" | "other" {
  const mime = (mimeType ?? "").toLowerCase();
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return "image";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("video/") || ["mp4", "mov", "webm", "3gp"].includes(ext)) return "video";
  return "other";
}

// Konversi baris database module_attachments (plus opsional 1 link lama yang belum masuk tabel) ke item form FileOrLinkInput.
export function moduleAttachmentsToFormItems(
  rows: ModuleAttachmentRow[],
  employeeId: string,
  legacyUrl?: string | null,
): AttachmentItem[] {
  const items: AttachmentItem[] = rows.map((r) =>
    r.kind === "gdrive" && r.drive_upload_id
      ? {
          key: r.id,
          kind: "file",
          id: r.id,
          path: `${employeeId}/gdrive/${r.drive_upload_id}`,
          name: r.name,
          size_bytes: Number(r.size_bytes ?? 0),
          drive_upload_id: r.drive_upload_id,
        }
      : {
          key: r.id,
          kind: "link",
          id: r.id,
          url: r.url ?? "",
          name: r.name || r.url || "Link",
        },
  );

  const cleanLegacy = (legacyUrl ?? "").trim();
  if (cleanLegacy && /^https?:\/\//i.test(cleanLegacy) && !isLegacyUrlCovered(cleanLegacy, rows)) {
    items.push({
      key: `legacy-${cleanLegacy}`,
      kind: "link",
      url: cleanLegacy,
      name: cleanLegacy,
    });
  }
  return items;
}

// Konversi daftar item dari komponen FileOrLinkInput menjadi daftar input siap kirim ke Server Action.
export function formItemsToModuleAttachments(items: AttachmentItem[]): ModuleAttachmentInput[] {
  const result: ModuleAttachmentInput[] = [];
  for (const item of items) {
    if (item.kind === "file" && item.drive_upload_id) {
      result.push({
        kind: "gdrive",
        id: item.id,
        drive_upload_id: item.drive_upload_id,
        name: item.name,
        size_bytes: item.size_bytes,
      });
    } else if (item.kind === "link" && item.url.trim()) {
      result.push({
        kind: "link",
        id: item.id,
        url: item.url.trim(),
        name: item.name.trim() || item.url.trim(),
      });
    }
  }
  return result;
}

// Cek apakah sebuah URL lama (kolom text seperti nota_url, handover_url, proof, link)
// sudah tercakup oleh salah satu lampiran di module_attachments (menghindari tampilan ganda).
export function isLegacyUrlCovered(
  legacyUrl: string | null | undefined,
  rows: Pick<ModuleAttachmentRow, "kind" | "drive_upload_id" | "url">[],
): boolean {
  const clean = (legacyUrl ?? "").trim();
  if (!clean) return true;
  const legacyDriveId = extractDriveIdFromHref(clean);
  for (const r of rows) {
    if (r.kind === "link" && (r.url ?? "").trim() === clean) return true;
    if (legacyDriveId && r.kind === "gdrive" && (r.drive_upload_id ?? "").toLowerCase() === legacyDriveId) {
      return true;
    }
  }
  return false;
}

// Validasi dasar daftar lampiran sebelum disimpan ke server.
export function validateModuleAttachments(list: ModuleAttachmentInput[]): string | null {
  if (list.length > DRIVE_MAX_FILES_PER_SECTION) {
    return `Maksimal ${DRIVE_MAX_FILES_PER_SECTION} lampiran per bagian.`;
  }
  for (const item of list) {
    if (item.kind === "link") {
      if (!/^https?:\/\/\S+$/i.test(item.url.trim())) {
        return `Link tidak valid (harus diawali http:// atau https://): ${item.url}`;
      }
    } else if (!item.drive_upload_id.trim()) {
      return "Lampiran file Google Drive tidak valid.";
    }
  }
  return null;
}

// Tentukan baris mana yang harus dihapus & ditambahkan agar klik berulang tidak menduplikasi data
// dan file Google Drive yang dibuang ikut ditandai untuk dipindahkan ke Trash.
export function planModuleAttachmentSync(
  existing: StoredModuleAttachment[],
  incoming: ModuleAttachmentInput[],
  replace = true,
): ModuleAttachmentSyncPlan {
  const keyOf = (item: { kind: "gdrive" | "link"; drive_upload_id?: string | null; url?: string | null }) =>
    item.kind === "gdrive"
      ? `g:${(item.drive_upload_id ?? "").trim().toLowerCase()}`
      : `l:${(item.url ?? "").trim()}`;

  const keepIds = new Set<string>();
  const seenKeys = new Set<string>();
  const existingByKey = new Map<string, StoredModuleAttachment>();
  for (const row of existing) {
    existingByKey.set(keyOf(row), row);
  }

  const add: ModuleAttachmentInput[] = [];
  for (const item of incoming) {
    const k = keyOf(item);
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);

    const matched = existingByKey.get(k);
    if (matched) {
      keepIds.add(matched.id);
    } else {
      add.push(item);
    }
  }

  const removeIds: string[] = [];
  const removeDriveUploadIds: string[] = [];
  if (replace) {
    for (const row of existing) {
      if (!keepIds.has(row.id)) {
        removeIds.push(row.id);
        if (row.kind === "gdrive" && row.drive_upload_id) {
          removeDriveUploadIds.push(row.drive_upload_id);
        }
      }
    }
  }

  return { removeIds, removeDriveUploadIds, add };
}
