"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatNumber } from "@/lib/format";
import { PROJECT_TYPES, STAGE_STYLE, TYPE_LABEL, stageLabelFor, type AquaStage, type ProjectType } from "@/lib/aquaculture";

const rp = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(n))}`;

export type DashboardListProject = {
  id: string;
  number: string;
  name: string;
  type: ProjectType;
  category: string | null;
  stage: AquaStage;
  hasData: boolean;
  cost: number;
  income: number;
};

export default function DashboardProjectList({ projects }: { projects: DashboardListProject[] }) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<ProjectType | "">("");

  // Jenis proyek yang benar-benar ada di daftar (urut alfabetis A-Z)
  const availableTypes = useMemo(
    () =>
      PROJECT_TYPES.filter((t) => projects.some((p) => p.type === t)).sort((a, b) =>
        TYPE_LABEL[a].localeCompare(TYPE_LABEL[b], "id"),
      ),
    [projects],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (typeFilter && p.type !== typeFilter) return false;
      if (q) {
        const hay = [p.number, p.name, p.category ?? "", TYPE_LABEL[p.type], stageLabelFor(p.type, p.stage)].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, query, typeFilter]);

  const active = useMemo(() => filtered.filter((p) => p.hasData), [filtered]);
  const others = useMemo(() => filtered.filter((p) => !p.hasData), [filtered]);
  const hasFilter = Boolean(query.trim() || typeFilter);

  const renderItem = (p: DashboardListProject) => (
    <li key={p.id}>
      <Link
        href={`/projects/dashboard?proyek=${p.id}`}
        className="card-hover flex flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition-colors hover:border-brand-300 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono font-semibold text-slate-700">{p.number}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              {p.category || TYPE_LABEL[p.type]}
            </span>
            <span className={`rounded-full px-2 py-0.5 ${STAGE_STYLE[p.stage]}`}>{stageLabelFor(p.type, p.stage)}</span>
          </div>
          <p className="mt-1 font-semibold text-slate-900">{p.name}</p>
        </div>
        {p.hasData ? (
          <p className="text-xs text-slate-500 sm:text-right">
            Biaya <span className="font-semibold tabular-nums text-slate-800">{rp(p.cost)}</span>
            <br className="hidden sm:block" /> · Pemasukan{" "}
            <span className="font-semibold tabular-nums text-brand-800">{rp(p.income)}</span>
          </p>
        ) : (
          <span className="text-xs font-medium text-brand-700 sm:shrink-0">Buka dashboard →</span>
        )}
      </Link>
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Pencarian & filter jenis proyek */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="relative">
          <svg
            viewBox="0 0 20 20"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <circle cx="9" cy="9" r="6" />
            <path d="M13.5 13.5L17 17" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama proyek, nomor (AQ/GR/CSR/PL), kategori, atau tahap..."
            aria-label="Cari proyek di dashboard realisasi"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        {availableTypes.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter jenis proyek">
            <button
              type="button"
              onClick={() => setTypeFilter("")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                typeFilter === "" ? "bg-brand-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
              }`}
            >
              Semua jenis ({projects.length})
            </button>
            {availableTypes.map((t) => {
              const count = projects.filter((p) => p.type === t).length;
              const activeChip = typeFilter === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(activeChip ? "" : t)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeChip ? "bg-brand-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                  }`}
                >
                  {TYPE_LABEL[t]} ({count})
                </button>
              );
            })}
          </div>
        )}

        {hasFilter && (
          <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-600">
            <span>
              Menampilkan <strong className="tabular-nums text-slate-900">{filtered.length}</strong> dari{" "}
              <span className="tabular-nums">{projects.length}</span> proyek
            </span>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setTypeFilter("");
              }}
              className="font-semibold text-brand-700 hover:underline"
            >
              Reset filter
            </button>
          </div>
        )}
      </div>

      {/* Daftar hasil */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center">
          <p className="text-sm font-medium text-slate-700">Tidak ada proyek yang cocok dengan pencarian.</p>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setTypeFilter("");
              }}
              className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              Tampilkan semua proyek
            </button>
          )}
        </div>
      ) : (
        <>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold text-slate-700">Sudah berjalan ({active.length})</h2>
            {active.length ? (
              <ul className="flex flex-col gap-2">{active.map(renderItem)}</ul>
            ) : (
              <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">
                Belum ada proyek {typeFilter ? TYPE_LABEL[typeFilter] : ""} dengan anggaran atau jurnal. Pilih proyek di bawah untuk mulai mengisi.
              </p>
            )}
          </section>

          {others.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-slate-700">Belum diisi ({others.length})</h2>
              <ul className="flex flex-col gap-2">{others.map(renderItem)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
