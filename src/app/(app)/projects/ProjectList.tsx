"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Highlight from "@/components/Highlight";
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
  const [type, setType] = useState<ProjectType | "">(initialType);
  const [view, setView] = useState<ProjectView>(initialView);
  const [stageFilter, setStageFilter] = useState<AquaStage | "">(initialStage);
  const [picId, setPicId] = useState(initialPicId);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<ProjectSort>(initialSort);
  const [filterOpen, setFilterOpen] = useState(false);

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

  const ofType = useMemo(() => (type ? projects.filter((p) => p.type === type) : projects), [projects, type]);

  const terms = useMemo(() => searchTerms(q), [q]);

  const list = useMemo(() => {
    const filtered = ofType.filter(
      (p) =>
        inView(p, view) &&
        (!stageFilter || p.stage === stageFilter) &&
        (!picId || p.pic_id === picId) &&
        (!terms.length ||
          terms.every((t) =>
            normalizeText(
              `${p.number} ${p.name} ${p.location ?? ""} ${p.partner ?? ""} ${p.category ?? ""} ${p.pic?.full_name ?? ""} ${p.contract_number ?? ""}`,
            ).includes(t),
          )),
    );
    return sortProjects(filtered, sort);
  }, [ofType, view, stageFilter, picId, terms, sort]);

  const groups = useMemo(() => {
    const stages: AquaStage[] = view === "batal" ? ["cancelled"] : view === "semua" ? [...STAGE_ORDER, "cancelled"] : [...STAGE_ORDER];
    return stages.map((s) => ({ stage: s, rows: list.filter((p) => p.stage === s) })).filter((g) => g.rows.length > 0);
  }, [list, view]);

  const activeFilterCount = (type ? 1 : 0) + (stageFilter ? 1 : 0) + (picId ? 1 : 0);
  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "tahap";

  function handleChangeView(next: ProjectView) {
    setView(next);
    if (stageFilter && !stagesForView(next).includes(stageFilter)) {
      setStageFilter("");
    }
  }

  function resetFilters() {
    setQ("");
    setType("");
    setStageFilter("");
    setPicId("");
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
            onClick={() => setType((prev) => (prev === s.type ? "" : s.type))}
            className={`card-hover flex flex-col gap-0.5 rounded-2xl border bg-white p-3 text-left shadow-sm hover:border-brand-300 ${
              type === s.type ? "border-brand-600 ring-2 ring-brand-600/20" : "border-slate-200"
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
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as ProjectSort)}
              aria-label="Urutkan proyek"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-600"
            >
              {(Object.entries(PROJECT_SORTS) as [ProjectSort, string][]).map(([k, lbl]) => (
                <option key={k} value={k}>
                  Urut: {lbl}
                </option>
              ))}
            </select>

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
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Jenis proyek</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as ProjectType | "")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua jenis</option>
                {PROJECT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Tahap</span>
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as AquaStage | "")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua tahap</option>
                {availableStages.map((s) => (
                  <option key={s} value={s}>
                    {STAGE_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>PIC</span>
              <select
                value={picId}
                onChange={(e) => setPicId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua PIC</option>
                {pics.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <p className="text-xs text-slate-500">
          Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(list.length)}</strong> proyek
          {type ? ` (${TYPE_LABEL[type]})` : ""}.
        </p>
      </section>

      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Belum ada proyek yang cocok dengan filter saat ini.
        </p>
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
            />
          ))}
        </ul>
      )}
    </>
  );
}

function ProjectCard({
  p,
  income,
  days,
  terms,
  showStageBadge,
}: {
  p: AquaProject;
  income: number;
  days: number;
  terms: string[];
  showStageBadge: boolean;
}) {
  return (
    <li>
      <Link
        href={`/projects/${p.id}`}
        className="card-hover flex flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm hover:border-brand-300 sm:flex-row sm:items-center sm:justify-between"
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
        <div className="shrink-0 text-right">
          <p className="font-bold tabular-nums text-slate-900">{rp(p.contract_value ?? p.estimated_value)}</p>
          <p className="text-xs text-slate-500">
            {p.contract_value !== null ? "nilai kontrak" : "perkiraan nilai"}
            {income > 0 ? ` · masuk ${rp(income)}` : ""}
          </p>
        </div>
      </Link>
    </li>
  );
}
