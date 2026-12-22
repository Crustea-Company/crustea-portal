"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Highlight from "@/components/Highlight";
import {
  TICKET_LEVELS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  countPrecheckDone,
  type AfterSalesTicket,
  type TicketLevel,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/after-sales";
import { formatDateTime, formatNumber } from "@/lib/format";
import { TICKET_SORTS, sortTickets, type TicketSort } from "@/lib/list-sort";
import { normalizeText, searchTerms } from "@/lib/search";

export type TicketTab = "open" | "closed" | "all";

type Props = {
  tickets: AfterSalesTicket[];
  initialTab: TicketTab;
  initialPriority: TicketPriority | "";
  initialLevel: TicketLevel | "";
  initialStatus: TicketStatus | "";
  initialPicId: string;
  initialQ: string;
  initialSort: TicketSort;
};

export default function TicketList({
  tickets,
  initialTab,
  initialPriority,
  initialLevel,
  initialStatus,
  initialPicId,
  initialQ,
  initialSort,
}: Props) {
  const [tab, setTab] = useState<TicketTab>(initialTab);
  const [prioFilter, setPrioFilter] = useState<TicketPriority | "">(initialPriority);
  const [levelFilter, setLevelFilter] = useState<TicketLevel | "">(initialLevel);
  const [statusFilter, setStatusFilter] = useState<TicketStatus | "">(initialStatus);
  const [picId, setPicId] = useState(initialPicId);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<TicketSort>(initialSort);
  const [filterOpen, setFilterOpen] = useState(false);

  const openAll = useMemo(() => tickets.filter((t) => t.status !== "closed"), [tickets]);
  const p1Open = useMemo(() => openAll.filter((t) => t.priority === "p1").length, [openAll]);
  const p2Open = useMemo(() => openAll.filter((t) => t.priority === "p2").length, [openAll]);
  const l3Open = useMemo(() => openAll.filter((t) => t.level === "l3").length, [openAll]);

  const pics = useMemo(
    () =>
      [
        ...new Map(
          tickets.flatMap((t) =>
            t.assigned_to && t.assignee?.full_name ? [[t.assigned_to, t.assignee.full_name] as const] : [],
          ),
        ).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1], "id")),
    [tickets],
  );

  const terms = useMemo(() => searchTerms(q), [q]);

  const visible = useMemo(() => {
    const filtered = tickets.filter((t) => {
      if (tab === "open" && t.status === "closed") return false;
      if (tab === "closed" && t.status !== "closed") return false;
      if (prioFilter && t.priority !== prioFilter) return false;
      if (levelFilter && t.level !== levelFilter) return false;
      if (statusFilter && t.status !== statusFilter) return false;
      if (picId === "__none__" && t.assigned_to !== null) return false;
      if (picId && picId !== "__none__" && t.assigned_to !== picId) return false;
      if (!terms.length) return true;
      const hay = normalizeText(
        `${t.number} ${t.title} ${t.symptoms} ${t.program_label ?? ""} ${t.lead?.number ?? ""} ${t.lead?.customer ?? ""} ${t.asset?.name ?? ""} ${t.asset?.code ?? ""} ${t.assignee?.full_name ?? ""} ${t.opener?.full_name ?? ""}`,
      );
      return terms.every((term) => hay.includes(term));
    });
    return sortTickets(filtered, sort);
  }, [tickets, tab, prioFilter, levelFilter, statusFilter, picId, terms, sort]);

  const activeFilterCount =
    (prioFilter ? 1 : 0) + (levelFilter ? 1 : 0) + (statusFilter ? 1 : 0) + (picId ? 1 : 0);
  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "sla";

  function handleTabChange(next: TicketTab) {
    setTab(next);
    if (next === "open" && statusFilter === "closed") setStatusFilter("");
    if (next === "closed" && statusFilter && statusFilter !== "closed") setStatusFilter("");
  }

  function resetFilters() {
    setQ("");
    setPrioFilter("");
    setLevelFilter("");
    setStatusFilter("");
    setPicId("");
    setSort("sla");
  }

  return (
    <>
      {/* Ringkasan kartu prioritas */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <StatCardButton
          label="P1 Kritis (≤ 1 jam)"
          value={p1Open}
          tone={p1Open > 0 ? "red" : "plain"}
          active={tab === "open" && prioFilter === "p1" && !levelFilter}
          onClick={() => {
            setTab("open");
            setLevelFilter("");
            setStatusFilter("");
            setPrioFilter((prev) => (prev === "p1" ? "" : "p1"));
          }}
        />
        <StatCardButton
          label="P2 Penting (≤ 4 jam)"
          value={p2Open}
          tone={p2Open > 0 ? "amber" : "plain"}
          active={tab === "open" && prioFilter === "p2" && !levelFilter}
          onClick={() => {
            setTab("open");
            setLevelFilter("");
            setStatusFilter("");
            setPrioFilter((prev) => (prev === "p2" ? "" : "p2"));
          }}
        />
        <StatCardButton
          label="Eskalasi L3 (Head TO)"
          value={l3Open}
          tone={l3Open > 0 ? "red" : "plain"}
          active={tab === "open" && levelFilter === "l3" && !prioFilter}
          onClick={() => {
            setTab("open");
            setPrioFilter("");
            setStatusFilter("");
            setLevelFilter((prev) => (prev === "l3" ? "" : "l3"));
          }}
        />
        <StatCardButton
          label="Total tiket terbuka"
          value={openAll.length}
          tone="plain"
          active={tab === "open" && !prioFilter && !levelFilter && !statusFilter}
          onClick={() => {
            setTab("open");
            setPrioFilter("");
            setLevelFilter("");
            setStatusFilter("");
          }}
        />
      </div>

      {/* Tab status */}
      <nav className="flex gap-4 overflow-x-auto border-b border-slate-200 text-sm" aria-label="Status tiket">
        {(
          [
            ["open", `Terbuka (${openAll.length})`],
            ["closed", `Ditutup (${tickets.length - openAll.length})`],
            ["all", `Semua (${tickets.length})`],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => handleTabChange(k)}
            className={`shrink-0 border-b-2 pb-2 font-semibold transition-colors ${
              tab === k ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {lbl}
          </button>
        ))}
      </nav>

      {/* Toolbar Pencarian, Urutkan & Filter */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nomor tiket, judul, gejala, customer, no. lead, alat, atau PIC…"
              aria-label="Cari tiket after sales"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as TicketSort)}
              aria-label="Urutkan tiket"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-600"
            >
              {(Object.entries(TICKET_SORTS) as [TicketSort, string][]).map(([k, lbl]) => (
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
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Prioritas</span>
              <select
                value={prioFilter}
                onChange={(e) => setPrioFilter(e.target.value as TicketPriority | "")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua prioritas</option>
                {(["p1", "p2", "p3"] as TicketPriority[]).map((p) => (
                  <option key={p} value={p}>
                    {TICKET_PRIORITIES[p].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Level eskalasi</span>
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value as TicketLevel | "")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua level</option>
                {(["l1", "l2", "l3"] as TicketLevel[]).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {TICKET_LEVELS[lvl].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Status tiket</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as TicketStatus | "")}
                disabled={tab === "closed"}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600 disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">Semua status</option>
                {(Object.keys(TICKET_STATUSES) as TicketStatus[])
                  .filter((st) => tab === "all" || st !== "closed")
                  .map((st) => (
                    <option key={st} value={st}>
                      {TICKET_STATUSES[st].label}
                    </option>
                  ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>PIC penanganan</span>
              <select
                value={picId}
                onChange={(e) => setPicId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua PIC</option>
                <option value="__none__">Belum ada PIC</option>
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
          Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(visible.length)}</strong> tiket.
        </p>
      </section>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Tidak ada tiket after sales yang cocok dengan filter saat ini.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((t) => {
            const prio = TICKET_PRIORITIES[t.priority];
            const lvl = TICKET_LEVELS[t.level];
            const st = TICKET_STATUSES[t.status as TicketStatus];
            const showUpdated = Boolean(t.updated_at && t.updated_at !== t.opened_at);
            return (
              <li key={t.id}>
                <Link
                  href={`/penjualan/${t.lead_id}#after-sales`}
                  className={`block rounded-2xl border p-4 transition-all hover:border-brand-400 hover:shadow-sm ${
                    t.status === "closed" ? "border-slate-200 bg-white" : prio.cardStyle
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-slate-700">
                      <Highlight text={t.number} terms={terms} />
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${prio.badgeStyle}`}>{prio.label}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${lvl.style}`}>{lvl.label}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>{st.label}</span>
                    {t.program_label && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                        <Highlight text={t.program_label} terms={terms} />
                      </span>
                    )}
                    {t.survey_score !== null && (
                      <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200">
                        ★ Survei {t.survey_score}/5
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-sm font-bold text-slate-900">
                    <Highlight text={t.title} terms={terms} />
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    <Highlight text={t.lead ? `${t.lead.number} · ${t.lead.customer}` : "Customer"} terms={terms} />
                    {t.asset && (
                      <>
                        {" · Alat: "}
                        <Highlight text={t.asset.name} terms={terms} />
                      </>
                    )}
                    {t.assignee && (
                      <>
                        {" · PIC: "}
                        <Highlight text={t.assignee.full_name} terms={terms} />
                      </>
                    )}
                    {` · Cek awal L1: ${countPrecheckDone(t.precheck)}/4`}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Dibuka {formatDateTime(t.opened_at)}
                    {t.opener ? ` oleh ${t.opener.full_name}` : ""}
                    {showUpdated ? ` · Diperbarui ${formatDateTime(t.updated_at)}` : ""}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function StatCardButton({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone: "red" | "amber" | "plain";
  active?: boolean;
  onClick: () => void;
}) {
  const cls =
    tone === "red"
      ? "border-red-200 bg-red-50 text-red-900 hover:border-red-300"
      : tone === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-950 hover:border-amber-300"
        : "border-slate-200 bg-white text-slate-900 hover:border-brand-300";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`card-hover flex h-full flex-col items-start rounded-xl border p-3 text-left shadow-2xs transition-colors ${cls} ${
        active ? "border-brand-600 ring-2 ring-brand-600/20" : ""
      }`}
    >
      <p className="text-xs opacity-80">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums">{value}</p>
    </button>
  );
}
