"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Highlight from "@/components/Highlight";
import PicGroupCard from "@/components/PicGroupCard";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import RupiahInput from "@/components/requests/RupiahInput";
import { groupItemsByPic } from "@/lib/group-by-pic";
import {
  CONNECTION_TYPES,
  DATA_PLAN_PAYERS,
  DEFAULT_WARRANTY_MONTHS,
  OWNERSHIP_TYPES,
  addMonthsIso,
  dataPlanAlertOf,
  warrantyAlertOf,
  type ConnectionType,
  type DataPlanPayer,
  type OwnershipType,
} from "@/lib/asset-iot";
import { isShippableAssetStatus } from "@/lib/shipments";
import { formatDate, formatNumber } from "@/lib/format";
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
  type ProductOption,
} from "@/lib/sales";
import { normalizeText, searchTerms } from "@/lib/search";
import BulkAssetSheet from "./BulkAssetSheet";
import { saveAsset } from "./actions";

const rp = (n: number) => `Rp${formatNumber(n)}`;
const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelCls = "flex flex-col gap-1 text-[11px] font-medium text-slate-600";

type Person = { id: string; full_name: string };

type Props = {
  assets: Asset[];
  people: Person[];
  products: ProductOption[];
  today: string;
  canManage: boolean;
  exportedBy: string;
  initialTab: AssetTab;
  initialCategory: AssetCategory | "";
  initialProductCodes: string[];
  initialLocation: string;
  initialHolderId: string;
  initialKuotaSoon: boolean;
  initialGaransiSoon: boolean;
  initialQ: string;
  initialSort: AssetSort;
};

type ViewMode = "list" | "asset" | "pic";

export default function AssetList({
  assets,
  people,
  products,
  today,
  canManage,
  exportedBy,
  initialTab,
  initialCategory,
  initialProductCodes,
  initialLocation,
  initialHolderId,
  initialKuotaSoon,
  initialGaransiSoon,
  initialQ,
  initialSort,
}: Props) {
  const [tab, setTab] = useState<AssetTab>(initialTab);
  const [categories, setCategories] = useState<AssetCategory[]>(initialCategory ? [initialCategory] : []);
  const [productCodes, setProductCodes] = useState<string[]>(initialProductCodes);
  const [selectedLocations, setSelectedLocations] = useState<string[]>(initialLocation ? [initialLocation] : []);
  const [holderIds, setHolderIds] = useState<string[]>(initialHolderId ? [initialHolderId] : []);
  const [kuotaSoon, setKuotaSoon] = useState(initialKuotaSoon);
  const [garansiSoon, setGaransiSoon] = useState(initialGaransiSoon);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<AssetSort>(initialSort);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [filterOpen, setFilterOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState("");

  const productMap = useMemo(() => new Map(products.map((p) => [p.code, p.name])), [products]);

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

  const garansiAlerts = useMemo(
    () => active.filter((a) => warrantyAlertOf(a.warranty_expires_on, today).needsAction),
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
        (!garansiSoon || (a.status !== "disposed" && warrantyAlertOf(a.warranty_expires_on, today).needsAction)) &&
        (categories.length === 0 || categories.includes(a.category)) &&
        (productCodes.length === 0 || (Boolean(a.product_code) && productCodes.includes(a.product_code!))) &&
        (selectedLocations.length === 0 || selectedLocations.includes((a.location ?? "").trim())) &&
        (holderIds.length === 0 || (Boolean(a.holder_id) && holderIds.includes(a.holder_id!))) &&
        (!terms.length ||
          terms.every((t) =>
            normalizeText(
              `${a.code ?? ""} ${a.name} ${a.product_code ? (productMap.get(a.product_code) ?? a.product_code) : ""} ${a.location ?? ""} ${a.holder ?? ""} ${a.reference ?? ""} ${a.device_uid ?? ""} ${a.sim_number ?? ""} ${a.imei ?? ""} ${a.vendor_name ?? ""} ${(a.custom_fields ?? []).map((cf) => `${cf.label} ${cf.value}`).join(" ")}`,
            ).includes(t),
          )),
    );
    return sortAssets(filtered, sort, today);
  }, [assets, tab, kuotaSoon, garansiSoon, today, categories, productCodes, selectedLocations, holderIds, terms, sort, productMap]);

  // Pengelompokan "Per aset" berdasarkan nama aset yang dinormalisasi agar unit-unit aset sejenis terpisah rapi.
  const groupedByAsset = useMemo(() => {
    if (viewMode !== "asset") return [];
    const map = new Map<string, { key: string; name: string; category: AssetCategory; items: Asset[]; totalBook: number }>();
    for (const a of list) {
      const displayName = a.name.trim() || "Tanpa nama";
      const key = displayName.toLowerCase();
      const entry = map.get(key) ?? { key, name: displayName, category: a.category, items: [], totalBook: 0 };
      entry.items.push(a);
      entry.totalBook += bookValue(a, today) ?? a.value ?? 0;
      map.set(key, entry);
    }
    return [...map.values()].sort((x, y) => y.items.length - x.items.length || x.name.localeCompare(y.name, "id"));
  }, [viewMode, list, today]);

  const activeFilterCount =
    (categories.length > 0 ? 1 : 0) +
    (productCodes.length > 0 ? 1 : 0) +
    (selectedLocations.length > 0 ? 1 : 0) +
    (holderIds.length > 0 ? 1 : 0) +
    (kuotaSoon ? 1 : 0) +
    (garansiSoon ? 1 : 0);

  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "terbaru";

  function resetFilters() {
    setQ("");
    setCategories([]);
    setProductCodes([]);
    setSelectedLocations([]);
    setHolderIds([]);
    setKuotaSoon(false);
    setGaransiSoon(false);
    setSort("terbaru");
  }

  function toggleRow(id: string) {
    setSavedMsg("");
    if (expandedId === id) {
      setExpandedId(null);
      if (editingId === id) setEditingId(null);
    } else {
      setExpandedId(id);
      if (editingId && editingId !== id) setEditingId(null);
    }
  }

  const renderAssetRow = (a: Asset, opts: { showHolder: boolean }) => {
    const book = bookValue(a, today);
    const planAlert = a.status !== "disposed" ? dataPlanAlertOf(a.data_plan_expires_on, today) : null;
    const wAlert = a.status !== "disposed" ? warrantyAlertOf(a.warranty_expires_on, today) : null;
    const productName = a.product_code ? (productMap.get(a.product_code) ?? a.product_code) : null;
    const isOpen = expandedId === a.id;
    const isEditing = editingId === a.id;
    const hasIot = Boolean(
      a.device_uid || a.connection_type || a.sim_number || a.sim_operator || a.data_plan_expires_on || a.data_plan_payer || a.ownership_type,
    );
    const hasWarranty = Boolean(
      a.imei || a.warranty_expires_on || a.vendor_name || (a.custom_fields && a.custom_fields.length > 0),
    );

    return (
      <li key={a.id} className={isOpen ? "bg-brand-50/20" : ""}>
        <button
          type="button"
          onClick={() => toggleRow(a.id)}
          aria-expanded={isOpen}
          className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_160px_115px_18px] ${
            isOpen ? "bg-brand-50/40" : ""
          }`}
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
              {wAlert && wAlert.level !== "none" && (wAlert.needsAction || sort === "garansi_asc") && (
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${wAlert.badgeStyle}`}>
                  🛡️ {wAlert.label}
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
              {productName ? ` · ${productName}` : ""}
              {a.request_id && a.reference ? ` · dari ${a.reference.split(" · ")[0]}` : ""}
            </span>
          </span>
          <span
            className={`justify-self-end rounded-full px-2.5 py-0.5 text-center text-xs font-semibold sm:order-3 sm:justify-self-center ${ASSET_STATUS_STYLE[a.status]}`}
          >
            {assetRowLabel(a.status)}
          </span>
          <span className="min-w-0 truncate text-xs text-slate-500 sm:order-2">
            <Highlight
              text={
                opts.showHolder
                  ? [a.location ?? "Lokasi belum diisi", a.holder].filter(Boolean).join(" · ")
                  : (a.location ?? "Lokasi belum diisi")
              }
              terms={terms}
            />
          </span>
          <span className="justify-self-end text-right text-xs tabular-nums text-slate-500 sm:order-4 sm:text-sm sm:font-semibold sm:text-slate-900">
            {book !== null ? rp(book) : a.value !== null ? rp(a.value) : "–"}
          </span>
          <span aria-hidden className="hidden text-xs text-slate-400 sm:order-5 sm:block sm:text-right">
            {isOpen ? "▴" : "▾"}
          </span>
        </button>

        {isOpen && (
          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
            {isEditing && canManage ? (
              <InlineAssetEditor
                asset={a}
                people={people}
                products={products}
                today={today}
                onCancel={() => setEditingId(null)}
                onSaved={(name) => {
                  setEditingId(null);
                  setSavedMsg(`Perubahan pada aset "${name}" berhasil disimpan.`);
                }}
              />
            ) : (
              <div className="flex flex-col gap-2.5 text-xs">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-slate-400">Kode aset</dt>
                    <dd className="font-mono font-medium text-slate-800">{a.code ?? "Belum diregistrasi"}</dd>
                  </div>
                  {productName && (
                    <div>
                      <dt className="text-[11px] text-slate-400">Produk / Model</dt>
                      <dd className="font-medium text-slate-800">
                        <Link href="/produk" className="text-brand-700 hover:underline">
                          {productName}
                        </Link>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-[11px] text-slate-400">Tanggal serah terima</dt>
                    <dd className="font-medium text-slate-800">{formatDate(a.received_on)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">Lokasi</dt>
                    <dd className="font-medium text-slate-800">{a.location || "–"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">Pemegang</dt>
                    <dd className="font-medium text-slate-800">{a.holder || "–"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">Nilai perolehan</dt>
                    <dd className="font-medium tabular-nums text-slate-800">{a.value !== null ? rp(a.value) : "–"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">Nilai buku · Masa manfaat</dt>
                    <dd className="font-medium tabular-nums text-slate-800">
                      {book !== null ? rp(book) : "–"}
                      {a.useful_life_months ? ` · ${a.useful_life_months} bln` : ""}
                    </dd>
                  </div>
                  {a.reference && (
                    <div className="col-span-2">
                      <dt className="text-[11px] text-slate-400">Referensi / PR</dt>
                      <dd className="font-medium text-slate-800">{a.reference}</dd>
                    </div>
                  )}
                </dl>

                {hasWarranty && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-brand-200/80 bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700">Garansi &amp; Perangkat:</span>
                    {a.warranty_expires_on && (
                      <span>
                        Garansi s/d {formatDate(a.warranty_expires_on)}
                        {wAlert && wAlert.level !== "none" ? ` (${wAlert.label})` : ""}
                      </span>
                    )}
                    {a.imei && <span className="font-mono">IMEI {a.imei}</span>}
                    {a.vendor_name && <span>Vendor: {a.vendor_name}</span>}
                    {(a.custom_fields ?? []).map((cf, i) => (
                      <span key={i}>
                        <strong>{cf.label}:</strong> {cf.value}
                      </span>
                    ))}
                  </div>
                )}

                {hasIot && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-700">IoT/SIM:</span>
                    {a.device_uid && <span className="font-mono">UID {a.device_uid}</span>}
                    {a.connection_type && <span>{CONNECTION_TYPES[a.connection_type]}</span>}
                    {a.sim_number && <span>SIM {a.sim_number}{a.sim_operator ? ` (${a.sim_operator})` : ""}</span>}
                    {a.data_plan_expires_on && <span>Kuota s/d {formatDate(a.data_plan_expires_on)}</span>}
                    {a.data_plan_payer && <span>{DATA_PLAN_PAYERS[a.data_plan_payer]}</span>}
                    {a.ownership_type && <span>{OWNERSHIP_TYPES[a.ownership_type]}</span>}
                  </div>
                )}

                {a.notes && <p className="text-slate-600">Catatan: {a.notes}</p>}

                {/* Quick links manajemen aset (poin 5 backlog) */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/aset/${a.id}`}
                      className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-50"
                    >
                      Detail &amp; riwayat ↗
                    </Link>
                    {a.lead_id && (
                      <Link
                        href={`/penjualan/${a.lead_id}`}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-300 hover:text-brand-800"
                      >
                        Lihat penjualan terkait
                      </Link>
                    )}
                    {a.customer_id && (
                      <Link
                        href={`/pelanggan/${a.customer_id}`}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-300 hover:text-brand-800"
                      >
                        Profil pelanggan
                      </Link>
                    )}
                    {a.status !== "disposed" && (
                      <Link
                        href={`/penjualan/tiket?buat=1&aset=${a.id}`}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        + Buat tiket keluhan
                      </Link>
                    )}
                    {canManage && isShippableAssetStatus(a.status) && (
                      <Link
                        href={`/pengiriman/baru?aset=${a.id}`}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-300 hover:text-brand-800"
                      >
                        Kirim aset
                      </Link>
                    )}
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => setEditingId(a.id)}
                      className="rounded-lg bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800"
                    >
                      Ubah cepat
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <StatButton
          label="Aset aktif"
          value={formatNumber(active.length)}
          active={tab === "all" && !kuotaSoon && !garansiSoon && sort !== "nilai_desc"}
          onClick={() => {
            setTab("all");
            setKuotaSoon(false);
            setGaransiSoon(false);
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
            setGaransiSoon(false);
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
        <StatButton
          label="Garansi ≤ 14 hari"
          value={formatNumber(garansiAlerts.length)}
          warn={garansiAlerts.length > 0}
          active={garansiSoon}
          hint={garansiSoon ? "Filter aktif (klik batal)" : "Pengingat H-14 / habis"}
          onClick={() => {
            const next = !garansiSoon;
            setGaransiSoon(next);
            if (next) {
              if (tab === "disposed") setTab("all");
              setSort("garansi_asc");
            }
          }}
        />
      </div>

      <nav className="flex flex-wrap gap-x-4 gap-y-1 border-b border-slate-200 text-sm" aria-label="Kelompok aset">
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
              placeholder="Cari kode, nama aset, lokasi, penerima, IMEI, vendor, UID, atau nomor SIM…"
              aria-label="Cari aset"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5 text-xs">
              {(
                [
                  ["list", "Daftar"],
                  ["asset", "Per aset"],
                  ["pic", "Per PIC"],
                ] as const
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  aria-pressed={viewMode === mode}
                  className={`rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                    viewMode === mode ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as AssetSort)}
              ariaLabel="Urutkan aset"
              searchable={false}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-600"
              options={(Object.entries(ASSET_SORTS) as [AssetSort, string][]).map(([k, lbl]) => ({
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
              <span>Kategori</span>
              <SearchableMultiSelect
                ariaLabel="Kategori"
                values={categories}
                onChange={(vals) => setCategories(vals as AssetCategory[])}
                placeholder="Semua kategori"
                searchPlaceholder="Cari kategori…"
                selectedLabel={(n) => `${n} kategori`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={(Object.keys(ASSET_CATEGORIES) as AssetCategory[])
                  .sort((a, b) =>
                    a === "other"
                      ? 1
                      : b === "other"
                        ? -1
                        : ASSET_CATEGORIES[a].localeCompare(ASSET_CATEGORIES[b], "id"),
                  )
                  .map((c) => ({
                    value: c,
                    label: ASSET_CATEGORIES[c],
                  }))}
              />
            </div>

            {products.length > 0 && (
              <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
                <span>Produk / Model</span>
                <SearchableMultiSelect
                  ariaLabel="Produk / Model"
                  values={productCodes}
                  onChange={setProductCodes}
                  placeholder="Semua produk"
                  searchPlaceholder="Cari produk / model…"
                  selectedLabel={(n) => `${n} produk`}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  options={products.map((p) => ({ value: p.code, label: p.name }))}
                />
              </div>
            )}

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Lokasi</span>
              <SearchableMultiSelect
                ariaLabel="Lokasi"
                values={selectedLocations}
                onChange={setSelectedLocations}
                placeholder="Semua lokasi"
                searchPlaceholder="Cari lokasi…"
                selectedLabel={(n) => `${n} lokasi`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={locations.map((l) => ({ value: l, label: l }))}
              />
            </div>

            {holders.length > 0 && (
              <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
                <span>Pemegang</span>
                <SearchableMultiSelect
                  ariaLabel="Pemegang"
                  values={holderIds}
                  onChange={setHolderIds}
                  placeholder="Semua pemegang"
                  searchPlaceholder="Cari pemegang…"
                  selectedLabel={(n) => `${n} pemegang`}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  options={holders.map(([id, name]) => ({ value: id, label: name }))}
                />
              </div>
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
            <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={garansiSoon}
                onChange={(e) => setGaransiSoon(e.target.checked)}
                className="h-4 w-4 accent-brand-700"
              />
              <span>Garansi ≤ 14 hari / habis</span>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <p>
            Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(list.length)}</strong> dari{" "}
            <span className="tabular-nums">{formatNumber(tabCounts[tab])}</span> aset pada tab{" "}
            <span className="font-medium text-slate-700">{ASSET_TABS[tab]}</span>.
          </p>
          <span className="text-[11px] text-slate-400">Klik baris aset untuk lihat detail{canManage ? " & ubah cepat" : ""}</span>
        </div>
      </section>

      {savedMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-900">
          <span>✓ {savedMsg}</span>
          <button type="button" onClick={() => setSavedMsg("")} className="text-[11px] font-medium text-brand-700 hover:underline">
            Tutup
          </button>
        </div>
      )}

      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Tidak ada aset yang cocok dengan filter saat ini.
        </p>
      ) : viewMode === "asset" ? (
        <div className="anim-page-in flex flex-col gap-3">
          {groupedByAsset.map((g) => (
            <PicGroupCard
              key={g.key}
              name={g.name}
              subtitle={ASSET_CATEGORIES[g.category]}
              countLabel={`${formatNumber(g.items.length)} unit`}
              metric={g.totalBook > 0 ? rp(g.totalBook) : undefined}
              metricSub={g.totalBook > 0 ? "total nilai buku" : undefined}
            >
              <ul className="divide-y divide-slate-100">
                {g.items.map((a) => renderAssetRow(a, { showHolder: true }))}
              </ul>
            </PicGroupCard>
          ))}
        </div>
      ) : viewMode === "pic" ? (
        <div className="anim-page-in flex flex-col gap-3">
          {groupItemsByPic(list, {
            getPic: (a) => ({
              key: a.holder_id ?? a.holder,
              name: a.holder,
            }),
            unassignedLabel: "Tanpa pemegang (Gudang / Umum)",
            sort: "count_desc",
          }).map((g) => {
            const gBook = g.items.reduce((s, a) => s + (bookValue(a, today) ?? a.value ?? 0), 0);
            return (
              <PicGroupCard
                key={g.key}
                name={g.name}
                unassigned={g.isUnassigned}
                countLabel={`${formatNumber(g.items.length)} aset`}
                metric={gBook > 0 ? rp(gBook) : undefined}
                metricSub={gBook > 0 ? "total nilai buku" : undefined}
              >
                <ul className="divide-y divide-slate-100">
                  {g.items.map((a) => renderAssetRow(a, { showHolder: false }))}
                </ul>
              </PicGroupCard>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_160px_115px_18px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 sm:grid">
            <span>Aset</span>
            <span>Lokasi · penerima</span>
            <span className="text-center">Status</span>
            <span className="text-right">Nilai buku</span>
            <span />
          </div>
          <ul className="divide-y divide-slate-100">
            {list.map((a) => renderAssetRow(a, { showHolder: true }))}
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

// Editor cepat inline untuk aset — sengaja dibuat ringkas (2–3 baris utama + lipatan IoT/SIM) agar nyaman di dalam kartu yang mengembang.
function InlineAssetEditor({
  asset: a,
  people,
  products,
  today,
  onCancel,
  onSaved,
}: {
  asset: Asset;
  people: Person[];
  products: ProductOption[];
  today: string;
  onCancel: () => void;
  onSaved: (name: string) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(a.name);
  const [category, setCategory] = useState<AssetCategory>(a.category);
  const [productCode, setProductCode] = useState(a.product_code ?? "");
  const [receivedOn, setReceivedOn] = useState(a.received_on);
  const [location, setLocation] = useState(a.location ?? "");
  const [holderId, setHolderId] = useState(a.holder_id ?? "");
  const [holder, setHolder] = useState(a.holder ?? "");
  const [value, setValue] = useState(a.value ?? 0);
  const [life, setLife] = useState(a.useful_life_months ? String(a.useful_life_months) : "");
  const [reference, setReference] = useState(a.reference ?? "");
  const [notes, setNotes] = useState(a.notes ?? "");

  // Field IoT/SIM & Garansi (dilipat agar form tetap ringkas; nilai lama tetap dipertahankan saat menyimpan).
  const [deviceUid, setDeviceUid] = useState(a.device_uid ?? "");
  const [connectionType, setConnectionType] = useState<ConnectionType | "">(a.connection_type ?? "");
  const [simNumber, setSimNumber] = useState(a.sim_number ?? "");
  const [simOperator, setSimOperator] = useState(a.sim_operator ?? "");
  const [dataPlanExpiresOn, setDataPlanExpiresOn] = useState(a.data_plan_expires_on ?? "");
  const [dataPlanPayer, setDataPlanPayer] = useState<DataPlanPayer | "">(a.data_plan_payer ?? "");
  const [ownershipType, setOwnershipType] = useState<OwnershipType | "">(a.ownership_type ?? "");
  const [imei, setImei] = useState(a.imei ?? "");
  const [warrantyExpiresOn, setWarrantyExpiresOn] = useState(a.warranty_expires_on ?? "");
  const [vendorName, setVendorName] = useState(a.vendor_name ?? "");

  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setPending(true);
    try {
      const res = await saveAsset(
        {
          name,
          category,
          product_code: productCode,
          received_on: receivedOn,
          location,
          holder,
          holder_id: holderId,
          value,
          useful_life_months: Number(life) || 0,
          reference,
          notes,
          device_uid: deviceUid,
          connection_type: connectionType,
          sim_number: simNumber,
          sim_operator: simOperator,
          data_plan_expires_on: dataPlanExpiresOn,
          data_plan_payer: dataPlanPayer,
          ownership_type: ownershipType,
          imei,
          warranty_expires_on: warrantyExpiresOn,
          vendor_name: vendorName,
          custom_fields: a.custom_fields ?? [],
        },
        a.id,
      );
      if (!res.ok) {
        setError(res.message);
        return;
      }
      router.refresh();
      onSaved(name.trim() || a.name);
    } catch {
      setError("Gagal terhubung ke server. Coba lagi.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2 rounded-xl border border-brand-200/80 bg-white p-3 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-900">
          Ubah cepat aset {a.code ? <span className="font-mono font-normal text-slate-500">· {a.code}</span> : null}
        </p>
        <button type="button" onClick={onCancel} className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100">
          ✕ Tutup
        </button>
      </div>

      <div className="grid items-end gap-2 sm:grid-cols-12">
        <label className={`${labelCls} sm:col-span-4`}>
          Nama aset
          <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </label>
        <div className={`${labelCls} sm:col-span-2`}>
          <span>Kategori</span>
          <SearchableSelect
            ariaLabel="Kategori"
            value={category}
            onChange={(v) => setCategory(v as AssetCategory)}
            searchPlaceholder="Cari kategori…"
            className={inputCls}
            options={(Object.keys(ASSET_CATEGORIES) as AssetCategory[])
              .sort((a, b) =>
                a === "other"
                  ? 1
                  : b === "other"
                    ? -1
                    : ASSET_CATEGORIES[a].localeCompare(ASSET_CATEGORIES[b], "id"),
              )
              .map((c) => ({
                value: c,
                label: ASSET_CATEGORIES[c],
              }))}
          />
        </div>
        {products.length > 0 && (
          <div className={`${labelCls} sm:col-span-3`}>
            <span>Produk / Model</span>
            <SearchableSelect
              ariaLabel="Produk / Model"
              value={productCode}
              onChange={setProductCode}
              searchPlaceholder="Cari produk / model…"
              className={inputCls}
              options={[
                { value: "", label: "— Tidak terhubung —" },
                ...products.map((p) => ({ value: p.code, label: p.name })),
              ]}
            />
          </div>
        )}
        <label className={`${labelCls} ${products.length > 0 ? "sm:col-span-3" : "sm:col-span-6"}`}>
          Tgl serah terima
          <input type="date" required value={receivedOn} max={today} onChange={(e) => setReceivedOn(e.target.value)} className={inputCls} />
        </label>
      </div>

      <div className="grid items-end gap-2 sm:grid-cols-12">
        <label className={`${labelCls} sm:col-span-4`}>
          Lokasi
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="mis. Gudang Bandung" className={inputCls} />
        </label>
        <div className={`${labelCls} sm:col-span-4`}>
          <span>Pemegang (karyawan)</span>
          <SearchableSelect
            ariaLabel="Pemegang karyawan"
            value={holderId}
            onChange={(id) => {
              setHolderId(id);
              const found = people.find((p) => p.id === id);
              if (found) setHolder(found.full_name);
            }}
            searchPlaceholder="Cari karyawan…"
            className={inputCls}
            options={[
              { value: "", label: "— Bukan karyawan / manual —" },
              ...people.map((p) => ({ value: p.id, label: p.full_name })),
            ]}
          />
        </div>
        <label className={`${labelCls} sm:col-span-4`}>
          Nama pemegang / penerima
          <input value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Nama pemegang" className={inputCls} />
        </label>
      </div>

      <div className="grid items-end gap-2 sm:grid-cols-12">
        <label className={`${labelCls} sm:col-span-4`}>
          Nilai perolehan (Rp)
          <RupiahInput value={value} onChange={setValue} />
        </label>
        <label className={`${labelCls} sm:col-span-2`}>
          Umur (bln)
          <input inputMode="numeric" value={life} onChange={(e) => setLife(e.target.value.replace(/\D/g, ""))} placeholder="48" className={inputCls} />
        </label>
        <label className={`${labelCls} sm:col-span-3`}>
          Referensi / PR
          <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Opsional" className={inputCls} />
        </label>
        <label className={`${labelCls} sm:col-span-3`}>
          Catatan
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opsional" className={inputCls} />
        </label>
      </div>

      <details className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-2.5 py-1.5 text-xs">
        <summary className="cursor-pointer font-medium text-slate-600">Garansi, IMEI, Vendor &amp; IoT/SIM (opsional)</summary>
        <div className="mt-2 grid items-end gap-2 sm:grid-cols-12">
          <label className={`${labelCls} sm:col-span-4`}>
            <span>
              Garansi habis
              <button
                type="button"
                onClick={() => setWarrantyExpiresOn(addMonthsIso(receivedOn, DEFAULT_WARRANTY_MONTHS))}
                className="ml-1.5 text-[10px] font-semibold text-brand-700 hover:underline"
              >
                (+6 bln)
              </button>
            </span>
            <input type="date" value={warrantyExpiresOn} onChange={(e) => setWarrantyExpiresOn(e.target.value)} className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-4`}>
            IMEI / Serial
            <input value={imei} onChange={(e) => setImei(e.target.value)} placeholder="Opsional" className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-4`}>
            Vendor pemasang
            <input value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="mis. HSP" className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-4`}>
            Device UID
            <input value={deviceUid} onChange={(e) => setDeviceUid(e.target.value)} className={inputCls} />
          </label>
          <div className={`${labelCls} sm:col-span-4`}>
            <span>Koneksi</span>
            <SearchableSelect
              ariaLabel="Koneksi"
              searchable={false}
              value={connectionType}
              onChange={(v) => setConnectionType(v as ConnectionType | "")}
              className={inputCls}
              options={[
                { value: "", label: "— Pilih —" },
                ...(Object.keys(CONNECTION_TYPES) as ConnectionType[]).map((k) => ({
                  value: k,
                  label: CONNECTION_TYPES[k],
                })),
              ]}
            />
          </div>
          <div className={`${labelCls} sm:col-span-4`}>
            <span>Kepemilikan</span>
            <SearchableSelect
              ariaLabel="Kepemilikan"
              searchable={false}
              value={ownershipType}
              onChange={(v) => setOwnershipType(v as OwnershipType | "")}
              className={inputCls}
              options={[
                { value: "", label: "— Pilih —" },
                ...(Object.keys(OWNERSHIP_TYPES) as OwnershipType[]).map((k) => ({
                  value: k,
                  label: OWNERSHIP_TYPES[k],
                })),
              ]}
            />
          </div>
          <label className={`${labelCls} sm:col-span-3`}>
            Nomor SIM
            <input value={simNumber} onChange={(e) => setSimNumber(e.target.value)} className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-3`}>
            Operator
            <input value={simOperator} onChange={(e) => setSimOperator(e.target.value)} className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-3`}>
            Kuota habis
            <input type="date" value={dataPlanExpiresOn} onChange={(e) => setDataPlanExpiresOn(e.target.value)} className={inputCls} />
          </label>
          <div className={`${labelCls} sm:col-span-3`}>
            <span>Penanggung kuota</span>
            <SearchableSelect
              ariaLabel="Penanggung kuota"
              searchable={false}
              value={dataPlanPayer}
              onChange={(v) => setDataPlanPayer(v as DataPlanPayer | "")}
              className={inputCls}
              options={[
                { value: "", label: "— Pilih —" },
                ...(Object.keys(DATA_PLAN_PAYERS) as DataPlanPayer[]).map((k) => ({
                  value: k,
                  label: DATA_PLAN_PAYERS[k],
                })),
              ]}
            />
          </div>
        </div>
      </details>

      {error && <p className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <Link href={`/aset/${a.id}`} className="text-[11px] font-medium text-slate-500 hover:text-brand-700 hover:underline">
          Ubah status / lampiran di halaman detail ↗
        </Link>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {pending ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      </div>
    </form>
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
