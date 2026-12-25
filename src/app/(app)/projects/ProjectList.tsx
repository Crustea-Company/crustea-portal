"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Highlight from "@/components/Highlight";
import PicGroupCard from "@/components/PicGroupCard";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import { groupItemsByPic } from "@/lib/group-by-pic";
import {
  PROJECT_TYPES,
  STAGE_LABEL,
  STAGE_ORDER,
  STAGE_STYLE,
  TYPE_LABEL,
  isSimpleType,
  stageRank,
  type AquaProject,
  type AquaStage,
  type ProjectType,
} from "@/lib/aquaculture";
import { formatDate, formatNumber } from "@/lib/format";
import { PROJECT_SORTS, sortProjects, type ProjectSort } from "@/lib/list-sort";
import { normalizeText, searchTerms } from "@/lib/search";

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;

export const PROJECT_VIEWS = { aktif: "Berjalan", selesai: "Selesai", batal: "Batal", semua: "Semua" } as const;
export type ProjectView = keyof typeof PROJECT_VIEWS;

function inView(p: AquaProject, view: ProjectView): boolean {
  if (view === "semua") return true;
  if (view === "batal") return p.stage === "cancelled";
  if (view === "selesai") return p.stage === "completed";
  return p.stage !== "cancelled" && p.stage !== "completed";
}

function stagesForView(view: ProjectView): AquaStage[] {
  if (view === "batal") return ["cancelled"];
  if (view === "selesai") return ["completed"];
  if (view === "aktif") return STAGE_ORDER.filter((s) => s !== "completed");
  return [...STAGE_ORDER, "cancelled"];
}

type Props = {
  projects: AquaProject[];
  incomeByProject: Record<string, number>;
  nowMs: number;
  initialType: ProjectType | "";
  initialView: ProjectView;
  initialStage: AquaStage | "";
  initialPicId: string;
  initialQ: string;
  initialSort: ProjectSort;
};

export default function ProjectList({
  projects,
  incomeByProject,
  nowMs,
  initialType,
  initialView,
  initialStage,
  initialPicId,
  initialQ,
  initialSort,
}: Props) {
  const [types, setTypes] = useState<ProjectType[]>(initialType ? [initialType] : []);
  const [view, setView] = useState<ProjectView>(initialView);
  const [stageFilters, setStageFilters] = useState<AquaStage[]>(initialStage ? [initialStage] : []);
  const [picIds, setPicIds] = useState<string[]>(initialPicId ? [initialPicId] : []);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<ProjectSort>(initialSort);
  const [groupMode, setGroupMode] = useState<"list" | "pic">("list");
  const [filterOpen, setFilterOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const toggleExpand = (id: string) => setExpandedId((cur) => (cur === id ? null : id));

  const daysSince = (ts: string) => Math.max(0, Math.floor((nowMs - Date.parse(ts)) / 86_400_000));

  const summary = useMemo(
    () =>
      PROJECT_TYPES.map((t) => {
        const ps = projects.filter((p) => p.type === t && p.stage !== "cancelled");
        const active = ps.filter((p) => p.stage !== "completed");
        const contracted = ps.filter((p) => stageRank(p.stage) >= stageRank("signed"));
        return {
          type: t,
          active: active.length,
          pipeline: active
            .filter((p) => stageRank(p.stage) < stageRank("signed"))
            .reduce((s, p) => s + p.estimated_value, 0),
          contracted: contracted.length,
          contractValue: contracted.reduce((s, p) => s + (p.contract_value ?? 0), 0),
          income: ps.reduce((s, p) => s + (incomeByProject[p.id] ?? 0), 0),
        };
      }),
    [projects, incomeByProject],
  );

  const pics = useMemo(
    () =>
      [
        ...new Map(
          projects.flatMap((p) => (p.pic_id && p.pic?.full_name ? [[p.pic_id, p.pic.full_name] as const] : [])),
        ).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1], "id")),
    [projects],
  );

  const availableStages = useMemo(() => stagesForView(view), [view]);

  const ofType = useMemo(() => (types.length > 0 ? projects.filter((p) => types.includes(p.type)) : projects), [projects, types]);

  const terms = useMemo(() => searchTerms(q), [q]);

  const list = useMemo(() => {
    const filtered = ofType.filter(
      (p) =>
        inView(p, view) &&
        (stageFilters.length === 0 || stageFilters.includes(p.stage)) &&
        (picIds.length === 0 || (p.pic_id ? picIds.includes(p.pic_id) : false)) &&
        (!terms.length ||
          terms.every((t) =>
            normalizeText(
              `${p.number} ${p.name} ${p.location ?? ""} ${p.partner ?? ""} ${p.category ?? ""} ${p.pic?.full_name ?? ""} ${p.contract_number ?? ""}`,
            ).includes(t),
          )),
    );
    return sortProjects(filtered, sort);
  }, [ofType, view, stageFilters, picIds, terms, sort]);

  const groups = useMemo(() => {
    const stages: AquaStage[] = view === "batal" ? ["cancelled"] : view === "semua" ? [...STAGE_ORDER, "cancelled"] : [...STAGE_ORDER];
    return stages.map((s) => ({ stage: s, rows: list.filter((p) => p.stage === s) })).filter((g) => g.rows.length > 0);
  }, [list, view]);

  const activeFilterCount = (types.length > 0 ? 1 : 0) + (stageFilters.length > 0 ? 1 : 0) + (picIds.length > 0 ? 1 : 0);
  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "tahap";

  function handleChangeView(next: ProjectView) {
    setView(next);
    const allowed = stagesForView(next);
    setStageFilters((prev) => prev.filter((s) => allowed.includes(s)));
  }

  function resetFilters() {
    setQ("");
    setTypes([]);
    setStageFilters([]);
    setPicIds([]);
    setSort("tahap");
  }

  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
      active ? "bg-brand-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
    }`;

  return (
    <>
      <section className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        {summary.map((s) => (
          <button
            key={s.type}
            type="button"
            onClick={() =>
              setTypes((prev) => (prev.includes(s.type) ? prev.filter((x) => x !== s.type) : [...prev, s.type]))
            }
            className={`card-hover flex flex-col gap-0.5 rounded-2xl border bg-white p-3 text-left shadow-sm hover:border-brand-300 ${
              types.includes(s.type) ? "border-brand-600 ring-2 ring-brand-600/20" : "border-slate-200"
            }`}
          >
            <p className="font-semibold text-slate-900">{TYPE_LABEL[s.type]}</p>
            <p className="text-xs text-slate-600">
              {formatNumber(s.active)} berjalan · {formatNumber(s.contracted)}{" "}
              {isSimpleType(s.type) ? "dieksekusi" : "berkontrak"}
            </p>
            <p className="mt-1 text-xs text-slate-500">Pipeline (perkiraan)</p>
            <p className="font-bold tabular-nums text-slate-900">{rp(s.pipeline)}</p>
            <p className="text-xs text-slate-500">
              {!isSimpleType(s.type) && (
                <>
                  Kontrak <span className="tabular-nums text-slate-700">{rp(s.contractValue)}</span> ·{" "}
                </>
              )}
              Dana masuk <span className="tabular-nums font-semibold text-brand-800">{rp(s.income)}</span>
            </p>
          </button>
        ))}
      </section>
      <p className="-mt-2 text-xs text-slate-500">
        Dana masuk dicatat F&amp;A di halaman proyek dan otomatis masuk realisasi{" "}
        <Link href="/kpi/target?divisi=Aquaculture" className="font-medium text-brand-700 hover:underline">
          Target kuartal divisi Aquaculture
        </Link>
        .
      </p>

      {/* Tab Status + Toolbar Pencarian, Urutkan & Filter */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(PROJECT_VIEWS) as ProjectView[]).map((v) => (
            <button key={v} type="button" onClick={() => handleChangeView(v)} className={chip(v === view)}>
              {PROJECT_VIEWS[v]} ({ofType.filter((p) => inView(p, v)).length})
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nomor, nama proyek, lokasi, mitra, kategori, atau PIC…"
              aria-label="Cari proyek"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setGroupMode("list")}
                aria-pressed={groupMode === "list"}
                className={`rounded-lg px-2.5 py-1.5 font-semibold ${
                  groupMode === "list" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Daftar
              </button>
              <button
                type="button"
                onClick={() => setGroupMode("pic")}
                aria-pressed={groupMode === "pic"}
                className={`rounded-lg px-2.5 py-1.5 font-semibold ${
                  groupMode === "pic" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Per PIC
              </button>
            </div>

            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as ProjectSort)}
              ariaLabel="Urutkan proyek"
              searchable={false}
              options={(Object.entries(PROJECT_SORTS) as [ProjectSort, string][]).map(([k, lbl]) => ({
                value: k,
                label: `Urut: ${lbl}`,
              }))}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-brand-400"
            />

            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              aria-expanded={filterOpen}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                filterOpen || activeFilterCount > 0
                  ? "border-brand-600 bg-brand-50 text-brand-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span aria-hidden>⛃</span>
              <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
            </button>

            {hasChanges && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {filterOpen && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Jenis proyek</span>
              <SearchableMultiSelect
                ariaLabel="Jenis proyek"
                searchable={false}
                values={types}
                onChange={(vals) => setTypes(vals as ProjectType[])}
                placeholder="Semua jenis"
                selectedLabel={(n) => `${n} jenis`}
                options={PROJECT_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:border-brand-400"
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Tahap</span>
              <SearchableMultiSelect
                ariaLabel="Tahap proyek"
                searchable={false}
                values={stageFilters}
                onChange={(vals) => setStageFilters(vals as AquaStage[])}
                placeholder="Semua tahap"
                selectedLabel={(n) => `${n} tahap`}
                options={availableStages.map((s) => ({ value: s, label: STAGE_LABEL[s] }))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:border-brand-400"
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>PIC</span>
              <SearchableMultiSelect
                ariaLabel="PIC proyek"
                searchPlaceholder="Cari nama PIC…"
                values={picIds}
                onChange={setPicIds}
                placeholder="Semua PIC"
                selectedLabel={(n) => `${n} PIC`}
                options={pics.map(([id, name]) => ({ value: id, label: name }))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:border-brand-400"
              />
            </div>
          </div>
        )}

        <p className="text-xs text-slate-500">
          Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(list.length)}</strong> proyek
          {types.length > 0 ? ` (${types.map((t) => TYPE_LABEL[t]).join(", ")})` : ""}.
        </p>
      </section>

      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Belum ada proyek yang cocok dengan filter saat ini.
        </p>
      ) : groupMode === "pic" ? (
        <div className="anim-page-in flex flex-col gap-3">
          {groupItemsByPic(list, {
            getPic: (p) => ({
              key: p.pic_id,
              name: p.pic?.full_name ?? null,
            }),
            unassignedLabel: "Belum ada PIC Proyek",
            sort: (a, b) => {
              const valA = a.items.reduce((s, p) => s + (p.contract_value ?? p.estimated_value ?? 0), 0);
              const valB = b.items.reduce((s, p) => s + (p.contract_value ?? p.estimated_value ?? 0), 0);
              return valB - valA || b.items.length - a.items.length;
            },
          }).map((g) => {
            const totalVal = g.items.reduce((s, p) => s + (p.contract_value ?? p.estimated_value ?? 0), 0);
            const totalIncome = g.items.reduce((s, p) => s + (incomeByProject[p.id] ?? 0), 0);
            return (
              <PicGroupCard
                key={g.key}
                name={g.name}
                unassigned={g.isUnassigned}
                countLabel={`${formatNumber(g.items.length)} proyek`}
                metric={totalVal > 0 ? rp(totalVal) : undefined}
                metricSub={totalIncome > 0 ? `dana masuk ${rp(totalIncome)}` : undefined}
              >
                <ul className="divide-y divide-slate-100">
                  {g.items.map((p) => {
                    const income = incomeByProject[p.id] ?? 0;
                    const val = p.contract_value ?? p.estimated_value;
                    const days = daysSince(p.stage_since);
                    const isOpen = expandedId === p.id;
                    return (
                      <li key={p.id} className={isOpen ? "bg-slate-50/40" : ""}>
                        <button
                          type="button"
                          onClick={() => toggleExpand(p.id)}
                          aria-expanded={isOpen}
                          className="flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span className="font-mono font-semibold text-brand-800">
                                <Highlight text={p.number} terms={terms} />
                              </span>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                                {TYPE_LABEL[p.type]}
                              </span>
                              <span className={`rounded-full px-2 py-0.5 font-semibold ${STAGE_STYLE[p.stage]}`}>
                                {STAGE_LABEL[p.stage]}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-semibold text-slate-900">
                              <Highlight text={p.name} terms={terms} />
                            </p>
                            <p className="text-xs text-slate-500">
                              {[p.location, p.partner].filter(Boolean).join(" · ") || "Lokasi belum diisi"} · {days} hari di tahap ini
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-3 text-right">
                            <div>
                              <p className="text-sm font-bold tabular-nums text-slate-900">{val ? rp(val) : "–"}</p>
                              {income > 0 && (
                                <p className="text-xs font-medium tabular-nums text-emerald-700">Masuk {rp(income)}</p>
                              )}
                            </div>
                            <span className="text-xs text-slate-400" aria-hidden>
                              {isOpen ? "▴" : "▾"}
                            </span>
                          </div>
                        </button>
                        {isOpen && <ProjectExpandedBody p={p} income={income} days={days} />}
                      </li>
                    );
                  })}
                </ul>
              </PicGroupCard>
            );
          })}
        </div>
      ) : sort === "tahap" ? (
        groups.map((g) => (
          <section key={g.stage} className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <span className={`rounded-full px-2 py-0.5 text-xs ${STAGE_STYLE[g.stage]}`}>{STAGE_LABEL[g.stage]}</span>
              <span className="text-slate-500">{g.rows.length} proyek</span>
            </h2>
            <ul className="flex flex-col gap-2">
              {g.rows.map((p) => (
                <ProjectCard
                  key={p.id}
                  p={p}
                  income={incomeByProject[p.id] ?? 0}
                  days={daysSince(p.stage_since)}
                  terms={terms}
                  showStageBadge={false}
                  isOpen={expandedId === p.id}
                  onToggle={() => toggleExpand(p.id)}
                />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((p) => (
            <ProjectCard
              key={p.id}
              p={p}
              income={incomeByProject[p.id] ?? 0}
              days={daysSince(p.stage_since)}
              terms={terms}
              showStageBadge
              isOpen={expandedId === p.id}
              onToggle={() => toggleExpand(p.id)}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function ProjectExpandedBody({
  p,
  income,
  days,
}: {
  p: AquaProject;
  income: number;
  days: number;
}) {
  const value = p.contract_value ?? p.estimated_value;
  return (
    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-xs text-slate-700">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <div>
          <dt className="text-[11px] text-slate-500">Tahap</dt>
          <dd className="font-medium text-slate-900">
            {STAGE_LABEL[p.stage]} ({days} hari)
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-500">PIC Proyek</dt>
          <dd className="font-medium text-slate-900">{p.pic?.full_name ?? "Belum ada"}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-500">Lokasi</dt>
          <dd className="font-medium text-slate-900">{p.location || "–"}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-500">Mitra</dt>
          <dd className="font-medium text-slate-900">{p.partner || "–"}</dd>
        </div>
        {p.contract_number && (
          <div>
            <dt className="text-[11px] text-slate-500">Nomor kontrak</dt>
            <dd className="font-mono font-medium text-slate-900">{p.contract_number}</dd>
          </div>
        )}
        {p.estimated_start && (
          <div>
            <dt className="text-[11px] text-slate-500">Perkiraan mulai</dt>
            <dd className="font-medium text-slate-900">{formatDate(p.estimated_start)}</dd>
          </div>
        )}
        <div>
          <dt className="text-[11px] text-slate-500">
            {p.contract_value !== null ? "Nilai kontrak" : "Perkiraan nilai"}
          </dt>
          <dd className="font-semibold tabular-nums text-slate-900">{value ? rp(value) : "–"}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-500">Dana masuk</dt>
          <dd className={`font-semibold tabular-nums ${income > 0 ? "text-emerald-700" : "text-slate-500"}`}>
            {income > 0 ? rp(income) : "Belum ada"}
          </dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-2.5">
        <Link
          href={`/projects/${p.id}`}
          className="rounded-lg bg-brand-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-900"
        >
          Buka halaman proyek ↗
        </Link>
        <Link
          href={`/projects/dashboard?proyek=${p.id}`}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Dashboard realisasi ↗
        </Link>
      </div>
    </div>
  );
}

function ProjectCard({
  p,
  income,
  days,
  terms,
  showStageBadge,
  isOpen,
  onToggle,
}: {
  p: AquaProject;
  income: number;
  days: number;
  terms: string[];
  showStageBadge: boolean;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <li
      className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
        isOpen ? "border-brand-300 ring-1 ring-brand-200" : "border-slate-200 hover:border-brand-300"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="flex w-full flex-col gap-1 p-3 text-left hover:bg-slate-50/60 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono font-semibold text-slate-700">
              <Highlight text={p.number} terms={terms} />
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              {TYPE_LABEL[p.type]}
              {p.category ? ` · ${p.category}` : ""}
            </span>
            {showStageBadge && (
              <span className={`rounded-full px-2 py-0.5 font-semibold ${STAGE_STYLE[p.stage]}`}>
                {STAGE_LABEL[p.stage]}
              </span>
            )}
            {p.contract_number && (
              <span>
                Kontrak <Highlight text={p.contract_number} terms={terms} />
              </span>
            )}
          </div>
          <p className="truncate font-semibold text-slate-900">
            <Highlight text={p.name} terms={terms} />
          </p>
          <p className="text-xs text-slate-500">
            {[p.location, p.partner].filter(Boolean).length > 0 && (
              <>
                <Highlight text={[p.location, p.partner].filter(Boolean).join(" · ")} terms={terms} />
                {" · "}
              </>
            )}
            PIC <Highlight text={p.pic?.full_name ?? "-"} terms={terms} />
            {" · "}
            {p.estimated_start ? `mulai ${formatDate(p.estimated_start)} · ` : ""}
            {days} hari di tahap ini
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-right">
          <div>
            <p className="font-bold tabular-nums text-slate-900">{rp(p.contract_value ?? p.estimated_value)}</p>
            <p className="text-xs text-slate-500">
              {p.contract_value !== null ? "nilai kontrak" : "perkiraan nilai"}
              {income > 0 ? ` · masuk ${rp(income)}` : ""}
            </p>
          </div>
          <span className="text-xs text-slate-400" aria-hidden>
            {isOpen ? "▴" : "▾"}
          </span>
        </div>
      </button>
      {isOpen && <ProjectExpandedBody p={p} income={income} days={days} />}
    </li>
  );
}
