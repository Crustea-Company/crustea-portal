import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatNumber } from "@/lib/format";
import {
  ARCHIVE_PAGE,
  ARCHIVE_STATUSES,
  KIND_LABEL,
  OPEN_AFTER_PAID,
  OPEN_NOT_IN,
  OPEN_PAID_OR,
  REQUEST_COLUMNS,
  REVIEW_TABS,
  STATUS_LABEL,
  canReviewRequests,
  canSeeAllRequests,
  faReviewStage,
  isOverdue,
  isUrgent,
  type RequestKind,
  type RequestRow,
  type RequestStatus,
} from "@/lib/requests";
import RequestList from "@/components/requests/RequestList";

export const metadata: Metadata = { title: "Review Pengajuan - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const PROCUREMENT_TABS: RequestStatus[] = [
  "vendor_compared",
  "fa_verified",
  "fa_approved",
  "ceo_approved",
  "payment_approved",
  "head_approved",
  "po_issued",
  "received",
  "returned",
];

// Antrian review F&A per status. CEO bisa membuka halaman ini tanpa tombol aksi.
export default async function ReviewPage({ searchParams }: { searchParams: SearchParams }) {
  const me = (await getCurrentEmployee())!;
  if (!canSeeAllRequests(me)) redirect("/pengajuan");

  const params = await searchParams;
  const kind = typeof params.jenis === "string" && params.jenis in KIND_LABEL ? (params.jenis as RequestKind) : "";

  const asked = String(params.status);
  const askedArchive = (ARCHIVE_STATUSES as string[]).includes(asked) ? (asked as RequestStatus) : null;
  const supabase = await createClient();

  // 1. Semua pengajuan yang masih berjalan (bukan arsip), per 1.000 baris supaya tidak ada yang terpotong
  //    (Supabase membatasi satu permintaan maks. 1.000 baris). Biasanya cukup satu permintaan.
  const PAGE = 1000;
  const loadOpen = async () => {
    const rows: RequestRow[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = supabase.from("requests").select(REQUEST_COLUMNS).neq("status", "draft").not("status", "in", OPEN_NOT_IN).or(OPEN_PAID_OR);
      if (kind) q = q.eq("kind", kind);
      const { data, error } = await q.order("status_since", { ascending: true }).order("id").range(from, from + PAGE - 1);
      if (error) return { rows, error };
      rows.push(...((data ?? []) as unknown as RequestRow[]));
      if (!data || data.length < PAGE) return { rows, error: null };
    }
  };
  // 2. Arsip (Selesai, Ditolak, Ditransfer final): hanya dihitung; isinya dimuat bila tabnya dibuka.
  const archive = (s: RequestStatus, head: boolean) => {
    let q = head
      ? supabase.from("requests").select("id", { count: "exact", head: true })
      : supabase.from("requests").select(REQUEST_COLUMNS);
    q = q.eq("status", s);
    if (s === "paid") q = q.not("kind", "in", `(${OPEN_AFTER_PAID.join(",")})`);
    if (kind) q = q.eq("kind", kind);
    return q;
  };
  const [open, archiveCounts, archived] = await Promise.all([
    loadOpen(),
    Promise.all(ARCHIVE_STATUSES.map((s) => archive(s, true))),
    askedArchive
      ? archive(askedArchive, false).order("status_since", { ascending: false }).limit(ARCHIVE_PAGE)
      : Promise.resolve(null),
  ]);
  const error = open.error ?? archiveCounts.find((c) => c.error)?.error ?? archived?.error ?? null;
  const all = open.rows;
  const archivedCount = Object.fromEntries(ARCHIVE_STATUSES.map((s, i) => [s, archiveCounts[i].count ?? 0]));

  // "Belum di-review" memuat semua pengajuan yang belum ditinjau F&A, termasuk dinas & pengadaan
  // yang masih di tahap penugas/HR/head/TechOps (ditampilkan di bawah yang sudah sampai di F&A).
  const inTab = (r: RequestRow, s: RequestStatus) =>
    s === "submitted" ? faReviewStage(r) !== null : r.status === s;
  const counts = Object.fromEntries(
    REVIEW_TABS.map((s) => [s, all.filter((r) => inTab(r, s)).length + (archivedCount[s] ?? 0)]),
  );
  // Tanpa pilihan: buka tahap pertama yang masih ada isinya (CEO: Menunggu CEO).
  const firstWaiting = (
    [
      "submitted",
      "in_review",
      "st_issued",
      "vendor_compared",
      "fa_approved",
      "ceo_approved",
      "payment_approved",
      "ceo_review",
      "approved",
      "assigner_approved",
    ] as RequestStatus[]
  ).find((s) => counts[s] > 0);
  const status: RequestStatus = (REVIEW_TABS as string[]).includes(String(params.status))
    ? (params.status as RequestStatus)
    : me.app_role === "ceo"
      ? "ceo_review"
      : (firstWaiting ?? "submitted");
  const overdue = all.filter(isOverdue).length;
  let rows = all.filter((r) => inTab(r, status));
  // Antrian: yang paling lama menunggu di atas. Tab arsip (Ditransfer/Selesai/Ditolak): terbaru di atas,
  // yang masih berjalan (dinas/pengadaan) ditambah N arsip terbaru.
  const archiveShown = askedArchive === status ? ((archived?.data ?? []) as unknown as RequestRow[]) : [];
  const archiveHidden = askedArchive === status ? Math.max((archivedCount[status] ?? 0) - archiveShown.length, 0) : 0;
  if ((ARCHIVE_STATUSES as string[]).includes(status)) {
    rows = [...rows, ...archiveShown].sort((a, b) => b.status_since.localeCompare(a.status_since));
  }
  // Permintaan pembayaran berprioritas "Segera" selalu paling atas.
  rows = [...rows.filter(isUrgent), ...rows.filter((r) => !isUrgent(r))];
  // Belum di-review: yang sudah sampai di F&A dulu, lalu yang masih di tahap sebelumnya.
  const upcoming = status === "submitted" ? rows.filter((r) => faReviewStage(r) === "upcoming").length : 0;
  if (upcoming) rows = [...rows.filter((r) => faReviewStage(r) === "now"), ...rows.filter((r) => faReviewStage(r) === "upcoming")];
  const total = rows.reduce((sum, r) => sum + r.amount, 0);

  const href = (s: string, k: string) => {
    const qs = new URLSearchParams({ status: s });
    if (k) qs.set("jenis", k);
    return `/pengajuan/review?${qs}`;
  };

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengajuan</p>
        <h1 className="text-2xl font-bold text-slate-900">Review Finance & Accounting</h1>
        {!canReviewRequests(me) && (
          <p className="mt-1 text-sm text-slate-600">Anda hanya bisa melihat. Peninjauan dilakukan oleh F&A.</p>
        )}
      </div>

      <GuideBox code="APP-08" title="Cara meninjau" />

      {overdue > 0 && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
          {overdue} pengajuan lewat SLA (lebih dari 2 hari kerja di status yang sama).
        </p>
      )}

      <nav className="flex flex-wrap gap-1.5">
        {/* Tab tahap pengadaan hanya muncul bila ada isinya atau sedang dipilih. */}
        {REVIEW_TABS.filter((s) => !PROCUREMENT_TABS.includes(s) || counts[s] > 0 || s === status).map((s) => (
          <Link
            key={s}
            href={href(s, kind)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${
              s === status ? "bg-brand-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            {STATUS_LABEL[s]} <span className="opacity-75">({counts[s]})</span>
          </Link>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="text-slate-600">Jenis:</span>
        {[["", "Semua"], ...Object.entries(KIND_LABEL)].map(([k, label]) => (
          <Link
            key={k}
            href={href(status, k)}
            className={`rounded-lg px-2.5 py-1 ${
              k === kind ? "bg-brand-100 font-semibold text-brand-800" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {label}
          </Link>
        ))}
      </div>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat pengajuan: {error.message}
        </p>
      )}

      {rows.length > 0 && (
        <p className="text-sm text-slate-600">
          {rows.length} pengajuan · total <span className="font-semibold text-slate-900">Rp{formatNumber(total)}</span>
          {upcoming > 0 && ` · ${upcoming} di antaranya (paling bawah) dinas/pengadaan yang masih di penugas, HR, head, atau TechOps`}
          {archiveHidden > 0 && ` · menampilkan ${formatNumber(rows.length)} terbaru, ${formatNumber(archiveHidden)} yang lebih lama tidak ditampilkan`}
        </p>
      )}
      <RequestList rows={rows} showRequester empty={`Tidak ada pengajuan berstatus ${STATUS_LABEL[status]}.`} />
    </main>
  );
}
