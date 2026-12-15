"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Highlight from "@/components/Highlight";
import { formatDate, formatNumber } from "@/lib/format";
import { normalizeText, searchTerms } from "@/lib/search";
import { STOCK_MOVE_LABEL, stockCondition, type StockMoveKind, type StockRow } from "@/lib/sales";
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
};

type Filter = "all" | "attention" | "product" | "component" | "inactive";

const CHIP = "rounded-full px-3 py-1.5 text-sm font-medium";
const CHIP_ON = "bg-brand-800 text-white";
const CHIP_OFF = "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50";
const SMALL_BTN = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100";

export default function StockList({
  rows,
  moves,
  activeShipments = [],
  products,
  canEdit,
  today,
}: {
  rows: StockRow[];
  moves: StockMoveRow[];
  activeShipments?: ActiveStockShipment[];
  products: { code: string; name: string }[];
  canEdit: boolean;
  today: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const terms = searchTerms(query);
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

  const active = rows.filter((r) => r.item.is_active);
  const count = {
    all: active.length,
    attention: active.filter((r) => stockCondition(r).attention).length,
    product: active.filter((r) => r.item.product_code).length,
    component: active.filter((r) => !r.item.product_code).length,
    inactive: rows.length - active.length,
  };
  const shown = rows.filter((r) => {
    const ok =
      filter === "inactive"
        ? !r.item.is_active
        : r.item.is_active &&
          (filter === "all" ||
            (filter === "attention" && stockCondition(r).attention) ||
            (filter === "product" && !!r.item.product_code) ||
            (filter === "component" && !r.item.product_code));
    if (!ok) return false;
    if (!terms.length) return true;
    const hay = normalizeText(`${r.item.code} ${r.item.name} ${productName.get(r.item.product_code ?? "") ?? ""}`);
    return terms.every((t) => hay.includes(t));
  });

  const chips: [Filter, string][] = [
    ["all", `Semua (${count.all})`],
    ["attention", `Perlu perhatian (${count.attention})`],
    ["product", `Produk jual (${count.product})`],
    ["component", `Komponen (${count.component})`],
  ];
  if (count.inactive) chips.push(["inactive", `Tidak dipakai (${count.inactive})`]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {chips.map(([f, label]) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`${CHIP} ${filter === f ? CHIP_ON : CHIP_OFF}`}>
            {label}
          </button>
        ))}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari kode atau nama barang"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand-600 sm:ml-auto sm:w-56"
        />
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          {rows.length === 0
            ? `Belum ada barang stok.${canEdit ? " Tambahkan lewat tombol + Barang stok." : ""}`
            : "Tidak ada barang yang cocok."}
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
