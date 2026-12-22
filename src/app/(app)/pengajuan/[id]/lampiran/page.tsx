import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { formatBytesId } from "@/lib/gdrive-rules";
import {
  BUCKET,
  KIND_LABEL,
  canSeeAllRequests,
  type RequestFile,
  type RequestKind,
} from "@/lib/requests";

export const metadata: Metadata = { title: "Folder Lampiran Pengajuan - Crustea Portal" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ bagian?: string }>;

const SECTION_LABEL: Record<string, string> = {
  semua: "Semua Lampiran",
  bukti: "Bukti & Dokumen",
  proof: "Bukti Pengajuan",
  document: "Dokumen Pengadaan",
  transfer: "Bukti Transfer",
  report: "FPTD & Laporan Misi",
};

const PURPOSE_BADGE: Record<RequestFile["purpose"], string> = {
  proof: "Bukti",
  document: "Dokumen PO/GRN",
  transfer: "Bukti Transfer",
  report: "FPTD & Laporan",
};

function detectKind(name: string, mimeType: string | null): "image" | "pdf" | "video" | "other" {
  const mime = (mimeType ?? "").toLowerCase();
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return "image";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("video/") || ["mp4", "mov", "webm", "3gp"].includes(ext)) return "video";
  return "other";
}

export default async function PengajuanLampiranFolderPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const me = (await getCurrentEmployee())!;
  const { id } = await params;
  const { bagian } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [reqRes, fileRes] = await Promise.all([
    supabase
      .from("requests")
      .select("id, kind, number, title, created_at, requester:employees!requests_requester_id_fkey(full_name)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("request_files")
      .select("id, kind, purpose, path, url, name, size_bytes, drive_upload_id")
      .eq("request_id", id)
      .order("created_at"),
  ]);

  const req = reqRes.data as unknown as {
    id: string;
    kind: RequestKind;
    number: string;
    title: string;
    created_at: string;
    requester: { full_name: string } | null;
  } | null;
  if (!req) notFound();

  const files = (fileRes.data ?? []) as RequestFile[];
  const legacyPaths = files
    .filter((f) => f.kind === "file" && f.path && !f.drive_upload_id)
    .map((f) => f.path as string);
  const driveIds = files.filter((f) => Boolean(f.drive_upload_id)).map((f) => f.drive_upload_id as string);

  const [signedRes, driveMetaRes] = await Promise.all([
    legacyPaths.length ? supabase.storage.from(BUCKET).createSignedUrls(legacyPaths, 3600) : Promise.resolve(null),
    driveIds.length
      ? supabase.from("drive_uploads").select("id, mime_type, folder_path").in("id", driveIds)
      : Promise.resolve(null),
  ]);

  const signedMap = new Map<string, string>();
  for (const s of signedRes?.data ?? []) if (s.path && s.signedUrl) signedMap.set(s.path, s.signedUrl);

  const mimeMap = new Map<string, { mime_type: string | null; folder_path: string | null }>();
  for (const m of driveMetaRes?.data ?? []) {
    mimeMap.set(m.id as string, {
      mime_type: (m.mime_type as string | null) ?? null,
      folder_path: (m.folder_path as string | null) ?? null,
    });
  }

  const enriched = files.map((f) => {
    const href =
      f.kind === "link"
        ? f.url
        : f.drive_upload_id
          ? `/api/drive/file/${f.drive_upload_id}`
          : (signedMap.get(f.path ?? "") ?? null);
    const meta = f.drive_upload_id ? mimeMap.get(f.drive_upload_id) : undefined;
    return {
      ...f,
      href,
      isDrive: Boolean(f.drive_upload_id),
      mimeType: meta?.mime_type ?? null,
      folderPath: meta?.folder_path ?? null,
    };
  });

  const activeSection = bagian && bagian in SECTION_LABEL ? bagian : "semua";
  const shown = enriched.filter((f) => {
    if (activeSection === "semua") return true;
    if (activeSection === "bukti") return f.purpose !== "transfer";
    return f.purpose === activeSection;
  });

  const driveFolders = [...new Set(shown.map((f) => f.folderPath).filter(Boolean))] as string[];
  const availablePurposes = [...new Set(enriched.map((f) => f.purpose))];
  const showReviewBack = canSeeAllRequests(me);

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/pengajuan/${req.id}`} className="font-medium text-brand-700 hover:underline">
            ← Detail pengajuan
          </Link>
          {showReviewBack && (
            <Link href="/pengajuan/review" className="text-slate-600 hover:text-brand-700 hover:underline">
              Meja Kerja Finance
            </Link>
          )}
        </div>
        <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800">
          Privat · Akses Internal Portal
        </span>
      </div>

      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-logo-leaf">
          Folder Lampiran · {KIND_LABEL[req.kind]}
        </p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">
          {req.number} — {req.title}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Pemohon: <strong className="text-slate-800">{req.requester?.full_name ?? "-"}</strong> ·{" "}
          {formatDate(req.created_at.slice(0, 10))} · <strong>{shown.length} lampiran</strong>
        </p>
        {driveFolders.length > 0 && (
          <p className="mt-1.5 text-xs text-slate-500">
            Arsip di Google Drive perusahaan:{" "}
            <span className="font-mono text-slate-700">Crustea Portal/{driveFolders[0]}</span>
          </p>
        )}

        {availablePurposes.length > 1 && (
          <nav className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 text-xs">
            {(["semua", "bukti", ...availablePurposes] as string[])
              .filter((v, i, arr) => arr.indexOf(v) === i)
              .map((key) => {
                const count =
                  key === "semua"
                    ? enriched.length
                    : key === "bukti"
                      ? enriched.filter((f) => f.purpose !== "transfer").length
                      : enriched.filter((f) => f.purpose === key).length;
                return (
                  <Link
                    key={key}
                    href={key === "semua" ? `/pengajuan/${req.id}/lampiran` : `/pengajuan/${req.id}/lampiran?bagian=${key}`}
                    className={`rounded-lg px-2.5 py-1.5 font-medium ${
                      activeSection === key
                        ? "bg-brand-700 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {SECTION_LABEL[key] ?? key} ({count})
                  </Link>
                );
              })}
          </nav>
        )}
      </header>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Tidak ada lampiran di bagian ini.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {shown.map((f, idx) => {
            const mediaKind = f.kind === "link" ? "other" : detectKind(f.name, f.mimeType);
            return (
              <article
                key={f.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                        #{idx + 1} · {PURPOSE_BADGE[f.purpose]}
                      </span>
                      {f.size_bytes ? (
                        <span className="text-xs text-slate-500">{formatBytesId(f.size_bytes)}</span>
                      ) : null}
                    </div>
                    <p className="mt-1 truncate text-sm font-semibold text-slate-900" title={f.name}>
                      {f.name}
                    </p>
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
                    {f.isDrive && f.href && (
                      <a
                        href={`${f.href}?unduh=1`}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Unduh
                      </a>
                    )}
                  </div>
                </div>

                {/* Area pratinjau langsung di dalam folder portal */}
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
