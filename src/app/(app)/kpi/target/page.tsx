import type { Metadata } from "next";
import Link from "next/link";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadQuarterRows, quarterResult, type QuarterRows } from "@/lib/kpi-data";
import { todayJakarta } from "@/lib/format";
import { TARGET_DIVISIONS, quarterLabel, type QuarterTarget } from "@/lib/kpi";
import type { ProjectType } from "@/lib/aquaculture";
import type { StrategyProductOption, StrategyProjectOption } from "@/lib/strategy-realization";
import KpiTabs from "../KpiTabs";
import NewQuarter from "./NewQuarter";
import TargetDashboard from "./TargetDashboard";

export const metadata: Metadata = { title: "Target kuartal - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function loadFailed(message: string) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {message}. Muat ulang halaman; realisasi tidak ditampilkan supaya tidak terbaca 0.
      </p>
    </main>
  );
}

export default async function TargetPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const supabase = await createClient();

  const today = todayJakarta();
  const nowQ = { year: Number(today.slice(0, 4)), quarter: Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1 };
  // Tanpa ?q= hampir selalu kuartal berjalan: cek karyawan & data kuartal dimuat bersamaan (hemat ~200 ms latensi Sydney).
  const guess = sp.q ? null : nowQ;
  let meRes;
  let targetRes;
  let guessRows: QuarterRows | null = null;
  let productRes;
  let projectRes;
  try {
    [meRes, targetRes, guessRows, productRes, projectRes] = await Promise.all([
      getCurrentEmployee(),
      supabase
        .from("quarter_targets")
        .select("id, year, quarter, total, notes")
        .order("year", { ascending: false })
        .order("quarter", { ascending: false }),
      guess ? loadQuarterRows(supabase, guess) : null,
      supabase.from("products").select("code, name, valid_from").order("valid_from"),
      supabase
        .from("aqua_projects")
        .select("id, number, name, type, stage")
        .neq("stage", "cancelled")
        .order("created_at", { ascending: false }),
    ]);
  } catch (e) {
    return loadFailed((e as Error).message);
  }
  const me = meRes!;
  const canManage = me.app_role === "admin" || me.app_role === "ceo";
  const canRecord = canManage || me.dept_code === "FA";
  if (targetRes.error) return loadFailed(targetRes.error.message);
  const targets = (targetRes.data ?? []) as QuarterTarget[];
  const products: StrategyProductOption[] = [
    ...new Map(
      ((productRes.data ?? []) as { code: string; name: string }[]).map((p) => [p.code, { code: p.code, name: p.name }]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name, "id"));
  const projects: StrategyProjectOption[] = ((projectRes.data ?? []) as {
    id: string;
    number: string | null;
    name: string;
    type: ProjectType;
    stage: string;
  }[]).map((p) => ({
    id: p.id,
    number: p.number ?? "",
    name: p.name,
    type: p.type,
    stage: p.stage,
  }));
  const picked =
    targets.find((t) => String(t.id) === sp.q) ??
    targets.find((t) => t.year === nowQ.year && t.quarter === nowQ.quarter) ??
    targets[0];

  const header = (
    <header className="flex flex-col gap-4 border-b border-slate-200/80 pb-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Target kuartal & realisasi</h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau capaian pendapatan lunas (PAID) perusahaan, target per divisi, dan strategi pendukungnya.
          </p>
        </div>
        <KpiTabs active="target" />
      </div>

      {targets.length > 0 && picked && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
            {targets.map((t) => (
              <Link
                key={t.id}
                href={`/kpi/target?q=${t.id}`}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold tabular-nums transition-colors ${
                  t.id === picked.id ? "bg-brand-800 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {quarterLabel(t)}
              </Link>
            ))}
          </div>
          {canManage && (
            <NewQuarter defaultYear={picked.quarter === 4 ? picked.year + 1 : picked.year} defaultQuarter={(picked.quarter % 4) + 1} />
          )}
        </div>
      )}
    </header>
  );

  if (!picked) {
    return (
      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6">
        {header}
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
          <p className="text-sm text-slate-600">Belum ada target kuartal yang dibuat.</p>
          {canManage && <NewQuarter defaultYear={nowQ.year} defaultQuarter={nowQ.quarter} />}
        </div>
      </main>
    );
  }

  let rows = guessRows;
  if (!rows || rows.period.year !== picked.year || rows.period.quarter !== picked.quarter) {
    try {
      rows = await loadQuarterRows(supabase, picked);
    } catch (e) {
      return loadFailed((e as Error).message);
    }
  }
  const { months, sources, revenues, leads, real } = quarterResult(picked, rows);
  const initialDivision = TARGET_DIVISIONS.find((d) => d === sp.divisi) ?? null;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6">
      {header}

      <GuideBox code="APP-18" section="Target kuartal" title="Panduan singkat cara membaca & mengisi target kuartal" />

      {!targets.some((t) => t.year === nowQ.year && t.quarter === nowQ.quarter) && (
        <p className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-950">
          Target untuk kuartal berjalan (<strong>{quarterLabel(nowQ)}</strong>) belum dibuat. Saat ini menampilkan{" "}
          <strong>{quarterLabel(picked)}</strong> sebagai kuartal terakhir yang tersedia.
        </p>
      )}

      <TargetDashboard
        key={picked.id}
        picked={picked}
        months={months}
        sources={sources}
        revenues={revenues}
        leads={leads}
        products={products}
        projects={projects}
        realEntries={[...real.entries()]}
        initialDivision={initialDivision}
        canManage={canManage}
        canRecord={canRecord}
        today={today}
      />
    </main>
  );
}
