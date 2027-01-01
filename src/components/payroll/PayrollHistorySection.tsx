"use client";

import { formatNumber } from "@/lib/format";
import { formatPercent, periodLabel } from "@/lib/ats";
import type { PayrollHistoryItem } from "@/lib/payroll";

const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(Math.round(n)))}`;

export function PayrollDeltaBadge({
  current,
  previous,
}: {
  current: number | null;
  previous: number | null | undefined;
}) {
  if (current === null || previous === null || previous === undefined) return null;
  const diff = Math.round(current - previous);
  if (diff === 0) {
    return <span className="text-slate-500">(sama dgn bln lalu)</span>;
  }
  return (
    <span className={`whitespace-nowrap font-medium ${diff > 0 ? "text-brand-700" : "text-amber-700"}`}>
      ({diff > 0 ? "+" : "-"}
      {rupiah(Math.abs(diff))})
    </span>
  );
}

export default function PayrollHistorySection({
  history,
}: {
  history: PayrollHistoryItem[] | undefined;
}) {
  if (!history || history.length === 0) {
    return (
      <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-400">
        Belum ada riwayat gaji periode sebelumnya.
      </p>
    );
  }

  return (
    <details className="mt-2 border-t border-slate-100 pt-2">
      <summary className="cursor-pointer text-xs font-semibold text-brand-700 hover:underline">
        Lihat riwayat gaji ({history.length} bulan terakhir)
      </summary>
      <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-2.5 py-1.5 font-medium">Periode</th>
              <th className="px-2.5 py-1.5 text-right font-medium">% ATS</th>
              <th className="px-2.5 py-1.5 text-right font-medium">Gaji pokok</th>
              <th className="px-2.5 py-1.5 text-right font-medium">Gaji bersih</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.periodMonth} className="border-t border-slate-100">
                <td className="px-2.5 py-1.5 text-slate-800">
                  {periodLabel(h.periodMonth)}
                  {h.source === "import" && (
                    <span className="ml-1 text-[10px] text-slate-400">(impor)</span>
                  )}
                </td>
                <td className="px-2.5 py-1.5 text-right tabular-nums text-slate-600">
                  {h.achievement === null ? "-" : formatPercent(h.achievement)}
                </td>
                <td className="px-2.5 py-1.5 text-right tabular-nums text-slate-600">
                  {h.salary === null ? "-" : rupiah(h.salary)}
                </td>
                <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                  {rupiah(h.net)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
