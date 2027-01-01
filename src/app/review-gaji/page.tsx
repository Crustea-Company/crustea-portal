import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import AuthCard from "@/components/AuthCard";
import { createServiceClient } from "@/lib/supabase/service";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { todayJakarta } from "@/lib/format";
import { periodLabel, periodLabelWithRange, periodOf } from "@/lib/ats";
import { loadPayroll } from "@/lib/payroll-data";
import { resolvePayrollReviewActor } from "@/lib/payroll-review-auth";
import { leaveReviewPage } from "./actions";
import CodeForm from "./CodeForm";
import ReviewClient from "./ReviewClient";

export const metadata: Metadata = {
  title: "Review Gaji CEO - Crustea",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const PERIOD_RE = /^\d{4}-\d{2}-01$/;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ReviewGajiPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const requested = typeof sp.periode === "string" && PERIOD_RE.test(sp.periode) ? sp.periode : "";

  const { actor, notice } = await resolvePayrollReviewActor(true);
  if (!actor) {
    return (
      <AuthCard title="Review Gaji CEO" subtitle="Tinjau rekap remunerasi & catatan HR Crustea">
        <CodeForm notice={notice} period={requested} />
      </AuthCard>
    );
  }

  const sb = createServiceClient();
  if (!sb) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Layanan server belum siap untuk memuat halaman review gaji. Hubungi admin.
        </p>
      </main>
    );
  }

  // Ambil daftar periode yang punya snapshot (terbaru dulu).
  const snapPeriodsRes = await fetchAll<{ period_month: string }>(() =>
    sb.from("period_snapshots").select("period_month").order("period_month").order("employee_id"),
  );
  if (snapPeriodsRes.error) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat daftar periode: {snapPeriodsRes.error.message}
        </p>
      </main>
    );
  }

  const currentPeriod = periodOf(todayJakarta());
  const snapshotPeriods = new Set(snapPeriodsRes.data.map((r) => r.period_month));
  const periods = [...new Set([currentPeriod, ...snapshotPeriods])].sort((a, b) => b.localeCompare(a));
  const draftPeriods = periods.filter((p) => !snapshotPeriods.has(p));
  const selected = (requested && periods.includes(requested) ? requested : periods[0]) ?? null;

  const payroll = selected ? await loadPayroll(sb, selected) : null;

  const isReadOnlyCode = actor.kind === "code" && actor.accessMode === "read_only";
  const canEdit =
    !isReadOnlyCode &&
    Boolean(payroll) &&
    !payroll!.error &&
    payroll!.adjustmentsReady &&
    payroll!.reviewReady &&
    !payroll!.importedPeriod &&
    payroll!.published.length === 0;

  const readOnlyReason = !payroll || payroll.error
    ? null
    : isReadOnlyCode
      ? "Kode akses ini menggunakan mode Hanya baca (tidak dapat mengubah catatan, tambahan/potongan, atau menyetujui rekap)."
      : !payroll.reviewReady
        ? "Fitur review CEO belum diaktifkan di database (migrasi 126_review_gaji_ceo.sql belum dijalankan)."
        : payroll.importedPeriod
          ? "Periode ini hasil impor dari Excel Remunerasi 2026."
          : payroll.published.length > 0
            ? "Slip gaji periode ini sudah diterbitkan ke karyawan. Perubahan catatan dan penyesuaian hanya aktif sebelum slip diterbitkan."
            : null;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Image src="/brand/crustea-logo.png" alt="Crustea" width={24} height={32} className="h-8 w-auto shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Crustea · Review Gaji</p>
              <p className="truncate text-xs text-slate-500">
                Masuk sebagai:{" "}
                <span className="font-medium text-slate-700">
                  {actor.kind === "code" ? `${actor.label} (…${actor.codeHint})` : actor.label}
                </span>
                {isReadOnlyCode && (
                  <span className="ml-1.5 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                    Hanya baca
                  </span>
                )}
              </p>
            </div>
          </div>
          {actor.kind === "employee" ? (
            <Link
              href={actor.role === "admin" ? "/admin?bagian=rekap-gaji" : "/"}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {actor.role === "admin" ? "Kembali ke Rekap Admin" : "Kembali ke Portal"}
            </Link>
          ) : (
            <form action={leaveReviewPage} className="shrink-0">
              <button
                type="submit"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Keluar
              </button>
            </form>
          )}
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        {!selected ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
            Belum ada periode ATS yang ditutup.
          </p>
        ) : payroll?.error ? (
          <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            Gagal memuat rekap gaji: {payroll.error}
          </p>
        ) : (
          <ReviewClient
            periods={periods}
            draftPeriods={draftPeriods}
            selectedPeriod={selected}
            periodLabel={periodLabel(selected)}
            periodRangeLabel={periodLabelWithRange(selected)}
            rows={payroll!.rows}
            periodReview={payroll!.periodReview}
            prevTotalNet={payroll!.prevTotalNet}
            prevTotalPeriod={payroll!.prevTotalPeriod}
            isDraftPeriod={payroll!.isDraftPeriod}
            isAdminActor={actor.kind === "employee" && actor.role === "admin"}
            canEdit={canEdit}
            readOnlyReason={readOnlyReason}
          />
        )}
        <p className="pb-6 text-center text-xs text-slate-400">
          Catatan HR &amp; CEO bersifat internal dan tidak pernah ditampilkan pada slip gaji karyawan.
        </p>
      </main>
    </div>
  );
}
