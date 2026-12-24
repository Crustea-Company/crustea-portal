// Bagian dashboard realisasi proyek yang hanya menampilkan (dipakai halaman karyawan dan halaman investor).
import { formatNumber } from "@/lib/format";
import {
  BUDGET_KIND_LABEL,
  stockItemLabel,
  type BudgetReport,
  type ProfitReport,
  type StockBalance,
} from "@/lib/project-ledger";

export const rp = (n: number) => `${n < 0 ? "−" : ""}Rp${formatNumber(Math.round(Math.abs(n)))}`;
export const pct = (n: number | null) => (n === null || !Number.isFinite(n) ? "-" : `${formatNumber(Math.round(n * 1000) / 10)}%`);
export const qty = (n: number) => formatNumber(Math.round(n * 1000) / 1000);
const monthLabel = (ym: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${ym}-01T00:00:00Z`));

const card = "rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm";

function Bar({ value, max, thin = false }: { value: number; max: number; thin?: boolean }) {
  const ratio = max > 0 ? value / max : value > 0 ? 2 : 0;
  const over = ratio > 1.0001;
  const warn = !over && ratio >= 0.85;
  const color = over ? "bg-red-500" : warn ? "bg-amber-500" : "bg-brand-600";
  return (
    <div className={`${thin ? "h-1" : "h-1.5"} w-full overflow-hidden rounded-full bg-slate-100`} aria-hidden>
      <div
        className={`anim-bar-grow h-full rounded-full transition-[width] duration-300 ease-out ${color}`}
        style={{ width: `${Math.min(100, ratio * 100)}%` }}
      />
    </div>
  );
}

const KIND_BADGE: Record<string, string> = {
  expense: "bg-slate-100 text-slate-600",
  capex: "bg-indigo-50 text-indigo-700",
  income: "bg-brand-50 text-brand-700",
};

// ---------- Kartu ringkas ----------
export function SummaryCards({ budget, profit }: { budget: BudgetReport; profit: ProfitReport }) {
  const remaining = budget.costBudget - budget.costActual;
  const absorbRatio = budget.costBudget > 0 ? budget.costActual / budget.costBudget : null;
  const items: { label: string; value: string; sub?: string; tone?: string; bar?: { value: number; max: number } }[] = [
    {
      label: "Anggaran biaya",
      value: rp(budget.costBudget),
      sub: budget.incomeBudget ? `Target ${rp(budget.incomeBudget)}` : undefined,
    },
    {
      label: "Realisasi biaya",
      value: rp(budget.costActual),
      sub: `${pct(absorbRatio)} terserap${budget.unpaid ? ` · belum ${rp(budget.unpaid)}` : ""}`,
      tone: budget.costBudget && budget.costActual > budget.costBudget ? "text-red-700" : undefined,
      bar: budget.costBudget > 0 ? { value: budget.costActual, max: budget.costBudget } : undefined,
    },
    {
      label: "Sisa anggaran",
      value: rp(remaining),
      tone: remaining < 0 ? "text-red-700" : undefined,
      sub: budget.outsideTotal ? `Luar anggaran ${rp(budget.outsideTotal)}` : undefined,
    },
    {
      label: "Pemasukan",
      value: rp(profit.income),
      sub: budget.incomeBudget ? `${pct(profit.income / budget.incomeBudget)} target` : undefined,
    },
    {
      label: "Laba operasional",
      value: rp(profit.gross),
      sub: profit.margin !== null ? `Margin ${pct(profit.margin)}` : "Masuk − operasional",
      tone: profit.gross < 0 ? "text-red-700" : "text-brand-800",
    },
    {
      label: "Saldo kas",
      value: rp(profit.cash),
      sub:
        [
          "Lunas saja",
          profit.receivable ? `piutang ${rp(profit.receivable)}` : null,
          profit.payable ? `utang ${rp(profit.payable)}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      tone: profit.cash < 0 ? "text-red-700" : undefined,
    },
  ];
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
        {items.map((i) => (
          <div key={i.label} className="flex flex-col justify-between gap-1 px-3 py-2.5">
            <div className="flex flex-col gap-0.5">
              <p className="truncate text-[11px] font-medium text-slate-500">{i.label}</p>
              <p className={`text-sm font-bold leading-tight tabular-nums sm:text-[15px] ${i.tone ?? "text-slate-900"}`}>{i.value}</p>
            </div>
            {i.bar && <Bar value={i.bar.value} max={i.bar.max} thin />}
            {i.sub && <p className="truncate text-[11px] leading-snug text-slate-500" title={i.sub}>{i.sub}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------- Anggaran vs realisasi ----------
export function BudgetSection({ report }: { report: BudgetReport }) {
  if (report.groups.length === 0 && report.outside.length === 0) {
    return (
      <section className={card}>
        <h2 className="text-sm font-semibold text-slate-900">Anggaran vs realisasi</h2>
        <p className="mt-1.5 text-xs text-slate-500">Anggaran belum diisi.</p>
      </section>
    );
  }
  const totalRatio = report.costBudget > 0 ? report.costActual / report.costBudget : null;
  const totalRem = report.costBudget - report.costActual;
  return (
    <section className={`${card} flex flex-col gap-2.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-sm font-semibold text-slate-900">Anggaran vs realisasi</h2>
          <span className="text-xs text-slate-500">Klik kelompok untuk rincian pos</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-slate-600">
          <span>
            Serapan <strong className={totalRem < 0 ? "text-red-700" : "text-slate-900"}>{pct(totalRatio)}</strong>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            Sisa <strong className={totalRem < 0 ? "text-red-700" : "text-brand-800"}>{rp(totalRem)}</strong>
          </span>
        </div>
      </div>

      <ul className="flex flex-col gap-1.5">
        {report.groups.map((g) => {
          const ratio = g.budget > 0 ? g.actual / g.budget : null;
          const over = g.kind !== "income" && g.actual > g.budget;
          const warn = !over && g.kind !== "income" && ratio !== null && ratio >= 0.85;
          const rem = g.budget - g.actual;
          const pctTone = over
            ? "bg-red-50 text-red-700 ring-1 ring-red-200/70"
            : warn
              ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70"
              : "bg-slate-100 text-slate-700";
          return (
            <li key={`${g.kind}-${g.grp}`}>
              <details className="group overflow-hidden rounded-xl border border-slate-200 transition-colors hover:border-slate-300">
                <summary className="flex cursor-pointer list-none flex-col gap-1.5 px-3 py-2 hover:bg-slate-50/80 [&::-webkit-details-marker]:hidden">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="inline-block shrink-0 text-[10px] text-slate-400 transition-transform duration-150 group-open:rotate-90" aria-hidden>
                        ▶
                      </span>
                      <span className="break-words text-sm font-semibold text-slate-900">{g.grp}</span>
                      <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${KIND_BADGE[g.kind] ?? "bg-slate-100 text-slate-600"}`}>
                        {BUDGET_KIND_LABEL[g.kind]}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400">{g.lines.length} pos</span>
                      {over && (
                        <span className="shrink-0 rounded-md bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                          Melebihi
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs tabular-nums">
                      <span>
                        <span className={over ? "font-semibold text-red-700" : "font-semibold text-slate-900"}>{rp(g.actual)}</span>
                        <span className="text-slate-400"> / {rp(g.budget)}</span>
                      </span>
                      <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${pctTone}`}>{pct(ratio)}</span>
                    </div>
                  </div>
                  <Bar value={g.actual} max={g.budget} />
                </summary>

                {/* Tampilan HP: kartu ringkas 1 layar tanpa geser samping */}
                <div className="divide-y divide-slate-100 border-t border-slate-100 bg-white sm:hidden">
                  {g.lines.map(({ line, actual, unpaid }) => {
                    const lineRatio = line.amount > 0 ? actual / line.amount : null;
                    const lineOver = g.kind !== "income" && actual > line.amount;
                    const lineRem = line.amount - actual;
                    const meta = [line.note, line.qty ? `${qty(line.qty)} ${line.uom ?? ""} × ${rp(line.price)}` : null].filter(Boolean).join(" · ");
                    return (
                      <div key={line.id} className="px-3 py-2.5">
                        <p className="text-xs font-semibold text-slate-900">{line.item}</p>
                        {(meta || unpaid > 0) && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {meta}
                            {unpaid > 0 && <span className="font-medium text-amber-700">{meta ? " · " : ""}belum lunas {rp(unpaid)}</span>}
                          </p>
                        )}
                        <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-slate-50/90 px-2.5 py-1.5 text-[11px]">
                          <div>
                            <p className="text-[10px] text-slate-400">Anggaran</p>
                            <p className="font-semibold tabular-nums text-slate-800">{rp(line.amount)}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">Realisasi</p>
                            <p className={`tabular-nums ${lineOver ? "font-semibold text-red-700" : "font-medium text-slate-900"}`}>
                              {actual ? rp(actual) : <span className="text-slate-300">-</span>}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-slate-400">Serapan</p>
                            <p className={`tabular-nums ${lineOver ? "font-semibold text-red-700" : "font-medium text-slate-700"}`}>
                              {pct(lineRatio)}
                            </p>
                            {line.amount > 0 && <Bar value={actual} max={line.amount} thin />}
                          </div>
                        </div>
                        <p className="mt-1 text-right text-[11px] tabular-nums text-slate-500">
                          Sisa:{" "}
                          <span className={lineRem < 0 && g.kind !== "income" ? "font-semibold text-red-700" : "font-medium text-slate-700"}>
                            {rp(lineRem)}
                          </span>
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Tampilan tablet & desktop: tabel ringkas */}
                <div className="hidden overflow-x-auto border-t border-slate-100 bg-slate-50/30 sm:block">
                  <table className="w-full min-w-[32rem] text-xs">
                    <thead className="bg-slate-50/80 text-left text-[11px] text-slate-500">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium">Pos / Item</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Anggaran</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Realisasi</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Sisa</th>
                        <th className="w-20 px-2.5 py-1.5 text-right font-medium">Serapan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {g.lines.map(({ line, actual, unpaid }) => {
                        const lineRatio = line.amount > 0 ? actual / line.amount : null;
                        const lineOver = g.kind !== "income" && actual > line.amount;
                        const lineRem = line.amount - actual;
                        const meta = [line.note, line.qty ? `${qty(line.qty)} ${line.uom ?? ""} × ${rp(line.price)}` : null].filter(Boolean).join(" · ");
                        return (
                          <tr key={line.id} className="align-middle hover:bg-slate-50/70">
                            <td className="px-2.5 py-1.5">
                              <p className="font-medium text-slate-900">{line.item}</p>
                              {(meta || unpaid > 0) && (
                                <p className="text-[11px] text-slate-500">
                                  {meta}
                                  {unpaid > 0 && <span className="font-medium text-amber-700">{meta ? " · " : ""}belum lunas {rp(unpaid)}</span>}
                                </p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-slate-600">{rp(line.amount)}</td>
                            <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${lineOver ? "font-semibold text-red-700" : "text-slate-900"}`}>
                              {actual ? rp(actual) : <span className="text-slate-300">-</span>}
                            </td>
                            <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${lineRem < 0 && g.kind !== "income" ? "font-medium text-red-700" : "text-slate-600"}`}>
                              {rp(lineRem)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums">
                              <div className="flex flex-col items-end gap-0.5">
                                <span className={lineOver ? "font-semibold text-red-700" : "text-slate-600"}>{pct(lineRatio)}</span>
                                {line.amount > 0 && <Bar value={actual} max={line.amount} thin />}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    {g.lines.length > 1 && (
                      <tfoot className="border-t border-slate-200 bg-slate-50/80 text-[11px] font-semibold">
                        <tr>
                          <td className="px-2.5 py-1.5 text-slate-600">Subtotal {g.grp}</td>
                          <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-slate-800">{rp(g.budget)}</td>
                          <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${over ? "text-red-700" : "text-slate-900"}`}>{rp(g.actual)}</td>
                          <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${rem < 0 && g.kind !== "income" ? "text-red-700" : "text-slate-800"}`}>{rp(rem)}</td>
                          <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-slate-700">{pct(ratio)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </details>
            </li>
          );
        })}

        {report.outside.length > 0 ? (
          <li>
            <details className="group overflow-hidden rounded-xl border border-amber-200 bg-amber-50/50">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 hover:bg-amber-50 [&::-webkit-details-marker]:hidden">
                <div className="flex items-center gap-1.5">
                  <span className="inline-block text-[10px] text-amber-600 transition-transform duration-150 group-open:rotate-90" aria-hidden>
                    ▶
                  </span>
                  <span className="text-sm font-semibold text-amber-950">Pengeluaran di luar anggaran</span>
                  <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    {report.outside.length} transaksi
                  </span>
                </div>
                <span className="text-xs font-semibold tabular-nums text-amber-900">{rp(report.outsideTotal)}</span>
              </summary>
              <div className="border-t border-amber-200/70 bg-white/80 px-3 py-1.5">
                <ul className="divide-y divide-amber-100 text-xs">
                  {report.outside.slice(0, 10).map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2 py-1">
                      <span className="min-w-0 truncate text-slate-800">
                        {t.description} <span className="text-slate-400">· {t.category}</span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums text-slate-800">{rp(t.amount)}</span>
                    </li>
                  ))}
                  {report.outside.length > 10 && (
                    <li className="py-1 text-[11px] text-amber-800">… dan {report.outside.length - 10} transaksi lain (filter &ldquo;Di luar anggaran&rdquo; di tab Jurnal)</li>
                  )}
                </ul>
              </div>
            </details>
          </li>
        ) : (
          <li className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 px-3 py-1.5 text-xs text-slate-500">
            <span>Pengeluaran di luar anggaran</span>
            <span className="font-medium tabular-nums text-slate-600">Tidak ada (Rp0)</span>
          </li>
        )}
      </ul>
    </section>
  );
}

// ---------- Laba rugi ----------
export function ProfitSection({ report, showShares }: { report: ProfitReport; showShares: boolean }) {
  const row = (label: string, value: number, opts: { bold?: boolean; indent?: boolean; muted?: boolean } = {}) => (
    <div className={`flex justify-between gap-3 py-1 ${opts.bold ? "border-t border-slate-200 font-semibold" : ""}`}>
      <span className={`${opts.indent ? "pl-3" : ""} ${opts.muted ? "text-slate-500" : "text-slate-700"}`}>{label}</span>
      <span className={`tabular-nums ${value < 0 ? "text-red-700" : opts.bold ? "text-slate-900" : "text-slate-700"}`}>{rp(value)}</span>
    </div>
  );
  return (
    <section className={`${card} flex flex-col gap-3`}>
      <h2 className="text-sm font-semibold text-slate-900">Laba rugi & arus kas</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="text-xs sm:text-[13px]">
          {row("Pemasukan", report.income, { bold: false })}
          {report.incomeByCategory.map((c) => (
            <div key={`i-${c.category}`}>{row(c.category, c.amount, { indent: true, muted: true })}</div>
          ))}
          {row("Biaya operasional", -report.expense)}
          {report.expenseByCategory.map((c) => (
            <div key={`e-${c.category}`}>{row(c.category, -c.amount, { indent: true, muted: true })}</div>
          ))}
          {row("Laba / rugi operasional", report.gross, { bold: true })}
          {(report.bonus > 0 || report.zakat > 0) && (
            <>
              {report.bonus > 0 && row("Bonus tim", -report.bonus, { indent: true, muted: true })}
              {report.zakat > 0 && row("Zakat", -report.zakat, { indent: true, muted: true })}
              {row("Laba bersih", report.net, { bold: true })}
            </>
          )}
          {showShares && report.investorShare !== null && (
            <>
              {row("Bagian investor", report.investorShare, { indent: true })}
              {row("Bagian Crustea", report.crusteaShare ?? 0, { indent: true })}
            </>
          )}
        </div>
        <div className="text-xs sm:text-[13px]">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Arus kas proyek</p>
          {row("Modal masuk diterima", report.cashFlow.capitalIn)}
          {row("Pemasukan diterima", report.cashFlow.income)}
          {row("Biaya operasional dibayar", -report.cashFlow.expense)}
          {row("Investasi awal (capex) dibayar", -report.cashFlow.capex)}
          {row("Saldo kas", report.cash, { bold: true })}
          {(report.receivable > 0 || report.payable > 0) && (
            <>
              {report.receivable > 0 && row("Belum diterima", report.receivable, { indent: true, muted: true })}
              {report.payable > 0 && row("Belum dibayar", -report.payable, { indent: true, muted: true })}
              {row("Saldo bila semua lunas", report.cashIfSettled)}
            </>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Saldo kas hanya menghitung transaksi Lunas. Laba rugi menghitung semua transaksi (lunas maupun belum), tanpa capex dan modal masuk. Bonus, zakat, dan bagi hasil memakai persen dari RAB proyek.
          </p>
        </div>
      </div>

      {report.cycles.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-slate-800">Per siklus</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[44rem] text-xs">
              <thead className="bg-slate-50 text-left text-[11px] text-slate-500">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Siklus</th>
                  {report.cycleCategories.map((c) => (
                    <th key={c} className="px-2.5 py-1.5 text-right font-medium">{c}</th>
                  ))}
                  <th className="px-2.5 py-1.5 text-right font-medium">Total biaya</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Pemasukan</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Laba/rugi</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Panen (kg)</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">FCR</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">SR</th>
                </tr>
              </thead>
              <tbody>
                {report.cycles.map((c) => (
                  <tr key={c.cycle} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-2.5 py-1.5 font-medium">{c.cycle}</td>
                    {report.cycleCategories.map((k) => (
                      <td key={k} className="px-2.5 py-1.5 text-right tabular-nums">{c.costByCategory[k] ? rp(c.costByCategory[k]) : "-"}</td>
                    ))}
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{rp(c.cost)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{rp(c.income)}</td>
                    <td className={`px-2.5 py-1.5 text-right font-semibold tabular-nums ${c.profit < 0 ? "text-red-700" : "text-brand-800"}`}>{rp(c.profit)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{c.harvestKg ? qty(c.harvestKg) : "-"}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{c.fcr === null ? "-" : formatNumber(Math.round(c.fcr * 100) / 100)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{pct(c.survival)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            FCR = pakan (kg) ÷ panen (kg). SR (survival rate) = perkiraan ekor dipanen (kg × ekor per kg) ÷ benih ditebar (ekor).
          </p>
        </div>
      )}

      {report.months.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-slate-800">Per bulan</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[32rem] text-xs">
              <thead className="bg-slate-50 text-left text-[11px] text-slate-500">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Bulan</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Modal masuk</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Pemasukan</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Biaya</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Capex</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Laba/rugi</th>
                </tr>
              </thead>
              <tbody>
                {report.months.map((m) => (
                  <tr key={m.month} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-2.5 py-1.5 font-medium text-slate-800">{monthLabel(m.month)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums text-slate-600">{m.capitalIn ? rp(m.capitalIn) : "-"}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums text-brand-800">{m.income ? rp(m.income) : "-"}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums text-slate-700">{m.expense ? rp(m.expense) : "-"}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums text-slate-700">{m.capex ? rp(m.capex) : "-"}</td>
                    <td className={`px-2.5 py-1.5 text-right font-semibold tabular-nums ${m.profit < 0 ? "text-red-700" : "text-slate-900"}`}>{rp(m.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- Stok ----------
export function StockSection({ balances }: { balances: StockBalance[] }) {
  if (balances.length === 0) return null;
  const materials = balances.filter((b) => b.item.kind === "material");
  const products = balances.filter((b) => b.item.kind === "product");
  const th = "px-3 py-2 text-right font-medium";
  const td = "px-3 py-2 text-right tabular-nums";
  return (
    <section className={`${card} flex flex-col gap-4`}>
      <h2 className="font-semibold text-slate-900">Stok</h2>
      {materials.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Bahan baku (belum dipacking)</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[32rem] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Bahan</th>
                  <th className={th}>Diterima</th>
                  <th className={th}>Terpakai packing</th>
                  <th className={th}>Penyesuaian</th>
                  <th className={th}>Sisa</th>
                  <th className={th}>Rencana</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((b) => (
                  <tr key={b.item.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">{stockItemLabel(b.item)}</td>
                    <td className={td}>{qty(b.received)}</td>
                    <td className={td}>{qty(b.used)}</td>
                    <td className={td}>{qty(b.adjust)}</td>
                    <td className={`${td} font-semibold ${b.balance < 0 ? "text-red-700" : ""}`}>
                      {qty(b.balance)} {b.item.unit}
                    </td>
                    <td className={`${td} text-slate-500`}>{qty(b.item.plan_qty)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {products.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Produk jadi</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[46rem] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Produk</th>
                  <th className={th}>Dipacking</th>
                  <th className={th}>Terjual</th>
                  <th className={th}>Sampel</th>
                  <th className={th}>Rusak</th>
                  <th className={th}>Retur</th>
                  <th className={th}>Opname</th>
                  <th className={th}>Tersedia</th>
                  <th className={th}>Rencana</th>
                  <th className={th}>Nilai @harga jual</th>
                </tr>
              </thead>
              <tbody>
                {products.map((b) => (
                  <tr key={b.item.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">{stockItemLabel(b.item)}</td>
                    <td className={td}>{qty(b.received)}</td>
                    <td className={td}>{qty(b.sold)}</td>
                    <td className={td}>{qty(b.sample)}</td>
                    <td className={td}>{qty(b.damaged)}</td>
                    <td className={td}>{qty(b.returned)}</td>
                    <td className={td}>{qty(b.adjust)}</td>
                    <td className={`${td} font-semibold ${b.balance < 0 ? "text-red-700" : ""}`}>
                      {qty(b.balance)} {b.item.unit}
                    </td>
                    <td className={`${td} text-slate-500`}>{qty(b.item.plan_qty)}</td>
                    <td className={td}>{rp(b.value)}</td>
                  </tr>
                ))}
                <tr className="border-t border-slate-200 font-semibold">
                  <td className="px-3 py-2">Total</td>
                  <td className={td}>{qty(products.reduce((s, b) => s + b.received, 0))}</td>
                  <td className={td}>{qty(products.reduce((s, b) => s + b.sold, 0))}</td>
                  <td className={td} colSpan={4} />
                  <td className={td}>{qty(products.reduce((s, b) => s + b.balance, 0))}</td>
                  <td className={`${td} text-slate-500`}>{qty(products.reduce((s, b) => s + b.item.plan_qty, 0))}</td>
                  <td className={td}>{rp(products.reduce((s, b) => s + b.value, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
