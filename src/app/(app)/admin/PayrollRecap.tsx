import Link from "next/link";
import SearchableSelect from "@/components/SearchableSelect";
import type { createClient } from "@/lib/supabase/server";
import { periodLabel, periodLabelWithRange } from "@/lib/ats";
import { loadPayroll } from "@/lib/payroll-data";
import { PAYROLL_SORTS, type PayrollSort } from "@/lib/payroll";
import PayrollList from "./PayrollList";

// Rekap gaji satu periode ATS yang sudah dikunci (khusus admin).
// Ketercapaian diambil dari snapshot (period_snapshots) dan TIDAK dihitung ulang,
// jadi log susulan/koreksi setelah periode dikunci tidak mengubah gaji (hanya ditampilkan sebagai catatan).
// Gaji memakai gaji bulanan yang tersimpan saat ini di Admin > Gaji. Potongan/tambahan & slip: migrasi 039.
export default async function PayrollRecap({
  supabase,
  periods,
  selected,
  sort,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  periods: string[]; // periode yang punya snapshot, terbaru dulu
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

  const { rows, published, adjustmentsReady, importedPeriod, error } = await loadPayroll(supabase, selected);
  if (error) {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        Gagal memuat rekap gaji: {error}
      </p>
    );
  }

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
          options={periods.map((p) => ({ value: p, label: periodLabel(p) }))}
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

      <PayrollList
        rows={rows}
        published={published}
        period={selected}
        periodLabel={periodLabel(selected)}
        sort={sortKey}
        adjustmentsReady={adjustmentsReady}
        importedPeriod={importedPeriod}
      />

      <p className="text-xs text-slate-500">
        Rumus: gaji dibayar = gaji bulanan x ketercapaian, maksimal gaji penuh (tanpa lembur); karyawan yang tidak wajib
        ATS dibayar penuh. Gaji bersih = gaji dibayar + tambahan - potongan. Ketercapaian diambil dari snapshot saat
        periode dikunci dan tidak dihitung ulang. Gaji memakai angka yang tersimpan di tab Gaji saat ini.
      </p>
    </div>
  );
}
