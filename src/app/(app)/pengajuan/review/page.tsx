import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import { redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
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
  type RequestStatus,
} from "@/lib/requests";
import type { ReviewRequestRow } from "@/lib/request-review-export";
import ReviewBrowser from "./ReviewBrowser";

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

const REVIEW_REQUEST_COLUMNS = `${REQUEST_COLUMNS}, project_id, received_items, files:request_files(id, kind, purpose, url, name)`;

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
    const rows: ReviewRequestRow[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = supabase
        .from("requests")
        .select(REVIEW_REQUEST_COLUMNS)
        .neq("status", "draft")
        .not("status", "in", OPEN_NOT_IN)
        .or(OPEN_PAID_OR);
      if (kind) q = q.eq("kind", kind);
      const { data, error } = await q.order("status_since", { ascending: true }).order("id").range(from, from + PAGE - 1);
      if (error) return { rows, error };
      rows.push(...((data ?? []) as unknown as ReviewRequestRow[]));
      if (!data || data.length < PAGE) return { rows, error: null };
    }
  };
  // 2. Arsip (Selesai, Ditolak, Ditransfer final): hanya dihitung; isinya dimuat bila tabnya dibuka.
  const archive = (s: RequestStatus, head: boolean) => {
    let q = head
      ? supabase.from("requests").select("id", { count: "exact", head: true })
      : supabase.from("requests").select(REVIEW_REQUEST_COLUMNS);
    q = q.eq("status", s);
    if (s === "paid") q = q.not("kind", "in", `(${OPEN_AFTER_PAID.join(",")})`);
    if (kind) q = q.eq("kind", kind);
    return q;
  };
  const [open, archiveCounts, archived, projectsRes] = await Promise.all([
    loadOpen(),
    Promise.all(ARCHIVE_STATUSES.map((s) => archive(s, true))),
    askedArchive
      ? archive(askedArchive, false).order("status_since", { ascending: false }).limit(ARCHIVE_PAGE)
      : Promise.resolve(null),
    supabase.from("aqua_projects").select("id, number, name"),
  ]);
  const error = open.error ?? archiveCounts.find((c) => c.error)?.error ?? archived?.error ?? null;
  const projectMap = new Map(
    ((projectsRes.data ?? []) as { id: string; number: string | null; name: string }[]).map((p) => [
      p.id,
      p.number ? `${p.number} · ${p.name}` : p.name,
    ]),
  );
  const all = open.rows;
  const archivedCount = Object.fromEntries(ARCHIVE_STATUSES.map((s, i) => [s, archiveCounts[i].count ?? 0]));

  // "Belum di-review" memuat semua pengajuan yang belum ditinjau F&A, termasuk dinas & pengadaan
  // yang masih di tahap penugas/HR/head/TechOps (ditampilkan di bawah yang sudah sampai di F&A).
  const inTab = (r: ReviewRequestRow, s: RequestStatus) =>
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
  const archiveShown = askedArchive === status ? ((archived?.data ?? []) as unknown as ReviewRequestRow[]) : [];
  const archiveHidden = askedArchive === status ? Math.max((archivedCount[status] ?? 0) - archiveShown.length, 0) : 0;
  if ((ARCHIVE_STATUSES as string[]).includes(status)) {
    rows = [...rows, ...archiveShown].sort((a, b) => b.status_since.localeCompare(a.status_since));
  }
  // Permintaan pembayaran berprioritas "Segera" selalu paling atas.
  rows = [...rows.filter(isUrgent), ...rows.filter((r) => !isUrgent(r))];
  // Belum di-review: yang sudah sampai di F&A dulu, lalu yang masih di tahap sebelumnya.
  const upcoming = status === "submitted" ? rows.filter((r) => faReviewStage(r) === "upcoming").length : 0;
  if (upcoming) rows = [...rows.filter((r) => faReviewStage(r) === "now"), ...rows.filter((r) => faReviewStage(r) === "upcoming")];
  const enrichedRows: ReviewRequestRow[] = rows.map((r) => ({
    ...r,
    project_label: r.project_id ? (projectMap.get(r.project_id) ?? null) : null,
  }));

  const statusOptions = REVIEW_TABS.filter((s) => !PROCUREMENT_TABS.includes(s) || counts[s] > 0 || s === status).map((s) => ({
    value: s,
    label: STATUS_LABEL[s],
    count: counts[s],
  }));
  const kindOptions: { value: RequestKind | ""; label: string }[] = [
    { value: "", label: "Semua jenis" },
    ...(Object.entries(KIND_LABEL) as [RequestKind, string][]).map(([value, label]) => ({ value, label })),
  ];

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6">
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

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat pengajuan: {error.message}
        </p>
      )}

      <ReviewBrowser
        rows={enrichedRows}
        status={status}
        kind={kind}
        statusOptions={statusOptions}
        kindOptions={kindOptions}
        statusLabelText={STATUS_LABEL[status]}
        kindLabelText={kind ? KIND_LABEL[kind] : "Semua jenis"}
        upcoming={upcoming}
        archiveHidden={archiveHidden}
        today={todayJakarta()}
        actor={{ id: me.id, dept_code: me.dept_code, app_role: me.app_role }}
      />
    </main>
  );
}
