import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatNumber, todayJakarta } from "@/lib/format";
import {
  DEPT_ORDER,
  KPI_COLUMNS,
  achievement,
  autoRealization,
  canEditKpi,
  canManageKpi,
  isMyKpi,
  parseQuarter,
  pct,
  quarterOf,
  quarterParam,
  shiftQuarter,
  type KpiItem,
  type KpiRealization,
  type QuarterTarget,
} from "@/lib/kpi";
import { loadQuarter } from "@/lib/kpi-data";
import KpiItemRow from "./KpiItemRow";
import BulkKpiSheet from "./BulkKpiSheet";
import { NewKpiItem, type KpiFormOptions } from "./KpiItemForm";

export const metadata: Metadata = { title: "Monitoring KPI - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const STATUS = { semua: "Semua", belum: "Belum selesai", selesai: "Selesai" } as const;
type Status = keyof typeof STATUS;

export default async function KpiPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const dept = typeof sp.dept === "string" && DEPT_ORDER.includes(sp.dept) ? sp.dept : "";
  const status: Status = typeof sp.status === "string" && sp.status in STATUS ? (sp.status as Status) : "semua";
  const pic = typeof sp.pic === "string" ? sp.pic : "";
  const thisQuarter = quarterOf(todayJakarta());
  const quarter = parseQuarter(typeof sp.kuartal === "string" ? sp.kuartal : undefined, thisQuarter);

  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const manageDepts = DEPT_ORDER.filter((d) => canManageKpi(me, d));
  const [{ data: rows }, { data: depts }, { data: people }, { data: reals }, { data: programs }, { data: labelRows }, { data: targetRow }] = await Promise.all([
    fetchAll(() => supabase.from("kpi_items").select(KPI_COLUMNS).order("objective_code").order("id")),
    supabase.from("departments").select("code, name"),
    manageDepts.length
      ? supabase.from("employees").select("id, full_name, dept_code").eq("is_active", true).order("full_name")
      : Promise.resolve({ data: [] }),
    fetchAll<KpiRealization>(() => supabase.from("kpi_realizations").select("kpi_id, year, quarter, value, note")),
    // Pilihan program & label alokasi untuk form item (hanya yang boleh mengatur KPI).
    manageDepts.length
      ? supabase.from("programs").select("id, name").not("status", "in", "(done,cancelled)").order("name")
      : Promise.resolve({ data: [] }),
    manageDepts.length ? supabase.from("target_sources").select("alloc_label") : Promise.resolve({ data: [] }),
    supabase.from("quarter_targets").select("id, year, quarter, total, notes").eq("year", quarter.year).eq("quarter", quarter.quarter).maybeSingle(),
  ]);
  // Realisasi per item: kuartal yang dilihat + riwayat kuartal lain (terbaru dulu).
  const realOf = new Map<number, KpiRealization[]>();
  for (const r of [...(reals ?? [])].sort((a, b) => b.year * 4 + b.quarter - (a.year * 4 + a.quarter))) {
    realOf.set(r.kpi_id, [...(realOf.get(r.kpi_id) ?? []), r]);
  }
  const all = rows as unknown as KpiItem[];
  // Realisasi otomatis dari target kuartal untuk item yang punya label alokasi (migrasi 087); hanya dimuat bila perlu.
  let autoSources: Awaited<ReturnType<typeof loadQuarter>> | null = null;
  if (targetRow && all.some((k) => k.alloc_label)) {
    try {
      autoSources = await loadQuarter(supabase, targetRow as QuarterTarget);
    } catch {
      autoSources = null; // gagal memuat = tanpa angka otomatis (angka manual tetap tampil)
    }
  }
  const isQ = (r: KpiRealization) => r.year === quarter.year && r.quarter === quarter.quarter;
  const manualNow = (k: KpiItem) => realOf.get(k.id)?.find(isQ) ?? null;
  const realNow = (k: KpiItem) =>
    manualNow(k) ?? (autoSources ? autoRealization(k, quarter, autoSources.sources, autoSources.real) : null);
  // Capaian angka rata-rata: item bertarget angka yang sudah diisi realisasinya di kuartal ini (maks. 100% per item).
  const avgAchievement = (items: KpiItem[]) => {
    const xs = items.flatMap((k) => {
      const r = realNow(k);
      const a = r ? achievement(r.value, k.target_value) : null;
      return a == null ? [] : [Math.min(a, 100)];
    });
    return xs.length ? { pct: Math.round(xs.reduce((s, x) => s + x, 0) / xs.length), n: xs.length } : null;
  };
  const deptName = new Map((depts ?? []).map((d) => [d.code as string, d.name as string]));

  // Pilihan untuk form tambah/ubah item (admin, CEO, head departemen).
  const options: KpiFormOptions | null = manageDepts.length
    ? {
        depts: manageDepts,
        people: (people ?? []) as KpiFormOptions["people"],
        objectives: [...new Map(all.map((k) => [`${k.dept_code}|${k.objective_code}`, { code: k.objective_code, objective: k.objective, dept_code: k.dept_code }])).values()],
        programs: (programs ?? []) as { id: string; name: string }[],
        allocLabels: [...new Set((labelRows ?? []).map((r) => String(r.alloc_label)))].sort((a, b) => a.localeCompare(b, "id")),
      }
    : null;

  // Pilihan PIC: orang yang menjadi PIC item mana pun.
  const picOptions = [...new Map(all.flatMap((k) => (k.pic_id && k.pic ? [[k.pic_id, k.pic.full_name] as const] : []))).entries()].sort(
    (a, b) => a[1].localeCompare(b[1]),
  );

  const matchPic = (k: KpiItem) =>
    !pic || (pic === "saya" ? isMyKpi(me, k) : pic === "departemen" ? k.pic_type === "department" : k.pic_id === pic);
  const list = all.filter(
    (k) =>
      (!dept || k.dept_code === dept) &&
      matchPic(k) &&
      (status === "semua" || (status === "selesai" ? k.is_done : !k.is_done)),
  );

  const doneAll = list.filter((k) => k.is_done).length;
  const avgAll = avgAchievement(list);
  const byDept = DEPT_ORDER.map((code) => {
    const items = list.filter((k) => k.dept_code === code);
    const objectives = new Map<string, KpiItem[]>();
    for (const k of items) objectives.set(k.objective_code, [...(objectives.get(k.objective_code) ?? []), k]);
    return { code, items, objectives: [...objectives.entries()], avg: avgAchievement(items) };
  }).filter((d) => d.items.length > 0);

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | null> = {
      dept: dept || null,
      status: status === "semua" ? null : status,
      pic: pic || null,
      kuartal: quarterParam(quarter) === quarterParam(thisQuarter) ? null : quarterParam(quarter),
      ...patch,
    };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/kpi?${s}` : "/kpi";
  };
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-sm font-medium ${active ? "bg-brand-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`;

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Monitoring KPI</p>
          <h1 className="text-2xl font-bold text-slate-900">KPI departemen</h1>
          <p className="mt-1 text-sm text-slate-600">
            {formatNumber(doneAll)} dari {formatNumber(list.length)} item selesai ({pct(doneAll, list.length)}%).
            {avgAll && ` Capaian angka Q${quarter.quarter} ${quarter.year}: ${avgAll.pct}% (${avgAll.n} item terisi).`}
          </p>
          <div className="mt-2 flex items-center gap-1 text-sm">
            <Link href={href({ kuartal: quarterParam(shiftQuarter(quarter, -1)) })} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-50" aria-label="Kuartal sebelumnya">
              ←
            </Link>
            <span className="font-semibold text-slate-800">
              Realisasi Q{quarter.quarter} {quarter.year}
            </span>
            <Link href={href({ kuartal: quarterParam(shiftQuarter(quarter, 1)) })} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-50" aria-label="Kuartal berikutnya">
              →
            </Link>
          </div>
        </div>
        <Link href="/kpi/target" className="rounded-lg border border-brand-600 px-4 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">
          Target kuartal →
        </Link>
      </div>

      <GuideBox code="APP-18" title="Cara mengisi KPI" />
      <details className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium text-slate-700">Isi realisasi banyak item lewat Excel</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-xs text-slate-500">
            Ekspor {formatNumber(list.length)} item yang sedang tampil untuk Q{quarter.quarter} {quarter.year}, isi di Excel, lalu impor kembali. Ada pratinjau dulu; belum ada yang tersimpan sebelum Anda menekan Terapkan.
          </p>
          <BulkKpiSheet rows={list.map((k) => ({ item: k, real: manualNow(k) }))} quarter={quarter} exportedBy={me.full_name} />
        </div>
      </details>

      {options && <NewKpiItem defaultDept={dept || me.dept_code || ""} options={options} />}

      <div className="flex flex-wrap gap-2">
        <Link href={href({ dept: null })} className={chip(!dept)}>
          Semua dept
        </Link>
        {DEPT_ORDER.map((d) => (
          <Link key={d} href={href({ dept: d })} className={chip(dept === d)}>
            {d}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(STATUS) as Status[]).map((s) => (
          <Link key={s} href={href({ status: s === "semua" ? null : s })} className={chip(status === s)}>
            {STATUS[s]}
          </Link>
        ))}
        <form action="/kpi" className="flex gap-1 sm:ml-auto">
          {dept && <input type="hidden" name="dept" value={dept} />}
          {status !== "semua" && <input type="hidden" name="status" value={status} />}
          {quarterParam(quarter) !== quarterParam(thisQuarter) && <input type="hidden" name="kuartal" value={quarterParam(quarter)} />}
          <select
            name="pic"
            defaultValue={pic}
            aria-label="Filter PIC"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand-600"
          >
            <option value="">Semua PIC</option>
            <option value="saya">KPI saya</option>
            <option value="departemen">PIC departemen</option>
            {picOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button type="submit" className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-800">
            Terapkan
          </button>
        </form>
      </div>

      {byDept.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Tidak ada item KPI yang cocok dengan filter.
        </p>
      ) : (
        byDept.map((d) => {
          const done = d.items.filter((k) => k.is_done).length;
          return (
            <section key={d.code} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-semibold text-slate-900">
                    {d.code} · {deptName.get(d.code) ?? d.code}
                  </h2>
                  <span className="text-sm text-slate-600">
                    {formatNumber(done)}/{formatNumber(d.items.length)} selesai · <b>{pct(done, d.items.length)}%</b>
                    {d.avg && ` · capaian angka ${d.avg.pct}%`}
                  </span>
                </div>
                <Bar value={pct(done, d.items.length)} />
              </div>
              {d.objectives.map(([code, items]) => {
                const od = items.filter((k) => k.is_done).length;
                return (
                  <details key={code} className="group rounded-xl border border-slate-200" open={od < items.length}>
                    <summary className="flex cursor-pointer list-none flex-col gap-1.5 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 text-sm text-slate-800">
                          <span className="font-mono text-xs font-semibold text-slate-500">{code}</span> {items[0].objective}
                        </p>
                        <span className="shrink-0 text-xs font-medium text-slate-600">
                          {od}/{items.length}
                        </span>
                      </div>
                      <Bar value={pct(od, items.length)} small />
                    </summary>
                    <ul className="flex flex-col divide-y divide-slate-100 border-t border-slate-100">
                      {items.map((k) => (
                        <KpiItemRow
                          key={k.id}
                          item={k}
                          canEdit={canEditKpi(me, k)}
                          deptName={deptName.get(k.dept_code) ?? k.dept_code}
                          manage={options && canManageKpi(me, k.dept_code) ? options : null}
                          quarter={quarter}
                          real={realNow(k)}
                          history={(realOf.get(k.id) ?? []).filter((r) => !isQ(r))}
                        />
                      ))}
                    </ul>
                  </details>
                );
              })}
            </section>
          );
        })
      )}
    </main>
  );
}

function Bar({ value, small }: { value: number; small?: boolean }) {
  return (
    <div className={`w-full overflow-hidden rounded-full bg-slate-100 ${small ? "h-1.5" : "h-2.5"}`}>
      <div className={`h-full rounded-full ${value >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`} style={{ width: `${value}%` }} />
    </div>
  );
}
