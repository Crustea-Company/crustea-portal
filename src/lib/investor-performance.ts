// Kinerja proyek untuk investor: ROI (proyeksi RAB vs realisasi), serta SR dan FCR (target RAB vs realisasi per siklus).
// Murni hitungan; dipakai dashboard karyawan dan dashboard investor.
import type { BudgetReport, LedgerData, ProfitParams, ProfitReport } from "./project-ledger";

export type PlanCommodity = { survival_pct?: number; fcr?: number; cycles_per_year?: number } | null | undefined;

export type RatioSeries = {
  target: number | null; // SR: 0-1, FCR: angka (mis. 1,3)
  points: { cycle: number; value: number | null }[];
  average: number | null; // rata-rata siklus yang punya data
  latest: number | null;
};

export type InvestorPerformance = {
  planCapital: number; // modal menurut RAB (capex + biaya)
  capitalBase: number; // modal pembagi ROI realisasi
  capitalBasis: "investor" | "masuk" | "rencana" | "tidak ada";
  cyclesPerYear: number;
  plannedNetPerCycle: number | null;
  plannedReturnYear: number | null; // bagian investor (atau laba bersih bila tanpa investor) per tahun
  roiProjectedYear: number | null;
  paybackYears: number | null;
  realizedReturn: number; // bagian investor dari laba bersih sampai saat ini (boleh minus)
  roiRealized: number | null; // kumulatif
  progress: number | null; // roiRealized / roiProjectedYear
  hasInvestor: boolean;
  sr: RatioSeries;
  fcr: RatioSeries;
};

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

function series(target: number | null, cycles: ProfitReport["cycles"], pick: (c: ProfitReport["cycles"][number]) => number | null): RatioSeries {
  const points = cycles.map((c) => ({ cycle: c.cycle, value: pick(c) }));
  const withData = points.filter((p): p is { cycle: number; value: number } => p.value !== null);
  return {
    target,
    points,
    average: withData.length ? withData.reduce((s, p) => s + p.value, 0) / withData.length : null,
    latest: withData.length ? withData[withData.length - 1].value : null,
  };
}

export function investorPerformance(input: {
  ledger: LedgerData;
  budget: BudgetReport;
  profit: ProfitReport;
  params: ProfitParams | null;
  commodity: PlanCommodity;
  investorCapital: number;
}): InvestorPerformance {
  const { ledger, budget, profit, params, commodity, investorCapital } = input;
  const capexBudget = ledger.budget.filter((b) => b.kind === "capex").reduce((s, b) => s + b.amount, 0);
  const planCapital = budget.costBudget;
  const runningBudget = planCapital - capexBudget; // modal kerja + opex per siklus
  const cyclesPerYear = n(commodity?.cycles_per_year) || 1;
  const investorPct = params?.investor_pct ?? 0;
  const hasInvestor = investorPct > 0;
  const otherPct = params ? (params.bonus_pct + params.zakat_pct) / 100 : 0;

  // Proyeksi (rumus sama dengan RAB: laba kotor = pendapatan - (modal kerja + opex)).
  let plannedNetPerCycle: number | null = null;
  let plannedReturnYear: number | null = null;
  let roiProjectedYear: number | null = null;
  let paybackYears: number | null = null;
  if (budget.incomeBudget > 0 && planCapital > 0) {
    const gross = budget.incomeBudget - runningBudget;
    plannedNetPerCycle = gross - Math.max(0, gross) * otherPct;
    plannedReturnYear = (hasInvestor ? (plannedNetPerCycle * investorPct) / 100 : plannedNetPerCycle) * cyclesPerYear;
    roiProjectedYear = plannedReturnYear / planCapital;
    paybackYears = plannedReturnYear > 0 ? planCapital / plannedReturnYear : null;
  }

  // Realisasi.
  const capitalBasis = investorCapital > 0 ? "investor" : profit.capitalIn > 0 ? "masuk" : planCapital > 0 ? "rencana" : "tidak ada";
  const capitalBase = capitalBasis === "investor" ? investorCapital : capitalBasis === "masuk" ? profit.capitalIn : capitalBasis === "rencana" ? planCapital : 0;
  const realizedReturn = hasInvestor ? (profit.net * investorPct) / 100 : profit.net;
  const roiRealized = capitalBase > 0 ? realizedReturn / capitalBase : null;
  const progress = roiRealized !== null && roiProjectedYear !== null && roiProjectedYear > 0 ? roiRealized / roiProjectedYear : null;

  const srTarget = n(commodity?.survival_pct) > 0 ? n(commodity?.survival_pct) / 100 : null;
  const fcrTarget = n(commodity?.fcr) > 0 ? n(commodity?.fcr) : null;
  return {
    planCapital,
    capitalBase,
    capitalBasis,
    cyclesPerYear,
    plannedNetPerCycle,
    plannedReturnYear,
    roiProjectedYear,
    paybackYears,
    realizedReturn,
    roiRealized,
    progress,
    hasInvestor,
    sr: series(srTarget, profit.cycles, (c) => c.survival),
    fcr: series(fcrTarget, profit.cycles, (c) => c.fcr),
  };
}
