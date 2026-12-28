import Link from "next/link";
import SearchableSelect from "@/components/SearchableSelect";
import type { createClient } from "@/lib/supabase/server";
import { periodLabel, periodLabelWithRange } from "@/lib/ats";
import { loadPayroll } from "@/lib/payroll-data";
import { PAYROLL_SORTS, type PayrollAccessCodeInfo, type PayrollSort } from "@/lib/payroll";
import PayrollList from "./PayrollList";

// Rekap gaji satu periode ATS yang sudah dikunci (khusus admin).
// Ketercapaian diambil dari snapshot (period_snapshots) dan TIDAK dihitung ulang,
// jadi log susulan/koreksi setelah periode dikunci tidak mengubah gaji (hanya ditampilkan sebagai catatan).
// Gaji memakai gaji bulanan yang tersimpan saat ini di Admin > Gaji. Potongan/tambahan & slip: migrasi 039.
export default async function PayrollRecap({
  supabase,
  periods,
  draftPeriods = [],
  selected,
  sort,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  periods: string[]; // periode yang punya snapshot + periode berjalan, terbaru dulu
  draftPeriods?: string[]; // periode yang belum punya snapshot (belum ditutup)
  selected: string | null;
  sort: string;
}) {
  if (!selected) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
        Belum ada periode yang ditutup. Tutup periode dulu di tab{" "}
        <Link href="/admin?bagian=periode" className="font-medium text-brand-700 underline underline-offset-2">
          Periode ATS
        </Link>
        .
      </p>
    );
  }

  const [payroll, codesRes] = await Promise.all([
    loadPayroll(supabase, selected),
    supabase
      .from("payroll_access_codes")
      .select("id, label, code_hint, expires_on, revoked_at, created_at, last_used_at, use_count")
      .order("created_at", { ascending: false }),
  ]);
  const {
    rows,
    published,
    adjustmentsReady,
    importedPeriod,
    isDraftPeriod,
    reviewReady,
    periodReview,
    prevTotalNet,
    prevTotalPeriod,
    error,
  } = payroll;
  if (error) {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        Gagal memuat rekap gaji: {error}
      </p>
    );
  }
  const accessCodes: PayrollAccessCodeInfo[] = !codesRes.error
    ? (codesRes.data ?? []).map((c) => ({
        id: c.id as string,
        label: c.label as string,
        codeHint: c.code_hint as string,
        expiresOn: (c.expires_on as string | null) ?? null,
        revokedAt: (c.revoked_at as string | null) ?? null,
        createdAt: c.created_at as string,
        lastUsedAt: (c.last_used_at as string | null) ?? null,
        useCount: Number(c.use_count ?? 0),
      }))
    : [];

  const sortKey: PayrollSort = PAYROLL_SORTS.find((s) => s.key === sort)?.key ?? "dept";

  return (
    <div className="flex flex-col gap-3">
      <form className="flex flex-wrap items-center gap-2 text-sm" action="/admin">
        <input type="hidden" name="bagian" value="rekap-gaji" />
        <input type="hidden" name="urut" value={sortKey} />
        <label htmlFor="periode" className="text-slate-600">
          Periode
        </label>
        <SearchableSelect
          id="periode"
          name="periode"
          ariaLabel="Periode"
          defaultValue={selected}
          searchPlaceholder="Cari periode…"
          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
          options={periods.map((p) => ({
            value: p,
            label: draftPeriods.includes(p) ? `${periodLabel(p)} (belum ditutup)` : periodLabel(p),
          }))}
        />
        <button
          type="submit"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
        >
          Tampilkan
        </button>
      </form>

      <p className="text-xs text-slate-500">
        {periodLabelWithRange(selected)}. Semua karyawan aktif (sama dengan tab Gaji), ditambah karyawan nonaktif yang
        punya snapshot periode ini.
      </p>

      {!adjustmentsReady && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Potongan, tambahan, dan slip gaji belum aktif. Jalankan dulu migrasi{" "}
          <span className="font-mono">039_potongan_dan_slip_gaji.sql</span> di Supabase.
        </p>
      )}

      {!reviewReady && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Catatan HR/CEO dan kode akses review CEO belum aktif. Jalankan dulu migrasi{" "}
          <span className="font-mono">126_review_gaji_ceo.sql</span> di Supabase.
        </p>
      )}

      <PayrollList
        rows={rows}
        published={published}
        period={selected}
        periodLabel={periodLabel(selected)}
        sort={sortKey}
        adjustmentsReady={adjustmentsReady}
        importedPeriod={importedPeriod}
        isDraftPeriod={isDraftPeriod}
        reviewReady={reviewReady}
        periodReview={periodReview}
        prevTotalNet={prevTotalNet}
        prevTotalPeriod={prevTotalPeriod}
        accessCodes={accessCodes}
      />

      <p className="text-xs text-slate-500">
        Rumus: gaji dibayar = gaji bulanan x ketercapaian, maksimal gaji penuh (tanpa lembur); karyawan yang tidak wajib
        ATS dibayar penuh. Gaji bersih = gaji dibayar + tambahan - potongan. Ketercapaian diambil dari snapshot saat
        periode dikunci dan tidak dihitung ulang. Gaji memakai angka yang tersimpan di tab Gaji saat ini.
      </p>
    </div>
  );
}
