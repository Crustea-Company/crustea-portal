"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Highlight from "@/components/Highlight";
import { dataPlanAlertOf } from "@/lib/asset-iot";
import { formatNumber } from "@/lib/format";
import { ASSET_SORTS, sortAssets, type AssetSort } from "@/lib/list-sort";
import {
  ASSET_CATEGORIES,
  ASSET_STATUS_STYLE,
  ASSET_TABS,
  assetRowLabel,
  assetTabOf,
  bookValue,
  type Asset,
  type AssetCategory,
  type AssetTab,
} from "@/lib/sales";
import { normalizeText, searchTerms } from "@/lib/search";
import BulkAssetSheet from "./BulkAssetSheet";

const rp = (n: number) => `Rp${formatNumber(n)}`;

type Props = {
  assets: Asset[];
  today: string;
  canManage: boolean;
  exportedBy: string;
  initialTab: AssetTab;
  initialCategory: AssetCategory | "";
  initialLocation: string;
  initialHolderId: string;
  initialKuotaSoon: boolean;
  initialQ: string;
  initialSort: AssetSort;
};

export default function AssetList({
  assets,
  today,
  canManage,
  exportedBy,
  initialTab,
  initialCategory,
  initialLocation,
  initialHolderId,
  initialKuotaSoon,
  initialQ,
  initialSort,
}: Props) {
  const [tab, setTab] = useState<AssetTab>(initialTab);
  const [category, setCategory] = useState<AssetCategory | "">(initialCategory);
  const [location, setLocation] = useState(initialLocation);
  const [holderId, setHolderId] = useState(initialHolderId);
  const [kuotaSoon, setKuotaSoon] = useState(initialKuotaSoon);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<AssetSort>(initialSort);
  const [filterOpen, setFilterOpen] = useState(false);

  const active = useMemo(() => assets.filter((a) => a.status !== "disposed"), [assets]);

  const locations = useMemo(
    () =>
      [...new Set(active.map((a) => a.location?.trim()).filter((l): l is string => !!l))].sort((x, y) =>
        x.localeCompare(y, "id"),
      ),
    [active],
  );

  const holders = useMemo(
    () =>
      [
        ...new Map(
          active.flatMap((a) => (a.holder_id && a.holder ? [[a.holder_id, a.holder] as const] : [])),
        ).entries(),
      ].sort((x, y) => x[1].localeCompare(y[1], "id")),
    [active],
  );

  const kuotaAlerts = useMemo(
    () => active.filter((a) => dataPlanAlertOf(a.data_plan_expires_on, today).needsAction),
    [active, today],
  );

  const tabCounts = useMemo(() => {
    const counts: Record<AssetTab, number> = {
      all: 0,
      attention: 0,
      placed: 0,
      registered: 0,
      disposed: 0,
    };
    for (const a of assets) {
      for (const t of assetTabOf(a.status)) counts[t] += 1;
    }
    return counts;
  }, [assets]);

  const totalBook = useMemo(
    () => active.reduce((s, a) => s + (bookValue(a, today) ?? a.value ?? 0), 0),
    [active, today],
  );
  const valued = useMemo(() => active.filter((a) => a.value !== null).length, [active]);

  const terms = useMemo(() => searchTerms(q), [q]);

  const list = useMemo(() => {
    const filtered = assets.filter(
      (a) =>
        assetTabOf(a.status).includes(tab) &&
        (!kuotaSoon || (a.status !== "disposed" && dataPlanAlertOf(a.data_plan_expires_on, today).needsAction)) &&
        (!category || a.category === category) &&
        (!location || (a.location ?? "").trim() === location) &&
        (!holderId || a.holder_id === holderId) &&
        (!terms.length ||
          terms.every((t) =>
            normalizeText(
              `${a.code ?? ""} ${a.name} ${a.location ?? ""} ${a.holder ?? ""} ${a.reference ?? ""} ${a.device_uid ?? ""} ${a.sim_number ?? ""}`,
            ).includes(t),
          )),
    );
    return sortAssets(filtered, sort, today);
  }, [assets, tab, kuotaSoon, today, category, location, holderId, terms, sort]);

  const activeFilterCount =
    (category ? 1 : 0) + (location ? 1 : 0) + (holderId ? 1 : 0) + (kuotaSoon ? 1 : 0);

  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "terbaru";

  function resetFilters() {
    setQ("");
    setCategory("");
    setLocation("");
    setHolderId("");
    setKuotaSoon(false);
    setSort("terbaru");
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatButton
          label="Aset aktif"
          value={formatNumber(active.length)}
          active={tab === "all" && !kuotaSoon && sort !== "nilai_desc"}
          onClick={() => {
            setTab("all");
            setKuotaSoon(false);
          }}
        />
        <StatButton
          label="Nilai buku (perkiraan)"
          value={valued ? rp(totalBook) : "–"}
          hint={
            valued < active.length
              ? `${formatNumber(active.length - valued)} aset belum punya nilai`
              : "Klik urut nilai tertinggi"
          }
          active={sort === "nilai_desc"}
          onClick={() => {
            setTab("all");
            setSort("nilai_desc");
          }}
        />
        <StatButton
          label="Perlu tindakan"
          value={formatNumber(tabCounts.attention)}
          warn={tabCounts.attention > 0}
          active={tab === "attention"}
          onClick={() => {
            setTab("attention");
            setKuotaSoon(false);
          }}
        />
        <StatButton
          label="Paket data ≤ 7 hari"
          value={formatNumber(kuotaAlerts.length)}
          warn={kuotaAlerts.length > 0}
          active={kuotaSoon}
          hint={kuotaSoon ? "Filter aktif (klik batal)" : "Pengingat H-7 & H-2"}
          onClick={() => {
            const next = !kuotaSoon;
            setKuotaSoon(next);
            if (next) {
              if (tab === "disposed") setTab("all");
              setSort("kuota_asc");
            }
          }}
        />
      </div>

      <nav className="flex gap-4 overflow-x-auto border-b border-slate-200 text-sm" aria-label="Kelompok aset">
        {(Object.keys(ASSET_TABS) as AssetTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`shrink-0 border-b-2 py-2 font-medium transition-colors ${
              tab === t ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {ASSET_TABS[t]} <span className="tabular-nums">{tabCounts[t]}</span>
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
              placeholder="Cari kode, nama aset, lokasi, penerima, PR, UID, atau nomor SIM…"
              aria-label="Cari aset"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as AssetSort)}
              aria-label="Urutkan aset"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-600"
            >
              {(Object.entries(ASSET_SORTS) as [AssetSort, string][]).map(([k, lbl]) => (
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
              <span>Kategori</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AssetCategory | "")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua kategori</option>
                {(Object.keys(ASSET_CATEGORIES) as AssetCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {ASSET_CATEGORIES[c]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Lokasi</span>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              >
                <option value="">Semua lokasi</option>
                {locations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>

            {holders.length > 0 && (
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
                <span>Pemegang</span>
                <select
                  value={holderId}
                  onChange={(e) => setHolderId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
                >
                  <option value="">Semua pemegang</option>
                  {holders.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={kuotaSoon}
                onChange={(e) => setKuotaSoon(e.target.checked)}
                className="h-4 w-4 accent-brand-700"
              />
              <span>Kuota SIM ≤ 7 hari / habis</span>
            </label>
          </div>
        )}

        <p className="text-xs text-slate-500">
          Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(list.length)}</strong> dari{" "}
          <span className="tabular-nums">{formatNumber(tabCounts[tab])}</span> aset pada tab{" "}
          <span className="font-medium text-slate-700">{ASSET_TABS[tab]}</span>.
        </p>
      </section>

      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Tidak ada aset yang cocok dengan filter saat ini.
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_170px_120px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 sm:grid">
            <span>Aset</span>
            <span>Lokasi · penerima</span>
            <span className="text-center">Status</span>
            <span className="text-right">Nilai buku</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {list.map((a) => {
              const book = bookValue(a, today);
              const planAlert = a.status !== "disposed" ? dataPlanAlertOf(a.data_plan_expires_on, today) : null;
              return (
                <li key={a.id}>
                  <Link
                    href={`/aset/${a.id}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-slate-50 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_170px_120px]"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                        <span className="truncate">
                          <Highlight text={a.name} terms={terms} />
                        </span>
                        {planAlert && planAlert.level !== "none" && (planAlert.needsAction || sort === "kuota_asc") && (
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${planAlert.badgeStyle}`}>
                            📡 {planAlert.label}
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {a.code ? (
                          <span className="font-mono">
                            <Highlight text={a.code} terms={terms} />
                          </span>
                        ) : (
                          "Belum ada kode"
                        )}
                        {" · "}
                        {ASSET_CATEGORIES[a.category]}
                        {a.request_id && a.reference ? ` · dari ${a.reference.split(" · ")[0]}` : ""}
                      </span>
                    </span>
                    <span
                      className={`justify-self-end rounded-full px-2.5 py-0.5 text-center text-xs font-semibold sm:order-3 sm:justify-self-center ${ASSET_STATUS_STYLE[a.status]}`}
                    >
                      {assetRowLabel(a.status)}
                    </span>
                    <span className="min-w-0 truncate text-xs text-slate-500 sm:order-2">
                      <Highlight text={[a.location ?? "Lokasi belum diisi", a.holder].filter(Boolean).join(" · ")} terms={terms} />
                    </span>
                    <span className="justify-self-end text-right text-xs tabular-nums text-slate-500 sm:order-4 sm:text-sm sm:font-semibold sm:text-slate-900">
                      {book !== null ? rp(book) : a.value !== null ? rp(a.value) : "–"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {canManage && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">Ubah banyak aset lewat Excel</summary>
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs text-slate-500">
              Ekspor aset yang sedang tampil (ikut tab, filter, pencarian, dan urutan), ubah atau tambah di Excel, lalu impor kembali.
              Status aset tidak bisa diubah lewat file. Ada pratinjau dulu; belum ada yang tersimpan sebelum Anda menekan Terapkan.
            </p>
            <BulkAssetSheet assets={list} exportedBy={exportedBy} today={today} />
          </div>
        </details>
      )}
    </>
  );
}

function StatButton({
  label,
  value,
  warn,
  active,
  hint,
  onClick,
}: {
  label: string;
  value: string;
  warn?: boolean;
  active?: boolean;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`card-hover flex h-full flex-col items-start rounded-xl border p-3 text-left shadow-sm transition-colors ${
        active
          ? "border-brand-600 ring-2 ring-brand-600/20 " + (warn ? "bg-orange-50" : "bg-brand-50/40")
          : warn
            ? "border-orange-200 bg-orange-50 hover:border-orange-300"
            : "border-slate-200 bg-white hover:border-brand-300"
      }`}
    >
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${warn ? "text-orange-800" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </button>
  );
}
