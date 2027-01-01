"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatNumber } from "@/lib/format";
import { ASSET_STATUS_LABEL, ASSET_STATUS_STYLE, LEAD_STAGES, STAGE_LABEL, STAGE_STYLE, type LeadStage } from "@/lib/sales";
import { SHIPMENT_STAGE_LABEL, SHIPMENT_STAGE_STYLE } from "@/lib/shipments";
import { STAGE_LABEL as PROJECT_STAGE_LABEL, STAGE_STYLE as PROJECT_STAGE_STYLE, TYPE_LABEL } from "@/lib/aquaculture";
import {
  CUSTOMER_SORTS,
  CUSTOMER_TABS,
  filterCustomerRows,
  isDeal,
  matchesCustomerTab,
  sortCustomers,
  type CustomerFilter,
  type CustomerRow,
  type CustomerSort,
  type CustomerTab,
} from "@/lib/customer-board";

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;

type ViewMode = "table" | "cards";
const VIEW_KEY = "crustea_customer_view";
const PAGE = 60;
const ALL_LEAD_STAGES: LeadStage[] = [...LEAD_STAGES, "lost"];
const ACTIVITY = {
  "": "Semua waktu aktivitas",
  "30": "Aktif 30 hari terakhir",
  "90": "Aktif 3 bulan terakhir",
  "365": "Aktif 1 tahun terakhir",
  lama: "Tidak aktif > 1 tahun",
} as const;

const selectClass =
  "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const chipClass = (on: boolean) =>
  `rounded-full border px-2.5 py-1 font-semibold ${
    on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
  }`;

export type CustomerBoardInitial = {
  tab: string;
  q: string;
  sales: string;
  leadStage: string;
  activity: string;
  duplicateOnly: boolean;
  sort: string;
};

const daysAgo = (date: string, today: string) =>
  Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000));

function agoLabel(date: string, today: string) {
  const d = daysAgo(date, today);
  if (d === 0) return "hari ini";
  if (d < 31) return `${d} hari lalu`;
  if (d < 365) return `${Math.floor(d / 30)} bulan lalu`;
  return `${Math.floor(d / 365)} tahun lalu`;
}

// Hitungan riwayat ringkas: hanya riwayat aktif yang ditonjolkan; lead gagal ditandai halus di belakang.
function HistoryChips({ c }: { c: CustomerRow }) {
  const parts = [
    [c.activeLeads.length, "lead"],
    [c.projects.length, "proyek"],
    [c.shipments.length, "kiriman"],
    [c.assets.length, "aset"],
  ] as const;
  if (c.total === 0) return <span className="text-xs italic text-slate-400">Belum dipakai</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {parts
        .filter(([n]) => n > 0)
        .map(([n, label]) => (
          <span key={label} className="whitespace-nowrap rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
            <span className="font-bold tabular-nums">{formatNumber(n)}</span> {label}
          </span>
        ))}
      {c.lostCount > 0 && (
        <span
          title="Lead gagal / dibatalkan — tidak dihitung ke nilai pembelian maupun prospek"
          className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-400"
        >
          {formatNumber(c.lostCount)} gagal
        </span>
      )}
    </div>
  );
}

// Ringkasan pembelian sah & prospek aktif (lead gagal tidak pernah dicampur ke nominal maupun badge utama).
function SalesCell({ c }: { c: CustomerRow }) {
  if (c.leads.length === 0) return <span className="text-xs text-slate-400">Tidak ada lead</span>;
  if (c.dealCount === 0 && c.openCount === 0) {
    return (
      <div className="flex flex-col gap-1 text-xs">
        <span className="w-fit whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
          Tidak jadi closing
        </span>
        <span className="text-[11px] text-slate-400">{formatNumber(c.lostCount)} lead gagal · tidak dihitung</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 text-xs md:text-sm">
      {c.dealCount > 0 && (
        <div className="flex flex-col gap-0.5">
          <p className="font-bold tabular-nums text-brand-800">
            {c.dealValue > 0 ? rp(c.dealValue) : "Nilai belum diisi"}{" "}
            <span className="text-xs font-medium text-slate-500">· {formatNumber(c.dealCount)} closing</span>
          </p>
          {c.latestDeal && (
            <div className="flex flex-wrap items-center gap-1">
              <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${STAGE_STYLE[c.latestDeal.stage]}`}>
                {STAGE_LABEL[c.latestDeal.stage]}
              </span>
              {c.dealCount > 1 && <span className="text-[11px] text-slate-500">closing terbaru</span>}
            </div>
          )}
        </div>
      )}
      {c.openCount > 0 && (
        <div className="flex flex-col gap-0.5">
          <p className="font-semibold tabular-nums text-amber-800">
            {c.openValue > 0 ? `Prospek ${rp(c.openValue)}` : "Prospek berjalan"}
            {c.openCount > 1 && <span className="text-xs font-normal text-slate-500"> · {formatNumber(c.openCount)} lead</span>}
          </p>
          {c.latestOpen && (
            <div className="flex flex-wrap items-center gap-1">
              <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${STAGE_STYLE[c.latestOpen.stage]}`}>
                {STAGE_LABEL[c.latestOpen.stage]}
              </span>
              <span className="text-[11px] text-slate-500">prospek terbaru</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function InfoItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="font-semibold text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-slate-900">{children}</dd>
    </div>
  );
}

function HistoryBlock({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3">
      <p className="mb-1 text-xs font-bold text-slate-700 md:text-sm">
        {title} <span className="font-normal text-slate-500">({formatNumber(count)})</span>
      </p>
      <ul className="flex flex-col divide-y divide-slate-100">{children}</ul>
    </div>
  );
}

function HistoryItem({
  href,
  title,
  sub,
  badge,
  badgeClass,
  right,
  muted,
  strikeRight,
}: {
  href: string;
  title: string;
  sub?: string;
  badge: string;
  badgeClass: string;
  right?: string;
  muted?: boolean;
  strikeRight?: boolean;
}) {
  return (
    <li className={muted ? "opacity-75" : undefined}>
      <Link href={href} className="flex items-start justify-between gap-2 py-1.5 text-xs hover:bg-slate-50 md:text-sm">
        <span className="min-w-0">
          <span className={`block truncate font-medium ${muted ? "text-slate-600" : "text-slate-900"}`}>{title}</span>
          {sub && <span className="block truncate text-[11px] text-slate-500 md:text-xs">{sub}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}>{badge}</span>
          {right && (
            <span
              className={`text-[11px] font-semibold tabular-nums ${strikeRight ? "text-slate-400 line-through" : "text-slate-700"}`}
            >
              {right}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

// Isi rincian saat baris dibuka: kontak, lokasi, nama lain, lalu seluruh riwayat dalam satu layar.
function ExpandedCustomer({ c, manage, today, onCollapse }: { c: CustomerRow; manage: boolean; today: string; onCollapse: () => void }) {
  return (
    <div className="anim-page-in flex items-stretch gap-2.5 text-xs md:text-sm" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={onCollapse}
        title="Tutup rincian"
        aria-label={`Tutup rincian ${c.name}`}
        className="group flex w-6 shrink-0 flex-col items-center pt-0.5 focus:outline-none"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300 bg-white text-xs font-bold leading-none text-slate-600 group-hover:border-brand-600 group-hover:bg-brand-50 group-hover:text-brand-800">
          −
        </span>
        <span className="mt-1 w-0.5 flex-1 rounded-full bg-slate-200 group-hover:bg-brand-600" />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-xs sm:grid-cols-4 md:text-sm">
            <InfoItem label="Kontak (dari lead)">{c.contacts.join(" · ") || "-"}</InfoItem>
            <InfoItem label="Lokasi">{c.locations.join(" · ") || "-"}</InfoItem>
            <InfoItem label="PIC sales">{c.salesNames.join(", ") || "-"}</InfoItem>
            <InfoItem label="Aktivitas terakhir">
              {formatDate(c.lastActivity)} <span className="text-slate-500">({agoLabel(c.lastActivity, today)})</span>
            </InfoItem>
            <InfoItem label="Total pembelian">{c.dealCount ? `${rp(c.dealValue)} · ${formatNumber(c.dealCount)} closing` : "-"}</InfoItem>
            <InfoItem label="Prospek berjalan">{c.openCount ? `${rp(c.openValue)} · ${formatNumber(c.openCount)} lead` : "-"}</InfoItem>
            <InfoItem label="Tercatat sejak">{formatDate(c.created_at.slice(0, 10))}</InfoItem>
            {c.aliases.length > 0 && <InfoItem label="Juga ditulis sebagai">{c.aliases.join(" · ")}</InfoItem>}
          </dl>
          {c.note && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 md:text-sm">{c.note}</p>}
        </div>

        {c.total === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-3 text-center text-slate-500">
            Belum ada lead, proyek, kiriman, atau aset untuk pelanggan ini.
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {c.leads.length > 0 && (
              <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-xs font-bold text-slate-700 md:text-sm">
                  Lead penjualan{" "}
                  <span className="font-normal text-slate-500">
                    ({formatNumber(c.activeLeads.length)} aktif
                    {c.lostCount > 0 ? ` · ${formatNumber(c.lostCount)} gagal` : ""})
                  </span>
                </p>
                {c.activeLeads.length > 0 && (
                  <ul className="flex flex-col divide-y divide-slate-100">
                    {c.activeLeads.map((l) => (
                      <HistoryItem
                        key={l.id}
                        href={`/penjualan/${l.id}`}
                        title={`${l.number ?? "Lead"} · ${formatDate(l.lead_date)}`}
                        sub={[l.sales_name, l.location].filter(Boolean).join(" · ") || undefined}
                        badge={STAGE_LABEL[l.stage] ?? l.stage}
                        badgeClass={STAGE_STYLE[l.stage] ?? "bg-slate-100 text-slate-700"}
                        right={l.value ? `${rp(l.value)}${isDeal(l) ? "" : " (prospek)"}` : undefined}
                      />
                    ))}
                  </ul>
                )}
                {c.lostLeads.length > 0 && (
                  <details
                    open={c.activeLeads.length === 0}
                    className={c.activeLeads.length > 0 ? "border-t border-slate-100 pt-2" : undefined}
                  >
                    <summary className="cursor-pointer select-none text-xs font-medium text-slate-500 hover:text-slate-700">
                      Riwayat gagal / dibatalkan ({formatNumber(c.lostLeads.length)}) — tidak dihitung ke total
                    </summary>
                    <ul className="mt-1.5 flex flex-col divide-y divide-slate-100">
                      {c.lostLeads.map((l) => (
                        <HistoryItem
                          key={l.id}
                          href={`/penjualan/${l.id}`}
                          title={`${l.number ?? "Lead"} · ${formatDate(l.lead_date)}`}
                          sub={
                            [l.lost_reason && `Alasan: ${l.lost_reason}`, l.sales_name, l.location].filter(Boolean).join(" · ") ||
                            undefined
                          }
                          badge={STAGE_LABEL[l.stage] ?? l.stage}
                          badgeClass="bg-slate-100 text-slate-500"
                          right={l.value ? rp(l.value) : undefined}
                          muted
                          strikeRight
                        />
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
            <HistoryBlock title="Proyek" count={c.projects.length}>
              {c.projects.map((p) => (
                <HistoryItem
                  key={p.id}
                  href={`/projects/${p.id}`}
                  title={`${p.number ?? ""} ${p.name}`.trim()}
                  sub={TYPE_LABEL[p.type] ?? p.type}
                  badge={PROJECT_STAGE_LABEL[p.stage] ?? p.stage}
                  badgeClass={PROJECT_STAGE_STYLE[p.stage] ?? "bg-slate-100 text-slate-700"}
                />
              ))}
            </HistoryBlock>
            <HistoryBlock title="Pengiriman" count={c.shipments.length}>
              {c.shipments.map((s) => (
                <HistoryItem
                  key={s.id}
                  href={`/pengiriman/${s.id}`}
                  title={`${s.number ?? "Kiriman"} · ${s.purpose}`}
                  sub={[s.receiver_location, s.ship_date && formatDate(s.ship_date)].filter(Boolean).join(" · ") || undefined}
                  badge={SHIPMENT_STAGE_LABEL[s.stage] ?? s.stage}
                  badgeClass={SHIPMENT_STAGE_STYLE[s.stage] ?? "bg-slate-100 text-slate-700"}
                />
              ))}
            </HistoryBlock>
            <HistoryBlock title="Aset di pelanggan" count={c.assets.length}>
              {c.assets.map((a) => (
                <HistoryItem
                  key={a.id}
                  href={`/aset/${a.id}`}
                  title={`${a.code ?? ""} ${a.name}`.trim()}
                  sub={a.location ?? undefined}
                  badge={ASSET_STATUS_LABEL[a.status] ?? a.status}
                  badgeClass={ASSET_STATUS_STYLE[a.status] ?? "bg-slate-100 text-slate-700"}
                />
              ))}
            </HistoryBlock>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Link
            href={`/pelanggan/${c.id}`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-800 md:text-sm"
          >
            {manage ? "Kelola: ganti nama, catatan & gabungkan" : "Buka halaman pelanggan"}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CustomerBoard({
  rows,
  manage,
  today,
  initial,
}: {
  rows: CustomerRow[];
  manage: boolean;
  today: string;
  initial: CustomerBoardInitial;
}) {
  const [tab, setTab] = useState<CustomerTab>(
    CUSTOMER_TABS.some((t) => t.key === initial.tab) ? (initial.tab as CustomerTab) : "semua",
  );
  const [q, setQ] = useState(initial.q);
  const [sales, setSales] = useState<string[]>(() => (initial.sales ? initial.sales.split(",").filter(Boolean) : []));
  const [leadStages, setLeadStages] = useState<string[]>(() =>
    initial.leadStage
      ? initial.leadStage.split(",").filter((s) => ALL_LEAD_STAGES.includes(s as LeadStage))
      : [],
  );
  const [activity, setActivity] = useState<CustomerFilter["activity"]>(
    initial.activity in ACTIVITY ? (initial.activity as CustomerFilter["activity"]) : "",
  );
  const [duplicateOnly, setDuplicateOnly] = useState(manage && initial.duplicateOnly);
  const [sort, setSort] = useState<CustomerSort>(initial.sort in CUSTOMER_SORTS ? (initial.sort as CustomerSort) : "aktif");
  const [view, setView] = useState<ViewMode>("table");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === "table" || saved === "cards") setView(saved);
      else if (window.innerWidth < 768) setView("cards");
    } catch {
      // Abaikan.
    }
  }, []);

  // Simpan pilihan di alamat halaman supaya tetap sama saat kembali dari halaman lain.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const set = (k: string, v: string | null) => (v ? p.set(k, v) : p.delete(k));
    set("tab", tab === "semua" ? null : tab);
    set("q", q.trim() || null);
    set("pic", sales.length > 0 ? sales.join(",") : null);
    set("tahap", leadStages.length > 0 ? leadStages.join(",") : null);
    set("aktif", activity || null);
    set("mirip", duplicateOnly ? "1" : null);
    set("urut", sort === "aktif" ? null : sort);
    const qs = p.toString();
    window.history.replaceState(window.history.state, "", qs ? `?${qs}` : window.location.pathname);
  }, [tab, q, sales, leadStages, activity, duplicateOnly, sort]);

  // Kembali ke halaman pertama daftar setiap kali pilihan berubah.
  useEffect(() => setLimit(PAGE), [tab, q, sales, leadStages, activity, duplicateOnly, sort]);

  const chooseView = (next: ViewMode) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Abaikan.
    }
  };

  const toggleRow = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const people = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of rows) for (const l of c.leads) if (l.sales_id) m.set(l.sales_id, l.sales_name ?? "-");
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
  }, [rows]);
  const stageChoices = useMemo(() => ALL_LEAD_STAGES.filter((s) => rows.some((c) => c.leads.some((l) => l.stage === s))), [rows]);
  const dupCount = useMemo(() => rows.filter((c) => c.duplicate).length, [rows]);

  // Filter bersama (sebelum tab) untuk angka pada kartu tab.
  const base = useMemo(
    () => filterCustomerRows(rows, { q, sales, leadStage: leadStages, activity, duplicateOnly }, today),
    [rows, q, sales, leadStages, activity, duplicateOnly, today],
  );

  const tabStats = useMemo(() => {
    const out = {} as Record<CustomerTab, { count: number; sub: string }>;
    for (const t of CUSTOMER_TABS) {
      const inTab = base.filter((c) => matchesCustomerTab(c, t.key));
      const sum = (f: (c: CustomerRow) => number) => inTab.reduce((s, c) => s + f(c), 0);
      const sub =
        t.key === "semua" || t.key === "beli"
          ? `${rp(sum((c) => c.dealValue))} terjual`
          : t.key === "prospek"
            ? `${rp(sum((c) => c.openValue))} prospek`
            : t.key === "proyek"
              ? `${formatNumber(sum((c) => c.projects.length))} proyek`
              : t.key === "kiriman"
                ? `${formatNumber(sum((c) => c.shipments.length))} kiriman · ${formatNumber(sum((c) => c.assets.length))} aset`
                : (() => {
                    const lostOnly = inTab.filter((c) => c.lostCount > 0).length;
                    const emptyOnly = inTab.length - lostOnly;
                    return [lostOnly && `${formatNumber(lostOnly)} gagal`, emptyOnly && `${formatNumber(emptyOnly)} kosong`]
                      .filter(Boolean)
                      .join(" · ") || "tanpa riwayat aktif";
                  })();
      out[t.key] = { count: inTab.length, sub };
    }
    return out;
  }, [base]);

  const list = useMemo(() => sortCustomers(base.filter((c) => matchesCustomerTab(c, tab)), sort), [base, tab, sort]);
  const shown = list.slice(0, limit);
  const totals = useMemo(
    () => ({
      deal: list.reduce((s, c) => s + c.dealValue, 0),
      open: list.reduce((s, c) => s + c.openValue, 0),
    }),
    [list],
  );
  const filtered = Boolean(q.trim() || sales.length > 0 || leadStages.length > 0 || activity || duplicateOnly);
  const allOpen = shown.length > 0 && shown.every((c) => expanded.has(c.id));
  const currentTab = CUSTOMER_TABS.find((t) => t.key === tab)!;

  const resetFilters = () => {
    setQ("");
    setSales([]);
    setLeadStages([]);
    setActivity("");
    setDuplicateOnly(false);
  };

  const nameLine = (c: CustomerRow) => (
    <span className="min-w-0">
      <span className="text-sm font-bold text-slate-900 md:text-[15px]">{c.name}</span>
      {c.duplicate && (
        <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-amber-800" title="Nama sama bila tanda baca dibuang">
          mirip
        </span>
      )}
    </span>
  );
  const subLine = (c: CustomerRow) => {
    const bits = [c.locations[0], c.contacts[0]].filter(Boolean);
    return bits.length || c.note ? (
      <p className="mt-0.5 truncate text-xs text-slate-500 md:text-[13px]">
        {bits.join(" · ")}
        {c.note && (bits.length ? ` · ${c.note}` : c.note)}
      </p>
    ) : null;
  };
  const plusBox = (open: boolean, size = "h-5 w-5") => (
    <span
      className={`mt-0.5 inline-flex ${size} shrink-0 items-center justify-center rounded border text-xs font-bold leading-none ${
        open ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-300 bg-slate-50 text-slate-500"
      }`}
      aria-hidden
    >
      {open ? "−" : "+"}
    </span>
  );

  return (
    <section className="flex flex-col gap-3.5">
      {/* Kartu kelompok pelanggan (pola sama dengan Pipeline Penjualan) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" role="tablist" aria-label="Kelompok pelanggan">
        {CUSTOMER_TABS.map((t) => {
          const active = tab === t.key;
          const st = tabStats[t.key];
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              title={t.hint}
              onClick={() => setTab(t.key)}
              className={`card-hover flex flex-col items-start rounded-2xl border p-3 text-left transition-all ${
                active ? "border-brand-700 bg-brand-50/80 ring-2 ring-brand-600/25" : "border-slate-200 bg-white hover:border-brand-500/60"
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className={`text-xs font-bold md:text-sm ${active ? "text-slate-900" : "text-slate-700"}`}>{t.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${active ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700"}`}
                >
                  {formatNumber(st.count)}
                </span>
              </div>
              <span className="mt-1.5 text-[11px] font-semibold tabular-nums text-slate-700 md:text-xs">{st.sub}</span>
              {t.key === "beli" && (
                <span className="mt-0.5 text-[10px] font-normal text-slate-500">
                  Termasuk Closing (SO) &amp; Lunas
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bilah filter & urutan */}
      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama, kontak, lokasi, no. lead, proyek, kiriman..."
            aria-label="Cari pelanggan"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 lg:col-span-2"
          />
          <SearchableMultiSelect
            values={sales}
            onChange={setSales}
            placeholder="Semua PIC sales"
            selectedLabel={(n) => `${n} PIC sales`}
            ariaLabel="Filter PIC sales"
            searchPlaceholder="Cari PIC sales…"
            className={selectClass}
            options={people.map(([id, name]) => ({ value: id, label: name }))}
          />
          <SearchableMultiSelect
            values={leadStages}
            onChange={setLeadStages}
            placeholder="Semua tahap lead"
            selectedLabel={(n) => `${n} tahap lead`}
            ariaLabel="Filter tahap lead"
            searchPlaceholder="Cari tahap lead…"
            className={selectClass}
            options={stageChoices.map((s) => ({ value: s, label: `Punya lead: ${STAGE_LABEL[s]}` }))}
          />
          <SearchableSelect
            value={activity}
            onChange={(v) => setActivity(v as CustomerFilter["activity"])}
            searchable={false}
            ariaLabel="Filter aktivitas terakhir"
            className={selectClass}
            options={(Object.keys(ACTIVITY) as (keyof typeof ACTIVITY)[]).map((k) => ({
              value: k,
              label: ACTIVITY[k],
            }))}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {manage && dupCount > 0 && (
              <button type="button" onClick={() => setDuplicateOnly((v) => !v)} className={chipClass(duplicateOnly)} title="Nama sama bila tanda baca dibuang: kandidat digabung">
                {duplicateOnly ? "✓ " : ""}Nama mirip ({formatNumber(dupCount)})
              </button>
            )}
            {filtered && (
              <button type="button" onClick={resetFilters} className="ml-1 font-semibold text-brand-700 hover:underline">
                Reset filter
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as CustomerSort)}
              searchable={false}
              ariaLabel="Urutkan daftar"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              options={(Object.keys(CUSTOMER_SORTS) as CustomerSort[]).map((s) => ({
                value: s,
                label: `Urut: ${CUSTOMER_SORTS[s]}`,
              }))}
            />

            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
              {(["table", "cards"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => chooseView(v)}
                  aria-pressed={view === v}
                  className={`rounded-md px-2.5 py-1 font-semibold ${view === v ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"}`}
                >
                  {v === "table" ? "Tabel" : "Kartu"}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={shown.length === 0}
              onClick={() => setExpanded(allOpen ? new Set() : new Set(shown.map((c) => c.id)))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {allOpen ? "Tutup semua rincian" : "Buka semua rincian"}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 md:text-sm">
        <p>
          <span className="font-semibold text-slate-900">{formatNumber(list.length)} pelanggan</span>
          {list.length !== rows.length && ` dari ${formatNumber(rows.length)}`}
          {totals.deal > 0 && (
            <>
              {" · terjual "}
              <span className="font-bold tabular-nums text-brand-800">{rp(totals.deal)}</span>
            </>
          )}
          {totals.open > 0 && (
            <>
              {" · prospek "}
              <span className="font-bold tabular-nums text-amber-800">{rp(totals.open)}</span>
            </>
          )}
        </p>
        <p className="text-slate-500">Klik baris untuk kontak, lokasi &amp; seluruh riwayat.</p>
      </div>

      {list.length === 0 ? (
        <div key={`${tab}-empty`} className="anim-fade-in rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          {filtered ? `Tidak ada pelanggan yang cocok dengan filter di tab ${currentTab.label}.` : `Tidak ada pelanggan di tab ${currentTab.label}.`}
        </div>
      ) : view === "cards" ? (
        <ul key={`${tab}-cards`} className="anim-page-in grid grid-cols-1 gap-3 lg:grid-cols-2">
          {shown.map((c) => {
            const open = expanded.has(c.id);
            return (
              <li
                key={c.id}
                className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition-colors ${
                  open ? "border-brand-600 lg:col-span-2" : "card-hover border-slate-200 hover:border-slate-300"
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={open}
                  onClick={() => toggleRow(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleRow(c.id);
                    }
                  }}
                  className="flex flex-1 cursor-pointer flex-col gap-2.5 p-4 text-left"
                >
                  <div className="flex items-start gap-2">
                    {plusBox(open, "h-4 w-4")}
                    <div className="min-w-0 flex-1">
                      {nameLine(c)}
                      {subLine(c)}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 pl-6">
                    <HistoryChips c={c} />
                    {c.leads.length > 0 && <SalesCell c={c} />}
                  </div>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                    <span className="text-slate-500">
                      Aktivitas: {formatDate(c.lastActivity)} · {agoLabel(c.lastActivity, today)}
                    </span>
                    <Link
                      href={`/pelanggan/${c.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-slate-500 hover:text-brand-800 hover:underline"
                    >
                      {manage ? "Kelola →" : "Halaman →"}
                    </Link>
                  </div>
                </div>
                {open && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-4">
                    <ExpandedCustomer c={c} manage={manage} today={today} onCollapse={() => toggleRow(c.id)} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div key={`${tab}-table`} className="anim-page-in overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 md:text-sm">
                <th className="px-3.5 py-3 font-semibold">Pelanggan</th>
                <th className="px-3.5 py-3 font-semibold">Riwayat</th>
                <th className="px-3.5 py-3 font-semibold">Pembelian &amp; prospek</th>
                <th className="whitespace-nowrap px-3.5 py-3 font-semibold">Aktivitas terakhir</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((c) => {
                const open = expanded.has(c.id);
                return (
                  <Fragment key={c.id}>
                    <tr
                      onClick={() => toggleRow(c.id)}
                      className={`cursor-pointer align-top transition-colors hover:bg-brand-50/40 ${open ? "bg-brand-50/40" : ""}`}
                    >
                      <td className="max-w-[360px] px-3.5 py-3.5">
                        <div className="flex items-start gap-2">
                          {plusBox(open)}
                          <div className="min-w-0">
                            {nameLine(c)}
                            {subLine(c)}
                          </div>
                        </div>
                      </td>
                      <td className="max-w-[220px] px-3.5 py-3.5">
                        <HistoryChips c={c} />
                      </td>
                      <td className="min-w-[200px] px-3.5 py-3.5">
                        <SalesCell c={c} />
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3.5 text-xs md:text-sm">
                        <p className="text-slate-900">{formatDate(c.lastActivity)}</p>
                        <p className={`text-xs ${daysAgo(c.lastActivity, today) > 365 ? "font-semibold text-amber-800" : "text-slate-500"}`}>
                          {agoLabel(c.lastActivity, today)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <Link href={`/pelanggan/${c.id}`} className="text-xs font-medium text-slate-500 hover:text-brand-800 hover:underline md:text-[13px]">
                          {manage ? "Kelola →" : "Halaman →"}
                        </Link>
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={5} className="px-3.5 py-3.5">
                          <ExpandedCustomer c={c} manage={manage} today={today} onCollapse={() => toggleRow(c.id)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td colSpan={2} className="px-3.5 py-3 text-xs uppercase tracking-wide text-slate-600 md:text-sm">
                  Total ({formatNumber(list.length)} pelanggan)
                </td>
                <td colSpan={3} className="px-3.5 py-3 text-xs md:text-sm">
                  <span className="mr-3 font-bold tabular-nums text-brand-800">Terjual {rp(totals.deal)}</span>
                  {totals.open > 0 && <span className="font-semibold tabular-nums text-amber-800">Prospek {rp(totals.open)}</span>}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {list.length > shown.length && (
        <button
          type="button"
          onClick={() => setLimit((n) => n + PAGE)}
          className="self-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-800"
        >
          Tampilkan {formatNumber(Math.min(PAGE, list.length - shown.length))} lagi ({formatNumber(list.length - shown.length)} tersisa)
        </button>
      )}
    </section>
  );
}
