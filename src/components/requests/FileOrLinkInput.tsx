"use client";

import { useRef, useState } from "react";
import { MAX_FILES, type AttachmentInput } from "@/lib/requests";
import { randomId, uploadRequestFile } from "@/lib/upload";
import { DRIVE_FILE_ACCEPT, formatBytesId, type DriveModule } from "@/lib/gdrive-rules";
import { deletePendingDriveUpload, uploadFileToDriveClient } from "@/lib/drive-client";

// Satu lampiran di form: file baru (legacy), file yang sudah terunggah (Google Drive atau Storage lama), atau link.
export type AttachmentItem =
  | { key: string; kind: "new-file"; file: File }
  | {
      key: string;
      kind: "file";
      id?: string;
      path: string;
      name: string;
      size_bytes: number;
      drive_upload_id?: string | null;
    }
  | { key: string; kind: "link"; id?: string; url: string; name: string };

export type UploadContext = {
  module: DriveModule;
  purpose?: string;
  sublabel?: string | null;
  recordId?: string | null;
  employeeId: string;
};

type UploadingRow = {
  key: string;
  name: string;
  percent: number;
  index: number;
  total: number;
  startedAt: number;
};

// Postel's Law: terima link tanpa "https://" (mis. drive.google.com/...) dan lengkapi otomatis.
function normalizeLinkInput(raw: string): { url: string; autoPrefixed: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return { url: trimmed, autoPrefixed: false };
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(trimmed)) {
    return { url: `https://${trimmed}`, autoPrefixed: true };
  }
  return null;
}

function formatEtaLabel(percent: number, startedAt: number): string {
  if (percent >= 95) return "Menyimpan ke Drive…";
  const elapsedMs = Date.now() - startedAt;
  if (percent >= 15 && elapsedMs >= 400) {
    const remainSec = Math.max(1, Math.round(((elapsedMs / percent) * (100 - percent)) / 1000));
    if (remainSec < 60) return `${percent}% · ~${remainSec} detik lagi`;
    const remainMin = Math.ceil(remainSec / 60);
    return `${percent}% · ~${remainMin} menit lagi`;
  }
  return `${percent}%`;
}

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const compactInputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

// Dipanggil saat form dikirim: kembalikan daftar lampiran siap simpan ke server.
export async function resolveAttachments(
  items: AttachmentItem[],
  employeeId: string,
): Promise<{ ok: true; list: AttachmentInput[] } | { ok: false; message: string }> {
  const list: AttachmentInput[] = [];
  for (const item of items) {
    if (item.kind === "new-file") {
      const res = await uploadRequestFile(item.file, employeeId);
      if (!res.ok) return res;
      list.push({ kind: "file", path: res.path, name: res.name, size_bytes: res.size_bytes });
    } else if (item.kind === "file") {
      list.push({
        kind: "file",
        id: item.id,
        path: item.path,
        name: item.name,
        size_bytes: item.size_bytes,
        ...(item.drive_upload_id ? { drive_upload_id: item.drive_upload_id } : {}),
      });
    } else {
      list.push({ kind: "link", id: item.id, url: item.url, name: item.name });
    }
  }
  return { ok: true, list };
}

// Komponen lampiran terpadu: Unggah File langsung ke Google Drive (dengan kompresi foto & progress bar)
// ATAU tempel link eksternal, maks. 10 lampiran.
export default function FileOrLinkInput({
  items,
  onChange,
  compact = false,
  uploadContext,
  maxFiles = MAX_FILES,
  onUploadingChange,
}: {
  items: AttachmentItem[];
  onChange: (items: AttachmentItem[]) => void;
  compact?: boolean;
  uploadContext?: UploadContext;
  maxFiles?: number;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState<UploadingRow[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const activeCount = items.length + uploading.length;
  const full = activeCount >= maxFiles;

  function updateUploading(updater: (prev: UploadingRow[]) => UploadingRow[]) {
    setUploading((prev) => {
      const next = updater(prev);
      onUploadingChange?.(next.length > 0);
      return next;
    });
  }

  const trimmedLink = link.trim();
  const normalizedLink = normalizeLinkInput(link);
  const linkInlineError =
    trimmedLink.length > 0 && !normalizedLink
      ? "Format link belum valid (contoh: https://drive.google.com/... atau docs.google.com/...)."
      : "";

  function addLink() {
    if (!trimmedLink) return;
    if (!normalizedLink) {
      setError("Format link belum valid (contoh: https://drive.google.com/...).");
      return;
    }
    setError("");
    onChange([
      ...itemsRef.current,
      { key: randomId(), kind: "link", url: normalizedLink.url, name: normalizedLink.url },
    ]);
    setLink("");
  }

  async function handleFilesPicked(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || !uploadContext) return;
    setError("");
    const picked = Array.from(fileList);
    if (fileInputRef.current) fileInputRef.current.value = "";

    const remaining = maxFiles - (itemsRef.current.length + uploading.length);
    if (remaining <= 0) {
      setError(`Maksimal ${maxFiles} lampiran.`);
      return;
    }

    const toProcess = picked.slice(0, remaining);
    if (picked.length > remaining) {
      setError(`Hanya ${remaining} file pertama yang diunggah karena batas maksimal ${maxFiles} lampiran.`);
    }

    // Unggah berurutan agar koneksi HP stabil dan progres per file + sisa waktu terbaca jelas.
    let current = itemsRef.current;
    const totalCount = toProcess.length;
    for (let i = 0; i < totalCount; i++) {
      const file = toProcess[i];
      const rowKey = randomId();
      const startedAt = Date.now();
      updateUploading((prev) => [
        ...prev,
        { key: rowKey, name: file.name, percent: 5, index: i + 1, total: totalCount, startedAt },
      ]);

      const res = await uploadFileToDriveClient(file, {
        module: uploadContext.module,
        purpose: uploadContext.purpose,
        sublabel: uploadContext.sublabel,
        recordId: uploadContext.recordId,
        onProgress: (percent) => {
          updateUploading((prev) => prev.map((u) => (u.key === rowKey ? { ...u, percent } : u)));
        },
      });

      updateUploading((prev) => prev.filter((u) => u.key !== rowKey));

      if (!res.ok) {
        setError(res.message);
        continue;
      }

      const newItem: AttachmentItem = {
        key: randomId(),
        kind: "file",
        path: `${uploadContext.employeeId}/gdrive/${res.upload.id}`,
        name: res.upload.name,
        size_bytes: res.upload.size_bytes,
        drive_upload_id: res.upload.id,
      };
      current = [...current, newItem];
      itemsRef.current = current;
      onChange(current);
    }
  }

  function handleRemove(item: AttachmentItem) {
    onChange(itemsRef.current.filter((i) => i.key !== item.key));
    // File Google Drive yang belum disimpan ke database (belum punya id) langsung dibersihkan ke Sampah Drive.
    if (item.kind === "file" && !item.id && item.drive_upload_id) {
      void deletePendingDriveUpload(item.drive_upload_id);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {/* Daftar lampiran yang sudah ditambahkan */}
      {items.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {items.map((item) => {
            const name = item.kind === "new-file" ? item.file.name : item.name;
            const meta =
              item.kind === "new-file"
                ? formatBytesId(item.file.size) +
                  (/^image\/(jpeg|png|webp)$/.test(item.file.type) ? " · akan dikompres" : "")
                : item.kind === "file"
                  ? `${formatBytesId(item.size_bytes)}${item.drive_upload_id ? " · Google Drive" : ""}`
                  : "Link";
            const previewHref =
              item.kind === "link"
                ? item.url
                : item.kind === "file" && item.drive_upload_id
                  ? `/api/drive/file/${item.drive_upload_id}`
                  : null;
            return (
              <li
                key={item.key}
                className={`flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 ${
                  compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-sm"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-800">{name}</span>
                  <span className="text-xs text-slate-500">{meta}</span>
                </span>
                {previewHref && (
                  <a
                    href={previewHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                  >
                    Lihat
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleRemove(item)}
                  className="shrink-0 rounded px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  Hapus
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Progres file yang sedang diunggah */}
      {uploading.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {uploading.map((u) => (
            <li
              key={u.key}
              className="rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2 text-xs text-brand-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">
                  {u.total > 1 ? `Mengunggah ${u.index} dari ${u.total}: ` : "Mengunggah: "}
                  {u.name}
                </span>
                <span className="shrink-0 tabular-nums font-semibold">
                  {formatEtaLabel(u.percent, u.startedAt)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-brand-100">
                <div
                  className="h-full rounded-full bg-brand-600 transition-all duration-150"
                  style={{ width: `${u.percent}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Tombol unggah file (langsung ke Google Drive perusahaan) */}
      {uploadContext && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={DRIVE_FILE_ACCEPT}
            disabled={full}
            onChange={(e) => void handleFilesPicked(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            disabled={full}
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1.5 rounded-lg border border-brand-600 bg-brand-50 font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50 ${
              compact ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-sm"
            }`}
          >
            <span aria-hidden>📎</span>
            <span>{uploading.length > 0 ? "Sedang mengunggah…" : "Unggah File / Ambil Foto"}</span>
          </button>
          <span className="text-xs text-slate-500">Foto, PDF, Office, video (maks. 25 MB/file)</span>
        </div>
      )}

      {/* Opsi tempel link tetap tersedia berdampingan */}
      <div className="flex gap-2">
        <input
          type="text"
          inputMode="url"
          value={link}
          disabled={full}
          onChange={(e) => {
            setLink(e.target.value);
            if (error) setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addLink();
            }
          }}
          aria-invalid={Boolean(linkInlineError)}
          placeholder={uploadContext ? "Atau tempel link (Google Docs, Drive, dll.)" : "Tempel link (Google Drive, dll.)"}
          className={`min-w-0 flex-1 ${compact ? compactInputClass : inputClass} ${
            linkInlineError ? "border-red-400 focus:border-red-500 focus:ring-red-500/20" : ""
          }`}
        />
        <button
          type="button"
          onClick={addLink}
          disabled={full || !normalizedLink}
          className={`shrink-0 rounded-lg border border-slate-300 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 ${
            compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-sm"
          }`}
        >
          Tambah
        </button>
      </div>
      {linkInlineError && <p className="text-xs text-red-700">{linkInlineError}</p>}
      {!linkInlineError && normalizedLink?.autoPrefixed && (
        <p className="truncate text-xs text-brand-700">{normalizedLink.url}</p>
      )}
      <p className="text-xs text-slate-500">
        Maksimal {maxFiles} lampiran.
        {uploadContext
          ? " File unggahan disimpan privat di Drive perusahaan (foto kamera otomatis diperkecil)."
          : " Pastikan link bisa dibuka oleh F&A (Google Drive: Bagikan → Siapa saja yang memiliki link)."}
      </p>
      {error && <p className={compact ? "text-xs text-red-700" : "text-sm text-red-700"}>{error}</p>}
    </div>
  );
}
