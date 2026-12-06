"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState } from "react";
import RequestStatusBadge, { SlaLabel } from "@/components/requests/RequestStatusBadge";
import { ReviewPanel } from "@/app/(app)/pengajuan/[id]/ReviewPanel";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { KIND_LABEL, isOverdue, isUrgent, type RequestKind, type RequestStatus } from "@/lib/requests";
import {
  buildReviewWorkbook,
  computeReviewAccess,
  extractRequestSummary,
  filterAndSortReviewRows,
  friendlyLinkLabel,
  isSafeHttpUrl,
  partitionFiles,
  reviewExportFileName,
  type RequestSummary,
  type ReviewActor,
  type ReviewRequestFile,
  type ReviewRequestRow,
  type ReviewSortDir,
  type ReviewSortKey,
} from "@/lib/request-review-export";
import { download } from "@/lib/xlsx-core";

type ViewMode = "table" | "cards";
const VIEW_KEY = "crustea_review_view";

const PURPOSE_TAG: Record<ReviewRequestFile["purpose"], string> = {
  proof: "",
  transfer: "Transfer",
  report: "Laporan",
  document: "Dokumen",
};

type SortChoice = {
  value: string;
  label: string;
  by: ReviewSortKey;
  dir: ReviewSortDir;
};

const SORT_CHOICES: SortChoice[] = [
  { value: "default", label: "Urutan antrean (bawaan)", by: "default", dir: "asc" },
  { value: "date:desc", label: "Tanggal terbaru", by: "date", dir: "desc" },
  { value: "date:asc", label: "Tanggal terlama", by: "date", dir: "asc" },
  { value: "amount:desc", label: "Nominal terbesar", by: "amount", dir: "desc" },
  { value: "amount:asc", label: "Nominal terkecil", by: "amount", dir: "asc" },
  { value: "sla:asc", label: "Batas SLA terdekat", by: "sla", dir: "asc" },
  { value: "requester:asc", label: "Pemohon (A–Z)", by: "requester", dir: "asc" },
  { value: "requester:desc", label: "Pemohon (Z–A)", by: "requester", dir: "desc" },
  { value: "kind:asc", label: "Jenis pengajuan (A–Z)", by: "kind", dir: "asc" },
];

const selectClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export type StatusOption = { value: RequestStatus; label: string; count: number };
export type KindOption = { value: RequestKind | ""; label: string };

function SortHeader({
  label,
  sortKey,
  current,
  dir,
  onSort,
  align = "left",
}: {
  label: string;
  sortKey: Exclude<ReviewSortKey, "default">;
  current: ReviewSortKey;
  dir: ReviewSortDir;
  onSort: (k: Exclude<ReviewSortKey, "default">) => void;
  align?: "left" | "right";
}) {
  const active = current === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={`inline-flex items-center gap-1 font-semibold hover:text-brand-800 ${
        align === "right" ? "justify-end" : "justify-start"
      } ${active ? "text-brand-800" : "text-slate-600"}`}
    >
      <span>{label}</span>
      <span className="text-[11px] leading-none" aria-hidden>
        {active ? (dir === "asc" ? "↑" : "↓") : "↕"}
      </span>
    </button>
  );
}

function FileLinks({ files, requestId }: { files: ReviewRequestFile[] | null | undefined; requestId: string }) {
  const { proofAndDocs, transfer } = partitionFiles(files);
  const all = [...proofAndDocs, ...transfer];
  if (all.length === 0) return <span className="text-xs text-slate-400">–</span>;

  // Beri nomor urut (#1, #2) bila ada lebih dari satu link berlabel sama (mis. beberapa Folder Google Drive).
  const baseLabels = all.map((f) => friendlyLinkLabel(f.name, f.url));
  const totals = new Map<string, number>();
  for (const lbl of baseLabels) totals.set(lbl, (totals.get(lbl) ?? 0) + 1);
  const seen = new Map<string, number>();

  return (
    <ul className="flex min-w-0 flex-col gap-1 text-xs">
      {all.map((f, idx) => {
        const tag = PURPOSE_TAG[f.purpose];
        const base = baseLabels[idx];
        const count = totals.get(base) ?? 1;
        const seq = (seen.get(base) ?? 0) + 1;
        seen.set(base, seq);
        const label = count > 1 ? `${base} #${seq}` : base;

        if (f.kind === "link" && isSafeHttpUrl(f.url)) {
          return (
            <li key={f.id} className="min-w-0">
              <a
                href={f.url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex max-w-full items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 font-medium text-brand-800 hover:bg-brand-100 hover:underline"
                title={f.url}
              >
                {tag && (
                  <span className="shrink-0 rounded bg-white/80 px-1 py-0.2 text-[10px] font-semibold text-slate-600">
                    {tag}
                  </span>
                )}
                <span className="min-w-0 truncate">{label}</span>
                <span className="shrink-0 text-[10px]" aria-hidden>
                  ↗
                </span>
              </a>
            </li>
          );
        }
        return (
          <li key={f.id} className="min-w-0">
            <Link
              href={`/pengajuan/${requestId}`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 hover:bg-slate-200 hover:text-brand-800"
              title="File tersimpan di portal — klik untuk membuka lewat halaman detail"
            >
              {tag && (
                <span className="shrink-0 rounded bg-white px-1 text-[10px] font-semibold text-slate-600">{tag}</span>
              )}
              <span className="min-w-0 truncate">{label}</span>
              <span className="shrink-0 text-[10px] text-slate-400">(detail)</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// Isi lengkap saat baris tabel atau kartu di-expand: rel tree di kiri untuk shrink kapan saja, seluruh detail, lampiran, dan panel Tindakan Peninjau seragam.
function ExpandedReviewBody({
  row: r,
  summary: s,
  actor,
  today,
  copiedId,
  onCopyAccount,
  onCollapse,
  showMetaBlock = false,
}: {
  row: ReviewRequestRow;
  summary: RequestSummary;
  actor: ReviewActor;
  today: string;
  copiedId: string | null;
  onCopyAccount: (id: string, account: string) => void;
  onCollapse: () => void;
  showMetaBlock?: boolean;
}) {
  const access = computeReviewAccess(actor, r);
  const { proofAndDocs, transfer } = partitionFiles(r.files);
  const hasFiles = proofAndDocs.length > 0 || transfer.length > 0;

  return (
    <div className="flex items-stretch gap-2.5 text-xs" onClick={(e) => e.stopPropagation()}>
      {/* Rel tree di sebelah kiri: klik di bagian mana saja (atas–bawah) untuk shrink/tutup kartu atau baris */}
      <button
        type="button"
        onClick={onCollapse}
        title="Tutup rincian"
        aria-label={`Tutup rincian ${r.number}`}
        className="group flex w-6 shrink-0 flex-col items-center pt-0.5 focus:outline-none"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300 bg-white font-mono text-xs leading-none text-slate-600 shadow-2xs transition-colors group-hover:border-brand-600 group-hover:bg-brand-50 group-hover:text-brand-800 group-focus-visible:ring-2 group-focus-visible:ring-brand-600/30">
          −
        </span>
        <span className="mt-1 w-0.5 flex-1 rounded-full bg-slate-200 transition-colors group-hover:bg-brand-600" />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        {/* Info ringkas tambahan (khusus mode Kartu, atau jika ada rekening/proyek/lampiran) */}
        {(showMetaBlock || r.project_label || s.account || hasFiles) && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs">
            {showMetaBlock && s.relevantDate && (
              <div>
                <span className="text-slate-500">{s.relevantDateLabel}: </span>
                <span className="font-medium text-slate-900">{formatDate(s.relevantDate)}</span>
              </div>
            )}
            {r.project_label && (
              <div>
                <span className="text-slate-500">Proyek: </span>
                <span className="font-semibold text-brand-800">{r.project_label}</span>
              </div>
            )}
            {s.counterparty && showMetaBlock && (
              <div>
                <span className="text-slate-500">Penerima / tujuan: </span>
                <span className="font-medium text-slate-900">{s.counterparty}</span>
              </div>
            )}
            {s.account && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500">Rekening / VA / QRIS:</span>
                <span className="break-all font-mono font-semibold text-slate-900">{s.account}</span>
                <button
                  type="button"
                  onClick={() => onCopyAccount(r.id, s.account)}
                  className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:border-brand-600 hover:text-brand-800"
                >
                  {copiedId === r.id ? "Tersalin" : "Salin"}
                </button>
              </div>
            )}
            {r.paid_on && (
              <div>
                <span className="text-slate-500">Tanggal transfer: </span>
                <span className="font-medium text-slate-900">{formatDate(r.paid_on)}</span>
              </div>
            )}
            {showMetaBlock && (
              <div className="w-full pt-1">
                <span className="mb-1 block text-slate-500">Lampiran / bukti:</span>
                <FileLinks files={r.files} requestId={r.id} />
              </div>
            )}
          </div>
        )}

        {/* Seluruh rincian form */}
        {s.detailLines.length > 0 && (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
            {s.detailLines.map((item) => (
              <div key={item.label} className={item.value.includes("\n") || item.value.length > 90 ? "sm:col-span-2 lg:col-span-3" : ""}>
                <dt className="font-semibold text-slate-500">{item.label}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-slate-900">{item.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {/* Petunjuk khusus bila tahap pengadaan membutuhkan form khusus di halaman detail */}
        {(access.needsVendorChoiceOnDetail ||
          access.needsVendorCompareOnDetail ||
          (access.receiptMissing && r.kind === "procurement" && r.status === "paid")) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span>
              {access.needsVendorChoiceOnDetail
                ? "Tahap ini membutuhkan pemilihan vendor oleh Head F&A di halaman detail."
                : access.needsVendorCompareOnDetail
                  ? "Tahap ini membutuhkan pengisian perbandingan vendor oleh TechOps di halaman detail."
                  : "Untuk menandai pengadaan ini selesai, catat penerimaan barang ke Stok/Aset di halaman detail terlebih dahulu."}
            </span>
            <Link
              href={`/pengajuan/${r.id}`}
              className="shrink-0 rounded-lg bg-brand-700 px-3 py-1.5 font-semibold text-white hover:bg-brand-800"
            >
              Buka halaman detail →
            </Link>
          </div>
        )}

        {/* Panel Tindakan Peninjau langsung di tempat (ukuran font disamakan dengan detail) */}
        {access.mode && (
          <ReviewPanel
            id={r.id}
            status={r.status}
            employeeId={actor.id}
            today={today}
            kind={r.kind}
            mode={access.mode}
            advance={access.advance}
            canNote={access.canNote}
            manualSalesLines={access.manualSalesLines}
            receiptMissing={access.receiptMissing}
            compact
          />
        )}

        {/* Tautan cepat ke halaman detail & tombol tutup */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Link
            href={`/pengajuan/${r.id}`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-800"
          >
            Lihat halaman detail &amp; riwayat lengkap
          </Link>
          <a
            href={`/pengajuan/${r.id}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-brand-600 hover:text-brand-800"
          >
            Buka di tab baru ↗
          </a>
        </div>
      </div>
    </div>
  );
}

export default function ReviewBrowser({
  rows,
  status,
  kind,
  statusOptions,
  kindOptions,
  statusLabelText,
  kindLabelText,
  upcoming,
  archiveHidden,
  today,
  actor,
}: {
  rows: ReviewRequestRow[];
  status: RequestStatus;
  kind: RequestKind | "";
  statusOptions: StatusOption[];
  kindOptions: KindOption[];
  statusLabelText: string;
  kindLabelText: string;
  upcoming: number;
  archiveHidden: number;
  today: string;
  actor: ReviewActor;
}) {
  const router = useRouter();
  const [view, setView] = useState<ViewMode>("table");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<ReviewSortKey>("default");
  const [sortDir, setSortDir] = useState<ReviewSortDir>("asc");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Ingat pilihan tampilan terakhir; jika belum pernah memilih, HP otomatis pakai Kartu agar nyaman.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === "table" || saved === "cards") {
        setView(saved);
      } else if (window.innerWidth < 768) {
        setView("cards");
      }
    } catch {
      // Abaikan bila penyimpanan browser tidak tersedia.
    }
  }, []);

  const chooseView = (next: ViewMode) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Abaikan.
    }
  };

  const navigateFilter = (nextStatus: string, nextKind: string) => {
    const qs = new URLSearchParams({ status: nextStatus });
    if (nextKind) qs.set("jenis", nextKind);
    router.push(`/pengajuan/review?${qs.toString()}`);
  };

  const visible = useMemo(
    () => filterAndSortReviewRows(rows, query, sortBy, sortDir),
    [rows, query, sortBy, sortDir],
  );

  const summaries = useMemo(
    () => new Map(visible.map((r) => [r.id, extractRequestSummary(r)])),
    [visible],
  );

  const total = useMemo(() => visible.reduce((sum, r) => sum + r.amount, 0), [visible]);

  const sortSelectValue = sortBy === "default" ? "default" : `${sortBy}:${sortDir}`;
  const handleSortSelect = (val: string) => {
    const match = SORT_CHOICES.find((c) => c.value === val);
    if (match) {
      setSortBy(match.by);
      setSortDir(match.dir);
    }
  };

  const toggleSort = (k: Exclude<ReviewSortKey, "default">) => {
    if (sortBy === k) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(k);
      setSortDir(k === "amount" || k === "date" ? "desc" : "asc");
    }
  };

  const toggleRow = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allExpanded = visible.length > 0 && visible.every((r) => expanded.has(r.id));
  const toggleAllExpanded = () => {
    if (allExpanded) setExpanded(new Set());
    else setExpanded(new Set(visible.map((r) => r.id)));
  };

  const copyAccount = async (id: string, account: string) => {
    try {
      await navigator.clipboard.writeText(account);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      // Abaikan bila izin clipboard ditolak browser.
    }
  };

  const handleExport = async () => {
    if (visible.length === 0 || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const wb = await buildReviewWorkbook(visible, {
        statusLabel: statusLabelText,
        kindLabel: kindLabelText,
        query: query.trim(),
        exportedAt: formatDateTime(new Date().toISOString()),
        siteOrigin: typeof window !== "undefined" ? window.location.origin : "",
      });
      await download(wb, reviewExportFileName(status, kind, today));
    } catch {
      setExportError("Gagal menyiapkan file Excel. Coba klik lagi.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      {/* Baris filter dropdown: Status, Jenis, dan Urutkan (Sortir) */}
      <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Status
          <select
            value={status}
            onChange={(e) => navigateFilter(e.target.value, kind)}
            aria-label="Filter status pengajuan"
            className={selectClass}
          >
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} ({opt.count})
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Jenis pengajuan
          <select
            value={kind}
            onChange={(e) => navigateFilter(status, e.target.value)}
            aria-label="Filter jenis pengajuan"
            className={selectClass}
          >
            {kindOptions.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
          Urutkan
          <select
            value={SORT_CHOICES.some((c) => c.value === sortSelectValue) ? sortSelectValue : "default"}
            onChange={(e) => handleSortSelect(e.target.value)}
            aria-label="Urutkan daftar pengajuan"
            className={selectClass}
          >
            {SORT_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Bilah alat: cari cepat, pilih Tabel/Kartu, dan tombol Unduh Excel */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nomor, pemohon, judul, vendor, rekening, kategori..."
            aria-label="Cari pengajuan"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <div
          className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm"
          role="group"
          aria-label="Pilih tampilan daftar"
        >
          <button
            type="button"
            onClick={() => chooseView("table")}
            aria-pressed={view === "table"}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
              view === "table" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            Tabel
          </button>
          <button
            type="button"
            onClick={() => chooseView("cards")}
            aria-pressed={view === "cards"}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
              view === "cards" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            Kartu
          </button>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={exporting || visible.length === 0}
          className="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {exporting ? "Menyiapkan Excel..." : "Unduh Excel (.xlsx)"}
        </button>
      </div>

      {exportError && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{exportError}</p>
      )}

      {/* Baris ringkasan jumlah, total nominal, dan tombol buka/tutup semua */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
        <p>
          {query.trim() ? (
            <>
              Menampilkan <span className="font-semibold text-slate-900">{formatNumber(visible.length)}</span> dari{" "}
              {formatNumber(rows.length)} pengajuan
            </>
          ) : (
            <>{formatNumber(visible.length)} pengajuan</>
          )}
          {" · "}total <span className="font-semibold text-slate-900">Rp{formatNumber(total)}</span>
          {!query.trim() && upcoming > 0 && (
            <> · {upcoming} di antaranya (paling bawah) dinas/pengadaan yang masih di penugas, HR, head, atau TechOps</>
          )}
          {archiveHidden > 0 && (
            <>
              {" "}
              · menampilkan {formatNumber(rows.length)} terbaru, {formatNumber(archiveHidden)} yang lebih lama tidak
              ditampilkan
            </>
          )}
        </p>

        {visible.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-slate-500">
              Klik {view === "table" ? "baris" : "kartu"} mana saja untuk membuka rincian &amp; tindakan
            </span>
            <button
              type="button"
              onClick={toggleAllExpanded}
              className="font-semibold text-brand-700 hover:text-brand-800 hover:underline"
            >
              {allExpanded ? "Tutup semua" : "Buka semua"}
            </button>
          </div>
        )}
      </div>

      {/* Konten utama: Mode Tabel atau Mode Kartu (keduanya klik di mana saja untuk expand + tindakan langsung) */}
      {visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          {query.trim()
            ? `Tidak ada pengajuan yang cocok dengan "${query.trim()}".`
            : `Tidak ada pengajuan berstatus ${statusLabelText}.`}
        </p>
      ) : view === "cards" ? (
        <ul className="flex max-w-4xl flex-col gap-2.5">
          {visible.map((r) => {
            const s = summaries.get(r.id)!;
            const open = expanded.has(r.id);
            const overdue = isOverdue(r);
            const urgent = isUrgent(r);
            return (
              <li
                key={r.id}
                className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition-colors ${
                  open ? "border-brand-600" : overdue ? "border-red-300" : "border-slate-200 hover:border-brand-600/60"
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={open}
                  onClick={() => toggleRow(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleRow(r.id);
                    }
                  }}
                  className="flex cursor-pointer flex-col gap-1.5 p-4 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-xs leading-none ${
                        open
                          ? "border-brand-600 bg-brand-50 text-brand-800"
                          : "border-slate-300 bg-slate-50 text-slate-500"
                      }`}
                      aria-hidden
                    >
                      {open ? "−" : "+"}
                    </span>
                    <span className="font-mono font-semibold text-slate-700">{r.number}</span>
                    <span>· {KIND_LABEL[r.kind]}</span>
                    {r.requester && (
                      <span>
                        · {r.requester.full_name}
                        {r.dept_code ? ` (${r.dept_code})` : ""}
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-1.5">
                      {urgent && (
                        <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
                          Segera
                        </span>
                      )}
                      <RequestStatusBadge status={r.status} kind={r.kind} />
                    </span>
                  </div>
                  <p className="font-medium text-slate-900">{r.title}</p>
                  {s.categoryOrInfo && <p className="line-clamp-1 text-xs text-slate-500">{s.categoryOrInfo}</p>}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-semibold tabular-nums text-brand-800">Rp{formatNumber(r.amount)}</span>
                    <span className="text-xs text-slate-500">
                      Diajukan {formatDate((r.submitted_at ?? r.created_at).slice(0, 10))}
                    </span>
                    <span className="ml-auto">
                      <SlaLabel slaDue={r.sla_due} />
                    </span>
                  </div>
                </div>

                {open && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-3.5">
                    <ExpandedReviewBody
                      row={r}
                      summary={s}
                      actor={actor}
                      today={today}
                      copiedId={copiedId}
                      onCopyAccount={copyAccount}
                      onCollapse={() => toggleRow(r.id)}
                      showMetaBlock
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[1060px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                <th className="whitespace-nowrap px-3 py-2.5 font-semibold">Pengajuan</th>
                <th className="whitespace-nowrap px-3 py-2.5">
                  <SortHeader label="Tanggal" sortKey="date" current={sortBy} dir={sortDir} onSort={toggleSort} />
                </th>
                <th className="whitespace-nowrap px-3 py-2.5">
                  <SortHeader label="Pemohon" sortKey="requester" current={sortBy} dir={sortDir} onSort={toggleSort} />
                </th>
                <th className="px-3 py-2.5 font-semibold">Judul &amp; info</th>
                <th className="px-3 py-2.5 font-semibold">Penerima / Rekening</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right">
                  <SortHeader
                    label="Nominal"
                    sortKey="amount"
                    current={sortBy}
                    dir={sortDir}
                    onSort={toggleSort}
                    align="right"
                  />
                </th>
                <th className="w-[185px] max-w-[185px] px-3 py-2.5 font-semibold">Lampiran / Bukti</th>
                <th className="whitespace-nowrap px-3 py-2.5">
                  <SortHeader label="Status & SLA" sortKey="sla" current={sortBy} dir={sortDir} onSort={toggleSort} />
                </th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((r) => {
                const s = summaries.get(r.id)!;
                const open = expanded.has(r.id);
                const overdue = isOverdue(r);
                const urgent = isUrgent(r);
                return (
                  <Fragment key={r.id}>
                    <tr
                      onClick={() => toggleRow(r.id)}
                      className={`cursor-pointer align-top transition-colors hover:bg-brand-50/40 ${
                        open ? "bg-brand-50/50" : overdue ? "bg-red-50/30" : ""
                      }`}
                    >
                      {/* 1. Nomor, jenis, indikator expand tree (+/-) */}
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border font-mono text-[11px] leading-none ${
                              open
                                ? "border-brand-600 bg-brand-50 text-brand-800"
                                : "border-slate-300 bg-slate-50 text-slate-500"
                            }`}
                            aria-hidden
                          >
                            {open ? "−" : "+"}
                          </span>
                          <span className="font-mono text-xs font-semibold text-brand-800">{r.number}</span>
                          {urgent && (
                            <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Segera
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 pl-5.5 text-xs text-slate-500">{KIND_LABEL[r.kind]}</p>
                      </td>

                      {/* 2. Tanggal diajukan + tanggal transaksi/jadwal */}
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-700">
                        <p>{formatDate((r.submitted_at ?? r.created_at).slice(0, 10))}</p>
                        {s.relevantDate && (
                          <p className="mt-0.5 text-slate-500">
                            {s.relevantDateLabel}: {formatDate(s.relevantDate)}
                          </p>
                        )}
                      </td>

                      {/* 3. Pemohon, Dept, Proyek */}
                      <td className="px-3 py-2.5 text-xs">
                        <p className="font-medium text-slate-900">{r.requester?.full_name ?? "-"}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-slate-500">
                          {r.dept_code && <span>{r.dept_code}</span>}
                          {r.project_label && (
                            <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-800">
                              {r.project_label}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 4. Judul & ringkasan */}
                      <td className="max-w-[260px] px-3 py-2.5">
                        <p className="line-clamp-2 font-medium text-slate-900">{r.title}</p>
                        {s.categoryOrInfo && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{s.categoryOrInfo}</p>
                        )}
                        {s.brief && s.brief !== s.categoryOrInfo && s.brief !== r.title && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{s.brief}</p>
                        )}
                      </td>

                      {/* 5. Penerima / Vendor / Rekening / Metode / PO */}
                      <td className="max-w-[210px] px-3 py-2.5 text-xs">
                        {s.counterparty && <p className="font-medium text-slate-900">{s.counterparty}</p>}
                        {s.account && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="break-all font-mono text-slate-800">{s.account}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                copyAccount(r.id, s.account);
                              }}
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:border-brand-600 hover:text-brand-800"
                            >
                              {copiedId === r.id ? "Tersalin" : "Salin"}
                            </button>
                          </div>
                        )}
                        {s.method && <p className="mt-0.5 text-slate-500">{s.method}</p>}
                        {s.referenceNo && (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-600">{s.referenceNo}</p>
                        )}
                        {!s.counterparty && !s.account && !s.method && !s.referenceNo && (
                          <span className="text-slate-400">–</span>
                        )}
                      </td>

                      {/* 6. Nominal */}
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-brand-800">
                        Rp{formatNumber(r.amount)}
                      </td>

                      {/* 7. Lampiran / Bukti (label ringkas, tidak meluber ke kolom sebelah) */}
                      <td className="w-[185px] max-w-[185px] overflow-hidden px-3 py-2.5">
                        <FileLinks files={r.files} requestId={r.id} />
                      </td>

                      {/* 8. Status & SLA */}
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <RequestStatusBadge status={r.status} kind={r.kind} />
                          <SlaLabel slaDue={r.sla_due} />
                          {r.paid_on && (
                            <span className="text-xs text-slate-500">Transfer {formatDate(r.paid_on)}</span>
                          )}
                        </div>
                      </td>

                      {/* 9. Aksi buka halaman detail / tab baru */}
                      <td className="whitespace-nowrap px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/pengajuan/${r.id}`}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-800"
                          >
                            Detail
                          </Link>
                          <a
                            href={`/pengajuan/${r.id}`}
                            target="_blank"
                            rel="noreferrer"
                            title="Buka di tab baru"
                            aria-label={`Buka ${r.number} di tab baru`}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:border-brand-600 hover:text-brand-800"
                          >
                            ↗
                          </a>
                        </div>
                      </td>
                    </tr>

                    {open && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={9} className="px-3 py-3">
                          <ExpandedReviewBody
                            row={r}
                            summary={s}
                            actor={actor}
                            today={today}
                            copiedId={copiedId}
                            onCopyAccount={copyAccount}
                            onCollapse={() => toggleRow(r.id)}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td colSpan={5} className="px-3 py-2.5 text-xs uppercase tracking-wide text-slate-600">
                  Total ({formatNumber(visible.length)} pengajuan)
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-brand-800">
                  Rp{formatNumber(total)}
                </td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
