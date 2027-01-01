"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatNumber } from "@/lib/format";
import { PRODUCT_TYPE_LABEL, formatPct, productMetrics, type Product, type ProductMetrics } from "@/lib/commission";
import { normalizeText, searchTerms } from "@/lib/search";
import ProductEditor from "./ProductEditor";

const rp = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(n))}`;

type View = "grid" | "table";
type Item = { p: Product; m: ProductMetrics };

const SORTS: { key: string; label: string; value: (i: Item) => number | string; desc?: boolean }[] = [
  { key: "name", label: "Nama (A-Z)", value: (i) => i.p.name.toLowerCase() },
  { key: "updated", label: "Terakhir diperbarui", value: (i) => i.p.updated_at ?? i.p.valid_from, desc: true },
  { key: "price", label: "Harga jual tertinggi", value: (i) => -i.p.price },
  { key: "price_asc", label: "Harga jual terendah", value: (i) => i.p.price },
  { key: "commission", label: "Komisi/unit tertinggi", value: (i) => -i.m.commission },
  { key: "pct", label: "% komisi tertinggi", value: (i) => -i.p.commission_pct },
  { key: "margin", label: "Gross margin tertinggi", value: (i) => -i.m.margin },
  { key: "profit", label: "Profit/unit tertinggi", value: (i) => -i.m.profit },
  { key: "type", label: "Tipe (Satuan dulu)", value: (i) => `${i.p.type === "unit" ? 0 : 1}${i.p.name.toLowerCase()}` },
];

const VIEW_KEY = "produk-view";

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-600">{label}</dt>
      <dd className={`text-right tabular-nums ${strong ? "font-semibold text-slate-900" : ""}`}>{value}</dd>
    </div>
  );
}

function period(p: Product) {
  return `${formatDate(p.valid_from)}${p.valid_to ? ` – ${formatDate(p.valid_to)}` : " – seterusnya"}`;
}

function ProductCard({ p, m, canEdit, today, current }: Item & { canEdit: boolean; today: string; current: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
        current ? "border-slate-200" : "border-dashed border-slate-300 opacity-85"
      } ${open ? "ring-1 ring-brand-200" : "hover:border-brand-300"}`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-4 text-left hover:bg-slate-50/60"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-slate-900">{p.name}</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {PRODUCT_TYPE_LABEL[p.type]}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">Berlaku {period(p)}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span>
              Jual <strong className="tabular-nums text-slate-900">{rp(p.price)}</strong>
            </span>
            <span>
              GM <strong className="tabular-nums text-slate-800">{formatPct(m.margin)}</strong>
            </span>
            <span>
              Komisi <strong className="tabular-nums text-brand-800">{rp(m.commission)}</strong>/unit
            </span>
          </div>
        </div>
        <span
          className="mt-0.5 shrink-0 text-xs text-slate-400"
          aria-hidden
        >
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open && (
        <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3.5">
          {p.bundle_items && <p className="text-sm text-slate-600">Isi: {p.bundle_items}</p>}
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <Row label="Harga jual (excl. VAT)" value={rp(p.price)} strong />
            <Row label="HPP/unit" value={rp(p.hpp)} />
            <Row label="Profit/unit" value={rp(m.profit)} />
            <Row label="Gross margin" value={formatPct(m.margin)} />
            <Row label="% komisi" value={formatPct(p.commission_pct)} />
            <Row label="Komisi standar/unit" value={rp(m.commission)} strong />
            <Row label="Diskon maks" value={formatPct(p.max_discount)} />
            <Row label="Harga minimal" value={rp(m.min_price)} />
            <Row label="Profit di harga minimal" value={rp(m.min_profit)} />
            <Row label="Komisi/unit di harga minimal" value={rp(m.min_commission)} />
            {p.promo_price !== null && <Row label="Harga promo brosur (info)" value={rp(p.promo_price)} />}
          </dl>
          {p.notes && <p className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900">{p.notes}</p>}
          {canEdit && <ProductEditor product={p} today={today} />}
        </div>
      )}
    </div>
  );
}

const TH = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-slate-600";
const TD = "whitespace-nowrap px-3 py-2 text-right tabular-nums";

function ProductTable({ items, current }: { items: Item[]; current: boolean }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className={`overflow-x-auto rounded-2xl border bg-white shadow-sm ${current ? "border-slate-200" : "border-dashed border-slate-300"}`}>
      <table className="min-w-full text-sm">
        <thead className="bg-slate-50">
          <tr>
            <th className={`${TH} min-w-[14rem] sm:min-w-[18rem]`}>Produk</th>
            <th className={TH}>Tipe</th>
            <th className={`${TH} text-right`}>Harga jual</th>
            <th className={`${TH} text-right`}>HPP/unit</th>
            <th className={`${TH} text-right`}>GM</th>
            <th className={`${TH} text-right`}>Komisi/unit</th>
            <th className={TH}>Berlaku</th>
            <th className={`${TH} w-10 text-center`}>Rincian</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map(({ p, m }) => {
            const isOpen = expandedId === p.id;
            return (
              <Fragment key={p.id}>
                <tr
                  onClick={() => setExpandedId(isOpen ? null : p.id)}
                  className={`cursor-pointer transition-colors ${isOpen ? "bg-brand-50/40" : "hover:bg-slate-50"}`}
                >
                  <td className="min-w-[14rem] px-3 py-2.5 font-medium text-slate-900 sm:min-w-[18rem]">
                    <div>{p.name}</div>
                    {p.notes && <span className="mt-0.5 block text-xs font-normal text-orange-800">{p.notes}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {PRODUCT_TYPE_LABEL[p.type]}
                    </span>
                  </td>
                  <td className={`${TD} font-semibold text-slate-900`}>{rp(p.price)}</td>
                  <td className={TD}>{rp(p.hpp)}</td>
                  <td className={TD}>{formatPct(m.margin)}</td>
                  <td className={`${TD} font-semibold text-brand-800`} title={`% komisi: ${formatPct(p.commission_pct)}`}>
                    {rp(m.commission)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">{period(p)}</td>
                  <td className="px-3 py-2.5 text-center text-xs text-slate-500">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`Rincian ${p.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedId(isOpen ? null : p.id);
                      }}
                      className="rounded px-1.5 py-0.5 hover:bg-slate-200/70"
                    >
                      {isOpen ? "▴" : "▾"}
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="bg-slate-50/70">
                    <td colSpan={8} className="px-4 py-3">
                      <div className="flex flex-col gap-2 text-xs">
                        {p.bundle_items && (
                          <p className="text-slate-700">
                            <span className="font-semibold">Isi paket:</span> {p.bundle_items}
                          </p>
                        )}
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-6">
                          <div>
                            <dt className="text-slate-500">Profit/unit</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{rp(m.profit)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">% komisi</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{formatPct(p.commission_pct)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Diskon maks</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{formatPct(p.max_discount)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Harga minimal</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{rp(m.min_price)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Komisi di harga min.</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{rp(m.min_commission)}</dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Promo brosur</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">
                              {p.promo_price !== null ? rp(p.promo_price) : "-"}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Daftar produk: pilihan tampilan Grid / Tabel dan urutan. Tampilan terakhir diingat di browser ini.
export default function ProductBrowser({
  current,
  others,
  canEdit,
  today,
}: {
  current: Product[];
  others: Product[];
  canEdit: boolean;
  today: string;
}) {
  const [view, setView] = useState<View>("grid");
  const [sort, setSort] = useState(SORTS[0].key);
  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | Product["type"]>("all");

  useEffect(() => {
    try {
      const v = window.localStorage.getItem(VIEW_KEY);
      if (v === "grid" || v === "table") setView(v);
    } catch {
      // penyimpanan browser tidak tersedia
    }
  }, []);
  const chooseView = (v: View) => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // abaikan
    }
  };

  const terms = useMemo(() => searchTerms(q), [q]);
  const by = SORTS.find((s) => s.key === sort) ?? SORTS[0];
  const arrange = (list: Product[]): Item[] =>
    list
      .filter((p) => {
        if (typeFilter !== "all" && p.type !== typeFilter) return false;
        if (!terms.length) return true;
        const hay = normalizeText(`${p.code} ${p.name} ${PRODUCT_TYPE_LABEL[p.type]} ${p.bundle_items ?? ""} ${p.notes ?? ""}`);
        return terms.every((t) => hay.includes(t));
      })
      .map((p) => ({ p, m: productMetrics(p) }))
      .sort((a, b) => {
        const x = by.value(a);
        const y = by.value(b);
        if (x === y) return a.p.name.localeCompare(b.p.name);
        const cmp = x < y ? -1 : 1;
        return by.desc ? -cmp : cmp;
      });
  const filteredCurrent = arrange(current);
  const filteredOthers = arrange(others);
  const hasFilter = Boolean(q.trim()) || typeFilter !== "all";

  const section = (items: Item[], isCurrent: boolean) =>
    view === "table" ? (
      <ProductTable items={items} current={isCurrent} />
    ) : (
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {items.map((i) => (
          <ProductCard key={i.p.id} {...i} canEdit={canEdit} today={today} current={isCurrent} />
        ))}
      </div>
    );

  const btn = (v: View, label: string) => (
    <button
      type="button"
      onClick={() => chooseView(v)}
      aria-pressed={view === v}
      className={`px-3 py-2 text-sm font-medium ${view === v ? "bg-brand-800 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-[12rem] flex-1">
          <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
            🔍
          </span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama produk, kode, isi paket, atau catatan…"
            aria-label="Cari produk"
            className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2 pl-9 pr-8 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
              aria-label="Bersihkan pencarian produk"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-1 text-xs font-semibold text-slate-400 hover:text-slate-700"
            >
              ✕
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchableSelect
            value={typeFilter}
            onChange={(v) => setTypeFilter(v as "all" | Product["type"])}
            searchable={false}
            ariaLabel="Filter tipe produk"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            options={[
              { value: "all", label: "Semua tipe" },
              ...(Object.entries(PRODUCT_TYPE_LABEL) as [Product["type"], string][])
                .sort((a, b) => a[1].localeCompare(b[1], "id"))
                .map(([k, lbl]) => ({ value: k, label: lbl })),
            ]}
          />
          <SearchableSelect
            value={sort}
            onChange={setSort}
            searchable={false}
            ariaLabel="Urutkan produk"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            options={SORTS.map((s) => ({ value: s.key, label: `Urut: ${s.label}` }))}
          />
          <div className="flex overflow-hidden rounded-lg ring-1 ring-slate-300">
            {btn("grid", "Grid")}
            {btn("table", "Tabel")}
          </div>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setTypeFilter("all");
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Reset
            </button>
          )}
        </div>
      </div>
      {view === "table" && (
        <p className="-mt-2 text-xs text-slate-500">
          Klik baris untuk melihat rincian profit, diskon maksimal, dan harga minimal.{canEdit ? " Untuk mengubah produk, pindah ke tampilan Grid." : ""}
        </p>
      )}

      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        Berlaku hari ini ({filteredCurrent.length}{hasFilter ? ` dari ${current.length}` : ""})
      </h2>
      {filteredCurrent.length === 0 ? (
        <p className="text-sm text-slate-600">
          {hasFilter ? "Tidak ada produk berlaku yang cocok dengan pencarian/filter." : "Belum ada produk yang berlaku."}
        </p>
      ) : (
        section(filteredCurrent, true)
      )}

      {others.length > 0 && (
        <details open={hasFilter && filteredOthers.length > 0}>
          <summary className="cursor-pointer text-sm font-semibold text-brand-700">
            Versi lain / belum atau sudah tidak berlaku ({filteredOthers.length}{hasFilter ? ` dari ${others.length}` : ""})
          </summary>
          <div className="mt-3">
            {filteredOthers.length === 0 ? (
              <p className="text-sm text-slate-600">Tidak ada versi lain yang cocok dengan pencarian/filter.</p>
            ) : (
              section(filteredOthers, false)
            )}
          </div>
        </details>
      )}
    </div>
  );
}
