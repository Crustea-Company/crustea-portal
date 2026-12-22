"use client";

// Pembantu sisi browser untuk mengunggah file ke /api/drive/upload (dengan progress bar)
// dan menghapus file sementara yang belum disimpan ke transaksi.

import { compressImage } from "@/lib/upload";
import { validateDriveFile, type DriveModule } from "@/lib/gdrive-rules";

export type UploadedDriveFile = {
  id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  folder_path: string;
  url: string; // /api/drive/file/<id>
};

export type DriveUploadResult =
  | { ok: true; upload: UploadedDriveFile }
  | { ok: false; message: string };

const DRIVE_FILE_URL_RE = /\/api\/drive\/file\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[?#].*)?$/i;

export function extractDriveUploadId(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = value.trim().match(DRIVE_FILE_URL_RE);
  return m ? m[1] : null;
}

export async function uploadFileToDriveClient(
  rawFile: File,
  opts: {
    module: DriveModule;
    purpose?: string;
    sublabel?: string | null;
    recordId?: string | null;
    onProgress?: (percent: number) => void;
  },
): Promise<DriveUploadResult> {
  // Foto kamera HP (JPEG/PNG/WebP) otomatis diperkecil dulu agar cepat dan hemat kuota Drive.
  const ready = await compressImage(rawFile);
  const check = validateDriveFile({ name: ready.name, size: ready.size, type: ready.type });
  if (!check.ok) return { ok: false, message: check.message };

  const form = new FormData();
  form.append("file", ready, ready.name);
  form.append("module", opts.module);
  if (opts.purpose) form.append("purpose", opts.purpose);
  if (opts.sublabel) form.append("sublabel", opts.sublabel);
  if (opts.recordId) form.append("recordId", opts.recordId);

  return new Promise<DriveUploadResult>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/drive/upload");
    xhr.responseType = "json";

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable || !opts.onProgress) return;
      // 0..95% untuk pengiriman dari browser ke server; 95..100% saat server meneruskan ke Google Drive.
      const pct = Math.min(95, Math.max(1, Math.round((ev.loaded / ev.total) * 95)));
      opts.onProgress(pct);
    };

    xhr.onload = () => {
      opts.onProgress?.(100);
      const data = xhr.response as { ok?: boolean; upload?: UploadedDriveFile; message?: string } | null;
      if (xhr.status >= 200 && xhr.status < 300 && data?.ok && data.upload) {
        resolve({ ok: true, upload: data.upload });
        return;
      }
      if (xhr.status === 413) {
        resolve({
          ok: false,
          message: `Ukuran "${ready.name}" melebihi batas server. Perkecil file atau tempel sebagai link.`,
        });
        return;
      }
      resolve({
        ok: false,
        message: data?.message || `Gagal mengunggah "${ready.name}" (kode ${xhr.status}).`,
      });
    };

    xhr.onerror = () => {
      resolve({ ok: false, message: `Koneksi terputus saat mengunggah "${ready.name}". Silakan coba lagi.` });
    };

    xhr.ontimeout = () => {
      resolve({ ok: false, message: `Waktu unggah "${ready.name}" habis. Coba lagi dengan koneksi lebih stabil.` });
    };

    xhr.timeout = 120_000;
    xhr.send(form);
  });
}

// Hapus file sementara (belum disimpan ke transaksi) agar langsung masuk Sampah Google Drive.
export async function deletePendingDriveUpload(uploadId: string): Promise<void> {
  try {
    await fetch(`/api/drive/file/${encodeURIComponent(uploadId)}`, { method: "DELETE" });
  } catch {
    // Jika jaringan sedang putus, pembersihan berkala akan membereskan file sementara > 24 jam.
  }
}
