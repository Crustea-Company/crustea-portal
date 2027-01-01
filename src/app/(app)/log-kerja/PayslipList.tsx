"use client";

import CollapsibleCard from "@/components/CollapsibleCard";
import { formatNumber } from "@/lib/format";
import { periodLabel } from "@/lib/ats";
import type { SlipData } from "@/lib/payroll";
import { downloadSlips } from "@/lib/payslip-pdf";

const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(Math.round(n)))}`;

// Slip gaji milik sendiri yang sudah diterbitkan admin (Admin > Rekap gaji > Terbitkan slip).
// verifyCode kosong = migrasi 040 belum dijalankan (PDF tercetak sebagai DRAF).
export default function PayslipList({
  slips,
  title = "Slip gaji",
}: {
  slips: { data: SlipData; publishedAt: string; verifyCode: string | null }[];
  title?: string;
}) {
  return (
    <CollapsibleCard
      title={title}
      badge={<span className="text-xs font-normal text-slate-400">Hanya terlihat oleh Anda</span>}
    >
      {slips.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
          Belum ada slip gaji yang diterbitkan.
        </p>
      ) : (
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
      )}
    </CollapsibleCard>
  );
}
