import Link from "next/link";
import { formatBytesId } from "@/lib/gdrive-rules";
import { detectAttachmentMediaKind } from "@/lib/module-attachments";

export type GalleryItem = {
  id: string;
  name: string;
  badge: string;
  href: string | null;
  kind: "gdrive" | "link";
  mimeType: string | null;
  sizeBytes: number | null;
  folderPath: string | null;
  subtitle?: string | null;
};

export type GalleryTab = {
  key: string;
  label: string;
  count: number;
  href: string;
};

// Tampilan halaman folder / galeri privat seragam untuk seluruh modul (Pengiriman, Project Management, dll.).
// Selalu berada di bawah route (app) yang dilindungi login karyawan + RLS drive_uploads.
export default function AttachmentGalleryView({
  backHref,
  backLabel,
  secondaryBackHref,
  secondaryBackLabel,
  eyebrow,
  title,
  meta,
  items,
  tabs,
  activeTab,
  emptyText = "Tidak ada lampiran di bagian ini.",
}: {
  backHref: string;
  backLabel: string;
  secondaryBackHref?: string;
  secondaryBackLabel?: string;
  eyebrow: string;
  title: string;
  meta: React.ReactNode;
  items: GalleryItem[];
  tabs?: GalleryTab[];
  activeTab?: string;
  emptyText?: string;
}) {
  const driveFolders = [...new Set(items.map((f) => f.folderPath).filter(Boolean))] as string[];

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={backHref} className="font-medium text-brand-700 hover:underline">
            ← {backLabel}
          </Link>
          {secondaryBackHref && secondaryBackLabel && (
            <Link href={secondaryBackHref} className="text-slate-600 hover:text-brand-700 hover:underline">
              {secondaryBackLabel}
            </Link>
          )}
        </div>
        <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800">
          Privat · Akses Internal Portal
        </span>
      </div>

      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-logo-leaf">{eyebrow}</p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-600">{meta}</p>
        {driveFolders.length > 0 && (
          <p className="mt-1.5 text-xs text-slate-500">
            Arsip di Google Drive perusahaan:{" "}
            <span className="font-mono text-slate-700">Crustea Portal/{driveFolders[0]}</span>
          </p>
        )}

        {tabs && tabs.length > 1 && (
          <nav className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 text-xs">
            {tabs.map((tab) => (
              <Link
                key={tab.key}
                href={tab.href}
                className={`rounded-lg px-2.5 py-1.5 font-medium ${
                  activeTab === tab.key
                    ? "bg-brand-700 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {tab.label} ({tab.count})
              </Link>
            ))}
          </nav>
        )}
      </header>

      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          {emptyText}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((f, idx) => {
            const mediaKind = f.kind === "link" ? "other" : detectAttachmentMediaKind(f.name, f.mimeType);
            const isDrive = f.kind === "gdrive" && Boolean(f.href?.startsWith("/api/drive/file/"));
            return (
              <article
                key={f.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                        #{idx + 1} · {f.badge}
                      </span>
                      {f.sizeBytes ? (
                        <span className="text-xs text-slate-500">{formatBytesId(f.sizeBytes)}</span>
                      ) : null}
                    </div>
                    <p className="mt-1 truncate text-sm font-semibold text-slate-900" title={f.name}>
                      {f.name}
                    </p>
                    {f.subtitle && <p className="mt-0.5 truncate text-xs text-slate-500">{f.subtitle}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {f.href && (
                      <a
                        href={f.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg bg-brand-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                      >
                        {f.kind === "link" ? "Buka Link ↗" : "Buka ↗"}
                      </a>
                    )}
                    {isDrive && f.href && (
                      <a
                        href={`${f.href}?unduh=1`}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Unduh
                      </a>
                    )}
                  </div>
                </div>

                {f.href && mediaKind === "image" && (
                  <a
                    href={f.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center bg-slate-50 p-2"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={f.href}
                      alt={f.name}
                      loading="lazy"
                      className="max-h-96 w-auto rounded-lg object-contain"
                    />
                  </a>
                )}

                {f.href && mediaKind === "pdf" && (
                  <div className="bg-slate-50 p-2">
                    <iframe
                      src={f.href}
                      title={f.name}
                      className="h-80 w-full rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                )}

                {f.href && mediaKind === "video" && (
                  <div className="bg-slate-950 p-2">
                    <video
                      controls
                      preload="metadata"
                      src={f.href}
                      className="max-h-96 w-full rounded-lg"
                    />
                  </div>
                )}

                {mediaKind === "other" && (
                  <div className="flex items-center justify-between bg-slate-50 px-4 py-5 text-xs text-slate-600">
                    <span>
                      {f.kind === "link"
                        ? "Tautan eksternal — klik Buka Link di kanan atas untuk membuka."
                        : "Dokumen file — klik Unduh atau Buka di kanan atas untuk melihat isinya."}
                    </span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
