"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Highlight from "@/components/Highlight";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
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
  const [prioFilters, setPrioFilters] = useState<TicketPriority[]>(initialPriority ? [initialPriority] : []);
  const [levelFilters, setLevelFilters] = useState<TicketLevel[]>(initialLevel ? [initialLevel] : []);
  const [statusFilters, setStatusFilters] = useState<TicketStatus[]>(initialStatus ? [initialStatus] : []);
  const [picIds, setPicIds] = useState<string[]>(initialPicId ? [initialPicId] : []);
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
      if (prioFilters.length > 0 && !prioFilters.includes(t.priority)) return false;
      if (levelFilters.length > 0 && !levelFilters.includes(t.level)) return false;
      if (statusFilters.length > 0 && !statusFilters.includes(t.status)) return false;
      if (picIds.length > 0) {
        const matchesPic = picIds.some((id) => (id === "__none__" ? t.assigned_to === null : t.assigned_to === id));
        if (!matchesPic) return false;
      }
      if (!terms.length) return true;
      const hay = normalizeText(
        `${t.number} ${t.title} ${t.symptoms} ${t.program_label ?? ""} ${t.lead?.number ?? ""} ${t.lead?.customer ?? ""} ${t.asset?.name ?? ""} ${t.asset?.code ?? ""} ${t.assignee?.full_name ?? ""} ${t.opener?.full_name ?? ""}`,
      );
      return terms.every((term) => hay.includes(term));
    });
    return sortTickets(filtered, sort);
  }, [tickets, tab, prioFilters, levelFilters, statusFilters, picIds, terms, sort]);

  const activeFilterCount =
    (prioFilters.length > 0 ? 1 : 0) +
    (levelFilters.length > 0 ? 1 : 0) +
    (statusFilters.length > 0 ? 1 : 0) +
    (picIds.length > 0 ? 1 : 0);
  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "sla";

  function handleTabChange(next: TicketTab) {
    setTab(next);
    if (next === "open") setStatusFilters((prev) => prev.filter((s) => s !== "closed"));
    if (next === "closed") setStatusFilters([]);
  }

  function resetFilters() {
    setQ("");
    setPrioFilters([]);
    setLevelFilters([]);
    setStatusFilters([]);
    setPicIds([]);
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
          active={tab === "open" && prioFilters.length === 1 && prioFilters[0] === "p1" && levelFilters.length === 0}
          onClick={() => {
            setTab("open");
            setLevelFilters([]);
            setStatusFilters([]);
            setPrioFilters((prev) => (prev.length === 1 && prev[0] === "p1" ? [] : ["p1"]));
          }}
        />
        <StatCardButton
          label="P2 Penting (≤ 4 jam)"
          value={p2Open}
          tone={p2Open > 0 ? "amber" : "plain"}
          active={tab === "open" && prioFilters.length === 1 && prioFilters[0] === "p2" && levelFilters.length === 0}
          onClick={() => {
            setTab("open");
            setLevelFilters([]);
            setStatusFilters([]);
            setPrioFilters((prev) => (prev.length === 1 && prev[0] === "p2" ? [] : ["p2"]));
          }}
        />
        <StatCardButton
          label="Eskalasi L3 (Head TO)"
          value={l3Open}
          tone={l3Open > 0 ? "red" : "plain"}
          active={tab === "open" && levelFilters.length === 1 && levelFilters[0] === "l3" && prioFilters.length === 0}
          onClick={() => {
            setTab("open");
            setPrioFilters([]);
            setStatusFilters([]);
            setLevelFilters((prev) => (prev.length === 1 && prev[0] === "l3" ? [] : ["l3"]));
          }}
        />
        <StatCardButton
          label="Total tiket terbuka"
          value={openAll.length}
          tone="plain"
          active={tab === "open" && prioFilters.length === 0 && levelFilters.length === 0 && statusFilters.length === 0}
          onClick={() => {
            setTab("open");
            setPrioFilters([]);
            setLevelFilters([]);
            setStatusFilters([]);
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
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as TicketSort)}
              ariaLabel="Urutkan tiket"
              searchable={false}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-600"
              options={(Object.entries(TICKET_SORTS) as [TicketSort, string][]).map(([k, lbl]) => ({
                value: k,
                label: `Urut: ${lbl}`,
              }))}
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
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Prioritas</span>
              <SearchableMultiSelect
                ariaLabel="Prioritas"
                searchable={false}
                values={prioFilters}
                onChange={(vals) => setPrioFilters(vals as TicketPriority[])}
                placeholder="Semua prioritas"
                selectedLabel={(n) => `${n} prioritas`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={(["p1", "p2", "p3"] as TicketPriority[]).map((p) => ({
                  value: p,
                  label: TICKET_PRIORITIES[p].label,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Level eskalasi</span>
              <SearchableMultiSelect
                ariaLabel="Level eskalasi"
                searchable={false}
                values={levelFilters}
                onChange={(vals) => setLevelFilters(vals as TicketLevel[])}
                placeholder="Semua level"
                selectedLabel={(n) => `${n} level`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={(["l1", "l2", "l3"] as TicketLevel[]).map((lvl) => ({
                  value: lvl,
                  label: TICKET_LEVELS[lvl].label,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Status tiket</span>
              <SearchableMultiSelect
                ariaLabel="Status tiket"
                searchable={false}
                values={statusFilters}
                onChange={(vals) => setStatusFilters(vals as TicketStatus[])}
                disabled={tab === "closed"}
                placeholder="Semua status"
                selectedLabel={(n) => `${n} status`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
                options={(Object.keys(TICKET_STATUSES) as TicketStatus[])
                  .filter((st) => tab === "all" || st !== "closed")
                  .map((st) => ({
                    value: st,
                    label: TICKET_STATUSES[st].label,
                  }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>PIC penanganan</span>
              <SearchableMultiSelect
                ariaLabel="PIC penanganan"
                values={picIds}
                onChange={setPicIds}
                placeholder="Semua PIC"
                selectedLabel={(n) => `${n} PIC`}
                searchPlaceholder="Cari PIC…"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={[
                  { value: "__none__", label: "Belum ada PIC" },
                  ...pics.map(([id, name]) => ({ value: id, label: name })),
                ]}
              />
            </div>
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
