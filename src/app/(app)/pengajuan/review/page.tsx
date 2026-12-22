import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import { redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { todayJakarta } from "@/lib/format";
import {
  KIND_LABEL,
  canReviewRequests,
  canSeeAllRequests,
  isOverdue,
  type RequestKind,
  type RequestStatus,
} from "@/lib/requests";
import type { BankAccountLite } from "@/lib/bank-account";
import type { ReviewRequestRow, ReviewWorkbenchTab } from "@/lib/request-review-export";
import ReviewBrowser from "./ReviewBrowser";

export const metadata: Metadata = { title: "Meja Kerja Finance - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// "*" supaya kolom migrasi 092 (payment_items, fa_note) ikut terbaca tanpa error bila migrasi belum jalan.
// sla_due adalah kolom hitung database, jadi wajib disebut eksplisit.
const REVIEW_REQUEST_COLUMNS =
  "*, sla_due, requester:employees!requests_requester_id_fkey(full_name), files:request_files(id, kind, purpose, url, name, drive_upload_id)";

const VALID_TABS: ReviewWorkbenchTab[] = ["perlu_cek", "proses_tf", "lunas", "semua", "revisi_ditolak"];

function resolveInitialTab(
  tabParam: string | undefined,
  statusParam: string | undefined,
  isCeo: boolean,
): { tab: ReviewWorkbenchTab; legacyStatus: RequestStatus | "" } {
  if (tabParam && (VALID_TABS as string[]).includes(tabParam)) {
    return { tab: tabParam as ReviewWorkbenchTab, legacyStatus: "" };
  }
  if (statusParam) {
    if (statusParam === "approved" || statusParam === "payment_approved") {
      return { tab: "proses_tf", legacyStatus: "" };
    }
    if (statusParam === "paid" || statusParam === "completed") {
      return { tab: "lunas", legacyStatus: "" };
    }
    if (statusParam === "needs_revision" || statusParam === "rejected") {
      return { tab: "revisi_ditolak", legacyStatus: "" };
    }
    if (statusParam === "ceo_review") {
      return { tab: "perlu_cek", legacyStatus: "ceo_review" };
    }
  }
  if (isCeo) return { tab: "perlu_cek", legacyStatus: "ceo_review" };
  return { tab: "proses_tf", legacyStatus: "" };
}

export default async function ReviewPage({ searchParams }: { searchParams: SearchParams }) {
  const me = (await getCurrentEmployee())!;
  if (!canSeeAllRequests(me)) redirect("/pengajuan");

  const params = await searchParams;
  const tabParam = typeof params.tab === "string" ? params.tab : undefined;
  const statusParam = typeof params.status === "string" ? params.status : undefined;
  const initialKind =
    typeof params.jenis === "string" && params.jenis in KIND_LABEL ? (params.jenis as RequestKind) : "";
  const initialMonth =
    typeof params.bulan === "string" && /^\d{4}-\d{2}$/.test(params.bulan) ? params.bulan : "";

  const supabase = await createClient();
  const isReviewer = canReviewRequests(me);

  const [reqRes, projectsRes, banksRes] = await Promise.all([
    fetchAll<ReviewRequestRow>(() =>
      supabase
        .from("requests")
        .select(REVIEW_REQUEST_COLUMNS)
        .neq("status", "draft")
        .order("status_since", { ascending: false })
        .order("id"),
    ),
    supabase.from("aqua_projects").select("id, number, name"),
    isReviewer
      ? supabase.from("employee_bank_accounts").select("employee_id, bank_name, account_number, account_holder")
      : Promise.resolve({ data: null, error: null }),
  ]);

  const migration092Ready = isReviewer ? !banksRes.error : true;
  const projectMap = new Map(
    ((projectsRes.data ?? []) as { id: string; number: string | null; name: string }[]).map((p) => [
      p.id,
      p.number ? `${p.number} · ${p.name}` : p.name,
    ]),
  );
  const bankMap = new Map<string, BankAccountLite>(
    (!banksRes.error ? ((banksRes.data ?? []) as (BankAccountLite & { employee_id: string })[]) : []).map((b) => [
      b.employee_id,
      { bank_name: b.bank_name, account_number: b.account_number, account_holder: b.account_holder },
    ]),
  );

  const allRows: ReviewRequestRow[] = reqRes.data.map((r) => ({
    ...r,
    project_label: r.project_id ? (projectMap.get(r.project_id) ?? null) : null,
    requester_bank: bankMap.get(r.requester_id) ?? null,
  }));

  const overdue = allRows.filter(isOverdue).length;
  const { tab: initialTab, legacyStatus } = resolveInitialTab(tabParam, statusParam, me.app_role === "ceo");
  // Jika belum memilih tab khusus dan tab proses_tf kosong sedangkan perlu_cek ada isinya, buka perlu_cek dulu.
  const effectiveTab: ReviewWorkbenchTab =
    !tabParam && !statusParam && me.app_role !== "ceo" && initialTab === "proses_tf"
      ? allRows.some((r) => r.status === "approved" || r.status === "payment_approved")
        ? "proses_tf"
        : "perlu_cek"
      : initialTab;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 pb-28">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengajuan</p>
        <h1 className="text-2xl font-bold text-slate-900">Review Finance &amp; Accounting</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          {isReviewer
            ? "Pantau progres transfer (belum TF, sebagian poin, hingga lunas) dan catatan progres dalam satu layar ringkas."
            : "Anda hanya bisa melihat (atau menyetujui pengajuan Menunggu CEO). Peninjauan dilakukan oleh F&A."}
        </p>
      </div>

      <GuideBox code="APP-08" title="Cara meninjau" />

      {!migration092Ready && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
          Migrasi <span className="font-mono font-semibold">092_meja_kerja_finance_dan_rekening.sql</span> belum
          dijalankan di Supabase. Checklist <strong>Progres Transfer per Poin</strong>, tombol 1-klik{" "}
          <strong>Setujui &amp; TF</strong>, <strong>Transfer Massal</strong>, <strong>Catatan Progres</strong>, dan{" "}
          <strong>Rekening Profil</strong> akan aktif otomatis setelah migrasi dijalankan.
        </p>
      )}

      {overdue > 0 && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
          {overdue} pengajuan lewat SLA (lebih dari 2 hari kerja di status yang sama).
        </p>
      )}

      {reqRes.error && (
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat pengajuan: {reqRes.error.message}
        </p>
      )}

      <ReviewBrowser
        allRows={allRows}
        initialTab={effectiveTab}
        initialKind={initialKind}
        initialMonth={initialMonth}
        initialStatusFilter={legacyStatus}
        today={todayJakarta()}
        actor={{ id: me.id, dept_code: me.dept_code, app_role: me.app_role }}
        migration092Ready={migration092Ready}
      />
    </main>
  );
}
