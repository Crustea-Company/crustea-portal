import Link from "next/link";
import { formatBytesId } from "@/lib/gdrive-rules";
import type { RequestFile } from "@/lib/requests";

export type ViewFile = RequestFile & { href: string | null };

// Daftar lampiran untuk dibaca (file Google Drive lewat /api/drive/file/[id], file lama lewat Storage).
export default function RequestFileList({
  files,
  folderHref,
}: {
  files: ViewFile[];
  folderHref?: string;
}) {
  if (files.length === 0) return <p className="text-sm text-slate-500">Tidak ada lampiran.</p>;
  return (
    <div className="flex flex-col gap-2">
      {folderHref && files.length > 0 && (
        <div>
          <Link
            href={folderHref}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-600 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
          >
            <span aria-hidden>📁</span>
            <span>Buka galeri lampiran ({files.length} lampiran)</span>
          </Link>
        </div>
      )}
      <ul className="flex flex-col gap-1.5">
        {files.map((f) => {
          const isDrive = Boolean(f.href && f.href.startsWith("/api/drive/file/"));
          const badge = f.kind === "link" ? "Link" : (f.name.split(".").pop()?.slice(0, 6) ?? "File");
          return (
            <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-slate-600">
                {badge}
              </span>
              {f.href ? (
                <a
                  href={f.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 truncate font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
                >
                  {f.name}
                </a>
              ) : (
                <span className="min-w-0 truncate text-slate-500">{f.name} (tidak bisa dibuka)</span>
              )}
              {f.kind === "file" && f.size_bytes ? (
                <span className="text-xs text-slate-400">({formatBytesId(f.size_bytes)})</span>
              ) : null}
              {isDrive && f.href && (
                <a
                  href={`${f.href}?unduh=1`}
                  className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  Unduh
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
