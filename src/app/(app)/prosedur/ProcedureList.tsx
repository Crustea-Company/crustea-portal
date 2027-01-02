"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Highlight from "@/components/Highlight";
import SearchableSelect from "@/components/SearchableSelect";
import CollapsibleCard from "@/components/CollapsibleCard";
import { formatDate } from "@/lib/format";
import { exportProceduresHtml } from "@/lib/procedure-html";
import { exportProceduresPdf, type ProcedurePdfDoc } from "@/lib/procedure-pdf";
import { stripVisualSyntaxForText } from "@/lib/procedure-visuals";
import { showToast } from "@/lib/toast";
import { findRanges, normalizeText, searchTerms } from "@/lib/search";
import {
  PROCEDURE_KIND_LABELS,
  PROCEDURE_SORT_OPTIONS,
  filterProcedures,
  procedureKindOf,
  readStatusOf,
  sortProcedures,
  type ProcedureKind,
  type ProcedureSort,
  type ReadStatus,
} from "@/lib/procedures";

export type ProcedureRow = {
  id: string;
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  sort_order: number;
  updated_at: string;
  body: string;
  summary: string;
  is_pinned: boolean;
  is_mandatory: boolean;
  revision: number;
  excerpt: string;
  read_minutes: number;
  has_images: boolean;
  has_visuals?: boolean;
  my_read: { revision: number; read_at: string } | null;
};

// Ambil potongan kalimat di sekitar kata yang dicari agar hasil pencarian langsung menjawab pertanyaan.
function searchSnippet(text: string, terms: string[]): string | null {
  if (terms.length === 0) return null;
  const plain = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*|>`_\-[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const ranges = findRanges(plain, terms);
  if (ranges.length === 0) return null;
  const [start] = ranges[0];
  const from = Math.max(0, start - 45);
  const to = Math.min(plain.length, start + 135);
  return `${from > 0 ? "…" : ""}${plain.slice(from, to).trim()}${to < plain.length ? "…" : ""}`;
}

function ProcedureCard({
  row,
  terms,
  deptName,
  showDeptBadge,
  featured = false,
  isOpen,
  onToggle,
  selectMode = false,
  selected = false,
  onToggleSelect,
  onExportHtml,
  onExportPdf,
  exportingId,
}: {
  row: ProcedureRow;
  terms: string[];
  deptName?: string;
  showDeptBadge: boolean;
  featured?: boolean;
  isOpen: boolean;
  onToggle: () => void;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onExportHtml?: () => void;
  onExportPdf?: () => void;
  exportingId?: string | null;
}) {
  const kind = procedureKindOf(row.sop_code);
  const status: ReadStatus = readStatusOf(row.revision, row.my_read);
  const snippet =
    terms.length > 0 ? searchSnippet(`${row.summary} ${stripVisualSyntaxForText(row.body, false)}`, terms) : null;
  const previewText = snippet ?? (row.excerpt || "Belum ada ringkasan isi.");

  return (
    <div
      className={`overflow-hidden rounded-2xl border bg-white transition ${
        selectMode && selected
          ? "border-brand-500 bg-brand-50/40 shadow-sm ring-1 ring-brand-300"
          : isOpen
            ? "border-brand-300 shadow-sm ring-1 ring-brand-200"
            : featured
              ? row.is_mandatory && status !== "read"
                ? "border-amber-300 bg-gradient-to-br from-amber-50/50 to-white shadow-xs hover:border-amber-400"
                : "border-brand-200 bg-gradient-to-br from-brand-50/40 to-white shadow-xs hover:border-brand-300"
              : "border-slate-200 shadow-2xs hover:border-brand-300"
      }`}
    >
      <button
        type="button"
        onClick={selectMode ? onToggleSelect : onToggle}
        aria-expanded={selectMode ? undefined : isOpen}
        aria-pressed={selectMode ? selected : undefined}
        className="flex w-full items-start justify-between gap-3 p-3 text-left hover:bg-slate-50/60"
      >
        {selectMode && (
          <span
            aria-hidden
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold transition-colors ${
              selected
                ? "border-brand-700 bg-brand-700 text-white"
                : "border-slate-300 bg-white text-transparent"
            }`}
          >
            ✓
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {row.sop_code && (
              <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-brand-800">
                <Highlight text={row.sop_code} terms={terms} />
              </span>
            )}
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
              {PROCEDURE_KIND_LABELS[kind]}
            </span>
            {showDeptBadge && (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                {row.dept_code ? `${row.dept_code}${deptName ? ` · ${deptName}` : ""}` : "Umum"}
              </span>
            )}
            {row.is_mandatory && status !== "read" && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                {status === "outdated" ? "Perlu baca ulang" : "Wajib dibaca"}
              </span>
            )}
            {row.is_pinned && !row.is_mandatory && (
              <span className="rounded-full bg-logo-lime/25 px-2 py-0.5 text-[11px] font-semibold text-brand-900">
                Unggulan
              </span>
            )}
            {status === "read" && (
              <span className="rounded-full bg-brand-100/80 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                ✓ Dibaca
              </span>
            )}
          </div>

          <h3 className="mt-1.5 text-sm font-semibold leading-snug text-slate-900">
            <Highlight text={row.title} terms={terms} />
          </h3>

          {!isOpen && snippet && (
            <p className="mt-1 line-clamp-1 text-xs text-slate-600">
              <Highlight text={snippet} terms={terms} />
            </p>
          )}
        </div>
        {!selectMode && (
          <span
            className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600"
            aria-hidden
          >
            <span>{isOpen ? "Tutup" : "Ringkasan"}</span>
            <span className="text-sm leading-none text-slate-700">{isOpen ? "▴" : "▾"}</span>
          </span>
        )}
      </button>

      {!selectMode && isOpen && (
        <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-3 text-xs text-slate-700">
          <p className="leading-relaxed text-slate-600">
            <Highlight text={previewText} terms={terms} />
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span>⏱ {row.read_minutes} mnt</span>
            {row.has_visuals && <span className="font-semibold text-brand-700">✨ Visual interaktif</span>}
            {row.has_images && <span>🖼️ Ada ilustrasi</span>}
            <span>Diperbarui {formatDate(row.updated_at.slice(0, 10))}</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-2.5">
            <Link
              href={`/prosedur/${row.id}`}
              className="rounded-lg bg-brand-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-900"
            >
              Baca prosedur →
            </Link>
            {onExportHtml && (
              <button
                type="button"
                onClick={onExportHtml}
                className="inline-flex items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
              >
                <span>🌐</span>
                <span>Simpan HTML</span>
              </button>
            )}
            {onExportPdf && (
              <button
                type="button"
                onClick={onExportPdf}
                disabled={exportingId === row.id}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <span>📄</span>
                <span>{exportingId === row.id ? "Menyiapkan…" : "Simpan PDF"}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Daftar prosedur modern: Tab kategori besar, bagian SOP Unggulan/Wajib, pencarian cepat, dan kartu ringkas.
export default function ProcedureList({
  rows,
  departments,
  initialUnreadOnly = false,
}: {
  rows: ProcedureRow[];
  departments: { code: string; name: string }[];
  initialUnreadOnly?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<ProcedureKind>("all");
  const [sort, setSort] = useState<ProcedureSort>("default");
  const [unreadOnly, setUnreadOnly] = useState(initialUnreadOnly);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [groupOpenMap, setGroupOpenMap] = useState<Record<string, boolean>>({});
  const [featuredOpen, setFeaturedOpen] = useState(true);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [exportingBulk, setExportingBulk] = useState(false);
  const [exportingSingleId, setExportingSingleId] = useState<string | null>(null);
  const toggleExpand = (key: string) => setExpandedKey((cur) => (cur === key ? null : key));

  const terms = useMemo(() => searchTerms(query), [query]);
  const searching = terms.length > 0;
  const deptNameMap = useMemo(() => new Map(departments.map((d) => [d.code, d.name])), [departments]);

  const haystacks = useMemo(
    () =>
      new Map(
        rows.map((r) => [
          r.id,
          normalizeText(`${r.title} ${r.sop_code ?? ""} ${r.summary} ${stripVisualSyntaxForText(r.body, false)}`),
        ]),
      ),
    [rows],
  );

  // Statistik SOP Wajib milik karyawan saat ini.
  const mandatoryStats = useMemo(() => {
    const mandatory = rows.filter((r) => r.is_mandatory);
    const readCount = mandatory.filter((r) => readStatusOf(r.revision, r.my_read) === "read").length;
    return { total: mandatory.length, read: readCount, unread: mandatory.length - readCount };
  }, [rows]);

  // SOP Unggulan & Wajib Baca yang ditonjolkan di bagian atas saat tampilan default.
  const featuredRows = useMemo(() => {
    return rows
      .filter((r) => r.is_pinned || r.is_mandatory)
      .sort((a, b) => {
        const aNeed = a.is_mandatory && readStatusOf(a.revision, a.my_read) !== "read" ? 0 : 1;
        const bNeed = b.is_mandatory && readStatusOf(b.revision, b.my_read) !== "read" ? 0 : 1;
        if (aNeed !== bNeed) return aNeed - bNeed;
        if (a.is_mandatory !== b.is_mandatory) return Number(b.is_mandatory) - Number(a.is_mandatory);
        return a.sort_order - b.sort_order;
      });
  }, [rows]);

  const searchedRows = useMemo(() => {
    let base = searching ? rows.filter((r) => terms.every((t) => haystacks.get(r.id)!.includes(t))) : rows;
    if (unreadOnly) {
      base = base.filter((r) => r.is_mandatory && readStatusOf(r.revision, r.my_read) !== "read");
    }
    return base;
  }, [rows, searching, terms, haystacks, unreadOnly]);

  const kindCounts = useMemo(() => {
    const counts: Record<ProcedureKind, number> = { all: 0, sop: 0, app: 0, faq: 0, other: 0 };
    const deptMatched = filterProcedures(searchedRows, { dept: deptFilter });
    counts.all = deptMatched.length;
    for (const r of deptMatched) counts[procedureKindOf(r.sop_code)] += 1;
    return counts;
  }, [searchedRows, deptFilter]);

  const hasOtherKind = useMemo(() => rows.some((r) => procedureKindOf(r.sop_code) === "other"), [rows]);
  const kindChoices: ProcedureKind[] = hasOtherKind ? ["all", "sop", "app", "faq", "other"] : ["all", "sop", "app", "faq"];

  const deptOptions = useMemo(() => {
    const kindMatched = filterProcedures(searchedRows, { kind: kindFilter });
    const countOf = (key: string) =>
      key === "umum" ? kindMatched.filter((r) => !r.dept_code).length : kindMatched.filter((r) => r.dept_code === key).length;
    const usedDepts = new Set(rows.map((r) => r.dept_code).filter((c): c is string => Boolean(c)));
    return [
      { key: "all", label: "Semua dept", count: kindMatched.length },
      ...(rows.some((r) => !r.dept_code) ? [{ key: "umum", label: "Umum", count: countOf("umum") }] : []),
      ...departments
        .filter((d) => usedDepts.has(d.code))
        .map((d) => ({ key: d.code, label: d.code, fullName: d.name, count: countOf(d.code) })),
    ];
  }, [rows, searchedRows, kindFilter, departments]);

  const visible = useMemo(() => {
    const filtered = filterProcedures(searchedRows, { dept: deptFilter, kind: kindFilter });
    return sortProcedures(filtered, sort);
  }, [searchedRows, deptFilter, kindFilter, sort]);

  const hasFilters = deptFilter !== "all" || kindFilter !== "all" || sort !== "default" || searching || unreadOnly;

  const groups = useMemo(() => {
    if (sort !== "default" || deptFilter !== "all" || unreadOnly) {
      return visible.length > 0
        ? [
            {
              key: "flat",
              label: unreadOnly
                ? "SOP wajib yang belum Anda baca"
                : deptFilter === "umum"
                  ? "Umum (semua departemen)"
                  : deptFilter !== "all"
                    ? `${deptFilter} · ${deptNameMap.get(deptFilter) ?? ""}`
                    : (PROCEDURE_SORT_OPTIONS.find((o) => o.value === sort)?.label ?? "Hasil"),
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
  }, [visible, departments, sort, deptFilter, deptNameMap, unreadOnly]);

  const autoOpenGroups = searching || deptFilter !== "all" || unreadOnly || groups.length === 1;
  const isGroupOpen = (key: string) => groupOpenMap[key] ?? autoOpenGroups;
  const toggleGroup = (key: string) =>
    setGroupOpenMap((cur) => ({ ...cur, [key]: !(cur[key] ?? autoOpenGroups) }));
  const allGroupsOpen = groups.length > 0 && groups.every((g) => isGroupOpen(g.key));
  const toggleAllGroups = () =>
    setGroupOpenMap(Object.fromEntries(groups.map((g) => [g.key, !allGroupsOpen])));

  const resetAll = () => {
    setQuery("");
    setDeptFilter("all");
    setKindFilter("all");
    setSort("default");
    setUnreadOnly(false);
    setGroupOpenMap({});
  };

  const toPdfDoc = (r: ProcedureRow): ProcedurePdfDoc => ({
    sop_code: r.sop_code,
    title: r.title,
    dept_code: r.dept_code,
    dept_name: r.dept_code ? deptNameMap.get(r.dept_code) : undefined,
    summary: r.summary,
    body: r.body,
    revision: r.revision,
    updated_at: r.updated_at,
  });

  const toggleSelectMode = () => {
    setSelectMode((prev) => {
      const next = !prev;
      if (next) {
        setGroupOpenMap(Object.fromEntries(groups.map((g) => [g.key, true])));
      } else {
        setSelectedIds(new Set());
      }
      return next;
    });
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of visible) next.add(r.id);
      return next;
    });
  };

  const exportSingleHtml = (r: ProcedureRow) => {
    try {
      exportProceduresHtml([toPdfDoc(r)]);
      showToast("HTML offline prosedur berhasil diunduh");
    } catch {
      showToast("Gagal membuat HTML offline. Coba lagi.", { variant: "error" });
    }
  };

  const exportSinglePdf = async (r: ProcedureRow) => {
    if (exportingSingleId) return;
    setExportingSingleId(r.id);
    try {
      await exportProceduresPdf([toPdfDoc(r)]);
      showToast("PDF prosedur berhasil diunduh");
    } catch {
      showToast("Gagal membuat PDF. Coba lagi.", { variant: "error" });
    } finally {
      setExportingSingleId(null);
    }
  };

  const exportSelectedHtml = () => {
    if (selectedIds.size === 0) return;
    const chosen = rows.filter((r) => selectedIds.has(r.id));
    if (chosen.length === 0) return;
    try {
      exportProceduresHtml(chosen.map(toPdfDoc));
      showToast(`${chosen.length} SOP berhasil diekspor ke HTML offline`);
      setSelectMode(false);
      setSelectedIds(new Set());
    } catch {
      showToast("Gagal mengekspor HTML offline. Coba lagi.", { variant: "error" });
    }
  };

  const exportSelectedPdf = async () => {
    if (exportingBulk || selectedIds.size === 0) return;
    const chosen = rows.filter((r) => selectedIds.has(r.id));
    if (chosen.length === 0) return;
    setExportingBulk(true);
    try {
      await exportProceduresPdf(chosen.map(toPdfDoc));
      showToast(`${chosen.length} SOP berhasil diekspor ke PDF`);
      setSelectMode(false);
      setSelectedIds(new Set());
    } catch {
      showToast("Gagal mengekspor PDF. Coba lagi.", { variant: "error" });
    } finally {
      setExportingBulk(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Progres baca SOP wajib pribadi */}
      {mandatoryStats.total > 0 && (
        <CollapsibleCard
          tone="brand"
          title={
            mandatoryStats.unread === 0
              ? "Keren! Semua SOP wajib sudah Anda baca"
              : `Progres SOP Wajib: ${mandatoryStats.read} dari ${mandatoryStats.total} sudah dibaca`
          }
          titleClassName="text-sm font-bold text-slate-900"
          badge={
            mandatoryStats.unread > 0 ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                {mandatoryStats.unread} belum dibaca
              </span>
            ) : undefined
          }
          actions={
            mandatoryStats.unread > 0 ? (
              <button
                type="button"
                onClick={() => setUnreadOnly((v) => !v)}
                className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  unreadOnly
                    ? "bg-brand-800 text-white"
                    : "border border-brand-300 bg-white text-brand-800 hover:bg-brand-50"
                }`}
              >
                {unreadOnly ? "Tampilkan semua prosedur" : `Lihat ${mandatoryStats.unread} SOP belum dibaca`}
              </button>
            ) : undefined
          }
        >
          <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-slate-200/80">
            <div
              className="h-full rounded-full bg-brand-600 transition-all duration-300"
              style={{ width: `${Math.round((mandatoryStats.read / mandatoryStats.total) * 100)}%` }}
            />
          </div>
        </CollapsibleCard>
      )}

      {/* Tab kategori besar + Pencarian + Chip departemen */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-4">
        {/* Tab kategori besar */}
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Kategori prosedur">
          {kindChoices.map((k) => {
            const active = kindFilter === k;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setKindFilter(k)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ${
                  active
                    ? "bg-brand-700 text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                }`}
              >
                <span>{PROCEDURE_KIND_LABELS[k]}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                    active ? "bg-white/20 text-white" : "bg-white text-slate-600"
                  }`}
                >
                  {kindCounts[k]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Kolom cari + Urutkan */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden>
              🔍
            </span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari judul, kode SOP, atau kata kunci di dalam isi..."
              aria-label="Cari prosedur"
              className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50/50 pl-9 pr-4 text-sm outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:shrink-0">
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as ProcedureSort)}
              searchable={false}
              ariaLabel="Urutkan prosedur"
              className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"
              options={PROCEDURE_SORT_OPTIONS.map((o) => ({
                value: o.value,
                label: `Urutkan: ${o.label}`,
              }))}
            />
            <button
              type="button"
              onClick={toggleSelectMode}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                selectMode
                  ? "border-brand-700 bg-brand-700 text-white hover:bg-brand-800"
                  : "border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100"
              }`}
            >
              <span>📥</span>
              <span>{selectMode ? "Batal pilih" : "Pilih & Ekspor"}</span>
            </button>
          </div>
        </div>

        {selectMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-brand-900">{selectedIds.size} SOP dipilih</span>
              <button
                type="button"
                onClick={selectAllVisible}
                className="font-semibold text-brand-700 hover:underline"
              >
                Pilih semua ({visible.length})
              </button>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                >
                  Kosongkan
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={exportSelectedHtml}
                disabled={selectedIds.size === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-800 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>🌐</span>
                <span>Ekspor HTML Offline ({selectedIds.size})</span>
              </button>
              <button
                type="button"
                onClick={exportSelectedPdf}
                disabled={selectedIds.size === 0 || exportingBulk}
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-800 shadow-2xs transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>📄</span>
                <span>{exportingBulk ? "Menyiapkan PDF…" : `Ekspor PDF (${selectedIds.size})`}</span>
              </button>
            </div>
          </div>
        )}

        {/* Chip departemen (wrap rapi, sembunyikan yang kosong) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {deptOptions
            .filter((d) => d.key === "all" || d.count > 0 || deptFilter === d.key)
            .map((d) => {
              const active = deptFilter === d.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setDeptFilter(d.key)}
                  title={"fullName" in d ? d.fullName : d.label}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-brand-700 bg-brand-50 font-semibold text-brand-900"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {d.label} <span className="opacity-70">({d.count})</span>
                </button>
              );
            })}
        </div>

        {hasFilters && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
            <span>
              {visible.length === 0
                ? "Tidak ada prosedur yang cocok"
                : `Menampilkan ${visible.length} dari ${rows.length} prosedur`}
            </span>
            <button type="button" onClick={resetAll} className="font-semibold text-brand-700 hover:underline">
              Reset filter
            </button>
          </div>
        )}
      </div>

      {/* Bagian SOP Unggulan & Wajib Baca (tampil saat tampilan awal tanpa filter) */}
      {!hasFilters && featuredRows.length > 0 && (
        <section
          aria-label="SOP Unggulan dan Wajib Baca"
          className="overflow-hidden rounded-2xl border border-amber-200/90 bg-white shadow-sm"
        >
          <button
            type="button"
            onClick={() => setFeaturedOpen((v) => !v)}
            aria-expanded={featuredOpen}
            className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-amber-50/70 ${
              featuredOpen ? "border-b border-amber-200/80 bg-amber-50/50" : "bg-amber-50/40"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-amber-300 bg-white font-mono text-xs text-amber-800"
                aria-hidden
              >
                {featuredOpen ? "−" : "+"}
              </span>
              <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                <span className="text-amber-600" aria-hidden>★</span>
                <span className="truncate">SOP Unggulan &amp; Wajib Baca</span>
              </h2>
            </div>
            <span className="shrink-0 text-xs font-medium text-amber-900/80">{featuredRows.length} prioritas</span>
          </button>
          {featuredOpen && (
            <div className="grid grid-cols-1 items-start gap-2 p-3 sm:grid-cols-2">
              {featuredRows.map((r) => {
                const key = `feat-${r.id}`;
                return (
                  <ProcedureCard
                    key={key}
                    row={r}
                    terms={terms}
                    deptName={r.dept_code ? deptNameMap.get(r.dept_code) : undefined}
                    showDeptBadge
                    featured
                    isOpen={expandedKey === key}
                    onToggle={() => toggleExpand(key)}
                    selectMode={selectMode}
                    selected={selectedIds.has(r.id)}
                    onToggleSelect={() => toggleSelectId(r.id)}
                    onExportHtml={() => exportSingleHtml(r)}
                    onExportPdf={() => exportSinglePdf(r)}
                    exportingId={exportingSingleId}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Hasil kosong */}
      {groups.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          <p>
            {unreadOnly
              ? "Semua SOP wajib sudah Anda baca!"
              : "Tidak ada prosedur yang cocok dengan pencarian atau filter saat ini."}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={resetAll}
              className="mt-2.5 rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              Tampilkan semua prosedur
            </button>
          )}
        </div>
      )}

      {/* Kontrol buka/lipat semua kelompok departemen */}
      {groups.length > 1 && (
        <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-500">
          <span>
            {groups.length} kelompok · {visible.length} dokumen
          </span>
          <button
            type="button"
            onClick={toggleAllGroups}
            className="font-semibold text-brand-700 hover:underline"
          >
            {allGroupsOpen ? "Lipat semua" : "Buka semua"}
          </button>
        </div>
      )}

      {/* Daftar kartu per departemen / hasil (bisa di-expand & collapse) */}
      <div className="flex flex-col gap-2.5">
        {groups.map((g) => {
          const open = isGroupOpen(g.key);
          return (
            <section
              key={g.key}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              <button
                type="button"
                onClick={() => toggleGroup(g.key)}
                aria-expanded={open}
                className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-slate-100/70 ${
                  open ? "border-b border-slate-200 bg-slate-50" : "bg-slate-50/70"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white font-mono text-xs text-slate-600"
                    aria-hidden
                  >
                    {open ? "−" : "+"}
                  </span>
                  <h2 className="truncate text-sm font-bold text-slate-900">{g.label}</h2>
                </div>
                <span className="shrink-0 text-xs font-medium text-slate-500">{g.items.length} dokumen</span>
              </button>
              {open && (
                <div className="grid grid-cols-1 items-start gap-2 p-3 sm:grid-cols-2">
                  {g.items.map((r) => (
                    <ProcedureCard
                      key={r.id}
                      row={r}
                      terms={terms}
                      deptName={r.dept_code ? deptNameMap.get(r.dept_code) : undefined}
                      showDeptBadge={g.key === "flat"}
                      isOpen={expandedKey === r.id}
                      onToggle={() => toggleExpand(r.id)}
                      selectMode={selectMode}
                      selected={selectedIds.has(r.id)}
                      onToggleSelect={() => toggleSelectId(r.id)}
                      onExportHtml={() => exportSingleHtml(r)}
                      onExportPdf={() => exportSinglePdf(r)}
                      exportingId={exportingSingleId}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
