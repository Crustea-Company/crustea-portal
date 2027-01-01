"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import Highlight from "@/components/Highlight";
import PicGroupCard from "@/components/PicGroupCard";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatNumber } from "@/lib/format";
import { groupItemsByPic } from "@/lib/group-by-pic";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  CONDITION_LABEL,
  SHIPMENT_SORTS,
  SHIPMENT_STAGE_LABEL,
  SHIPMENT_STAGE_STYLE,
  SHIPMENT_TABS,
  inShipmentTab,
  itemsLabel,
  needsNota,
  paidByText,
  sortShipments,
  type Shipment,
  type ShipmentSort,
  type ShipmentTab,
} from "@/lib/shipments";
import BulkShipmentSheet from "./BulkShipmentSheet";

const rp = (n: number) => `Rp${formatNumber(n)}`;
const COLS =
  "sm:grid-cols-[56px_minmax(0,1.4fr)_minmax(0,1.1fr)_100px_152px_16px]";

const showLeadSuffix = (s: Shipment) =>
  Boolean(s.lead?.number && !s.purpose.toLowerCase().includes(s.lead.number.toLowerCase()));

const stageBadgeLabel = (s: Shipment) =>
  needsNota(s) ? "Diterima (Nota belum lengkap)" : SHIPMENT_STAGE_LABEL[s.stage];

const TAB_KEYS = Object.keys(SHIPMENT_TABS) as ShipmentTab[];

// Daftar pengiriman dengan filter, pencarian, dan urutan instan di sisi klien (tanpa reload halaman).
export default function ShipmentList({
  shipments,
  initialTab,
  initialQ,
  initialSort,
  year,
  yearCost,
  receivedThisMonth,
  canManage,
  exportedBy,
  today,
}: {
  shipments: Shipment[];
  initialTab: ShipmentTab;
  initialQ: string;
  initialSort: ShipmentSort;
  year: string;
  yearCost: number;
  receivedThisMonth: number;
  canManage: boolean;
  exportedBy: string;
  today: string;
}) {
  const [tab, setTab] = useState<ShipmentTab>(initialTab);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<ShipmentSort>(initialSort);
  const [viewMode, setViewMode] = useState<"list" | "pic">("list");
  const [open, setOpen] = useState<string | null>(null);

  const syncUrl = useCallback((nextTab: ShipmentTab, nextQ: string, nextSort: ShipmentSort) => {
    const url = new URL(window.location.href);
    if (nextTab === "open") url.searchParams.delete("tab");
    else url.searchParams.set("tab", nextTab);
    if (nextQ.trim()) url.searchParams.set("q", nextQ.trim());
    else url.searchParams.delete("q");
    if (nextSort === "terbaru") url.searchParams.delete("urut");
    else url.searchParams.set("urut", nextSort);
    window.history.replaceState(null, "", url);
  }, []);

  function changeTab(next: ShipmentTab) {
    setTab(next);
    syncUrl(next, q, sort);
  }

  function toggleStatTab(target: ShipmentTab) {
    const next: ShipmentTab = tab === target ? "all" : target;
    changeTab(next);
  }

  function changeQuery(next: string) {
    setQ(next);
    syncUrl(tab, next, sort);
  }

  function changeSort(next: ShipmentSort) {
    setSort(next);
    syncUrl(tab, q, next);
  }

  function resetFilters() {
    setTab("all");
    setQ("");
    setSort("terbaru");
    syncUrl("all", "", "terbaru");
  }

  const tabCounts = useMemo(() => {
    const map = {} as Record<ShipmentTab, number>;
    for (const t of TAB_KEYS) {
      map[t] = shipments.filter((s) => inShipmentTab(t, s)).length;
    }
    return map;
  }, [shipments]);

  const terms = useMemo(() => searchTerms(q), [q]);

  const rows = useMemo(() => {
    const filtered = shipments
      .filter((s) => inShipmentTab(tab, s))
      .filter(
        (s) =>
          !terms.length ||
          terms.every((t) =>
            normalizeText(
              [
                s.number,
                s.purpose,
                itemsLabel(s.items),
                s.sender_name,
                s.sender_location,
                s.receiver_name,
                s.receiver_location,
                s.courier,
                s.tracking_no,
                s.lead?.number,
                s.requester?.full_name,
              ]
                .filter(Boolean)
                .join(" "),
            ).includes(t),
          ),
      );
    return sortShipments(filtered, sort);
  }, [shipments, tab, terms, sort]);

  const groupedByPic = useMemo(
    () =>
      viewMode === "pic"
        ? groupItemsByPic(rows, {
            getPic: (s) => ({
              key: s.requester?.full_name ?? null,
              name: s.requester?.full_name ?? null,
            }),
            unassignedLabel: "Belum ada PIC",
          })
        : [],
    [viewMode, rows],
  );

  const hasActiveFilter = tab !== "all" || q.trim().length > 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Kartu ringkasan interaktif */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatButton
          label="Menunggu ongkir / booking"
          value={formatNumber(tabCounts.requested)}
          warn={tabCounts.requested > 0}
          active={tab === "requested"}
          onClick={() => toggleStatTab("requested")}
        />
        <StatButton
          label="Dalam perjalanan"
          value={formatNumber(tabCounts.in_transit)}
          active={tab === "in_transit"}
          onClick={() => toggleStatTab("in_transit")}
        />
        <StatButton
          label="Nota belum lengkap"
          value={formatNumber(tabCounts.nota)}
          warn={tabCounts.nota > 0}
          active={tab === "nota"}
          onClick={() => toggleStatTab("nota")}
        />
        <div className="h-full rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <p className="text-xs text-slate-500">Ongkir {year}</p>
          <p className="text-lg font-bold tabular-nums text-slate-900">{rp(yearCost)}</p>
          <p className="text-xs text-slate-500">{formatNumber(receivedThisMonth)} diterima bulan ini</p>
        </div>
      </div>

      {/* Tab tahap pengiriman (instan) */}
      <nav
        className="flex flex-wrap gap-1.5 text-xs sm:gap-2 sm:text-sm"
        aria-label="Tahap pengiriman"
      >
        {TAB_KEYS.map((t) => {
          const active = tab === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => changeTab(t)}
              aria-pressed={active}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium transition-colors ${
                active
                  ? "border-brand-700 bg-brand-700 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <span>{SHIPMENT_TABS[t]}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                  active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {formatNumber(tabCounts[t])}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Bilah pencarian instan & kontrol tampilan */}
      <div className="flex flex-col gap-2">
        <div className="relative">
          <input
            type="search"
            value={q}
            onChange={(e) => changeQuery(e.target.value)}
            placeholder="Cari nomor, alat, keperluan, pengirim, penerima, resi, PIC…"
            aria-label="Cari pengiriman"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-slate-500">
            <span>
              <strong className="font-semibold tabular-nums text-slate-800">{formatNumber(rows.length)}</strong>{" "}
              pengiriman
              {tab !== "all" ? ` · ${SHIPMENT_TABS[tab]}` : ""}
            </span>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                Tampilkan semua
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                aria-pressed={viewMode === "list"}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  viewMode === "list" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Daftar
              </button>
              <button
                type="button"
                onClick={() => setViewMode("pic")}
                aria-pressed={viewMode === "pic"}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  viewMode === "pic" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Per PIC
              </button>
            </div>
            <div className="flex items-center gap-2 text-slate-600">
              <span className="text-xs sm:text-sm">Urutkan</span>
              <SearchableSelect
                ariaLabel="Urutkan"
                searchable={false}
                value={sort}
                onChange={(v) => changeSort(v as ShipmentSort)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm outline-none focus:border-brand-600"
                options={(Object.keys(SHIPMENT_SORTS) as ShipmentSort[]).map((k) => ({
                  value: k,
                  label: SHIPMENT_SORTS[k],
                }))}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Isi daftar */}
      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          {tab === "open" && !q.trim() && tabCounts.nota > 0 ? (
            <>
              <p className="text-slate-700">
                Tidak ada pengiriman yang sedang berjalan. Ada{" "}
                <strong className="font-semibold text-orange-800">{formatNumber(tabCounts.nota)} pengiriman</strong>{" "}
                yang sudah diterima tetapi nota ongkirnya belum lengkap.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => changeTab("nota")}
                  className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  Buka Nota belum lengkap ({formatNumber(tabCounts.nota)})
                </button>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tampilkan semua pengiriman ({formatNumber(shipments.length)})
                </button>
              </div>
            </>
          ) : (
            <>
              <p>Tidak ada pengiriman di filter ini.</p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tampilkan semua pengiriman ({formatNumber(shipments.length)})
                </button>
              )}
            </>
          )}
        </div>
      ) : viewMode === "pic" ? (
        <div className="anim-page-in flex flex-col gap-3">
          {groupedByPic.map((g) => {
            const totalCost = g.items.reduce((sum, s) => sum + (s.total_cost ?? 0), 0);
            return (
              <PicGroupCard
                key={g.key}
                name={g.name}
                unassigned={g.isUnassigned}
                countLabel={`${formatNumber(g.items.length)} pengiriman`}
                metric={totalCost > 0 ? rp(totalCost) : undefined}
                metricSub={totalCost > 0 ? "total ongkir" : undefined}
              >
                <ul className="divide-y divide-slate-100">
                  {g.items.map((s) => {
                    const isOpen = open === s.id;
                    const date = s.received_on
                      ? formatDate(s.received_on)
                      : s.ship_date
                        ? `kirim ${formatDate(s.ship_date)}`
                        : "";
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => setOpen(isOpen ? null : s.id)}
                          aria-expanded={isOpen}
                          className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-left text-sm hover:bg-slate-50 ${COLS} ${isOpen ? "bg-slate-50" : ""}`}
                        >
                          <span className="hidden font-mono text-xs font-semibold text-slate-500 sm:block">
                            <Highlight text={s.number} terms={terms} />
                          </span>
                          <span className="min-w-0 leading-tight">
                            <span className="block truncate font-medium text-slate-900">
                              <span className="font-mono text-xs text-slate-500 sm:hidden">
                                {s.number} ·{" "}
                              </span>
                              <Highlight text={itemsLabel(s.items) || "-"} terms={terms} />
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              <Highlight text={s.purpose} terms={terms} />
                              {showLeadSuffix(s) ? ` · ${s.lead!.number}` : ""}
                            </span>
                          </span>
                          <span
                            className={`justify-self-end rounded-full px-2 py-0.5 text-center text-[11px] font-semibold leading-tight sm:order-5 sm:justify-self-center ${needsNota(s) ? "bg-orange-100 text-orange-800" : SHIPMENT_STAGE_STYLE[s.stage]}`}
                          >
                            {stageBadgeLabel(s)}
                          </span>
                          <span className="min-w-0 truncate text-xs text-slate-500 sm:order-3">
                            <Highlight
                              text={`${s.sender_location ?? s.sender_name ?? "?"} → ${s.receiver_location ?? s.receiver_name ?? "?"}`}
                              terms={terms}
                            />
                            {date ? ` · ${date}` : ""}
                          </span>
                          <span className="justify-self-end text-xs tabular-nums text-slate-500 sm:order-4 sm:text-sm sm:font-semibold sm:text-slate-900">
                            {s.total_cost ? rp(s.total_cost) : "–"}
                          </span>
                          <span aria-hidden="true" className="hidden text-xs text-slate-400 sm:order-6 sm:block">
                            {isOpen ? "▴" : "▾"}
                          </span>
                        </button>
                        {isOpen && <Detail s={s} />}
                      </li>
                    );
                  })}
                </ul>
              </PicGroupCard>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div
            className={`hidden gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 sm:grid ${COLS}`}
          >
            <span>No</span>
            <span>Alat · keperluan</span>
            <span>Rute</span>
            <span className="text-right">Ongkir</span>
            <span className="text-center">Tahap</span>
            <span />
          </div>
          <ul className="divide-y divide-slate-100">
            {rows.map((s) => {
              const isOpen = open === s.id;
              const date = s.received_on
                ? formatDate(s.received_on)
                : s.ship_date
                  ? `kirim ${formatDate(s.ship_date)}`
                  : "";
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : s.id)}
                    aria-expanded={isOpen}
                    className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2 text-left text-sm hover:bg-slate-50 ${COLS} ${isOpen ? "bg-slate-50" : ""}`}
                  >
                    <span className="hidden font-mono text-xs font-semibold text-slate-500 sm:block">
                      <Highlight text={s.number} terms={terms} />
                    </span>
                    <span className="min-w-0 leading-tight">
                      <span className="block truncate font-medium text-slate-900">
                        <span className="font-mono text-xs text-slate-500 sm:hidden">
                          {s.number} ·{" "}
                        </span>
                        <Highlight
                          text={itemsLabel(s.items) || "-"}
                          terms={terms}
                        />
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        <Highlight text={s.purpose} terms={terms} />
                        {showLeadSuffix(s) ? ` · ${s.lead!.number}` : ""}
                      </span>
                    </span>
                    <span
                      className={`justify-self-end rounded-full px-2 py-0.5 text-center text-[11px] font-semibold leading-tight sm:order-5 sm:justify-self-center ${needsNota(s) ? "bg-orange-100 text-orange-800" : SHIPMENT_STAGE_STYLE[s.stage]}`}
                    >
                      {stageBadgeLabel(s)}
                    </span>
                    <span className="min-w-0 truncate text-xs text-slate-500 sm:order-3">
                      <Highlight
                        text={`${s.sender_location ?? s.sender_name ?? "?"} → ${s.receiver_location ?? s.receiver_name ?? "?"}`}
                        terms={terms}
                      />
                      {date ? ` · ${date}` : ""}
                    </span>
                    <span className="justify-self-end text-xs tabular-nums text-slate-500 sm:order-4 sm:text-sm sm:font-semibold sm:text-slate-900">
                      {s.total_cost ? rp(s.total_cost) : "–"}
                    </span>
                    <span
                      aria-hidden="true"
                      className="hidden text-xs text-slate-400 sm:order-6 sm:block"
                    >
                      {isOpen ? "▴" : "▾"}
                    </span>
                  </button>
                  {isOpen && <Detail s={s} />}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {canManage && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">Catat / ubah banyak pengiriman lewat Excel</summary>
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs text-slate-500">
              Ekspor pengiriman yang sedang tampil (ikut tab dan pencarian), ubah atau tambah baris di Excel, lalu impor kembali.
              Baris baru menjadi permintaan pengiriman (Menunggu ongkir). Tahap tidak bisa diubah lewat file. Ada pratinjau
              dulu; belum ada yang tersimpan sebelum Anda menekan Terapkan.
            </p>
            <BulkShipmentSheet shipments={rows} exportedBy={exportedBy} today={today} />
          </div>
        </details>
      )}
    </div>
  );
}

function StatButton({
  label,
  value,
  warn,
  active,
  onClick,
}: {
  label: string;
  value: string;
  warn?: boolean;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-full w-full rounded-xl border p-3 text-left shadow-sm transition-colors ${
        active
          ? "border-brand-600 bg-brand-50/60 ring-2 ring-brand-600/20"
          : warn
            ? "border-orange-200 bg-orange-50 hover:border-orange-300"
            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
      }`}
    >
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${active ? "text-brand-800" : warn ? "text-orange-800" : "text-slate-900"}`}>
        {value}
      </p>
    </button>
  );
}

function Detail({ s }: { s: Shipment }) {
  return (
    <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Field label="Tanggal kirim">{formatDate(s.ship_date)}</Field>
        <Field label="Tanggal terima">
          {s.received_on
            ? `${formatDate(s.received_on)}${s.received_time ? ` ${s.received_time.slice(0, 5)}` : ""}`
            : "-"}
        </Field>
        <Field label="PIC (diminta oleh)">
          {s.requester?.full_name ?? "-"}
        </Field>
        <Field label="Kondisi">
          {s.condition ? CONDITION_LABEL[s.condition] : "-"}
        </Field>
        <Field label="Ekspedisi">{s.courier ?? "-"}</Field>
        <Field label="No. resi">{s.tracking_no ?? "-"}</Field>
        <Field label="Berat">
          {s.weight ? `${formatNumber(s.weight)} ${s.weight_unit}` : "-"}
        </Field>
        <Field label="Dibayar">
          {paidByText(s.paid_by, s.payer_name)}
        </Field>
      </dl>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Party
          title="Pengirim"
          name={s.sender_name}
          phone={s.sender_phone}
          location={s.sender_location}
          address={s.sender_address}
        />
        <Party
          title="Penerima"
          name={s.receiver_name}
          phone={s.receiver_phone}
          location={s.receiver_location}
          address={s.receiver_address}
        />
      </div>
      {s.notes && (
        <p className="whitespace-pre-line text-xs text-slate-600">{s.notes}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {s.nota_url && <ExtLink href={s.nota_url}>Nota</ExtLink>}
        {s.handover_url && (
          <ExtLink href={s.handover_url}>Bukti serah terima</ExtLink>
        )}
        <Link
          href={`/pengiriman/${s.id}`}
          className="font-medium text-brand-700 hover:underline sm:ml-auto"
        >
          Buka detail & riwayat →
        </Link>
      </div>
    </div>
  );
}

function Party(p: {
  title: string;
  name: string | null;
  phone: string | null;
  location: string | null;
  address: string | null;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-2.5">
      <p className="text-xs font-medium text-slate-500">{p.title}</p>
      <p className="font-medium text-slate-900">
        {p.name ?? "-"}
        {p.phone ? (
          <span className="font-normal text-slate-600"> · {p.phone}</span>
        ) : null}
      </p>
      {p.location && <p className="text-slate-700">{p.location}</p>}
      {p.address && p.address !== p.location && (
        <p className="text-xs text-slate-500">{p.address}</p>
      )}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="truncate font-medium text-slate-900">{children}</dd>
    </div>
  );
}

function ExtLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-brand-700 hover:underline"
    >
      {children} ↗
    </a>
  );
}
