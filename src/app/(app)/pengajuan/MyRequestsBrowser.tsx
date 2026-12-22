"use client";

import { useMemo, useState } from "react";
import RequestList from "@/components/requests/RequestList";
import { formatNumber } from "@/lib/format";
import { REQUEST_SORTS, sortRequests, type RequestSort } from "@/lib/list-sort";
import {
  KIND_LABEL,
  REVIEW_TABS,
  STATUS_LABEL,
  statusLabel,
  type RequestKind,
  type RequestRow,
  type RequestStatus,
} from "@/lib/requests";
import { normalizeText, searchTerms } from "@/lib/search";

// Selesai: ditolak, selesai, atau ditransfer (dinas & pengadaan masih berlanjut setelah dibayar).
function isFinished(r: RequestRow): boolean {
  return (
    r.status === "rejected" ||
    r.status === "completed" ||
    (r.status === "paid" && r.kind !== "travel" && r.kind !== "procurement") ||
    (r.status === "approved" && r.kind === "aqua_plan")
  );
}

type GroupFilter = "" | "active" | "done";

type Props = {
  rows: RequestRow[];
  waiting: RequestRow[];
};

export default function MyRequestsBrowser({ rows, waiting }: Props) {
  const [q, setQ] = useState("");
  const [kindFilter, setKindFilter] = useState<RequestKind | "">("");
  const [statusFilter, setStatusFilter] = useState<RequestStatus | "">("");
  const [groupFilter, setGroupFilter] = useState<GroupFilter>("");
  const [sort, setSort] = useState<RequestSort>("terbaru");
  const [filterOpen, setFilterOpen] = useState(false);

  const terms = useMemo(() => searchTerms(q), [q]);

  // Daftar status yang benar-benar ada di pengajuan pengguna, diurutkan sesuai alur.
  const availableStatuses = useMemo(() => {
    const present = new Set(rows.map((r) => r.status));
    const ordered: RequestStatus[] = [];
    if (present.has("draft")) ordered.push("draft");
    for (const s of REVIEW_TABS) if (present.has(s)) ordered.push(s);
    return ordered;
  }, [rows]);

  const filtered = useMemo(() => {
    const matched = rows.filter((r) => {
      if (kindFilter && r.kind !== kindFilter) return false;
      if (statusFilter && r.status !== statusFilter) return false;
      if (groupFilter === "active" && isFinished(r)) return false;
      if (groupFilter === "done" && !isFinished(r)) return false;
      if (!terms.length) return true;
      const hay = normalizeText(
        `${r.number} ${r.title} ${KIND_LABEL[r.kind]} ${statusLabel(r.status, r.kind)} ${r.st_number ?? ""} ${r.amount}`,
      );
      return terms.every((t) => hay.includes(t));
    });
    return sortRequests(matched, sort);
  }, [rows, kindFilter, statusFilter, groupFilter, terms, sort]);

  const active = useMemo(() => filtered.filter((r) => !isFinished(r)), [filtered]);
  const done = useMemo(() => filtered.filter(isFinished), [filtered]);

  const activeFilterCount = (kindFilter ? 1 : 0) + (statusFilter ? 1 : 0) + (groupFilter ? 1 : 0);
  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "terbaru";

  function resetFilters() {
    setQ("");
    setKindFilter("");
    setStatusFilter("");
    setGroupFilter("");
    setSort("terbaru");
  }

  return (
    <>
      {waiting.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold text-slate-900">Perlu tindakan Anda ({formatNumber(waiting.length)})</h2>
          <RequestList rows={waiting} showRequester empty="" />
        </section>
      )}

      {/* Toolbar Pencarian, Urutkan & Filter */}
      {rows.length > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari nomor pengajuan, judul, jenis, atau status…"
                aria-label="Cari pengajuan saya"
                className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as RequestSort)}
                aria-label="Urutkan pengajuan"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-600"
              >
                {(Object.entries(REQUEST_SORTS) as [RequestSort, string][]).map(([k, lbl]) => (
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
                <span>Jenis pengajuan</span>
                <select
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value as RequestKind | "")}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
                >
                  <option value="">Semua jenis</option>
                  {(Object.entries(KIND_LABEL) as [RequestKind, string][]).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
                <span>Status</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as RequestStatus | "")}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
                >
                  <option value="">Semua status</option>
                  {availableStatuses.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
                <span>Kelompok</span>
                <select
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value as GroupFilter)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
                >
                  <option value="">Berjalan &amp; Selesai</option>
                  <option value="active">Sedang berjalan saja</option>
                  <option value="done">Selesai saja</option>
                </select>
              </label>
            </div>
          )}

          <p className="text-xs text-slate-500">
            Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(filtered.length)}</strong> dari{" "}
            <span className="tabular-nums">{formatNumber(rows.length)}</span> pengajuan Anda.
          </p>
        </section>
      )}

      {rows.length > 0 && filtered.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          Tidak ada pengajuan yang cocok dengan filter saat ini.
        </p>
      ) : (
        <>
          {groupFilter !== "done" && (
            <section className="flex flex-col gap-2">
              <h2 className="font-semibold text-slate-900">
                Sedang berjalan {active.length > 0 ? `(${formatNumber(active.length)})` : ""}
              </h2>
              <RequestList rows={active} empty="Belum ada pengajuan yang sedang berjalan." />
            </section>
          )}

          {groupFilter !== "active" && done.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="font-semibold text-slate-900">Selesai ({formatNumber(done.length)})</h2>
              <RequestList rows={done} empty="" />
            </section>
          )}
        </>
      )}
    </>
  );
}
