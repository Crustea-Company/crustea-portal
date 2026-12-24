"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Highlight from "@/components/Highlight";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatNumber } from "@/lib/format";
import { STOCK_SORTS, sortStockRows, type StockSort } from "@/lib/list-sort";
import { STOCK_MOVE_LABEL, stockCondition, type StockMoveKind, type StockRow } from "@/lib/sales";
import { normalizeText, searchTerms } from "@/lib/search";
import { SHIPMENT_STAGE_LABEL, SHIPMENT_STAGE_STYLE, type ShipmentStage } from "@/lib/shipments";
import { StockItemForm, StockMoveForm } from "./StockForms";

export type ActiveStockShipment = {
  id: number;
  stock_item_id: string;
  qty: number | null;
  unit: string | null;
  deduct_stock: boolean;
  stock_move_id: number | null;
  shipment: {
    id: string;
    number: string;
    stage: ShipmentStage;
    purpose: string;
    receiver_location: string | null;
    lead_id: string | null;
  };
};

export type StockMoveRow = {
  id: number;
  item_id: string;
  kind: StockMoveKind;
  qty: number;
  moved_on: string;
  reference: string | null;
  lead_id: string | null;
  lead?: { number: string } | null;
  request_id: string | null;
  shipment_id?: string | null; // pengiriman alat (migrasi 037)
  note: string | null;
  actor: { full_name: string } | null;
  created_at?: string;
};

type KindFilter = "" | "product" | "component";
type CondFilter = "attention" | "short" | "low" | "ok";
type StatusFilter = "active" | "inactive";

const SMALL_BTN = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100";

export default function StockList({
  rows,
  moves,
  activeShipments = [],
  movesThisMonth = 0,
  products,
  canEdit,
  today,
}: {
  rows: StockRow[];
  moves: StockMoveRow[];
  activeShipments?: ActiveStockShipment[];
  movesThisMonth?: number;
  products: { code: string; name: string }[];
  canEdit: boolean;
  today: string;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [kindFilter, setKindFilter] = useState<KindFilter>("");
  const [condFilter, setCondFilter] = useState<CondFilter[]>([]);
  const [onlyActiveShip, setOnlyActiveShip] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<StockSort>("kritis");
  const [filterOpen, setFilterOpen] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const terms = useMemo(() => searchTerms(query), [query]);
  const productName = useMemo(() => new Map(products.map((p) => [p.code, p.name])), [products]);

  const movesByItem = useMemo(() => {
    const m = new Map<string, StockMoveRow[]>();
    for (const mv of moves) m.set(mv.item_id, [...(m.get(mv.item_id) ?? []), mv]);
    return m;
  }, [moves]);

  const shipmentsByItem = useMemo(() => {
    const m = new Map<string, ActiveStockShipment[]>();
    for (const sh of activeShipments) m.set(sh.stock_item_id, [...(m.get(sh.stock_item_id) ?? []), sh]);
    return m;
  }, [activeShipments]);

  // Waktu pembaruan terakhir tiap barang = yang paling baru antara ubah data barang dan mutasi terakhir.
  const lastUpdatedByItem = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) {
      let best = r.item.updated_at ?? "";
      for (const mv of movesByItem.get(r.item.id) ?? []) {
        const ts = mv.created_at ?? mv.moved_on;
        if (ts > best) best = ts;
      }
      if (best) m.set(r.item.id, best);
    }
    return m;
  }, [rows, movesByItem]);

  const active = useMemo(() => rows.filter((r) => r.item.is_active), [rows]);
  const inactiveCount = rows.length - active.length;
  const attentionRows = useMemo(() => active.filter((r) => stockCondition(r).attention), [active]);
  const shortCount = useMemo(
    () => attentionRows.filter((r) => r.onHand < 0 || r.onHand < r.demand).length,
    [attentionRows],
  );
  const lowCount = attentionRows.length - shortCount;

  const shown = useMemo(() => {
    const filtered = rows.filter((r) => {
      if (statusFilter === "active" ? !r.item.is_active : r.item.is_active) return false;
      if (kindFilter === "product" && !r.item.product_code) return false;
      if (kindFilter === "component" && r.item.product_code) return false;
      if (condFilter.length > 0) {
        const c = stockCondition(r);
        const isShort = r.onHand < 0 || r.onHand < r.demand;
        const ok = condFilter.some((cf) => {
          if (cf === "attention") return c.attention;
          if (cf === "short") return isShort;
          if (cf === "low") return c.attention && !isShort;
          if (cf === "ok") return !c.attention;
          return false;
        });
        if (!ok) return false;
      }
      if (onlyActiveShip && !(shipmentsByItem.get(r.item.id)?.length)) return false;
      if (!terms.length) return true;
      const hay = normalizeText(
        `${r.item.code} ${r.item.name} ${productName.get(r.item.product_code ?? "") ?? ""} ${r.item.notes ?? ""}`,
      );
      return terms.every((t) => hay.includes(t));
    });
    return sortStockRows(filtered, sort, lastUpdatedByItem);
  }, [rows, statusFilter, kindFilter, condFilter, onlyActiveShip, shipmentsByItem, terms, productName, sort, lastUpdatedByItem]);

  const activeFilterCount =
    (kindFilter ? 1 : 0) +
    (condFilter.length > 0 ? 1 : 0) +
    (onlyActiveShip ? 1 : 0) +
    (statusFilter === "inactive" ? 1 : 0);
  const hasChanges = activeFilterCount > 0 || Boolean(query.trim()) || sort !== "kritis";

  function resetFilters() {
    setQuery("");
    setKindFilter("");
    setCondFilter([]);
    setOnlyActiveShip(false);
    setStatusFilter("active");
    setSort("kritis");
  }

  return (
    <div className="flex flex-col gap-3">
      {/* 4 Kartu Ringkasan Interaktif */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatButton
          label="Barang aktif"
          value={active.length}
          active={statusFilter === "active" && condFilter.length === 0 && sort !== "diperbarui"}
          onClick={() => {
            setStatusFilter("active");
            setCondFilter([]);
          }}
        />
        <StatButton
          label="Kurang untuk pipeline"
          value={shortCount}
          tone={shortCount ? "red" : undefined}
          active={statusFilter === "active" && condFilter.length === 1 && condFilter[0] === "short"}
          onClick={() => {
            setStatusFilter("active");
            setCondFilter((prev) => (prev.length === 1 && prev[0] === "short" ? [] : ["short"]));
            setSort("kritis");
          }}
        />
        <StatButton
          label="Menipis / habis"
          value={lowCount}
          tone={lowCount ? "orange" : undefined}
          active={statusFilter === "active" && condFilter.length === 1 && condFilter[0] === "low"}
          onClick={() => {
            setStatusFilter("active");
            setCondFilter((prev) => (prev.length === 1 && prev[0] === "low" ? [] : ["low"]));
            setSort("kritis");
          }}
        />
        <StatButton
          label="Mutasi bulan ini"
          value={movesThisMonth}
          hint="Klik urut terakhir diperbarui"
          active={sort === "diperbarui"}
          onClick={() => {
            setStatusFilter("active");
            setSort("diperbarui");
          }}
        />
      </div>

      {/* Toolbar Pencarian, Urutkan & Filter */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari kode, nama barang, produk terkait, atau catatan…"
              aria-label="Cari barang stok"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as StockSort)}
              searchable={false}
              ariaLabel="Urutkan stok"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              options={(Object.entries(STOCK_SORTS) as [StockSort, string][]).map(([k, lbl]) => ({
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
              <span>Jenis barang</span>
              <SearchableSelect
                value={kindFilter}
                onChange={(v) => setKindFilter(v as KindFilter)}
                searchable={false}
                ariaLabel="Jenis barang"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={[
                  { value: "", label: "Semua jenis" },
                  { value: "component", label: "Komponen" },
                  { value: "product", label: "Produk jual" },
                ]}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Kondisi stok</span>
              <SearchableMultiSelect
                values={condFilter}
                onChange={(vals) => setCondFilter(vals as CondFilter[])}
                searchable={false}
                placeholder="Semua kondisi"
                selectedLabel={(n) => `${n} kondisi`}
                ariaLabel="Kondisi stok"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={[
                  { value: "attention", label: `Perlu perhatian (${attentionRows.length})` },
                  { value: "short", label: `Kurang untuk pipeline / minus (${shortCount})` },
                  { value: "low", label: `Menipis / habis (${lowCount})` },
                  { value: "ok", label: "Cukup" },
                ]}
              />
            </div>

            {inactiveCount > 0 && (
              <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
                <span>Status barang</span>
                <SearchableSelect
                  value={statusFilter}
                  onChange={(v) => setStatusFilter(v as StatusFilter)}
                  searchable={false}
                  ariaLabel="Status barang"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  options={[
                    { value: "active", label: `Aktif (${active.length})` },
                    { value: "inactive", label: `Tidak dipakai (${inactiveCount})` },
                  ]}
                />
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyActiveShip}
                onChange={(e) => setOnlyActiveShip(e.target.checked)}
                className="h-4 w-4 accent-brand-700"
              />
              <span>Sedang dalam kiriman aktif</span>
            </label>
          </div>
        )}

        <p className="text-xs text-slate-500">
          Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(shown.length)}</strong> dari{" "}
          <span className="tabular-nums">
            {formatNumber(statusFilter === "active" ? active.length : inactiveCount)}
          </span>{" "}
          barang {statusFilter === "active" ? "aktif" : "tidak dipakai"}.
        </p>
      </section>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          {rows.length === 0
            ? `Belum ada barang stok.${canEdit ? " Tambahkan lewat tombol + Barang stok." : ""}`
            : "Tidak ada barang yang cocok dengan filter saat ini."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="hidden grid-cols-[minmax(0,1fr)_90px_90px_110px_24px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 sm:grid">
            <span>Barang</span>
            <span className="text-right">Tersedia</span>
            <span className="text-right">Kebutuhan</span>
            <span className="text-center">Kondisi</span>
            <span />
          </div>
          <ul className="divide-y divide-slate-100">
            {shown.map((r) => {
              const c = stockCondition(r);
              const isOpen = open === r.item.id;
              const itemMoves = movesByItem.get(r.item.id) ?? [];
              const itemShipments = shipmentsByItem.get(r.item.id) ?? [];
              return (
                <li key={r.item.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : r.item.id)}
                    aria-expanded={isOpen}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-slate-50 sm:grid-cols-[minmax(0,1fr)_90px_90px_110px_24px]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-slate-900">
                        <Highlight text={r.item.name} terms={terms} />
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        <span className="font-mono">
                          <Highlight text={r.item.code} terms={terms} />
                        </span>{" "}
                        · {r.item.unit}
                        {r.item.min_qty ? ` · min ${formatNumber(r.item.min_qty)}` : ""}
                        {r.item.product_code ? "" : " · komponen"}
                        {itemShipments.length > 0 ? ` · ${itemShipments.length} kiriman aktif` : ""}
                      </span>
                    </span>
                    <span className={`justify-self-end rounded-full px-2.5 py-0.5 text-xs font-semibold sm:order-4 sm:justify-self-center ${c.style}`}>
                      {c.label}
                    </span>
                    <span className="text-xs text-slate-500 sm:order-2 sm:text-right sm:text-base sm:font-bold sm:text-slate-900">
                      <span className="sm:hidden">Tersedia </span>
                      <span className={`tabular-nums ${r.onHand < 0 ? "text-red-700" : ""}`}>{formatNumber(r.onHand)}</span>
                    </span>
                    <span className="justify-self-end text-xs text-slate-500 sm:order-3 sm:text-right sm:text-base sm:text-slate-700">
                      <span className="sm:hidden">Kebutuhan </span>
                      <span className="tabular-nums">{r.item.product_code ? formatNumber(r.demand) : "–"}</span>
                    </span>
                    <span aria-hidden="true" className="hidden text-slate-400 sm:order-5 sm:block">
                      {isOpen ? "▴" : "▾"}
                    </span>
                  </button>
                  {isOpen && (
                    <StockDetail
                      row={r}
                      moves={itemMoves}
                      shipments={itemShipments}
                      productLabel={r.item.product_code ? (productName.get(r.item.product_code) ?? r.item.product_code) : null}
                      products={products}
                      canEdit={canEdit}
                      today={today}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function StatButton({
  label,
  value,
  tone,
  active,
  hint,
  onClick,
}: {
  label: string;
  value: number;
  tone?: "red" | "orange";
  active?: boolean;
  hint?: string;
  onClick: () => void;
}) {
  const box =
    tone === "red"
      ? "border-red-200 bg-red-50 hover:border-red-300"
      : tone === "orange"
        ? "border-orange-200 bg-orange-50 hover:border-orange-300"
        : "border-slate-200 bg-white hover:border-brand-300";
  const text = tone === "red" ? "text-red-800" : tone === "orange" ? "text-orange-800" : "text-slate-900";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`card-hover flex h-full flex-col items-start rounded-xl border p-3 text-left shadow-sm transition-colors ${box} ${
        active ? "border-brand-600 ring-2 ring-brand-600/20" : ""
      }`}
    >
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${text}`}>{formatNumber(value)}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </button>
  );
}

function StockDetail({
  row,
  moves,
  shipments,
  productLabel,
  products,
  canEdit,
  today,
}: {
  row: StockRow;
  moves: StockMoveRow[];
  shipments: ActiveStockShipment[];
  productLabel: string | null;
  products: { code: string; name: string }[];
  canEdit: boolean;
  today: string;
}) {
  const [kind, setKind] = useState<StockMoveKind | null>(null);
  const { item } = row;
  const gap = row.onHand - row.demand;
  return (
    <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm">
      <p className="text-xs text-slate-600">
        {productLabel ? `Produk terkait: ${productLabel}` : "Komponen (tidak terkait produk jual)"}
        {item.product_code && ` · selisih dengan kebutuhan pipeline ${gap > 0 ? "+" : ""}${formatNumber(gap)} ${item.unit}`}
        {item.notes ? ` · ${item.notes}` : ""}
      </p>

      {shipments.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-slate-500">Dalam pengiriman aktif</p>
          <ul className="flex flex-col divide-y divide-slate-200/70">
            {shipments.map((sh) => (
              <li key={sh.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs">
                <span className="min-w-0 text-slate-700">
                  <Link href={`/pengiriman/${sh.shipment.id}`} className="font-mono font-semibold text-brand-700 hover:underline">
                    {sh.shipment.number}
                  </Link>
                  {" · "}
                  {sh.qty ? `${formatNumber(sh.qty)} ${sh.unit || item.unit} · ` : ""}
                  {sh.shipment.purpose}
                  {sh.shipment.receiver_location ? ` → ${sh.shipment.receiver_location}` : ""}
                  <span className="text-slate-500">
                    {sh.stock_move_id
                      ? " (stok sudah dipotong)"
                      : sh.deduct_stock || sh.shipment.lead_id
                        ? " (stok dipotong saat berangkat)"
                        : " (tanpa potong stok)"}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${SHIPMENT_STAGE_STYLE[sh.shipment.stage]}`}>
                  {SHIPMENT_STAGE_LABEL[sh.shipment.stage]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="mb-1 text-xs font-medium text-slate-500">Mutasi terakhir</p>
        {moves.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada mutasi.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-200/70">
            {moves.slice(0, 5).map((m) => (
              <MoveLine key={m.id} m={m} />
            ))}
          </ul>
        )}
      </div>

      {canEdit && item.is_active && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setKind(kind === "in" ? null : "in")} className={SMALL_BTN}>
            + Masuk
          </button>
          <button type="button" onClick={() => setKind(kind === "out" ? null : "out")} className={SMALL_BTN}>
            − Keluar
          </button>
          <button type="button" onClick={() => setKind(kind === "adjust" ? null : "adjust")} className={SMALL_BTN}>
            Stock opname
          </button>
          <Link href={`/pengiriman/baru?stok=${item.id}`} className={SMALL_BTN}>
            + Kirim barang
          </Link>
          <span className="sm:ml-auto">
            <StockItemForm item={item} products={products} />
          </span>
        </div>
      )}
      {!canEdit && item.is_active && (
        <div>
          <Link href={`/pengiriman/baru?stok=${item.id}`} className={SMALL_BTN}>
            + Minta pengiriman barang ini
          </Link>
        </div>
      )}
      {canEdit && !item.is_active && <StockItemForm item={item} products={products} />}
      {kind && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <StockMoveForm key={kind} items={[item]} today={today} initialKind={kind} onDone={() => setKind(null)} />
        </div>
      )}
    </div>
  );
}

// Satu baris mutasi; referensi pengadaan / lead bisa diklik.
export function MoveLine({ m, itemLabel }: { m: StockMoveRow; itemLabel?: string }) {
  const ref = m.reference ? (
    m.request_id ? (
      <Link href={`/pengajuan/${m.request_id}`} className="text-brand-700 hover:underline">
        {m.reference}
      </Link>
    ) : m.shipment_id ? (
      <>
        <Link href={`/pengiriman/${m.shipment_id}`} className="text-brand-700 hover:underline">
          {m.reference}
        </Link>
        {m.lead_id && (
          <>
            {" · "}
            <Link href={`/penjualan/${m.lead_id}`} className="text-brand-700 hover:underline">
              {m.lead?.number ?? "Lead"}
            </Link>
          </>
        )}
      </>
    ) : m.lead_id ? (
      <Link href={`/penjualan/${m.lead_id}`} className="text-brand-700 hover:underline">
        {m.reference}
      </Link>
    ) : (
      m.reference
    )
  ) : null;
  return (
    <li className="flex items-start justify-between gap-3 py-1.5 text-xs">
      <span className="min-w-0 text-slate-600">
        {itemLabel && <span className="font-medium text-slate-900">{itemLabel} · </span>}
        {formatDate(m.moved_on)} · {STOCK_MOVE_LABEL[m.kind]}
        {ref && <> · {ref}</>}
        {m.note ? ` · ${m.note}` : ""}
        {m.actor ? ` · ${m.actor.full_name}` : ""}
      </span>
      <span className={`shrink-0 font-bold tabular-nums ${m.qty < 0 ? "text-red-700" : "text-brand-800"}`}>
        {m.qty > 0 ? "+" : ""}
        {formatNumber(m.qty)}
      </span>
    </li>
  );
}
