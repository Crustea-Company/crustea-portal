"use client";

import { formatNumber } from "@/lib/format";
import { periodLabel } from "@/lib/ats";
import type { SlipData } from "@/lib/payroll";
import { downloadSlips } from "@/lib/payslip-pdf";

const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(Math.round(n)))}`;

// Slip gaji milik sendiri yang sudah diterbitkan admin (Admin > Rekap gaji > Terbitkan slip).
// verifyCode kosong = migrasi 040 belum dijalankan (PDF tercetak sebagai DRAF).
export default function PayslipList({
  slips,
}: {
  slips: { data: SlipData; publishedAt: string; verifyCode: string | null }[];
}) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Slip gaji</h2>
        <p className="text-xs text-slate-400">Hanya terlihat oleh Anda</p>
      </div>
      <ul className="flex flex-col gap-2">
        {slips.map(({ data, publishedAt, verifyCode }) => (
          <li
            key={data.period_month}
            className="card-hover flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm"
          >
            <div>
              <p className="font-medium text-slate-900">{periodLabel(data.period_month)}</p>
              <p className="text-xs text-slate-600">
                Take home pay <span className="font-semibold text-slate-900">{rupiah(data.net)}</span>
                {data.deductions > 0 && ` · potongan ${rupiah(data.deductions)}`}
                {data.additions > 0 && ` · tambahan ${rupiah(data.additions)}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadSlips([{ data, publishedAt, verifyCode }])}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Unduh PDF
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
