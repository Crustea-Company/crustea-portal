import Link from "next/link";
import { formatBytesId } from "@/lib/gdrive-rules";
import {
  isLegacyUrlCovered,
  moduleAttachmentHref,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";

// Daftar lampiran untuk 5 modul non-Pengajuan (Pengiriman, Project Management, Log Kerja, Aset, KPI).
// Otomatis menggabungkan baris dari module_attachments + link lama (legacyUrl) tanpa duplikasi,
// dan menampilkan tombol "📁 Buka Folder / Galeri" apabila ada > 1 lampiran.
export default function ModuleAttachmentList({
  attachments,
  legacyUrl,
  legacyLabel = "Buka link",
  folderHref,
  emptyText = "-",
  compact = false,
}: {
  attachments: ModuleAttachmentRow[];
  legacyUrl?: string | null;
  legacyLabel?: string;
  folderHref?: string;
  emptyText?: string;
  compact?: boolean;
}) {
  const cleanLegacy = (legacyUrl ?? "").trim();
  const showLegacy = Boolean(cleanLegacy && !isLegacyUrlCovered(cleanLegacy, attachments));
  const totalCount = attachments.length + (showLegacy ? 1 : 0);

  if (totalCount === 0) {
    return <span className={compact ? "text-xs text-slate-400" : "text-sm text-slate-500"}>{emptyText}</span>;
  }

  return (
    <div className="flex flex-col gap-1.5">
      {folderHref && totalCount > 1 && (
        <div>
          <Link
            href={folderHref}
            className={`inline-flex items-center gap-1.5 rounded-lg border border-brand-600 bg-brand-50 font-semibold text-brand-800 hover:bg-brand-100 ${
              compact ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
            }`}
          >
            <span aria-hidden>📁</span>
            <span>Buka Folder / Galeri ({totalCount} file)</span>
          </Link>
        </div>
      )}
      <ul className="flex flex-col gap-1">
        {attachments.map((att) => {
          const href = moduleAttachmentHref(att);
          const isDrive = att.kind === "gdrive" && Boolean(att.drive_upload_id);
          const badge =
            att.kind === "link" ? "Link" : (att.name.split(".").pop()?.slice(0, 6) ?? "File");
          return (
            <li
              key={att.id}
              className={`flex flex-wrap items-center gap-1.5 ${compact ? "text-xs" : "text-sm"}`}
            >
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                {badge}
              </span>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 truncate font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
                >
                  {att.name}
                </a>
              ) : (
                <span className="min-w-0 truncate text-slate-500">{att.name}</span>
              )}
              {isDrive && att.size_bytes ? (
                <span className="text-[11px] text-slate-400">({formatBytesId(att.size_bytes)})</span>
              ) : null}
              {isDrive && href && (
                <a
                  href={`${href}?unduh=1`}
                  className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  Unduh
                </a>
              )}
            </li>
          );
        })}
        {showLegacy && (
          <li className={`flex flex-wrap items-center gap-1.5 ${compact ? "text-xs" : "text-sm"}`}>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
              Link
            </span>
            {/^https?:\/\//i.test(cleanLegacy) || cleanLegacy.startsWith("/api/drive/file/") ? (
              <a
                href={cleanLegacy}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 truncate font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
              >
                {legacyLabel}
              </a>
            ) : (
              <span className="min-w-0 break-all text-slate-700">{cleanLegacy}</span>
            )}
          </li>
        )}
      </ul>
    </div>
  );
}
