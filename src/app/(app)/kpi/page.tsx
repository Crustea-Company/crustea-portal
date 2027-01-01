import type { Metadata } from "next";
import Link from "next/link";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { todayJakarta } from "@/lib/format";
import {
  DEPT_ORDER,
  KPI_COLUMNS,
  autoRealization,
  autoSalesUnitRealization,
  canManageKpi,
  parseQuarter,
  quarterOf,
  quarterParam,
  realization,
  shiftQuarter,
  type KpiItem,
  type KpiRealization,
  type QuarterTarget,
} from "@/lib/kpi";
import { buildKpiActivity, type KpiLinkedLog, type KpiLinkedTask } from "@/lib/kpi-activity";
import { loadQuarterRows, loadYearSalesRows } from "@/lib/kpi-data";
import { type KpiFormOptions } from "./KpiItemForm";
import KpiTabs from "./KpiTabs";
import KpiWorkspace from "./KpiWorkspace";
import { kpiItemRecordUuid, type ModuleAttachmentRow } from "@/lib/module-attachments";
import { MODULE_ATTACHMENT_COLUMNS } from "@/lib/module-attachments-server";

export const metadata: Metadata = { title: "Monitoring KPI - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const STATUS_VALUES = ["semua", "belum", "selesai"] as const;
type Status = (typeof STATUS_VALUES)[number];

export default async function KpiPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const dept = typeof sp.dept === "string" && DEPT_ORDER.includes(sp.dept) ? sp.dept : "";
  const status: Status =
    typeof sp.status === "string" && (STATUS_VALUES as readonly string[]).includes(sp.status) ? (sp.status as Status) : "semua";
  const pic = typeof sp.pic === "string" ? sp.pic : "";
  const today = todayJakarta();
  const thisQuarter = quarterOf(today);
  const quarter = parseQuarter(typeof sp.kuartal === "string" ? sp.kuartal : undefined, thisQuarter);

  const supabase = await createClient();

  // Semua query (termasuk cek karyawan & data kuartal untuk realisasi otomatis) dijalankan
  // dalam satu ronde Promise.all agar memangkas ~400 ms antrean latensi Sydney.
  const [
    meRes,
    { data: rows },
    { data: depts },
    { data: people },
    { data: reals },
    { data: programs },
    { data: labelRows },
    { data: targetRow },
    { data: linkedTasks },
    { data: linkedLogs },
    { data: kpiAttRows },
    qRows,
    ySales,
  ] = await Promise.all([
    getCurrentEmployee(),
    fetchAll(() => supabase.from("kpi_items").select(KPI_COLUMNS).order("objective_code").order("id")),
    supabase.from("departments").select("code, name"),
    supabase.from("employees").select("id, full_name, dept_code").eq("is_active", true).order("full_name"),
    fetchAll<KpiRealization>(() => supabase.from("kpi_realizations").select("kpi_id, year, quarter, value, note")),
    supabase.from("aqua_projects").select("id, name").not("stage", "in", "(completed,cancelled)").order("name"),
    supabase.from("target_sources").select("alloc_label"),
    supabase.from("quarter_targets").select("id, year, quarter, total, notes").eq("year", quarter.year).eq("quarter", quarter.quarter).maybeSingle(),
    fetchAll<KpiLinkedTask>(() =>
      supabase.from("tasks").select("id, code, title, status, deadline, dept_code, kpi_item_id").not("kpi_item_id", "is", null),
    ),
    fetchAll<KpiLinkedLog>(() =>
      supabase.from("work_logs").select("id, task_id, kpi_item_id, minutes").or("kpi_item_id.not.is.null,task_id.not.is.null"),
    ),
    supabase
      .from("module_attachments")
      .select(MODULE_ATTACHMENT_COLUMNS)
      .eq("module", "kpi")
      .eq("purpose", "proof")
      .order("created_at"),
    loadQuarterRows(supabase, quarter).catch(() => null),
    loadYearSalesRows(supabase, quarter.year).catch(() => null),
  ]);
  const me = meRes!;
  const manageDepts = DEPT_ORDER.filter((d) => canManageKpi(me, d));

  const activityById = buildKpiActivity(linkedTasks ?? [], linkedLogs ?? [], today);

  const realOf = new Map<number, KpiRealization[]>();
  for (const r of [...(reals ?? [])].sort((a, b) => b.year * 4 + b.quarter - (a.year * 4 + a.quarter))) {
    realOf.set(r.kpi_id, [...(realOf.get(r.kpi_id) ?? []), r]);
  }
  const all = rows as unknown as KpiItem[];
  const attByUuid = new Map<string, ModuleAttachmentRow[]>();
  for (const a of (kpiAttRows ?? []) as unknown as ModuleAttachmentRow[]) {
    const bucket = attByUuid.get(a.record_id);
    if (bucket) bucket.push(a);
    else attByUuid.set(a.record_id, [a]);
  }
  const attachmentsByKpiId: Record<number, ModuleAttachmentRow[]> = {};
  for (const k of all) {
    const list = attByUuid.get(kpiItemRecordUuid(k.id));
    if (list && list.length > 0) attachmentsByKpiId[k.id] = list;
  }

  // Realisasi otomatis dari target kuartal (Rp, migrasi 087) dan dari Pipeline Penjualan (unit Lunas/DP).
  const targetReal = targetRow && qRows ? realization(targetRow as QuarterTarget, qRows.sources, qRows.revenues, qRows.leads) : null;

  const isQ = (r: KpiRealization) => r.year === quarter.year && r.quarter === quarter.quarter;
  const realNowById: Record<number, KpiRealization | null> = {};
  const manualNowById: Record<number, KpiRealization | null> = {};
  const historyById: Record<number, KpiRealization[]> = {};

  for (const k of all) {
    const listR = realOf.get(k.id) ?? [];
    const manual = listR.find(isQ) ?? null;
    manualNowById[k.id] = manual;
    const autoTarget = qRows && targetReal ? autoRealization(k, quarter, qRows.sources, targetReal) : null;
    const autoSales =
      k.target_period === "year"
        ? ySales
          ? autoSalesUnitRealization(k, quarter, ySales.revenues, ySales.leads, "year")
          : null
        : qRows
          ? autoSalesUnitRealization(k, quarter, qRows.revenues, qRows.leads, "quarter")
          : null;
    realNowById[k.id] = manual ?? autoTarget ?? autoSales;
    historyById[k.id] = listR.filter((r) => !isQ(r));
  }

  const deptNames: Record<string, string> = {};
  for (const d of depts ?? []) deptNames[d.code as string] = d.name as string;

  const options: KpiFormOptions | null = manageDepts.length
    ? {
        depts: manageDepts,
        people: (people ?? []) as KpiFormOptions["people"],
        objectives: [
          ...new Map(
            all.map((k) => [`${k.dept_code}|${k.objective_code}`, { code: k.objective_code, objective: k.objective, dept_code: k.dept_code }]),
          ).values(),
        ],
        programs: (programs ?? []) as { id: string; name: string }[],
        allocLabels: [...new Set((labelRows ?? []).map((r) => String(r.alloc_label)))].sort((a, b) => a.localeCompare(b, "id")),
      }
    : null;

  const quarterHref = (nextQ: typeof quarter) => {
    const p = new URLSearchParams();
    if (dept) p.set("dept", dept);
    if (status !== "semua") p.set("status", status);
    if (pic) p.set("pic", pic);
    if (quarterParam(nextQ) !== quarterParam(thisQuarter)) p.set("kuartal", quarterParam(nextQ));
    const s = p.toString();
    return s ? `/kpi?${s}` : "/kpi";
  };

  const isCurrentQuarter = quarterParam(quarter) === quarterParam(thisQuarter);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6">
      {/* Header terpadu: Judul, switcher halaman, dan navigasi kuartal */}
      <header className="flex flex-col gap-4 border-b border-slate-200/80 pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Monitoring KPI departemen</h1>
            <p className="mt-1 text-sm text-slate-600">
              Pantau ketercapaian seluruh departemen dan perbarui progres KPI Anda untuk periode berjalan.
            </p>
          </div>
          <KpiTabs active="kpi" />
        </div>

        {/* Pemilih kuartal realisasi */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
            <Link
              href={quarterHref(shiftQuarter(quarter, -1))}
              className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              aria-label="Kuartal sebelumnya"
            >
              ← Sebelumnya
            </Link>
            <span className="px-3 py-1 text-sm font-bold tabular-nums text-brand-900">
              Q{quarter.quarter} {quarter.year}
            </span>
            <Link
              href={quarterHref(shiftQuarter(quarter, 1))}
              className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              aria-label="Kuartal berikutnya"
            >
              Berikutnya →
            </Link>
          </div>
          {!isCurrentQuarter && (
            <Link
              href={quarterHref(thisQuarter)}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              Kembali ke kuartal berjalan (Q{thisQuarter.quarter} {thisQuarter.year})
            </Link>
          )}
        </div>
      </header>

      <GuideBox code="APP-18" title="Panduan singkat cara membaca & mengisi KPI" />

      {!targetRow && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-950">
          <span>
            Target kuartal untuk <strong>Q{quarter.quarter} {quarter.year}</strong> belum dibuat di halaman Target Kuartal, sehingga realisasi otomatis dari target belum tersedia.
          </span>
          <Link href="/kpi/target" className="shrink-0 font-semibold text-amber-900 underline hover:text-amber-700">
            Buka Target Kuartal →
          </Link>
        </div>
      )}

      <KpiWorkspace
        me={{ id: me.id, full_name: me.full_name, dept_code: me.dept_code, app_role: me.app_role }}
        allItems={all}
        deptNames={deptNames}
        quarter={quarter}
        today={today}
        realNowById={realNowById}
        manualNowById={manualNowById}
        historyById={historyById}
        activityById={activityById}
        attachmentsByKpiId={attachmentsByKpiId}
        formOptions={options}
        initialDept={dept}
        initialStatus={status}
        initialPic={pic}
      />
    </main>
  );
}
