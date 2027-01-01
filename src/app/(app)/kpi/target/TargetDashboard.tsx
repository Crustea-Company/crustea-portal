"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import { formatDate, formatNumber } from "@/lib/format";
import {
  OTHER_KEY,
  REVENUE_STATUS,
  TARGET_DIVISIONS,
  allocationIssues,
  allocationKey,
  hasTarget,
  isInvestorCapital,
  pct,
  quarterLabel,
  sourceProjection,
  sourceTarget,
  type QuarterTarget,
  type Revenue,
  type TargetSource,
} from "@/lib/kpi";
import type { PaidLead } from "@/lib/kpi-data";
import {
  computeStrategyRealization,
  type StrategyProductOption,
  type StrategyProjectOption,
} from "@/lib/strategy-realization";
import RevenueEditor from "./RevenueEditor";
import TargetEditor from "./TargetEditor";

const rp = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(n))}`;

/** Format rupiah ringkas untuk label grafik agar tidak bertumpuk di layar kecil. */
function rpCompact(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    const v = abs / 1_000_000_000;
    return `${sign}Rp${v.toLocaleString("id-ID", { maximumFractionDigits: v >= 10 ? 1 : 2 })} M`;
  }
  if (abs >= 1_000_000) {
    const v = abs / 1_000_000;
    return `${sign}Rp${v.toLocaleString("id-ID", { maximumFractionDigits: v >= 10 ? 0 : 1 })} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp${Math.round(abs / 1_000).toLocaleString("id-ID")} rb`;
  }
  return `${sign}Rp${formatNumber(abs)}`;
}

const monthName = (ym: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "short", timeZone: "UTC" }).format(new Date(`${ym}-01T00:00:00Z`));

const sum = (a: number[]) => a.reduce((s, n) => s + n, 0);

type ViewMode = "ringkas" | "tabel";
type DataTab = "pendapatan" | "penjualan";
type RevFilter = "semua" | "paid" | "unpaid" | "issue";

type Props = {
  picked: QuarterTarget;
  months: string[];
  sources: TargetSource[];
  revenues: Revenue[];
  leads: PaidLead[];
  products: StrategyProductOption[];
  projects: StrategyProjectOption[];
  /** Realisasi per kunci sumber (atau OTHER_KEY) untuk 3 bulan kuartal. */
  realEntries: [string, number[]][];
  initialDivision: string | null;
  canManage: boolean;
  canRecord: boolean;
  today: string;
};

export default function TargetDashboard({
  picked,
  months,
  sources,
  revenues,
  leads,
  products,
  projects,
  realEntries,
  initialDivision,
  canManage,
  canRecord,
  today,
}: Props) {
  const [division, setDivision] = useState<string | null>(initialDivision);
  const [viewMode, setViewMode] = useState<ViewMode>("ringkas");
  const [dataTab, setDataTab] = useState<DataTab>("pendapatan");
  const [revFilter, setRevFilter] = useState<RevFilter>("semua");
  const [revQuery, setRevQuery] = useState("");
  const [dataCardOpen, setDataCardOpen] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const dataSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!flashKey) return;
    const t = setTimeout(() => setFlashKey(null), 950);
    return () => clearTimeout(t);
  }, [flashKey]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(t);
  }, [feedback]);

  function notifySaved(message: string, flash?: string) {
    setFeedback(message);
    if (flash) setFlashKey(flash);
  }

  const realMap = useMemo(() => new Map<string, number[]>(realEntries), [realEntries]);
  const sourceReal = useCallback((s: TargetSource) => sum(realMap.get(String(s.id)) ?? []), [realMap]);
  const qName = quarterLabel(picked);

  // Perhitungan seluruh perusahaan (untuk ringkasan atas & grafik divisi)
  const totalWeight = useMemo(() => sources.reduce((acc, s) => acc + (s.weight ?? 0), 0), [sources]);
  const totalProjection = useMemo(() => sources.reduce((acc, s) => acc + sourceProjection(s), 0), [sources]);
  const other = realMap.get(OTHER_KEY) ?? [0, 0, 0];
  const monthTotalsAll = useMemo(() => months.map((_, i) => sum([...realMap.values()].map((r) => r[i]))), [months, realMap]);

  const sortedDivisions = useMemo(() => [...TARGET_DIVISIONS].sort((a, b) => a.localeCompare(b, "id")), []);

  const allDivisions = useMemo(() => {
    return sortedDivisions.filter((d) => sources.some((s) => s.division === d)).map((d) => {
      const ss = sources.filter((s) => s.division === d);
      return {
        division: d,
        sources: ss,
        weight: ss.reduce((s, x) => s + (x.weight ?? 0), 0),
        target: ss.reduce((s, x) => s + sourceTarget(picked.total, x), 0),
        projection: ss.reduce((s, x) => s + sourceProjection(x), 0),
        strategies: ss.reduce((s, x) => s + x.strategies.length, 0),
        real: ss.reduce((s, x) => s + sourceReal(x), 0),
      };
    });
  }, [sources, picked.total, sourceReal, sortedDivisions]);

  // Perhitungan sesuai filter divisi aktif
  const shown = useMemo(() => (division ? sources.filter((s) => s.division === division) : sources), [division, sources]);
  const shownWeight = shown.reduce((s, x) => s + (x.weight ?? 0), 0);
  const shownTarget = shown.reduce((s, x) => s + sourceTarget(picked.total, x), 0);
  const shownProjection = shown.reduce((s, x) => s + sourceProjection(x), 0);
  const shownMonths = useMemo(
    () => (division ? months.map((_, i) => sum(shown.map((s) => (realMap.get(String(s.id)) ?? [0, 0, 0])[i]))) : monthTotalsAll),
    [division, months, shown, realMap, monthTotalsAll],
  );
  const shownReal = sum(shownMonths);
  const shownTargetBase = division ? shownTarget : picked.total;
  const shownPct = pct(shownReal, shownTargetBase);
  const shownRemaining = Math.max(shownTargetBase - shownReal, 0);

  // Sumber data realisasi (Penjualan & Pendapatan lain)
  const salesSource = sources.find((s) => s.from_sales);
  const showLeads = !division || (salesSource != null && salesSource.division === division);
  const shownLabels = useMemo(() => new Set(shown.map((s) => allocationKey(s.alloc_label))), [shown]);
  const shownRevenues = useMemo(
    () => (division ? revenues.filter((r) => shownLabels.has(allocationKey(r.allocation))) : revenues),
    [division, revenues, shownLabels],
  );

  // Audit D-5: pendapatan Lunas yang masuk "Alokasi lain"
  const issues = useMemo(() => allocationIssues(sources, revenues), [sources, revenues]);
  const knownLabels = useMemo(() => new Set(sources.map((s) => allocationKey(s.alloc_label))), [sources]);
  const isAllocationIssue = useCallback(
    (r: Revenue) =>
      r.status === "paid" && (!allocationKey(r.allocation) || !knownLabels.has(allocationKey(r.allocation))),
    [knownLabels],
  );

  const labelUse = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of revenues) {
      if (r.allocation) map[allocationKey(r.allocation)] = (map[allocationKey(r.allocation)] ?? 0) + 1;
    }
    return map;
  }, [revenues]);

  const revenueLabelsForEditor = useMemo(
    () => [...new Set(revenues.map((r) => r.allocation?.trim()).filter((l): l is string => Boolean(l)))],
    [revenues],
  );
  const manualAllocLabels = useMemo(() => sources.filter((s) => !s.from_sales).map((s) => s.alloc_label), [sources]);

  const unpaidCount = shownRevenues.filter((r) => r.status === "unpaid").length;
  const unpaidTotal = sum(shownRevenues.filter((r) => r.status === "unpaid").map((r) => r.amount));
  const issueRevCount = shownRevenues.filter(isAllocationIssue).length;

  const filteredRevenues = useMemo(() => {
    const q = revQuery.trim().toLowerCase();
    return shownRevenues.filter((r) => {
      if (revFilter === "paid" && r.status !== "paid") return false;
      if (revFilter === "unpaid" && r.status !== "unpaid") return false;
      if (revFilter === "issue" && !isAllocationIssue(r)) return false;
      if (q) {
        const hay = [r.description, r.allocation ?? "", r.creator?.full_name ?? ""].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shownRevenues, revFilter, revQuery, isAllocationIssue]);

  const leadsCountedTotal = useMemo(() => sum(leads.filter((l) => !l.linked).map((l) => l.value)), [leads]);

  function jumpToAllocationIssues() {
    setDivision(null);
    setDataTab("pendapatan");
    setRevFilter("issue");
    setRevQuery("");
    setDataCardOpen(true);
    requestAnimationFrame(() => {
      dataSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  // Skala grafik bulanan
  const maxMonthVal = Math.max(...shownMonths, 1);

  const fixedTargetSources = useMemo(() => shown.filter((s) => s.weight == null && hasTarget(s)), [shown]);

  return (
    <div className="flex flex-col gap-5 pb-16">
      {feedback && (
        <div className="anim-pop-in flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm font-medium text-brand-900">
          <span>✓ {feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-semibold text-brand-700 hover:underline">
            Tutup
          </button>
        </div>
      )}

      {/* 1. Ringkasan Eksekutif Perusahaan */}
      <CollapsibleCard
        title={`Progres ${division ? `divisi ${division}` : "perusahaan"} · ${qName}`}
        badge={
          <span
            className={`text-xs font-bold tabular-nums sm:text-sm ${
              shownPct >= 100 ? "text-logo-leaf" : shownPct >= 50 ? "text-brand-700" : "text-amber-700"
            }`}
          >
            ({shownPct}%)
          </span>
        }
        actions={
          canManage ? (
            <TargetEditor
              target={picked}
              sources={sources}
              revenueLabels={revenueLabelsForEditor}
              labelUse={labelUse}
              products={products}
              projects={projects}
              onSaved={() => notifySaved(`Target & strategi ${qName} berhasil diperbarui.`, "summary")}
            />
          ) : undefined
        }
        className={`transition-colors ${flashKey === "summary" ? "anim-flash" : ""}`}
      >
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-3xl">{rp(shownReal)}</span>
          <span className="text-sm tabular-nums text-slate-600">
            dari target <strong className="text-slate-800">{rp(shownTargetBase)}</strong>
          </span>
          <span
            className={`text-sm font-bold tabular-nums ${
              shownPct >= 100 ? "text-logo-leaf" : shownPct >= 50 ? "text-brand-700" : "text-amber-700"
            }`}
          >
            ({shownPct}%)
          </span>
        </div>

        {/* Progress bar utama */}
        <div className="mt-4">
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${shownPct >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
              style={{ width: `${Math.min(shownPct, 100)}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 md:text-sm">
            <span>Hanya pendapatan, DP masuk, &amp; penjualan berstatus Lunas (PAID) yang masuk realisasi.</span>
            {picked.notes && <span className="text-slate-600">Catatan: {picked.notes}</span>}
          </div>
        </div>

        {/* 4 Angka ringkas */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-slate-500">Target {division ? division : qName}</p>
            <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900">{rp(shownTargetBase)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Realisasi lunas</p>
            <p className="mt-0.5 text-base font-bold tabular-nums text-brand-800">{rp(shownReal)}</p>
            <p className="text-xs tabular-nums text-slate-500">{shownPct}% tercapai</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Sisa target</p>
            <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900">{rp(shownRemaining)}</p>
            <p className="text-xs text-slate-500">{shownRemaining === 0 && shownTargetBase > 0 ? "Target terlampaui" : "Perlu dikejar"}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Proyeksi strategi</p>
            <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900">{rp(division ? shownProjection : totalProjection)}</p>
            <p className="text-xs tabular-nums text-slate-500">
              {pct(division ? shownProjection : totalProjection, shownTargetBase)}% dari target
            </p>
          </div>
        </div>

        {/* Peringatan cepat bila bobot belum 100% atau ada alokasi lain */}
        {(!division && totalWeight !== 100 && sources.some(hasTarget)) || issues.length > 0 ? (
          <div className="mt-4 flex flex-col gap-2">
            {!division && totalWeight !== 100 && sources.some(hasTarget) && (
              <p className="anim-fade-in rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                Jumlah bobot semua sumber saat ini <strong>{formatNumber(totalWeight)}%</strong> (belum 100%). Sesuaikan di tombol{" "}
                <em>Ubah target</em> bila perlu.
              </p>
            )}
            {issues.length > 0 && (
              <div className="anim-fade-in flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <span>
                  Ada <strong>{formatNumber(issues.reduce((n, x) => n + x.count, 0))} pendapatan lunas</strong> (
                  <strong className="tabular-nums">{rp(issues.reduce((n, x) => n + x.amount, 0))}</strong>) yang masuk{" "}
                  <em>Alokasi lain</em> karena labelnya belum cocok dengan sumber target.
                </span>
                <button
                  type="button"
                  onClick={jumpToAllocationIssues}
                  className="shrink-0 font-semibold text-amber-900 underline hover:text-amber-700"
                >
                  Periksa sekarang →
                </button>
              </div>
            )}
          </div>
        ) : null}
      </CollapsibleCard>

      {/* 2. Visualisasi Grafik Bulanan + Perbandingan Divisi */}
      <section aria-label="Grafik tren dan divisi" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Grafik batang realisasi per bulan */}
        <CollapsibleCard
          title={`Realisasi per bulan${division ? ` · ${division}` : ""}`}
          subtitle={`Total dana lunas yang masuk di tiap bulan ${qName}`}
          titleClassName="text-sm font-semibold text-slate-900"
          badge={<span className="text-xs font-semibold tabular-nums text-brand-800">{rp(shownReal)}</span>}
        >
          <div className="mt-3 grid grid-cols-3 items-end gap-4 pt-4">
            {months.map((m, i) => {
              const val = shownMonths[i] ?? 0;
              const hPct = val > 0 ? Math.max(8, Math.round((val / maxMonthVal) * 100)) : 2;
              return (
                <div key={m} className="flex flex-col items-center gap-2">
                  <span className="text-xs font-semibold tabular-nums text-slate-800" title={rp(val)}>
                    {val > 0 ? rpCompact(val) : "Rp0"}
                  </span>
                  <div className="flex h-32 w-full max-w-[4.5rem] items-end rounded-t-xl bg-slate-100/80 p-1">
                    <div
                      className={`anim-bar-rise w-full rounded-t-lg transition-[height,background-color] duration-300 ease-out ${val > 0 ? "bg-brand-600" : "bg-slate-200"}`}
                      style={{
                        height: `${hPct}%`,
                        animationDelay: `${i * 55}ms`,
                        animationFillMode: "backwards",
                      }}
                      title={`${monthName(m)}: ${rp(val)}`}
                    />
                  </div>
                  <div className="text-center">
                    <p className="text-xs font-semibold text-slate-700">{monthName(m)}</p>
                    <p className="text-[11px] tabular-nums text-slate-400">
                      {shownReal > 0 ? `${pct(val, shownReal)}%` : "0%"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </CollapsibleCard>

        {/* Perbandingan antar divisi (klik untuk filter) */}
        <CollapsibleCard
          title="Performa per divisi"
          subtitle="Klik nama divisi untuk fokus melihat rincian & strateginya"
          titleClassName="text-sm font-semibold text-slate-900"
          actions={
            division ? (
              <button type="button" onClick={() => setDivision(null)} className="text-xs font-medium text-brand-700 hover:underline">
                Semua divisi
              </button>
            ) : undefined
          }
        >
          {allDivisions.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Belum ada divisi yang memiliki sumber target di {qName}.</p>
          ) : (
            <div className="mt-2 flex flex-col gap-2.5">
              {allDivisions.map((d, i) => {
                const pReal = pct(d.real, d.target);
                const pProj = pct(d.projection, d.target);
                const isSelected = division === d.division;
                return (
                  <button
                    key={d.division}
                    type="button"
                    onClick={() => setDivision(isSelected ? null : d.division)}
                    className={`card-hover flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? "border-brand-600 bg-brand-50/70"
                        : "border-slate-200/80 bg-slate-50/40 hover:border-brand-300 hover:bg-brand-50/30"
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {d.division}
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          {formatNumber(d.sources.length)} sumber · {formatNumber(d.strategies)} strategi
                        </span>
                      </span>
                      <span className="text-xs font-bold tabular-nums text-brand-800">{d.target > 0 ? `${pReal}%` : "—"}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${pReal >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
                        style={{
                          width: `${Math.min(100, pReal)}%`,
                          animationDelay: `${Math.min(i * 35, 210)}ms`,
                          animationFillMode: "backwards",
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs tabular-nums text-slate-600">
                      <span>
                        Realisasi <strong className="text-slate-900">{rp(d.real)}</strong> / Target {rp(d.target)}
                      </span>
                      <span className="text-slate-500">
                        Proyeksi {rpCompact(d.projection)} ({pProj}%)
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </CollapsibleCard>
      </section>

      {/* 3. Bilah Filter Divisi & Switcher Mode Tampilan */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Filter divisi">
          {[null, ...sortedDivisions].map((d) => {
            const active = d === division;
            return (
              <button
                key={d ?? "semua"}
                type="button"
                onClick={() => setDivision(d)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                  active ? "bg-white text-brand-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {d ?? "Semua divisi"}
              </button>
            );
          })}
        </div>

        <div className="inline-flex self-start rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Mode tampilan">
          <button
            type="button"
            onClick={() => setViewMode("ringkas")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              viewMode === "ringkas" ? "bg-brand-800 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Ringkas (Kartu)
          </button>
          <button
            type="button"
            onClick={() => setViewMode("tabel")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              viewMode === "tabel" ? "bg-brand-800 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Tabel lengkap
          </button>
        </div>
      </div>

      {/* 4. Rincian Sumber Target, Realisasi & Strategi */}
      {shown.length === 0 ? (
        <section
          key={`${division ?? "all"}-empty`}
          className="anim-fade-in rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500"
        >
          Belum ada sumber target untuk divisi {division ?? "ini"} pada {qName}.
        </section>
      ) : viewMode === "ringkas" ? (
        <section key={`${division ?? "all"}-ringkas`} aria-label="Rincian sumber target" className="anim-page-in flex flex-col gap-3">
          {shown.map((s) => {
            const mVals = realMap.get(String(s.id)) ?? [0, 0, 0];
            const sReal = sum(mVals);
            const sTarget = sourceTarget(picked.total, s);
            const sProj = sourceProjection(s);
            const sPct = pct(sReal, sTarget);
            const sProjPct = pct(sProj, sTarget);
            const sRemain = Math.max(sTarget - sReal, 0);
            const strategyResults = s.strategies.map((g) => ({
              g,
              res: computeStrategyRealization(s, g, revenues, leads, products, projects),
            }));
            const detailed = strategyResults.reduce((n, x) => n + (x.res.value ?? 0), 0);

            return (
              <CollapsibleCard
                key={s.id}
                title={s.name}
                titleClassName="text-base font-bold text-slate-900 md:text-lg"
                subtitle={
                  <>
                    Divisi <strong className="text-slate-800">{s.division}</strong>
                    {s.weight != null && ` · Bobot ${formatNumber(s.weight)}%`}
                    {s.from_sales ? " · Realisasi otomatis dari Pipeline penjualan" : ` · Label alokasi: ${s.alloc_label}`}
                  </>
                }
                badge={
                  <span
                    className={`rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold tabular-nums ${
                      sTarget <= 0 ? "text-slate-700" : sPct >= 100 ? "text-logo-leaf" : sPct >= 50 ? "text-brand-800" : "text-amber-700"
                    }`}
                  >
                    Capaian {sTarget > 0 ? `${sPct}%` : "—"}
                  </span>
                }
                className="overflow-hidden"
                bodyClassName="flex flex-col gap-3"
              >
                {/* Progress bar sumber */}
                {sTarget > 0 && (
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${sPct >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
                      style={{ width: `${Math.min(100, sPct)}%` }}
                    />
                  </div>
                )}

                {/* 4 angka inti sumber */}
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50/80 p-3 sm:grid-cols-4">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 md:text-[13px]">Target alokasi</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 md:text-base">{hasTarget(s) ? rp(sTarget) : "—"}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 md:text-[13px]">Proyeksi strategi</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 md:text-base">{rp(sProj)}</p>
                    {sTarget > 0 && (
                      <p className={`text-[11px] tabular-nums md:text-xs ${sProj < sTarget ? "text-amber-700" : "text-slate-500"}`}>
                        {sProjPct}% dari target
                      </p>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 md:text-[13px]">Realisasi lunas</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-brand-800 md:text-base">{rp(sReal)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 md:text-[13px]">Sisa target</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 md:text-base">{sTarget > 0 ? rp(sRemain) : "—"}</p>
                  </div>
                </div>

                {/* Rincian 3 bulan: di HP tersusun ke bawah agar angka penuh tidak pernah bertabrakan/terpotong; di tablet/desktop 3 kolom */}
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white sm:grid sm:grid-cols-3 sm:gap-2 sm:divide-y-0 sm:border-0 sm:bg-transparent">
                  {months.map((m, i) => (
                    <div
                      key={m}
                      className="flex items-baseline justify-between gap-2 px-3 py-2 sm:flex-col sm:gap-0.5 sm:rounded-xl sm:border sm:border-slate-200/80 sm:bg-white md:flex-row md:items-baseline md:justify-between"
                    >
                      <span className="text-xs font-semibold text-slate-500 md:text-sm">{monthName(m)}</span>
                      <span
                        className={`text-xs font-bold tabular-nums md:text-sm ${
                          mVals[i] > 0 ? "text-slate-900" : "text-slate-400"
                        }`}
                      >
                        {mVals[i] > 0 ? rp(mVals[i]) : "—"}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Rincian Strategi (buka-tutup) */}
                <details open={division != null} className="group/strat -mx-4 -mb-4 mt-1 border-t border-slate-200/80 bg-slate-50/40">
                  <summary className="flex cursor-pointer list-none flex-col gap-1 px-4 py-3 text-xs font-semibold text-brand-800 transition-colors hover:bg-slate-100/70 sm:flex-row sm:items-center sm:justify-between md:text-sm [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-2">
                      <svg
                        viewBox="0 0 16 16"
                        className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-open/strat:rotate-90"
                        fill="currentColor"
                        aria-hidden
                      >
                        <path d="M5.5 3.5l5 4.5-5 4.5V3.5z" />
                      </svg>
                      Rincian strategi ({formatNumber(s.strategies.length)} strategi)
                    </span>
                    <span className="pl-5.5 font-normal tabular-nums text-slate-600 sm:pl-0">
                      Sudah dirinci <strong className="text-slate-800">{rpCompact(detailed)}</strong> dari {rpCompact(sReal)}
                    </span>
                  </summary>

                  <div className="border-t border-slate-200/70 px-4 py-3">
                    {strategyResults.length === 0 ? (
                      <p className="text-xs italic text-slate-500 md:text-sm">Belum ada strategi yang ditambahkan untuk sumber ini.</p>
                    ) : (
                      <ul className="divide-y divide-slate-200/70">
                        {strategyResults.map(({ g, res }) => {
                          const gVal = res.value;
                          const gPct = gVal != null && g.projection > 0 ? pct(gVal, g.projection) : null;
                          return (
                            <li key={g.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm font-semibold text-slate-900 md:text-[15px]">{g.strategy}</p>
                                {res.mode === "auto" && (
                                  <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900 md:text-xs">
                                    Otomatis
                                  </span>
                                )}
                                {res.linkLabel && res.linkHref && (
                                  <Link
                                    href={res.linkHref}
                                    className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-brand-800 hover:bg-brand-50 hover:underline md:text-xs"
                                  >
                                    {res.linkLabel} ↗
                                  </Link>
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-2 rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-slate-200/70 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 md:text-sm">
                                <div className="min-w-0">
                                  <span className="block text-[11px] text-slate-500 sm:inline sm:mr-1.5 md:text-xs">Proyeksi</span>
                                  <strong className="tabular-nums text-slate-900">{rp(g.projection)}</strong>
                                </div>
                                <div className="min-w-0 text-right sm:text-left">
                                  <span className="block text-[11px] text-slate-500 sm:inline sm:mr-1.5 md:text-xs">Realisasi</span>
                                  <strong className={`tabular-nums ${gVal && gVal > 0 ? "text-brand-800" : "text-slate-500"}`}>
                                    {gVal == null ? "—" : rp(gVal)}
                                  </strong>
                                  {gPct != null && (
                                    <span className="ml-1 font-bold tabular-nums text-brand-800">({gPct}%)</span>
                                  )}
                                </div>
                              </div>

                              {gPct != null && gVal != null && gVal > 0 && (
                                <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-slate-200/70">
                                  <div
                                    className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${gPct >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
                                    style={{ width: `${Math.min(100, gPct)}%` }}
                                  />
                                </div>
                              )}

                              {res.autoSummary && (
                                <p className="text-xs text-emerald-900 md:text-[13px]">
                                  {res.autoSummary}
                                </p>
                              )}
                              {res.cleanNote && <p className="whitespace-pre-line text-xs text-slate-600 md:text-[13px]">Rencana: {res.cleanNote}</p>}
                              {g.realization_note && (
                                <p className="whitespace-pre-line text-xs text-slate-700 md:text-[13px]">Progres: {g.realization_note}</p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <p className="mt-3 border-t border-slate-200/70 pt-2.5 text-xs leading-relaxed tabular-nums text-slate-600 md:text-sm">
                      Realisasi lunas sumber ini <strong className="text-slate-800">{rp(sReal)}</strong> · sudah dirinci ke strategi{" "}
                      <strong className="text-slate-800">{rp(detailed)}</strong> · belum dirinci{" "}
                      <strong className="text-slate-800">{rp(Math.max(0, sReal - detailed))}</strong>
                    </p>
                  </div>
                </details>
              </CollapsibleCard>
            );
          })}

          {/* Baris khusus Alokasi lain bila ada nilainya */}
          {!division && sum(other) > 0 && (
            <CollapsibleCard
              tone="amber"
              title="Alokasi lain / belum dipilih"
              titleClassName="text-sm font-bold text-amber-950"
              badge={<span className="text-sm font-bold tabular-nums text-amber-950">{rp(sum(other))}</span>}
              actions={
                issues.length > 0 ? (
                  <button
                    type="button"
                    onClick={jumpToAllocationIssues}
                    className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50"
                  >
                    Rapikan alokasi
                  </button>
                ) : undefined
              }
            >
              <p className="text-xs text-amber-900">
                Pendapatan lunas yang label alokasinya kosong atau belum cocok dengan sumber target {qName}.
              </p>
            </CollapsibleCard>
          )}
        </section>
      ) : (
        /* Mode Tabel Lengkap (untuk audit & rekap penuh) */
        <div key={`${division ?? "all"}-tabel`} className="anim-page-in flex flex-col gap-4">
          <CollapsibleCard
            title={`Tabel target & proyeksi${division ? ` · ${division}` : ""}`}
            titleClassName="text-base font-bold text-slate-900"
            bodyClassName="flex flex-col gap-3"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Sumber</th>
                    <th className="py-2 pr-3 font-semibold">Divisi PIC</th>
                    <th className="py-2 pr-3 text-right font-semibold">Bobot</th>
                    <th className="py-2 pr-3 text-right font-semibold">Target alokasi</th>
                    <th className="py-2 pr-3 text-right font-semibold">Proyeksi strategi</th>
                    <th className="py-2 pr-3 text-right font-semibold">Selisih</th>
                    <th className="py-2 text-right font-semibold">Proyeksi/target</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => {
                    const target = sourceTarget(picked.total, s);
                    const proj = sourceProjection(s);
                    return (
                      <tr key={s.id} className="border-b border-slate-100 align-top">
                        <td className="py-2 pr-3">
                          <p className="font-medium text-slate-900">{s.name}</p>
                          <p className="text-xs text-slate-500">{formatNumber(s.strategies.length)} strategi</p>
                        </td>
                        <td className="py-2 pr-3 text-slate-700">{s.division}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{s.weight == null ? "—" : `${formatNumber(s.weight)}%`}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{hasTarget(s) ? rp(target) : "—"}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{rp(proj)}</td>
                        <td className={`py-2 pr-3 text-right tabular-nums ${proj - target < 0 ? "text-red-600" : "text-slate-700"}`}>
                          {rp(proj - target)}
                        </td>
                        <td className="py-2 text-right tabular-nums">{target > 0 ? `${pct(proj, target)}%` : "—"}</td>
                      </tr>
                    );
                  })}
                  <tr className="bg-slate-50/70 font-semibold">
                    <td className="py-2.5 pr-3" colSpan={2}>
                      Total
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{formatNumber(shownWeight)}%</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{rp(shownTarget)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{rp(shownProjection)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{rp(shownProjection - shownTarget)}</td>
                    <td className="py-2.5 text-right tabular-nums">
                      {shownTarget > 0 ? `${pct(shownProjection, shownTarget)}%` : "—"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {!division && shownTarget !== picked.total && (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                Catatan: Jumlah Target alokasi (<strong>{rp(shownTarget)}</strong>) berbeda{" "}
                <strong>{rp(Math.abs(shownTarget - picked.total))}</strong> dari Target kuartal (<strong>{rp(picked.total)}</strong>)
                {fixedTargetSources.length > 0
                  ? ` karena terdapat sumber dengan target tetap tanpa bobot persentase (${fixedTargetSources.map((s) => s.name).join(", ")}).`
                  : " karena total bobot alokasi saat ini tidak sama dengan 100%."}
              </p>
            )}
          </CollapsibleCard>

          <CollapsibleCard
            title={`Tabel realisasi bulanan${division ? ` · ${division}` : ""}`}
            titleClassName="text-base font-bold text-slate-900"
            bodyClassName="flex flex-col gap-3"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Sumber</th>
                    {months.map((m) => (
                      <th key={m} className="py-2 pr-3 text-right font-semibold">
                        {monthName(m)}
                      </th>
                    ))}
                    <th className="py-2 pr-3 text-right font-semibold">Total {qName}</th>
                    <th className="py-2 pr-3 text-right font-semibold">Realisasi/target</th>
                    <th className="py-2 text-right font-semibold">Sisa target</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => {
                    const r = realMap.get(String(s.id)) ?? [0, 0, 0];
                    const target = sourceTarget(picked.total, s);
                    return (
                      <tr key={s.id} className="border-b border-slate-100">
                        <td className="py-2 pr-3">
                          <p className="font-medium text-slate-900">{s.name}</p>
                          <p className="text-xs text-slate-500">
                            {s.division}
                            {s.from_sales ? " · otomatis dari Penjualan" : ""}
                          </p>
                        </td>
                        {r.map((n, i) => (
                          <td key={i} className="py-2 pr-3 text-right tabular-nums">
                            {n ? rp(n) : "—"}
                          </td>
                        ))}
                        <td className="py-2 pr-3 text-right font-semibold tabular-nums">{rp(sum(r))}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{target > 0 ? `${pct(sum(r), target)}%` : "—"}</td>
                        <td className="py-2 text-right tabular-nums">{target > 0 ? rp(Math.max(target - sum(r), 0)) : "—"}</td>
                      </tr>
                    );
                  })}
                  {!division && (
                    <tr className="border-b border-slate-100 text-slate-600">
                      <td className="py-2 pr-3 italic">Alokasi lain / belum dipilih</td>
                      {other.map((n, i) => (
                        <td key={i} className="py-2 pr-3 text-right tabular-nums">
                          {n ? rp(n) : "—"}
                        </td>
                      ))}
                      <td className="py-2 pr-3 text-right tabular-nums">{rp(sum(other))}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">—</td>
                      <td className="py-2 text-right tabular-nums">—</td>
                    </tr>
                  )}
                  <tr className="bg-slate-50/70 font-semibold">
                    <td className="py-2.5 pr-3">Total</td>
                    {shownMonths.map((n, i) => (
                      <td key={i} className="py-2.5 pr-3 text-right tabular-nums">
                        {rp(n)}
                      </td>
                    ))}
                    <td className="py-2.5 pr-3 text-right tabular-nums">{rp(shownReal)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {shownTargetBase > 0 ? `${pct(shownReal, shownTargetBase)}%` : "—"}
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      {shownTargetBase > 0 ? rp(Math.max(shownTargetBase - shownReal, 0)) : "—"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CollapsibleCard>
        </div>
      )}

      {/* 5. Sumber Data Realisasi (Pendapatan Lain & Penjualan Lunas) */}
      <div ref={dataSectionRef}>
        <CollapsibleCard
          title="Rincian pendapatan & penjualan"
          subtitle={`Catatan sumber realisasi ${qName}${division ? ` · ${division}` : ""}`}
          badge={
            <span className="text-xs font-normal tabular-nums text-slate-500">
              {formatNumber(shownRevenues.length)} pendapatan{showLeads ? ` · ${formatNumber(leads.length)} penjualan` : ""}
            </span>
          }
          open={dataCardOpen}
          onOpenChange={setDataCardOpen}
          actions={
            dataTab === "pendapatan" && canRecord ? (
              <RevenueEditor
                revenue={null}
                labels={manualAllocLabels}
                defaultDate={today}
                onSaved={() => notifySaved("Catatan pendapatan baru berhasil disimpan.")}
              />
            ) : undefined
          }
          bodyClassName="flex flex-col gap-3"
        >
          {/* Tab sumber data */}
          <div className="inline-flex self-start rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Sumber data realisasi">
            <button
              type="button"
              role="tab"
              aria-selected={dataTab === "pendapatan"}
              onClick={() => setDataTab("pendapatan")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                dataTab === "pendapatan" ? "bg-white text-brand-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Pendapatan lain ({formatNumber(shownRevenues.length)})
            </button>
            {showLeads && (
              <button
                type="button"
                role="tab"
                aria-selected={dataTab === "penjualan"}
                onClick={() => setDataTab("penjualan")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                  dataTab === "penjualan" ? "bg-white text-brand-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Penjualan lunas ({formatNumber(leads.length)})
              </button>
            )}
          </div>

          {/* Isi Tab Pendapatan Lain */}
          {dataTab === "pendapatan" && (
            <div key="tab-pendapatan" className="anim-page-in flex flex-col gap-3">
            <p className="text-xs text-slate-600">
              Pendapatan proyek, trading, grant, dan lainnya yang dicatat F&A / admin / CEO. Hanya yang berstatus{" "}
              <strong>Lunas (PAID)</strong> yang dihitung sebagai realisasi.
              {unpaidCount > 0 && ` Saat ini ada ${unpaidCount} catatan belum lunas (${rp(unpaidTotal)}).`}
            </p>

            {/* Filter & pencarian pendapatan */}
            {shownRevenues.length > 0 && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["semua", `Semua (${shownRevenues.length})`],
                      ["paid", `Lunas (${shownRevenues.filter((r) => r.status === "paid").length})`],
                      ["unpaid", `Belum lunas (${unpaidCount})`],
                      ...(issueRevCount > 0 ? ([["issue", `Cek alokasi (${issueRevCount})`]] as const) : []),
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRevFilter(val)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        revFilter === val
                          ? val === "issue"
                            ? "bg-amber-600 text-white"
                            : "bg-brand-800 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  value={revQuery}
                  onChange={(e) => setRevQuery(e.target.value)}
                  placeholder="Cari keterangan atau alokasi..."
                  aria-label="Cari catatan pendapatan"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-brand-600 sm:w-64"
                />
              </div>
            )}

            {filteredRevenues.length === 0 ? (
              <p
                key={`rev-empty-${revFilter}`}
                className="anim-fade-in rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500"
              >
                {shownRevenues.length === 0
                  ? `Belum ada catatan pendapatan di ${qName}${division ? ` untuk ${division}` : ""}.`
                  : "Tidak ada catatan pendapatan yang cocok dengan filter."}
              </p>
            ) : (
              <ul key={`rev-list-${revFilter}`} className="anim-page-in divide-y divide-slate-100">
                {filteredRevenues.map((r) => {
                  const mismatch = isAllocationIssue(r);
                  const investorCap = isInvestorCapital(r);
                  return (
                    <li
                      key={r.id}
                      className={`flex flex-col gap-2 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                        mismatch ? "rounded-lg bg-amber-50/40 px-2.5" : ""
                      } ${flashKey === `rev-${r.id}` ? "anim-flash rounded-lg px-2.5" : ""}`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">{r.description}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span>{formatDate(r.revenue_date)}</span>
                          <span>·</span>
                          <span className="font-medium text-slate-700">{r.allocation ?? "Alokasi belum dipilih"}</span>
                          <span>·</span>
                          <span className={r.status === "paid" ? "font-semibold text-logo-leaf" : "font-semibold text-amber-700"}>
                            {REVENUE_STATUS[r.status]}
                          </span>
                          {r.creator && <span>· dicatat {r.creator.full_name}</span>}
                        </p>
                        {mismatch && (
                          <p className="mt-1 text-xs font-medium text-amber-800">
                            Label tidak cocok dengan sumber target {qName} (masuk Alokasi lain). Pilih alokasi yang sesuai lewat tombol Ubah.
                          </p>
                        )}
                        {r.project_tx_id && (
                          <p className="mt-0.5 text-xs text-slate-500">Tersambung dari jurnal proyek (nilai & tanggal diubah di sana).</p>
                        )}
                        {investorCap && (
                          <p className="mt-0.5 text-xs text-brand-700">
                            Modal investor Aquagrowth · dihitung ke realisasi target.
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                        <span className="text-sm font-bold tabular-nums text-slate-900">{rp(r.amount)}</span>
                        {canRecord && (
                          <RevenueEditor
                            revenue={r}
                            labels={manualAllocLabels}
                            defaultDate={today}
                            onSaved={(action, id) =>
                              notifySaved(
                                action === "delete" ? "Catatan pendapatan berhasil dihapus." : "Catatan pendapatan berhasil diperbarui.",
                                action === "save" && id ? `rev-${id}` : undefined,
                              )
                            }
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

          {/* Isi Tab Penjualan Lunas */}
          {dataTab === "penjualan" && showLeads && (
            <div key="tab-penjualan" className="anim-page-in flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <p>
                  Diambil otomatis dari <strong>Pipeline penjualan</strong> (tahap Lunas) dan masuk ke sumber{" "}
                  <strong>{salesSource ? `"${salesSource.name}"` : "Alokasi lain"}</strong>.
                </p>
                <span className="font-semibold tabular-nums text-slate-900">Total dihitung: {rp(leadsCountedTotal)}</span>
              </div>

              {leads.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
                  Belum ada penjualan lunas pada {qName}.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {leads.map((l) => (
                    <li key={l.number} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">
                          <span className="mr-1.5 text-xs font-normal tabular-nums text-slate-500">{l.number}</span>
                          {l.customer}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Lunas {formatDate(l.paid_on)}
                          {l.linked && " · sudah dihitung dari pendapatan tertaut (tidak dihitung dobel)"}
                          {l.linkedUnpaid && " · pendapatan tertaut belum lunas, sementara dihitung dari nilai lead"}
                        </p>
                      </div>
                      <span className={`font-semibold tabular-nums ${l.linked ? "text-slate-400 line-through" : "text-slate-900"}`}>
                        {rp(l.value)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </CollapsibleCard>
      </div>
    </div>
  );
}
