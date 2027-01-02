"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DatePreview from "@/components/DatePreview";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import PaymentProgressPanel from "@/components/requests/PaymentProgressPanel";
import RequestStatusBadge, { SlaLabel } from "@/components/requests/RequestStatusBadge";
import { ReviewPanel } from "@/app/(app)/pengajuan/[id]/ReviewPanel";
import {
  approveAndPayRequest,
  batchMarkRequestsPaid,
  changeRequestStatus,
} from "@/app/(app)/pengajuan/actions";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { computePaymentProgress, normalizePaymentItems } from "@/lib/payment-progress";
import {
  KIND_LABEL,
  canReviewRequests,
  faReviewStage,
  isOverdue,
  isUrgent,
  type RequestKind,
  type RequestStatus,
} from "@/lib/requests";
import {
  WORKBENCH_TABS,
  availableMonths,
  buildReviewWorkbook,
  canApproveAndPay,
  canMarkPaidRow,
  computeReviewAccess,
  extractRequestSummary,
  filterAndSortReviewRows,
  friendlyLinkLabel,
  groupRowsByRequester,
  isPartiallyTransferred,
  isSafeHttpUrl,
  isTransferred,
  matchesMonth,
  matchesWorkbenchTab,
  partitionFiles,
  remainingAmountOf,
  reviewExportFileName,
  transferBadgeInfo,
  type RequestSummary,
  type ReviewActor,
  type ReviewRequestFile,
  type ReviewRequestRow,
  type ReviewSortDir,
  type ReviewSortKey,
  type ReviewWorkbenchTab,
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

type SortChoice = { value: string; label: string; by: ReviewSortKey; dir: ReviewSortDir };

const SORT_CHOICES: SortChoice[] = [
  { value: "default", label: "Urutan kerja (bawaan)", by: "default", dir: "asc" },
  { value: "updated:desc", label: "Terakhir diperbarui", by: "updated", dir: "desc" },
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
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-");
  const idx = Number(m) - 1;
  return idx >= 0 && idx < 12 ? `${MONTH_NAMES[idx]} ${y}` : ym;
}

function TransferStatusBadge({ row }: { row: ReviewRequestRow }) {
  const info = transferBadgeInfo(row);
  const style =
    info.state === "paid"
      ? "bg-emerald-100 text-emerald-900 border-emerald-200"
      : info.state === "partial"
        ? "bg-amber-100 text-amber-900 border-amber-300"
        : info.state === "ready"
          ? "bg-sky-100 text-sky-900 border-sky-200"
          : info.state === "unpaid"
            ? "bg-slate-100 text-slate-700 border-slate-200"
            : "bg-slate-50 text-slate-500 border-slate-200";
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-wide ${style}`}>
      {info.label}
    </span>
  );
}

// Ringkasan progres transfer yang bersih dan langsung terbaca di halaman utama (tanpa detail penuh yang menumpuk).
function ProgressSummaryCell({ row }: { row: ReviewRequestRow }) {
  const items = normalizePaymentItems(row.payment_items);
  const prog = computePaymentProgress(row.amount, row.status, row.paid_on, items);
  const paidItemsList = items.filter((it) => it.paid);
  const unpaidItemsList = items.filter((it) => !it.paid);

  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <TransferStatusBadge row={row} />
        {row.paid_on ? (
          <span className="font-medium text-emerald-800">{formatDate(row.paid_on)}</span>
        ) : (
          <RequestStatusBadge status={row.status} kind={row.kind} />
        )}
        <SlaLabel slaDue={row.sla_due} />
      </div>

      {/* Bar & ringkasan poin bila pengajuan punya rincian poin pembayaran atau sedang dibayar sebagian */}
      {items.length > 0 && prog.state !== "paid" && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-slate-700">
              {prog.paidItems}/{prog.totalItems} poin TF
              {prog.paidAmount > 0 && ` · Rp${formatNumber(prog.paidAmount)}`}
            </span>
            <span className="font-bold text-amber-800">Sisa Rp{formatNumber(prog.remainingAmount)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${prog.paidAmount > 0 ? "bg-amber-500" : "bg-slate-300"}`}
              style={{ width: `${prog.pct}%` }}
            />
          </div>
          {paidItemsList.length > 0 && (
            <p className="line-clamp-1 text-[11px] text-emerald-800">
              ✅ Sudah TF:{" "}
              {paidItemsList
                .slice(0, 2)
                .map((it) => `${it.label.slice(0, 32)}${it.label.length > 32 ? "…" : ""} (Rp${formatNumber(it.amount)})`)
                .join(", ")}
              {paidItemsList.length > 2 ? ` +${paidItemsList.length - 2} lagi` : ""}
            </p>
          )}
          {unpaidItemsList.length > 0 && paidItemsList.length > 0 && (
            <p className="line-clamp-1 text-[11px] text-slate-600">
              ⬜ Belum TF ({unpaidItemsList.length} poin):{" "}
              {unpaidItemsList
                .slice(0, 2)
                .map((it) => it.label.slice(0, 28) + (it.label.length > 28 ? "…" : ""))
                .join(", ")}
              {unpaidItemsList.length > 2 ? ` +${unpaidItemsList.length - 2}` : ""}
            </p>
          )}
        </div>
      )}

      {/* Catatan progres singkat Finance */}
      {row.fa_note && (
        <p className="line-clamp-2 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
          Catatan: {row.fa_note}
        </p>
      )}
    </div>
  );
}

function FileLinks({ files, requestId }: { files: ReviewRequestFile[] | null | undefined; requestId: string }) {
  const { proofAndDocs, transfer } = partitionFiles(files);
  if (proofAndDocs.length === 0 && transfer.length === 0) {
    return <span className="text-xs text-slate-400">Tidak ada lampiran</span>;
  }

  const renderSingle = (f: ReviewRequestFile) => {
    const tag = PURPOSE_TAG[f.purpose];
    const label = friendlyLinkLabel(f.name, f.url);
    if (f.kind === "link" && isSafeHttpUrl(f.url)) {
      return (
        <li key={f.id}>
          <a
            href={f.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 font-medium text-brand-800 hover:bg-brand-100 hover:underline"
            title={f.url}
          >
            {tag && <span className="rounded bg-white/80 px-1 text-[10px] font-semibold text-slate-600">{tag}</span>}
            <span>{label}</span>
            <span className="text-[10px]" aria-hidden>
              ↗
            </span>
          </a>
        </li>
      );
    }
    if (f.drive_upload_id) {
      return (
        <li key={f.id}>
          <a
            href={`/api/drive/file/${f.drive_upload_id}`}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 font-medium text-brand-800 hover:bg-brand-100 hover:underline"
            title={f.name}
          >
            {tag && <span className="rounded bg-white/80 px-1 text-[10px] font-semibold text-slate-600">{tag}</span>}
            <span>{label}</span>
            <span className="text-[10px]" aria-hidden>
              ↗
            </span>
          </a>
        </li>
      );
    }
    return (
      <li key={f.id}>
        <Link
          href={`/pengajuan/${requestId}?dari=review`}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 hover:bg-slate-200 hover:text-brand-800"
        >
          {tag && <span className="rounded bg-white px-1 text-[10px] font-semibold text-slate-600">{tag}</span>}
          <span>{label}</span>
        </Link>
      </li>
    );
  };

  return (
    <ul className="flex min-w-0 flex-wrap gap-1.5 text-xs">
      {proofAndDocs.length > 1 ? (
        <li>
          <a
            href={`/pengajuan/${requestId}/lampiran?bagian=bukti`}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded-md border border-brand-300 bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-800 hover:bg-brand-100"
          >
            <span aria-hidden>📁</span>
            <span>Buka Folder Bukti ({proofAndDocs.length} file)</span>
            <span className="text-[10px]" aria-hidden>
              ↗
            </span>
          </a>
        </li>
      ) : (
        proofAndDocs.map(renderSingle)
      )}

      {transfer.length > 1 ? (
        <li>
          <a
            href={`/pengajuan/${requestId}/lampiran?bagian=transfer`}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded-md border border-brand-300 bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-800 hover:bg-brand-100"
          >
            <span aria-hidden>📁</span>
            <span>Buka Folder Transfer ({transfer.length} file)</span>
            <span className="text-[10px]" aria-hidden>
              ↗
            </span>
          </a>
        </li>
      ) : (
        transfer.map(renderSingle)
      )}
    </ul>
  );
}

// Isi lengkap saat baris dibuka (rincian form, lampiran, checklist per poin, dan panel persetujuan).
function ExpandedReviewBody({
  row: r,
  summary: s,
  actor,
  today,
  copiedId,
  migration092Ready,
  onCopyAccount,
  onCollapse,
  onFeedback,
}: {
  row: ReviewRequestRow;
  summary: RequestSummary;
  actor: ReviewActor;
  today: string;
  copiedId: string | null;
  migration092Ready: boolean;
  onCopyAccount: (id: string, account: string) => void;
  onCollapse: () => void;
  onFeedback: (ok: boolean, text: string) => void;
}) {
  const access = computeReviewAccess(actor, r);
  const isReviewer = canReviewRequests(actor);
  const directPay = migration092Ready && canApproveAndPay(actor, r);
  const canMarkFullyPaid = canMarkPaidRow(actor, r) || directPay;
  const showProgressTracker =
    isReviewer && r.kind !== "commission" && r.kind !== "aqua_plan" && r.status !== "rejected";

  return (
    <div className="anim-page-in flex items-stretch gap-2.5 text-xs" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={onCollapse}
        title="Tutup rincian"
        aria-label={`Tutup rincian ${r.number}`}
        className="group flex w-6 shrink-0 flex-col items-center pt-0.5 focus:outline-none"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300 bg-white font-mono text-xs leading-none text-slate-600 group-hover:border-brand-600 group-hover:bg-brand-50 group-hover:text-brand-800">
          −
        </span>
        <span className="mt-1 w-0.5 flex-1 rounded-full bg-slate-200 group-hover:bg-brand-600" />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {/* 1. Panel Checklist Progres Transfer per Poin + Catatan Progres Finance */}
        {showProgressTracker && (
          <PaymentProgressPanel
            requestId={r.id}
            kind={r.kind}
            title={r.title}
            amount={r.amount}
            status={r.status}
            paidOn={r.paid_on}
            data={r.data}
            initialItems={r.payment_items}
            initialFaNote={r.fa_note}
            today={today}
            editable
            canMarkFullyPaid={canMarkFullyPaid}
            migration092Ready={migration092Ready}
            onFeedback={onFeedback}
          />
        )}

        {/* 2. Info lampiran, rekening, proyek */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs">
          {s.relevantDate && (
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
          {s.account && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-500">Rekening tujuan:</span>
              <span className="break-all font-mono font-semibold text-slate-900">{s.account}</span>
              {s.counterparty && <span className="text-slate-500">({s.counterparty})</span>}
              <button
                type="button"
                onClick={() => onCopyAccount(r.id, s.copyableAccount || s.account)}
                className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:border-brand-600"
              >
                {copiedId === r.id ? "Tersalin" : "Salin Rekening"}
              </button>
            </div>
          )}
          <div className="w-full pt-1">
            <span className="mb-1 block text-slate-500">Lampiran / bukti:</span>
            <FileLinks files={r.files} requestId={r.id} />
          </div>
        </div>

        {/* 3. Rincian form lengkap (hanya saat baris dibuka, bukan menumpuk di halaman utama) */}
        {s.detailLines.length > 0 && (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
            {s.detailLines.map((item) => (
              <div
                key={item.label}
                className={item.value.includes("\n") || item.value.length > 90 ? "sm:col-span-2 lg:col-span-3" : ""}
              >
                <dt className="font-semibold text-slate-500">{item.label}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-slate-900">{item.value}</dd>
              </div>
            ))}
          </dl>
        )}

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
              href={`/pengajuan/${r.id}?dari=review`}
              className="shrink-0 rounded-lg bg-brand-700 px-3 py-1.5 font-semibold text-white hover:bg-brand-800"
            >
              Buka halaman detail →
            </Link>
          </div>
        )}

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
            canDirectPay={directPay}
            compact
          />
        )}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Link
            href={`/pengajuan/${r.id}?dari=review`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-800"
          >
            Lihat halaman detail &amp; riwayat lengkap
          </Link>
          <a
            href={`/pengajuan/${r.id}?dari=review`}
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
  allRows,
  initialTab,
  initialKind,
  initialMonth,
  initialStatusFilter,
  today,
  actor,
  migration092Ready,
}: {
  allRows: ReviewRequestRow[];
  initialTab: ReviewWorkbenchTab;
  initialKind: RequestKind | "";
  initialMonth: string;
  initialStatusFilter: RequestStatus | "";
  today: string;
  actor: ReviewActor;
  migration092Ready: boolean;
}) {
  const router = useRouter();
  const isReviewer = canReviewRequests(actor);
  const [tab, setTab] = useState<ReviewWorkbenchTab>(initialTab);
  const [kinds, setKinds] = useState<RequestKind[]>(() =>
    initialKind
      ? (initialKind.split(",").filter((k) => k in KIND_LABEL) as RequestKind[])
      : [],
  );
  const [months, setMonths] = useState<string[]>(() =>
    initialMonth ? initialMonth.split(",").filter(Boolean) : [],
  );
  const [tfFilter, setTfFilter] = useState<"" | "belum" | "sebagian" | "lunas">("");
  const [priorityFilter, setPriorityFilter] = useState<"" | "urgent" | "normal">("");
  const [ceoOnly, setCeoOnly] = useState<boolean>(initialStatusFilter === "ceo_review");
  const [groupByPerson, setGroupByPerson] = useState<boolean>(false);
  const [view, setView] = useState<ViewMode>("table");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<ReviewSortKey>("default");
  const [sortDir, setSortDir] = useState<ReviewSortDir>("asc");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [batchPaidOn, setBatchPaidOn] = useState(today);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [batchPending, startBatch] = useTransition();

  useEffect(() => {
    if (!flashId) return;
    const t = setTimeout(() => setFlashId(null), 950);
    return () => clearTimeout(t);
  }, [flashId]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === "table" || saved === "cards") setView(saved);
      else if (window.innerWidth < 768) setView("cards");
    } catch {
      // Abaikan.
    }
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams({ tab });
    if (kinds.length > 0) qs.set("jenis", kinds.join(","));
    if (months.length > 0) qs.set("bulan", months.join(","));
    window.history.replaceState(null, "", `/pengajuan/review?${qs.toString()}`);
  }, [tab, kinds, months]);

  const chooseView = (next: ViewMode) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Abaikan.
    }
  };

  const switchTab = (next: ReviewWorkbenchTab) => {
    setTab(next);
    setSelected(new Set());
    if (next !== "perlu_cek") setCeoOnly(false);
  };

  const scopedByKindMonth = useMemo(
    () =>
      allRows.filter((r) => {
        if (kinds.length > 0 && !kinds.includes(r.kind)) return false;
        if (months.length > 0 && !months.some((m) => matchesMonth(r, m))) return false;
        return true;
      }),
    [allRows, kinds, months],
  );

  const monthOptions = useMemo(() => availableMonths(allRows), [allRows]);

  const tabStats = useMemo(() => {
    const out = {} as Record<ReviewWorkbenchTab, { count: number; total: number }>;
    for (const t of WORKBENCH_TABS) {
      let count = 0;
      let total = 0;
      for (const r of scopedByKindMonth) {
        if (matchesWorkbenchTab(r, t.key)) {
          count += 1;
          // Di tab Siap / Sebagian TF, tampilkan total SISA yang masih harus ditransfer!
          total += t.key === "proses_tf" ? remainingAmountOf(r) : r.amount;
        }
      }
      out[t.key] = { count, total };
    }
    return out;
  }, [scopedByKindMonth]);

  const ceoReviewCount = useMemo(
    () => scopedByKindMonth.filter((r) => r.status === "ceo_review").length,
    [scopedByKindMonth],
  );

  const tabRows = useMemo(() => {
    let list = scopedByKindMonth.filter((r) => matchesWorkbenchTab(r, tab));
    if (priorityFilter === "urgent") {
      list = list.filter((r) => isUrgent(r));
    } else if (priorityFilter === "normal") {
      list = list.filter((r) => !isUrgent(r));
    }
    if (tab === "perlu_cek" && ceoOnly) {
      list = list.filter((r) => r.status === "ceo_review");
    }
    if (tab === "semua" && tfFilter) {
      if (tfFilter === "lunas") list = list.filter((r) => isTransferred(r));
      else if (tfFilter === "sebagian") list = list.filter((r) => isPartiallyTransferred(r));
      else if (tfFilter === "belum") {
        list = list.filter((r) => !isTransferred(r) && !isPartiallyTransferred(r) && r.status !== "rejected");
      }
    }
    if (sortBy === "default") {
      if (tab === "perlu_cek" || tab === "proses_tf") {
        list = [...list].sort((a, b) => {
          const ua = isUrgent(a) ? 0 : 1;
          const ub = isUrgent(b) ? 0 : 1;
          if (ua !== ub) return ua - ub;
          // Di tab Proses TF, taruh yang baru dibayar sebagian paling atas agar langsung dilanjutkan!
          if (tab === "proses_tf") {
            const pa = isPartiallyTransferred(a) ? 0 : 1;
            const pb = isPartiallyTransferred(b) ? 0 : 1;
            if (pa !== pb) return pa - pb;
          }
          if (tab === "perlu_cek") {
            const sa = faReviewStage(a) === "upcoming" ? 1 : 0;
            const sb = faReviewStage(b) === "upcoming" ? 1 : 0;
            if (sa !== sb) return sa - sb;
          }
          return a.status_since.localeCompare(b.status_since);
        });
      } else {
        list = [...list].sort((a, b) => {
          const da = b.paid_on ?? b.status_since;
          const db = a.paid_on ?? a.status_since;
          return da.localeCompare(db);
        });
      }
    }
    return list;
  }, [scopedByKindMonth, tab, priorityFilter, ceoOnly, tfFilter, sortBy]);

  const visible = useMemo(
    () => filterAndSortReviewRows(tabRows, query, sortBy, sortDir),
    [tabRows, query, sortBy, sortDir],
  );

  const summaries = useMemo(
    () => new Map(visible.map((r) => [r.id, extractRequestSummary(r)])),
    [visible],
  );

  const totalVisible = useMemo(() => visible.reduce((sum, r) => sum + r.amount, 0), [visible]);
  const totalRemainingVisible = useMemo(
    () => visible.reduce((sum, r) => sum + remainingAmountOf(r), 0),
    [visible],
  );
  const grouped = useMemo(
    () => (groupByPerson ? groupRowsByRequester(visible) : []),
    [groupByPerson, visible],
  );

  const payableIds = useMemo(
    () => (isReviewer ? visible.filter((r) => canMarkPaidRow(actor, r)).map((r) => r.id) : []),
    [isReviewer, visible, actor],
  );
  const selectedRows = useMemo(() => visible.filter((r) => selected.has(r.id)), [visible, selected]);
  const selectedRemaining = useMemo(
    () => selectedRows.reduce((sum, r) => sum + remainingAmountOf(r), 0),
    [selectedRows],
  );
  const selectedPayableIds = useMemo(
    () => selectedRows.filter((r) => canMarkPaidRow(actor, r)).map((r) => r.id),
    [selectedRows, actor],
  );

  const allSelected = payableIds.length > 0 && payableIds.every((id) => selected.has(id));
  const toggleSelectAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(payableIds));
  };
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleGroupSelect = (ids: string[]) => {
    const allIn = ids.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (allIn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const toggleRow = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openRow = (id: string) => {
    setExpanded((prev) => new Set(prev).add(id));
  };

  const copyAccount = async (id: string, account: string) => {
    try {
      await navigator.clipboard.writeText(account);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      // Abaikan.
    }
  };

  const notify = (ok: boolean, text: string, reqId?: string) => {
    setFeedback({ ok, text });
    if (ok && reqId) setFlashId(reqId);
  };

  const quickApproveOnly = async (r: ReviewRequestRow) => {
    setBusyId(r.id);
    setFeedback(null);
    const res = await changeRequestStatus(r.id, "approved", "", null);
    setBusyId(null);
    if (!res.ok) return notify(false, res.message);
    notify(true, `${r.number} disetujui dan masuk tab Siap / Sebagian TF.`, r.id);
    router.refresh();
  };

  const quickApproveAndPay = async (r: ReviewRequestRow) => {
    setBusyId(r.id);
    setFeedback(null);
    const res = await approveAndPayRequest(r.id, today);
    setBusyId(null);
    if (!res.ok) return notify(false, res.message);
    notify(true, `${r.number} disetujui & ditandai LUNAS TF (${formatDate(today)}).`, r.id);
    router.refresh();
  };

  const quickMarkPaid = async (r: ReviewRequestRow) => {
    setBusyId(r.id);
    setFeedback(null);
    const res = await changeRequestStatus(r.id, "paid", "", today);
    setBusyId(null);
    if (!res.ok) return notify(false, res.message);
    notify(true, `${r.number} ditandai LUNAS TF (${formatDate(today)}).`, r.id);
    router.refresh();
  };

  const runBatchPaid = () => {
    if (!selectedPayableIds.length || !batchPaidOn) return;
    startBatch(async () => {
      setFeedback(null);
      const res = await batchMarkRequestsPaid(selectedPayableIds, batchPaidOn);
      if (!res.ok) return notify(false, res.message);
      setSelected(new Set());
      notify(true, `${res.count} pengajuan berhasil ditandai LUNAS TF (${formatDate(batchPaidOn)}).`);
      router.refresh();
    });
  };

  const currentTabMeta = WORKBENCH_TABS.find((t) => t.key === tab)!;

  const handleExport = async () => {
    if (visible.length === 0 || exporting) return;
    setExporting(true);
    try {
      const wb = await buildReviewWorkbook(visible, {
        statusLabel: currentTabMeta.label,
        kindLabel: kinds.length > 0 ? kinds.map((k) => KIND_LABEL[k]).join(", ") : "Semua jenis",
        query: [months.length > 0 && `Bulan ${months.map(formatMonthLabel).join(", ")}`, query.trim()].filter(Boolean).join(" · "),
        exportedAt: formatDateTime(new Date().toISOString()),
        siteOrigin: typeof window !== "undefined" ? window.location.origin : "",
      });
      await download(wb, reviewExportFileName(tab, kinds.length === 1 ? kinds[0] : "", today));
    } catch {
      notify(false, "Gagal menyiapkan file Excel. Coba klik lagi.");
    } finally {
      setExporting(false);
    }
  };

  const sortSelectValue = sortBy === "default" ? "default" : `${sortBy}:${sortDir}`;
  const handleSortSelect = (val: string) => {
    const match = SORT_CHOICES.find((c) => c.value === val);
    if (match) {
      setSortBy(match.by);
      setSortDir(match.dir);
    }
  };

  const renderQuickActions = (r: ReviewRequestRow) => {
    if (!isReviewer) return null;
    const busy = busyId === r.id;
    const directPay = migration092Ready && canApproveAndPay(actor, r);
    const payable = canMarkPaidRow(actor, r);
    const canTrackPoints = r.kind !== "commission" && r.kind !== "aqua_plan" && r.status !== "rejected" && !isTransferred(r);

    return (
      <div className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {canTrackPoints && migration092Ready && (
          <button
            type="button"
            onClick={() => openRow(r.id)}
            title="Centang poin yang sudah ditransfer atau tulis catatan progres"
            className="rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Ceklist poin
          </button>
        )}
        {directPay && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => quickApproveAndPay(r)}
              title="Setujui dan langsung tandai lunas ditransfer hari ini"
              className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? "..." : "Setujui & TF"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => quickApproveOnly(r)}
              title="Setujui dulu dan masukkan ke antrean transfer"
              className="rounded-lg border border-brand-600 bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50"
            >
              Siap TF
            </button>
          </>
        )}
        {!directPay && payable && (
          <button
            type="button"
            disabled={busy}
            onClick={() => quickMarkPaid(r)}
            title={`Tandai seluruhnya sudah ditransfer hari ini (${formatDate(today)})`}
            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? "..." : "Lunas TF"}
          </button>
        )}
      </div>
    );
  };

  return (
    <section className="flex flex-col gap-3.5">
      {/* 5 Tab Kerja Ringkas (Tanpa Jurnal) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="tablist" aria-label="Tahap kerja Finance">
        {WORKBENCH_TABS.map((t) => {
          const active = tab === t.key;
          const st = tabStats[t.key];
          const accent =
            t.key === "proses_tf" && st.count > 0
              ? active
                ? "border-amber-600 bg-amber-50/90 ring-2 ring-amber-500/30"
                : "border-amber-300 bg-white hover:border-amber-500"
              : active
                ? "border-brand-700 bg-brand-50/80 ring-2 ring-brand-600/25"
                : "border-slate-200 bg-white hover:border-brand-500/60";
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              title={t.hint}
              onClick={() => switchTab(t.key)}
              className={`card-hover flex flex-col items-start rounded-2xl border p-3 text-left transition-all ${accent}`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className={`text-xs font-bold ${active ? "text-slate-900" : "text-slate-700"}`}>{t.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                    active
                      ? "bg-brand-700 text-white"
                      : t.key === "proses_tf" && st.count > 0
                        ? "bg-amber-100 text-amber-900"
                        : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {formatNumber(st.count)}
                </span>
              </div>
              <span className="mt-1.5 text-sm font-bold tabular-nums text-slate-900">
                Rp{formatNumber(st.total)}
              </span>
              {t.key === "proses_tf" && (
                <span className="text-[10px] text-amber-800">sisa belum ditransfer</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bilah Filter Ringkas */}
      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nomor, pemohon, judul..."
            aria-label="Cari pengajuan"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
          />

          <SearchableMultiSelect
            values={kinds}
            onChange={(vals) => {
              setKinds(vals as RequestKind[]);
              setSelected(new Set());
            }}
            searchable={false}
            placeholder="Semua jenis pengajuan"
            selectedLabel={(n) => `${n} jenis pengajuan`}
            ariaLabel="Filter jenis pengajuan"
            className={selectClass}
            options={(Object.entries(KIND_LABEL) as [RequestKind, string][])
              .sort(([, a], [, b]) => a.localeCompare(b, "id"))
              .map(([value, label]) => ({ value, label }))}
          />

          <SearchableSelect
            value={priorityFilter}
            onChange={(val) => {
              setPriorityFilter(val as "" | "urgent" | "normal");
              setSelected(new Set());
            }}
            searchable={false}
            ariaLabel="Filter prioritas"
            className={selectClass}
            options={[
              { value: "", label: "Semua prioritas" },
              { value: "urgent", label: "Segera" },
              { value: "normal", label: "Normal" },
            ]}
          />

          <SearchableMultiSelect
            values={months}
            onChange={(vals) => {
              setMonths(vals);
              setSelected(new Set());
            }}
            placeholder="Semua bulan"
            selectedLabel={(n) => `${n} bulan`}
            ariaLabel="Filter bulan"
            searchPlaceholder="Cari bulan…"
            className={selectClass}
            options={monthOptions.map((ym) => ({ value: ym, label: formatMonthLabel(ym) }))}
          />

          <SearchableSelect
            value={SORT_CHOICES.some((c) => c.value === sortSelectValue) ? sortSelectValue : "default"}
            onChange={handleSortSelect}
            searchable={false}
            ariaLabel="Urutkan daftar"
            className={selectClass}
            options={SORT_CHOICES.map((c) => ({ value: c.value, label: c.label }))}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {tab === "perlu_cek" && ceoReviewCount > 0 && (
              <button
                type="button"
                onClick={() => setCeoOnly((v) => !v)}
                className={`rounded-full border px-2.5 py-1 font-semibold ${
                  ceoOnly
                    ? "border-sky-700 bg-sky-700 text-white"
                    : "border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100"
                }`}
              >
                Menunggu CEO ({ceoReviewCount})
              </button>
            )}

            <button
              type="button"
              onClick={() => setGroupByPerson((v) => !v)}
              className={`rounded-full border px-3 py-1 font-semibold ${
                groupByPerson
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {groupByPerson
                ? "✓ Kartu per Pemohon (PIC)"
                : tab === "proses_tf"
                  ? "Kartu per Pemohon (gabung transfer)"
                  : "Kartu per Pemohon (PIC)"}
            </button>

            {tab === "semua" && (
              <>
                <span className="font-medium text-slate-500">Progres TF:</span>
                {(
                  [
                    ["", "Semua"],
                    ["belum", "Belum TF"],
                    ["sebagian", "Sebagian TF"],
                    ["lunas", "Lunas"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v || "all-tf"}
                    type="button"
                    onClick={() => setTfFilter(v)}
                    className={`rounded-full border px-2.5 py-1 font-semibold ${
                      tfFilter === v
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!groupByPerson && (
              <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => chooseView("table")}
                  aria-pressed={view === "table"}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    view === "table" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Tabel
                </button>
                <button
                  type="button"
                  onClick={() => chooseView("cards")}
                  aria-pressed={view === "cards"}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    view === "cards" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Kartu
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleExport}
              disabled={exporting || visible.length === 0}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
            >
              {exporting ? "Menyiapkan..." : "Unduh Excel (.xlsx)"}
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`anim-pop-in flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            Tutup
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <p>
          <span className="font-semibold text-slate-900">{formatNumber(visible.length)} pengajuan</span> · total{" "}
          <span className="font-bold text-brand-800">Rp{formatNumber(totalVisible)}</span>
          {tab === "proses_tf" && totalRemainingVisible !== totalVisible && (
            <>
              {" · "}
              <span className="font-bold text-amber-800">sisa belum TF Rp{formatNumber(totalRemainingVisible)}</span>
            </>
          )}
          {months.length > 0 && ` · ${months.map(formatMonthLabel).join(", ")}`}
        </p>
        <p className="text-slate-500">Klik baris untuk membuka rincian nota, ceklist poin, dan catatan progres.</p>
      </div>

      {/* Konten Utama */}
      {visible.length === 0 ? (
        <div
          key={`${tab}-empty`}
          className="anim-fade-in rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500"
        >
          {query.trim()
            ? `Tidak ada pengajuan yang cocok dengan "${query.trim()}" di tab ${currentTabMeta.label}.`
            : `Tidak ada pengajuan di tab ${currentTabMeta.label}.`}
        </div>
      ) : groupByPerson ? (
        <div key={`${tab}-grouped`} className="anim-page-in flex flex-col gap-3">
          {grouped.map((g) => {
            const groupPayableIds = g.rows.filter((r) => canMarkPaidRow(actor, r)).map((r) => r.id);
            const allIn = groupPayableIds.length > 0 && groupPayableIds.every((id) => selected.has(id));
            const groupTotal = tab === "proses_tf" ? g.totalAmount : g.rows.reduce((sum, r) => sum + r.amount, 0);
            const hasGroupActions =
              (isReviewer && groupPayableIds.length > 0) || Boolean(g.bankLabel && g.copyableAccount);
            return (
              <CollapsibleCard
                key={g.requesterId}
                title={
                  <>
                    {g.requesterName}{" "}
                    {g.deptCode && <span className="text-xs font-normal text-slate-500">({g.deptCode})</span>}
                  </>
                }
                badge={
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold tabular-nums text-brand-800">
                    {g.rows.length} pengajuan{tab === "proses_tf" ? " (sisa belum TF)" : ""} · Rp{formatNumber(groupTotal)}
                  </span>
                }
                subtitle={
                  g.bankLabel ? (
                    <span className="font-mono text-slate-700">{g.bankLabel}</span>
                  ) : (
                    <span className="text-amber-700">Rekening belum diisi di Profil</span>
                  )
                }
                actions={
                  hasGroupActions ? (
                    <>
                      {isReviewer && groupPayableIds.length > 0 && (
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                          <input
                            type="checkbox"
                            checked={allIn}
                            onChange={() => toggleGroupSelect(groupPayableIds)}
                            aria-label={`Pilih semua pengajuan ${g.requesterName}`}
                            className="h-3.5 w-3.5 accent-brand-700"
                          />
                          <span>Pilih semua</span>
                        </label>
                      )}
                      {g.bankLabel && g.copyableAccount && (
                        <button
                          type="button"
                          onClick={() => copyAccount(`grp-${g.requesterId}`, g.copyableAccount)}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:border-brand-600"
                        >
                          {copiedId === `grp-${g.requesterId}` ? "Tersalin" : "Salin Rekening"}
                        </button>
                      )}
                    </>
                  ) : undefined
                }
              >
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {g.rows.map((r) => {
                    const s = summaries.get(r.id)!;
                    const open = expanded.has(r.id);
                    const payable = canMarkPaidRow(actor, r);
                    const displayAmount = tab === "proses_tf" ? remainingAmountOf(r) : r.amount;
                    return (
                      <li key={r.id} className={`py-3 transition-colors ${flashId === r.id ? "anim-flash" : ""}`}>
                        <div
                          onClick={() => toggleRow(r.id)}
                          className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {isReviewer && payable && (
                              <input
                                type="checkbox"
                                checked={selected.has(r.id)}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggleSelect(r.id)}
                                aria-label={`Pilih ${r.number}`}
                                className="h-4 w-4 accent-brand-700"
                              />
                            )}
                            <span className="font-mono text-xs font-semibold text-brand-800">{r.number}</span>
                            <span className="truncate font-medium text-slate-900">{r.title}</span>
                            <TransferStatusBadge row={r} />
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-bold tabular-nums text-slate-900">Rp{formatNumber(displayAmount)}</span>
                            {renderQuickActions(r)}
                          </div>
                        </div>
                        {open && (
                          <div className="mt-3 border-t border-slate-100 pt-3">
                            <ExpandedReviewBody
                              row={r}
                              summary={s}
                              actor={actor}
                              today={today}
                              copiedId={copiedId}
                              migration092Ready={migration092Ready}
                              onCopyAccount={copyAccount}
                              onCollapse={() => toggleRow(r.id)}
                              onFeedback={(ok, text) => notify(ok, text, r.id)}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </CollapsibleCard>
            );
          })}
        </div>
      ) : view === "cards" ? (
        <ul key={`${tab}-cards`} className="anim-page-in flex max-w-4xl flex-col gap-2.5">
          {visible.map((r) => {
            const s = summaries.get(r.id)!;
            const open = expanded.has(r.id);
            const overdue = isOverdue(r);
            const urgent = isUrgent(r);
            const payable = isReviewer && canMarkPaidRow(actor, r);
            return (
              <li
                key={r.id}
                className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition-colors ${
                  flashId === r.id ? "anim-flash " : ""
                }${
                  selected.has(r.id) || open
                    ? "border-brand-600"
                    : overdue
                      ? "card-hover border-red-300"
                      : "card-hover border-slate-200"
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
                  className="flex cursor-pointer flex-col gap-2 p-3.5 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {payable && (
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelect(r.id)}
                        aria-label={`Pilih ${r.number}`}
                        className="h-4 w-4 accent-brand-700"
                      />
                    )}
                    <span className="font-mono font-bold text-brand-800">{r.number}</span>
                    <span className="text-slate-500">· {KIND_LABEL[r.kind]}</span>
                    {r.requester && <span className="font-medium text-slate-700">· {r.requester.full_name}</span>}
                    {urgent && (
                      <span className="ml-auto rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        Segera
                      </span>
                    )}
                  </div>

                  <p className="font-semibold text-slate-900">{r.title}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-base font-bold tabular-nums text-brand-800">
                        Rp{formatNumber(r.amount)}
                      </span>
                      {s.account && (
                        <span className="ml-2 font-mono text-xs text-slate-600">{s.account}</span>
                      )}
                    </div>
                    {s.account && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          copyAccount(r.id, s.copyableAccount || s.account);
                        }}
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                      >
                        {copiedId === r.id ? "Tersalin" : "Salin Rekening"}
                      </button>
                    )}
                  </div>

                  <ProgressSummaryCell row={r} />

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="text-[11px] text-slate-400">
                      Diajukan {formatDate((r.submitted_at ?? r.created_at).slice(0, 10))}
                    </span>
                    {renderQuickActions(r)}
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
                      migration092Ready={migration092Ready}
                      onCopyAccount={copyAccount}
                      onCollapse={() => toggleRow(r.id)}
                      onFeedback={(ok, text) => notify(ok, text, r.id)}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        /* Mode Tabel Ringkas & Bersih (Hanya 4 Kolom Utama + Checkbox: Bebas Clutter!) */
        <div key={`${tab}-table`} className="anim-page-in overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[880px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                {isReviewer && (
                  <th className="w-9 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      disabled={payableIds.length === 0}
                      aria-label="Pilih semua pengajuan siap transfer"
                      className="h-4 w-4 accent-brand-700"
                    />
                  </th>
                )}
                <th className="px-3 py-2.5 font-semibold">Pengajuan &amp; Pemohon</th>
                <th className="whitespace-nowrap px-3 py-2.5 font-semibold">Total &amp; Rekening</th>
                <th className="px-3 py-2.5 font-semibold">Progres Transfer &amp; Catatan</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((r) => {
                const s = summaries.get(r.id)!;
                const open = expanded.has(r.id);
                const overdue = isOverdue(r);
                const urgent = isUrgent(r);
                const payable = isReviewer && canMarkPaidRow(actor, r);
                const checked = selected.has(r.id);
                return (
                  <Fragment key={r.id}>
                    <tr
                      onClick={() => toggleRow(r.id)}
                      className={`cursor-pointer align-top transition-colors hover:bg-brand-50/40 ${
                        flashId === r.id
                          ? "anim-flash"
                          : checked
                            ? "bg-brand-50/60"
                            : open
                              ? "bg-brand-50/40"
                              : overdue
                                ? "bg-red-50/20"
                                : ""
                      }`}
                    >
                      {isReviewer && (
                        <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          {payable && (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelect(r.id)}
                              aria-label={`Pilih ${r.number}`}
                              className="mt-0.5 h-4 w-4 accent-brand-700"
                            />
                          )}
                        </td>
                      )}

                      {/* 1. Pengajuan & Pemohon (Ringkas, tanpa dump detail/lampiran) */}
                      <td className="max-w-[300px] px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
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
                          <span className="font-mono font-bold text-brand-800">{r.number}</span>
                          <span className="text-slate-500">· {KIND_LABEL[r.kind]}</span>
                          {urgent && (
                            <span className="rounded-full bg-red-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                              Segera
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 pl-5.5 font-semibold text-slate-900">{r.title}</p>
                        <p className="mt-0.5 pl-5.5 text-xs text-slate-500">
                          {r.requester?.full_name ?? "-"}
                          {r.dept_code ? ` (${r.dept_code})` : ""} ·{" "}
                          {formatDate((r.submitted_at ?? r.created_at).slice(0, 10))}
                        </p>
                      </td>

                      {/* 2. Total & Rekening */}
                      <td className="max-w-[230px] px-3 py-3 text-xs">
                        <p className="text-sm font-bold tabular-nums text-brand-800">Rp{formatNumber(r.amount)}</p>
                        {s.account ? (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span className="break-all font-mono text-slate-700">{s.account}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                copyAccount(r.id, s.copyableAccount || s.account);
                              }}
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-brand-600"
                            >
                              {copiedId === r.id ? "Tersalin" : "Salin Rekening"}
                            </button>
                          </div>
                        ) : (
                          r.kind === "reimburse" && (
                            <p className="mt-0.5 text-[11px] text-amber-700">Rekening belum diisi</p>
                          )
                        )}
                      </td>

                      {/* 3. Progres Transfer per Poin & Catatan Singkat */}
                      <td className="min-w-[260px] max-w-[360px] px-3 py-3">
                        <ProgressSummaryCell row={r} />
                      </td>

                      {/* 4. Aksi Cepat */}
                      <td className="whitespace-nowrap px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col items-end gap-1.5">
                          {renderQuickActions(r)}
                          <Link
                            href={`/pengajuan/${r.id}?dari=review`}
                            className="text-[11px] font-medium text-slate-500 hover:text-brand-800 hover:underline"
                          >
                            Buka detail →
                          </Link>
                        </div>
                      </td>
                    </tr>

                    {open && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={isReviewer ? 5 : 4} className="px-3 py-3">
                          <ExpandedReviewBody
                            row={r}
                            summary={s}
                            actor={actor}
                            today={today}
                            copiedId={copiedId}
                            migration092Ready={migration092Ready}
                            onCopyAccount={copyAccount}
                            onCollapse={() => toggleRow(r.id)}
                            onFeedback={(ok, text) => notify(ok, text, r.id)}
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
                <td colSpan={isReviewer ? 2 : 1} className="px-3 py-2.5 text-xs uppercase tracking-wide text-slate-600">
                  Total ({formatNumber(visible.length)} pengajuan)
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-sm font-bold tabular-nums text-brand-800">
                  Rp{formatNumber(totalVisible)}
                </td>
                <td colSpan={2} className="px-3 py-2.5 text-xs font-semibold text-amber-800">
                  {totalRemainingVisible > 0 && `Sisa belum ditransfer: Rp${formatNumber(totalRemainingVisible)}`}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Bilah Transfer Massal (muncul saat >= 1 pengajuan Siap TF dicentang) */}
      {isReviewer && selectedPayableIds.length > 0 && (
        <div className="anim-sheet-up fixed inset-x-0 bottom-0 z-40 border-t-2 border-brand-600 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-2xl backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <span className="font-bold text-slate-900">
                {formatNumber(selectedPayableIds.length)} pengajuan dipilih
              </span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span className="font-bold tabular-nums text-brand-800">
                Sisa TF Rp{formatNumber(selectedRemaining)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-col gap-0.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  Tgl TF:
                  <input
                    type="date"
                    max={today}
                    value={batchPaidOn}
                    onChange={(e) => setBatchPaidOn(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </label>
                <DatePreview value={batchPaidOn} />
              </div>
              <button
                type="button"
                disabled={!migration092Ready || batchPending || !batchPaidOn}
                onClick={runBatchPaid}
                className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {batchPending ? "Memproses..." : `Tandai ${selectedPayableIds.length} Lunas TF`}
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
