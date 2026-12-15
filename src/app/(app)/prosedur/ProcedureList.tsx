"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Markdown from "@/components/Markdown";
import { stripGuideImages } from "@/lib/procedure-images";
import Highlight from "@/components/Highlight";
import { formatDateTime } from "@/lib/format";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  PROCEDURE_KIND_LABELS,
  PROCEDURE_SORT_OPTIONS,
  filterProcedures,
  procedureKindOf,
  sortProcedures,
  type ProcedureKind,
  type ProcedureSort,
} from "@/lib/procedures";

export type ProcedureRow = {
  id: string;
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  sort_order: number;
  updated_at: string;
  body: string;
  excerpt?: string;
  has_images?: boolean; // ada gambar ilustrasi (hanya tampil di halaman detail)
};

// Daftar prosedur dengan pencarian langsung, tombol Filter (jenis & departemen), dan Sortir.
export default function ProcedureList({
  rows,
  departments,
}: {
  rows: ProcedureRow[];
  departments: { code: string; name: string }[];
}) {
  const [query, setQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<ProcedureKind>("all");
  const [sort, setSort] = useState<ProcedureSort>("default");
  const [filterOpen, setFilterOpen] = useState(false);

  // Prosedur yang dibuka/ditutup pengguna. Saat mencari, semua hasil terbuka kecuali yang ditutup.
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const terms = useMemo(() => searchTerms(query), [query]);
  const searching = terms.length > 0;

  const deptNameMap = useMemo(() => new Map(departments.map((d) => [d.code, d.name])), [departments]);

  const haystacks = useMemo(
    () => new Map(rows.map((r) => [r.id, normalizeText(`${r.title} ${r.sop_code ?? ""} ${r.body}`)])),
    [rows],
  );

  // Hitung jumlah per jenis & departemen dari daftar hasil pencarian agar angka di tombol filter akurat.
  const searchedRows = useMemo(
    () => (searching ? rows.filter((r) => terms.every((t) => haystacks.get(r.id)!.includes(t))) : rows),
    [rows, searching, terms, haystacks],
  );

  const kindCounts = useMemo(() => {
    const counts: Record<ProcedureKind, number> = { all: 0, faq: 0, sop: 0, app: 0, other: 0 };
    const deptMatched = filterProcedures(searchedRows, { dept: deptFilter });
    counts.all = deptMatched.length;
    for (const r of deptMatched) counts[procedureKindOf(r.sop_code)] += 1;
    return counts;
  }, [searchedRows, deptFilter]);

  const hasOtherKind = useMemo(() => rows.some((r) => procedureKindOf(r.sop_code) === "other"), [rows]);

  const deptOptions = useMemo(() => {
    const kindMatched = filterProcedures(searchedRows, { kind: kindFilter });
    const countOf = (key: string) =>
      key === "umum" ? kindMatched.filter((r) => !r.dept_code).length : kindMatched.filter((r) => r.dept_code === key).length;
    const usedDepts = new Set(rows.map((r) => r.dept_code).filter((c): c is string => Boolean(c)));
    return [
      { key: "all", label: "Semua", count: kindMatched.length },
      ...(rows.some((r) => !r.dept_code) ? [{ key: "umum", label: "Umum", count: countOf("umum") }] : []),
      ...departments
        .filter((d) => usedDepts.has(d.code))
        .map((d) => ({ key: d.code, label: `${d.code} · ${d.name}`, shortLabel: d.code, count: countOf(d.code) })),
    ];
  }, [rows, searchedRows, kindFilter, departments]);

  const visible = useMemo(() => {
    const filtered = filterProcedures(searchedRows, { dept: deptFilter, kind: kindFilter });
    return sortProcedures(filtered, sort);
  }, [searchedRows, deptFilter, kindFilter, sort]);

  const activeFilterCount = Number(deptFilter !== "all") + Number(kindFilter !== "all");
  const hasAnyControl = activeFilterCount > 0 || sort !== "default" || searching;

  const groups = useMemo(() => {
    if (sort !== "default") {
      return visible.length > 0
        ? [
            {
              key: "sorted",
              label: PROCEDURE_SORT_OPTIONS.find((o) => o.value === sort)?.label ?? "Hasil",
              items: visible,
            },
          ]
        : [];
    }
    return [
      { key: "umum", label: "Umum (semua departemen)", items: visible.filter((r) => !r.dept_code) },
      ...departments.map((d) => ({
        key: d.code,
        label: `${d.code} · ${d.name}`,
        items: visible.filter((r) => r.dept_code === d.code),
      })),
    ].filter((g) => g.items.length > 0);
  }, [visible, departments, sort]);

  const isOpen = (id: string) => searching !== toggled.has(id);
  const toggle = (id: string) =>
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const resetFilters = () => {
    setDeptFilter("all");
    setKindFilter("all");
    setSort("default");
  };

  const kindChoices: ProcedureKind[] = hasOtherKind ? ["all", "faq", "sop", "app", "other"] : ["all", "faq", "sop", "app"];

  return (
    <div className="flex flex-col gap-5">
      <div className="sticky top-[var(--app-header-h,0px)] z-10 -mx-4 border-b border-slate-200/70 bg-slate-50/95 px-4 py-2.5 backdrop-blur">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setToggled(new Set());
            }}
            placeholder="Cari prosedur, kode SOP, atau isi..."
            aria-label="Cari prosedur"
            className="h-10 w-full flex-1 rounded-xl border border-slate-300 bg-white px-4 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              aria-expanded={filterOpen}
              className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-sm font-medium transition-colors ${
                filterOpen || activeFilterCount > 0
                  ? "border-brand-600 bg-brand-50 text-brand-800"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>Filter</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-700 px-1.5 text-xs font-semibold text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <label className="relative flex flex-1 items-center sm:flex-initial">
              <span className="sr-only">Urutkan prosedur</span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as ProcedureSort)}
                aria-label="Urutkan prosedur"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 sm:w-auto"
              >
                {PROCEDURE_SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    Urutkan: {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {filterOpen && (
          <div className="mt-2.5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Jenis</p>
              <div className="flex flex-wrap gap-1.5">
                {kindChoices.map((k) => {
                  const active = kindFilter === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKindFilter(k)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "border-brand-700 bg-brand-700 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      {PROCEDURE_KIND_LABELS[k]} ({kindCounts[k]})
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Departemen</p>
              <div className="flex flex-wrap gap-1.5">
                {deptOptions.map((d) => {
                  const active = deptFilter === d.key;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setDeptFilter(d.key)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "border-brand-700 bg-brand-700 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      {d.label} ({d.count})
                    </button>
                  );
                })}
              </div>
            </div>

            {(activeFilterCount > 0 || sort !== "default") && (
              <div className="flex justify-end border-t border-slate-100 pt-2">
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs font-medium text-brand-700 hover:underline"
                >
                  Reset filter & urutan
                </button>
              </div>
            )}
          </div>
        )}

        {hasAnyControl && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-1.5">
              <span>
                {visible.length === 0
                  ? "Tidak ada prosedur yang cocok"
                  : `Menampilkan ${visible.length} dari ${rows.length} prosedur`}
              </span>
              {kindFilter !== "all" && (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-800">
                  {PROCEDURE_KIND_LABELS[kindFilter]}
                </span>
              )}
              {deptFilter !== "all" && (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-800">
                  {deptFilter === "umum" ? "Umum" : `${deptFilter}${deptNameMap.get(deptFilter) ? ` · ${deptNameMap.get(deptFilter)}` : ""}`}
                </span>
              )}
            </div>
            {(activeFilterCount > 0 || sort !== "default") && (
              <button type="button" onClick={resetFilters} className="font-medium text-brand-700 hover:underline">
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      {groups.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          <p>Tidak ada prosedur yang cocok dengan pencarian atau filter saat ini.</p>
          {(activeFilterCount > 0 || query.trim() !== "") && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                resetFilters();
              }}
              className="mt-2 font-medium text-brand-700 hover:underline"
            >
              Tampilkan semua prosedur
            </button>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section key={g.key}>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {g.label} <span className="font-normal text-slate-400">({g.items.length})</span>
          </h2>
          <ul className="flex flex-col gap-2">
            {g.items.map((r) => {
              const open = isOpen(r.id);
              return (
                <li key={r.id} className="rounded-xl border border-slate-200 bg-white shadow-sm">
                  <button
                    type="button"
                    onClick={() => toggle(r.id)}
                    aria-expanded={open}
                    className="flex w-full items-start gap-3 p-4 text-left"
                  >
                    <span
                      aria-hidden
                      className={`mt-0.5 text-slate-400 transition-transform ${open ? "rotate-90" : ""}`}
                    >
                      ▸
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-2">
                        {r.sop_code && (
                          <span className="rounded bg-brand-50 px-1.5 py-0.5 font-mono text-xs text-brand-800">
                            <Highlight text={r.sop_code} terms={terms} />
                          </span>
                        )}
                        {sort !== "default" && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                            {r.dept_code ?? "Umum"}
                          </span>
                        )}
                        <span className="font-semibold text-slate-900">
                          <Highlight text={r.title} terms={terms} />
                        </span>
                      </span>
                      {!open && (
                        <span className="line-clamp-1 text-xs text-slate-500">
                          {sort === "updated_desc" ? `Diperbarui ${formatDateTime(r.updated_at)} · ` : ""}
                          {r.excerpt || "Belum ada isi."}
                        </span>
                      )}
                    </span>
                  </button>
                  {open && (
                    <div className="border-t border-slate-100 px-4 pb-4 pt-3 sm:px-5">
                      {r.body.trim() ? (
                        <Markdown highlight={terms}>{stripGuideImages(r.body)}</Markdown>
                      ) : (
                        <p className="text-sm text-slate-500">Isi prosedur ini belum ditulis.</p>
                      )}
                      <Link
                        href={`/prosedur/${r.id}`}
                        className="mt-2 inline-block text-sm font-medium text-brand-700 hover:underline"
                      >
                        Lihat detail{r.has_images ? " (dengan gambar)" : ""} →
                      </Link>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
