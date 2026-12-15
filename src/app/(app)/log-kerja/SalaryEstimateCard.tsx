import type { Employee } from "@/lib/auth";
import { formatNumber } from "@/lib/format";
import { formatHours, formatPercent, monthlyExpectedHours, periodLabelWithRange, salaryEstimate } from "@/lib/ats";

const rupiah = (n: number) => `Rp${formatNumber(Math.round(n))}`;

// Estimasi gaji periode berjalan. Hanya ditampilkan ke pemilik gaji itu sendiri
// (halaman tidak memuat gaji saat admin membuka log orang lain; RLS migrasi 038 juga membatasi).
export default function SalaryEstimateCard({
  salary,
  empStatus,
  periodMinutes,
  currentPeriod,
}: {
  salary: number;
  empStatus: Employee["emp_status"];
  periodMinutes: number;
  currentPeriod: string;
}) {
  const r = salaryEstimate(salary, empStatus, periodMinutes);
  const minutesLeft = monthlyExpectedHours(empStatus) * 60 - periodMinutes;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-slate-500">Estimasi gaji periode ini</p>
        <p className="text-xs text-slate-400">Hanya terlihat oleh Anda</p>
      </div>
      <p className={`mt-1 text-3xl font-bold ${r.full ? "text-brand-700" : "text-slate-900"}`}>{rupiah(r.estimate)}</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className="anim-bar-grow h-full rounded-full bg-brand-600 transition-[width] duration-300 ease-out"
          style={{ width: `${Math.min(r.achievement, 1) * 100}%` }}
        />
      </div>
      <p className="mt-2 text-sm text-slate-600">
        dari gaji {rupiah(salary)} · ketercapaian {formatPercent(r.achievement)} · Rp
        {new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(r.perMinute)}/menit
      </p>
      {r.full ? (
        <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
          Jam kerja periode ini sudah terpenuhi. Gaji dibayar penuh sesuai kesepakatan (tidak ada lembur).
        </p>
      ) : (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Penuhi jam kerjamu: masih kurang {formatHours(minutesLeft)} jam
        </p>
      )}
      <p className="mt-1.5 text-xs text-slate-500">
        {periodLabelWithRange(currentPeriod)}. Perkiraan dari log yang sudah dicatat, bukan slip gaji resmi.
      </p>
    </section>
  );
}
