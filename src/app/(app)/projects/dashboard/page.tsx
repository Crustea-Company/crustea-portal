import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { todayJakarta } from "@/lib/format";
import { STAGE_STYLE, TYPE_LABEL, isAquaEditor, stageLabelFor, type AquaStage, type ProjectType, type RabData } from "@/lib/aquaculture";
import {
  BUDGET_COLUMNS,
  STOCK_ITEM_COLUMNS,
  STOCK_MOVE_COLUMNS,
  TX_COLUMNS,
  budgetFromRab,
  budgetReport,
  categorySuggestions,
  normalizeLedger,
  paramsFromPlan,
  profitReport,
  rabBudgetDiff,
  stockBalances,
} from "@/lib/project-ledger";
import { investorPerformance, type PlanCommodity } from "@/lib/investor-performance";
import AutoRefresh from "@/components/project-dashboard/AutoRefresh";
import ProfitCharts from "@/components/project-dashboard/Charts";
import DashboardExportButton from "@/components/project-dashboard/DashboardExportButton";
import PerformanceSection from "@/components/project-dashboard/Performance";
import { BudgetSection, ProfitSection, StockSection, SummaryCards } from "@/components/project-dashboard/Views";
import { getDashboardExportPayload } from "./actions";
import DashboardProjectList, { type DashboardListProject } from "./DashboardProjectList";
import { AccessPanel, BudgetEditor, InteractiveBudgetSection, JournalEditor, ProjectPicker, StockEditor, type AccessCode } from "./Editors";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { MODULE_ATTACHMENT_COLUMNS, groupAttachmentsByRecord } from "@/lib/module-attachments-server";

export const metadata: Metadata = { title: "Dashboard realisasi - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = { ringkasan: "Ringkasan", jurnal: "Jurnal transaksi", anggaran: "Anggaran", stok: "Stok", akses: "Akses investor" } as const;
type Tab = keyof typeof TABS;

type ProjectRow = {
  id: string;
  number: string;
  name: string;
  type: ProjectType;
  category: string | null;
  stage: AquaStage;
  pic_id: string;
  plan_id: string | null;
  investors: { capital: number }[];
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ProjectDashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const projectId = first(sp.proyek);
  const tab: Tab = (Object.keys(TABS) as Tab[]).includes(first(sp.bagian) as Tab) ? (first(sp.bagian) as Tab) : "ringkasan";

  if (!projectId) {
    // Daftar proyek: jalankan cek karyawan bersamaan dengan data proyek, anggaran, dan transaksi.
    const [me, projects, budgetIds, txIds] = await Promise.all([
      getCurrentEmployee(),
      supabase.from("aqua_projects").select("id, number, name, type, category, stage, pic_id, plan_id, investors").order("created_at", { ascending: false }),
      fetchAll<{ project_id: string }>(() => supabase.from("project_budget_lines").select("project_id")),
      fetchAll<{ project_id: string; amount: number; kind: string }>(() => supabase.from("project_transactions").select("project_id, amount, kind")),
    ]);
    if (!me) return null;
    const list = ((projects.data ?? []) as ProjectRow[]).filter((p) => p.stage !== "cancelled");
    const withData = new Set([...budgetIds.data.map((r) => r.project_id), ...txIds.data.map((r) => r.project_id)]);
    const cost = new Map<string, number>();
    const income = new Map<string, number>();
    for (const t of txIds.data) {
      const m = t.kind === "income" ? income : t.kind === "expense" || t.kind === "capex" ? cost : null;
      m?.set(t.project_id, (m.get(t.project_id) ?? 0) + Number(t.amount));
    }
    const items: DashboardListProject[] = list.map((p) => ({
      id: p.id,
      number: p.number,
      name: p.name,
      type: p.type,
      category: p.category,
      stage: p.stage,
      hasData: withData.has(p.id),
      cost: cost.get(p.id) ?? 0,
      income: income.get(p.id) ?? 0,
    }));
    return (
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Project Management</p>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard realisasi</h1>
          <p className="mt-1 text-sm text-slate-600">
            Anggaran vs realisasi, laba rugi, jurnal transaksi, dan stok per proyek. Pilih proyek untuk membuka dashboard-nya.
          </p>
        </div>
        <DashboardProjectList projects={items} />
      </main>
    );
  }

  const needsStockMoves = tab === "ringkasan" || tab === "stok";
  const [me, projectRes, listRes, budgetRes, txRes, itemsRes, movesRes, codesRes, productRes, journalAttRes] = await Promise.all([
    getCurrentEmployee(),
    supabase
      .from("aqua_projects")
      .select("id, number, name, type, category, stage, pic_id, plan_id, investors, plan:requests!aqua_projects_plan_id_fkey(params:data->params, commodity:data->commodity, capex:data->capex, workcap:data->workcap, opex:data->opex, revenue:data->revenue)")
      .eq("id", projectId)
      .maybeSingle(),
    supabase.from("aqua_projects").select("id, number, name, stage").neq("stage", "cancelled").order("created_at", { ascending: false }),
    supabase.from("project_budget_lines").select(BUDGET_COLUMNS).eq("project_id", projectId).order("sort").order("created_at"),
    fetchAll(() => supabase.from("project_transactions").select(TX_COLUMNS).eq("project_id", projectId).order("tx_date").order("created_at")),
    supabase.from("project_stock_items").select(STOCK_ITEM_COLUMNS).eq("project_id", projectId).order("sort").order("name"),
    // Mutasi stok (fetchAll) hanya dibutuhkan di tab Ringkasan & Stok, tidak di tab Jurnal/Anggaran/Akses.
    needsStockMoves
      ? fetchAll(() => supabase.from("project_stock_moves").select(STOCK_MOVE_COLUMNS).eq("project_id", projectId).order("move_date").order("id"))
      : Promise.resolve({ data: [], error: null }),
    tab === "akses"
      ? supabase
          .from("project_access_codes")
          .select("id, label, code_hint, expires_on, revoked_at, created_at, last_used_at, use_count")
          .eq("project_id", projectId)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    // Pilihan kode Master produk hanya dibutuhkan di tab Stok (migrasi 090).
    tab === "stok"
      ? supabase.from("products").select("code, name, valid_from").order("valid_from")
      : Promise.resolve({ data: [], error: null }),
    // Lampiran bukti jurnal hanya dimuat saat tab Jurnal aktif (paralel di ronde 1; 100% terpisah dari /investor).
    tab === "jurnal"
      ? supabase
          .from("module_attachments")
          .select(MODULE_ATTACHMENT_COLUMNS)
          .eq("module", "project_journal")
          .eq("purpose", "proof")
          .order("created_at")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (!me) return null;
  const project = projectRes.data as
    | (ProjectRow & {
        plan: ({ params: Record<string, number> | null; commodity: PlanCommodity } & Pick<RabData, "capex" | "workcap" | "opex" | "revenue">) | null;
      })
    | null;
  if (!project) notFound();
  const error = budgetRes.error ?? txRes.error ?? itemsRes.error ?? movesRes.error;

  const data = normalizeLedger({
    budget: budgetRes.data,
    transactions: txRes.data,
    stockItems: itemsRes.data,
    stockMoves: movesRes.data,
  });
  const products = [
    ...new Map(((productRes.data ?? []) as { code: string; name: string }[]).map((r) => [r.code, { code: r.code, name: r.name }])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const params = paramsFromPlan(project.plan?.params);
  const budget = budgetReport(data);
  const profit = profitReport(data, params);
  const balances = stockBalances(data);
  const perf = investorPerformance({
    ledger: data,
    budget,
    profit,
    params,
    commodity: project.plan?.commodity,
    investorCapital: (project.investors ?? []).reduce((s, i) => s + (Number(i.capital) || 0), 0),
  });
  const isPic = project.pic_id === me.id;
  const canEdit = isAquaEditor(me) || me.dept_code === "FA" || isPic;
  const canAccess = isAquaEditor(me) || isPic;
  const tabs = (Object.keys(TABS) as Tab[]).filter((t) => t !== "akses" || canAccess);
  const lineNames = Object.fromEntries(data.budget.map((b) => [b.id, `${b.grp} · ${b.item}`]));
  const suggestions = categorySuggestions(project.type, project.category);
  const aquaculture = project.type === "aquagrowth" || project.type === "mini_ras";
  const fileBase = `${project.number}-${project.name}`.replace(/[^\w-]+/g, "-");
  // Lampiran bukti jurnal hanya dimuat saat membuka tab Jurnal (100% terpisah dari halaman /investor).
  const txIdSet = new Set(data.transactions.map((t) => t.id));
  const attachmentsByTx =
    tab === "jurnal" && !journalAttRes.error && data.transactions.length > 0
      ? groupAttachmentsByRecord(
          ((journalAttRes.data ?? []) as unknown as ModuleAttachmentRow[]).filter((a) => txIdSet.has(a.record_id)),
        )
      : {};

  const tabCounts: Partial<Record<Tab, number>> = {
    jurnal: data.transactions.length,
    anggaran: data.budget.length,
    stok: data.stockItems.length > 0 ? data.stockItems.length : undefined,
  };

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-3 px-4 pt-4 pb-16 sm:pt-5">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/projects/dashboard" className="text-xs font-medium text-brand-700 hover:underline">
            ← Semua dashboard proyek
          </Link>
          <ProjectPicker current={project.id} projects={(listRes.data ?? []) as { id: string; number: string; name: string }[]} />
        </div>
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="font-semibold uppercase tracking-[0.16em] text-logo-leaf">Dashboard realisasi</span>
              <span className="text-slate-300">·</span>
              <span className="font-mono font-semibold text-slate-700">{project.number}</span>
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">{project.category || TYPE_LABEL[project.type]}</span>
              <span className={`rounded-md px-1.5 py-0.5 text-[11px] ${STAGE_STYLE[project.stage]}`}>{stageLabelFor(project.type, project.stage)}</span>
            </div>
            <h1 className="mt-0.5 truncate text-xl font-bold text-slate-900 sm:text-2xl">{project.name}</h1>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3 sm:shrink-0">
            <DashboardExportButton allowInternal loadPayload={getDashboardExportPayload.bind(null, project.id)} />
            <Link href={`/projects/${project.id}`} className="text-xs font-semibold text-brand-700 hover:underline">
              Buka proyek ↗
            </Link>
            <AutoRefresh loadedAt={new Date().toISOString()} />
          </div>
        </div>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">Gagal memuat data: {error.message}</p>}

      <GuideBox code="APP-20" title="Cara memakai dashboard realisasi" />
      <SummaryCards budget={budget} profit={profit} />

      <nav className="-mx-4 flex overflow-x-auto px-4">
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50/80 p-1">
          {tabs.map((t) => {
            const active = t === tab;
            const count = tabCounts[t];
            return (
              <Link
                key={t}
                href={`/projects/dashboard?proyek=${project.id}${t === "ringkasan" ? "" : `&bagian=${t}`}`}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active ? "bg-brand-800 text-white shadow-xs" : "text-slate-700 hover:bg-white hover:text-slate-900"
                }`}
              >
                <span>{TABS[t]}</span>
                {count !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.25 text-[10px] font-semibold tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-slate-200/80 text-slate-600"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {tab === "ringkasan" && (
        <>
          <PerformanceSection perf={perf} />
          <ProfitCharts report={profit} />
          {canEdit ? (
            <InteractiveBudgetSection
              projectId={project.id}
              projectName={project.name}
              employeeId={me.id}
              report={budget}
              suggestions={suggestions}
              aquaculture={aquaculture}
              incomeToTarget={project.type !== "aquagrowth"}
              today={todayJakarta()}
            />
          ) : (
            <BudgetSection report={budget} />
          )}
          <ProfitSection report={profit} showShares />
          <StockSection balances={balances} />
        </>
      )}
      {tab === "jurnal" && (
        <JournalEditor
          projectId={project.id}
          projectName={project.name}
          employeeId={me.id}
          transactions={data.transactions}
          attachmentsByTx={attachmentsByTx}
          budget={data.budget}
          lineNames={lineNames}
          suggestions={suggestions}
          canEdit={canEdit}
          aquaculture={aquaculture}
          incomeToTarget={project.type !== "aquagrowth"}
          today={todayJakarta()}
          fileName={`Jurnal-${fileBase}.xlsx`}
        />
      )}
      {tab === "anggaran" && (
        <BudgetEditor
          projectId={project.id}
          projectName={project.name}
          employeeId={me.id}
          budget={data.budget}
          canEdit={canEdit}
          hasPlan={!!project.plan_id}
          report={budget}
          rabDiff={project.plan ? rabBudgetDiff(data.budget, budgetFromRab(project.plan as unknown as RabData)) : null}
          suggestions={suggestions}
          aquaculture={aquaculture}
          incomeToTarget={project.type !== "aquagrowth"}
          today={todayJakarta()}
        />
      )}
      {tab === "stok" && (
        <>
          <StockSection balances={balances} />
          <StockEditor projectId={project.id} items={data.stockItems} moves={data.stockMoves} canEdit={canEdit} today={todayJakarta()} products={products} />
        </>
      )}
      {tab === "akses" && canAccess && (
        <AccessPanel
          projectId={project.id}
          codes={(codesRes.data ?? []) as AccessCode[]}
          today={todayJakarta()}
        />
      )}
    </main>
  );
}
