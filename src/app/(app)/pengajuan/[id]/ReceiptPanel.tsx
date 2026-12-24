"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import RupiahInput from "@/components/requests/RupiahInput";
import { formatDate, formatNumber } from "@/lib/format";
import type { ReceivedItems } from "@/lib/requests";
import { recordProcurementReceipt } from "../actions";
import { projectStockLabel, validStockQty, type ProjectStockChoice } from "@/lib/procurement-receipt";

// Catat barang pengadaan yang diterima ke Stok / Aset (migrasi 034) atau stok proyek (migrasi 081, audit I-13).

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const PRIMARY = "bg-brand-700 text-white hover:bg-brand-800";
const NEUTRAL = "border border-slate-300 text-slate-700 hover:bg-slate-100";

type Target = "stock" | "project_stock" | "asset" | "none";

type Line = {
  target: Target;
  qty: number;
  item_id: string;
  project_item_id: string;
  stock_qty: number; // stok proyek: jumlah di satuan stok proyek
  name: string;
  category: string;
  value_each: number;
  location: string;
};

const TARGETS: { value: Target; label: string; hint: string }[] = [
  { value: "stock", label: "Masuk stok", hint: "Barang untuk dijual / dipasang" },
  { value: "project_stock", label: "Stok proyek", hint: "Bahan baku proyek" },
  { value: "asset", label: "Jadi aset", hint: "Dipakai perusahaan" },
  { value: "none", label: "Jasa / habis pakai", hint: "Tidak dicatat" },
];

export function ReceiptForm({
  id,
  title,
  quantity,
  unit,
  unitPrice,
  stockItems,
  projectStock,
  preferProject,
  categories,
  today,
}: {
  id: string;
  title: string;
  quantity: number;
  unit: string;
  unitPrice: number | null;
  stockItems: { id: string; code: string; name: string; unit: string }[];
  projectStock: ProjectStockChoice[]; // bahan baku proyek (pilihan "Stok proyek")
  preferProject: boolean; // pengajuan dibebankan ke proyek yang punya bahan baku: mulai dari "Stok proyek"
  categories: Record<string, string>;
  today: string;
}) {
  const router = useRouter();
  const blank = (target: Target, qty: number): Line => ({
    target,
    qty,
    item_id: "",
    project_item_id: "",
    stock_qty: qty,
    name: title,
    category: "other",
    value_each: unitPrice ?? 0,
    location: "",
  });
  const [lines, setLines] = useState<Line[]>([blank(preferProject ? "project_stock" : "stock", quantity)]);
  const [receivedOn, setReceivedOn] = useState(today);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [lastAddedIdx, setLastAddedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (lastAddedIdx === null) return;
    const t = setTimeout(() => setLastAddedIdx(null), 950);
    return () => clearTimeout(t);
  }, [lastAddedIdx]);
  const total = lines.reduce((s, l) => s + (l.qty || 0), 0);
  const update = (i: number, patch: Partial<Line>) => setLines((list) => list.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    setError("");
    if (total !== quantity) return setError(`Total yang dibagi harus ${formatNumber(quantity)} ${unit}.`);
    for (const l of lines) {
      if (l.target === "stock" && !l.item_id) return setError("Pilih barang stok untuk baris Masuk stok.");
      if (l.target === "asset" && !l.name.trim()) return setError("Nama aset wajib diisi.");
      if (l.target === "project_stock" && !l.project_item_id) return setError("Pilih bahan stok proyek untuk baris Stok proyek.");
      if (l.target === "project_stock" && !validStockQty(l.stock_qty)) {
        return setError("Jumlah masuk stok proyek harus lebih dari 0 (maks. 3 angka di belakang koma).");
      }
    }
    setPending(true);
    const res = await recordProcurementReceipt(
      id,
      lines.map((l) =>
        l.target === "stock"
          ? { target: "stock", item_id: l.item_id, qty: l.qty }
          : l.target === "asset"
            ? { target: "asset", name: l.name, category: l.category, qty: l.qty, value_each: l.value_each || null, location: l.location }
            : l.target === "project_stock"
              ? { target: "project_stock", item_id: l.project_item_id, qty: l.qty, stock_qty: l.stock_qty }
              : { target: "none", qty: l.qty },
      ),
      receivedOn,
    );
    setPending(false);
    if (!res.ok) return setError(res.message);
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border-2 border-brand-600/40 bg-white p-4">
      <div>
        <h2 className="font-semibold text-slate-900">Catat barang ke Stok / Aset / Stok proyek</h2>
        <p className="text-sm text-slate-600">
          {title} · {formatNumber(quantity)} {unit} diterima
          {unitPrice !== null && ` · harga satuan Rp${formatNumber(unitPrice)} (vendor terpilih)`}. Jumlah boleh dibagi, mis.
          sebagian masuk stok dan sebagian jadi aset. Tahap Selesai baru bisa dipilih setelah ini.
        </p>
      </div>

      {lines.map((l, i) => (
        <fieldset
          key={i}
          className={`flex flex-col gap-2 rounded-xl border border-slate-200 p-3 ${
            lastAddedIdx === i ? "anim-page-in anim-flash" : ""
          }`}
        >
          <legend className="sr-only">Baris {i + 1}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TARGETS.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => update(i, { target: t.value })}
                aria-pressed={l.target === t.value}
                className={`rounded-lg px-2 py-2 text-left text-sm ${
                  l.target === t.value ? "border-2 border-brand-600 bg-brand-50 text-brand-900" : "border border-slate-300 text-slate-700"
                }`}
              >
                <span className="block font-semibold">{t.label}</span>
                <span className="hidden text-xs text-slate-500 sm:block">{t.hint}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_120px]">
            {l.target === "stock" && (
              <div className={labelClass}>
                <span>Barang stok</span>
                <SearchableSelect
                  ariaLabel="Barang stok"
                  placeholder="Pilih barang"
                  searchPlaceholder="Cari barang stok…"
                  value={l.item_id}
                  onChange={(v) => update(i, { item_id: v })}
                  className={inputClass}
                  options={[
                    { value: "", label: "Pilih barang" },
                    ...stockItems.map((s) => ({ value: s.id, label: `${s.code} · ${s.name} (${s.unit})` })),
                  ]}
                />
                {stockItems.length === 0 && (
                  <span className="text-xs font-normal text-slate-500">
                    Belum ada barang stok. Tambahkan dulu di{" "}
                    <Link href="/stok" className="text-brand-700 hover:underline">
                      halaman Stok
                    </Link>
                    .
                  </span>
                )}
              </div>
            )}
            {l.target === "project_stock" && (
              <div className={labelClass}>
                <span>Bahan baku proyek</span>
                <SearchableSelect
                  ariaLabel="Bahan baku proyek"
                  placeholder="Pilih bahan"
                  searchPlaceholder="Cari bahan baku…"
                  value={l.project_item_id}
                  onChange={(v) => update(i, { project_item_id: v })}
                  className={inputClass}
                  options={[
                    { value: "", label: "Pilih bahan" },
                    ...projectStock.map((s) => ({ value: s.id, label: projectStockLabel(s) })),
                  ]}
                />
                {projectStock.length === 0 && (
                  <span className="text-xs font-normal text-slate-500">
                    Belum ada bahan baku proyek. Tambahkan dulu di Project Management {">"} Dashboard realisasi {">"} Stok.
                  </span>
                )}
              </div>
            )}
            {l.target === "asset" && (
              <label className={labelClass}>
                Nama aset
                <input type="text" value={l.name} onChange={(e) => update(i, { name: e.target.value })} className={inputClass} />
              </label>
            )}
            {l.target === "none" && <p className="self-end pb-2 text-sm text-slate-500">Tidak menambah stok atau aset.</p>}
            <label className={labelClass}>
              Jumlah
              <input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={l.qty || ""}
                onChange={(e) => {
                  const qty = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                  // Jumlah stok proyek ikut berubah selama belum diubah sendiri (mis. 10 sak -> 250 kg).
                  update(i, l.stock_qty === l.qty ? { qty, stock_qty: qty } : { qty });
                }}
                className={inputClass}
              />
            </label>
          </div>
          {l.target === "project_stock" && (
            <label className={`anim-fade-in ${labelClass} sm:max-w-xs`}>
              <span>
                Masuk stok proyek sebanyak ({projectStock.find((p) => p.id === l.project_item_id)?.unit ?? "satuan stok"})
              </span>
              <input
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={l.stock_qty || ""}
                onChange={(e) => update(i, { stock_qty: Math.max(0, Number(e.target.value) || 0) })}
                className={inputClass}
              />
              <span className="text-xs font-normal text-slate-500">
                Isi dalam satuan stok proyek, mis. 10 sak pakan × 25 kg = 250 kg. Tercatat sebagai Bahan masuk.
              </span>
            </label>
          )}
          {l.target === "asset" && (
            <div className="anim-fade-in grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className={labelClass}>
                <span>Kategori</span>
                <SearchableSelect
                  ariaLabel="Kategori"
                  searchable={false}
                  value={l.category}
                  onChange={(v) => update(i, { category: v })}
                  className={inputClass}
                  options={Object.entries(categories).map(([k, v]) => ({ value: k, label: v }))}
                />
              </div>
              <div className={labelClass}>
                <label htmlFor={`asset-value-${i}`}>Nilai per unit (Rp)</label>
                <RupiahInput id={`asset-value-${i}`} value={l.value_each} onChange={(n) => update(i, { value_each: n })} />
              </div>
              <label className={labelClass}>
                <span>
                  Lokasi <span className="font-normal text-slate-500">(boleh kosong)</span>
                </span>
                <input type="text" value={l.location} onChange={(e) => update(i, { location: e.target.value })} className={inputClass} />
              </label>
            </div>
          )}
          {lines.length > 1 && (
            <button
              type="button"
              onClick={() => setLines((list) => list.filter((_, j) => j !== i))}
              className="self-start text-sm text-red-700 hover:underline"
            >
              Hapus baris
            </button>
          )}
        </fieldset>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            const nextIdx = lines.length;
            setLines((list) => [...list, blank("asset", Math.max(0, quantity - total))]);
            setLastAddedIdx(nextIdx);
          }}
          className={`rounded-lg px-3 py-2 text-sm font-medium ${NEUTRAL}`}
        >
          + Bagi ke tujuan lain
        </button>
        <p className={`text-sm font-medium ${total === quantity ? "text-brand-700" : "text-orange-700"}`}>
          Total {formatNumber(total)} dari {formatNumber(quantity)} {unit}
        </p>
      </div>

      <label className={`${labelClass} sm:max-w-xs`}>
        Tanggal barang diterima
        <input type="date" max={today} value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} className={inputClass} />
      </label>

      {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button
        type="button"
        disabled={pending}
        onClick={save}
        className={`self-start rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60 ${PRIMARY}`}
      >
        {pending ? "Menyimpan..." : "Simpan ke Stok / Aset"}
      </button>
    </section>
  );
}

// Ringkasan setelah dicatat: tujuan barang + tautan ke aset yang dibuat.
export function ReceiptSummary({
  received,
  assets,
}: {
  received: ReceivedItems;
  assets: { id: string; code: string | null; name: string }[];
}) {
  const label = { stock: "Masuk stok", project_stock: "Stok proyek", asset: "Aset baru", none: "Jasa / habis pakai" } as const;
  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold text-slate-900">Barang sudah dicatat</h2>
      <p className="text-xs text-slate-500">Diterima {formatDate(received.received_on)}</p>
      <ul className="flex flex-col gap-1 text-sm">
        {received.lines.map((l, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span>
              {label[l.target]}
              {l.target !== "none" && `: ${l.label}`}
            </span>
            <span className="tabular-nums font-semibold">×{formatNumber(l.qty)}</span>
          </li>
        ))}
      </ul>
      {assets.length > 0 && (
        <div className="flex flex-wrap gap-2 text-sm">
          {assets.map((a, i) => (
            <Link key={a.id} href={`/aset/${a.id}`} className="rounded-full bg-brand-50 px-3 py-1 text-brand-800 hover:bg-brand-100">
              {a.code ?? `Aset ${i + 1} (belum ada kode)`}
            </Link>
          ))}
        </div>
      )}
      {received.lines.some((l) => l.target === "project_stock") && (
        <Link href="/projects/dashboard" className="text-sm font-medium text-brand-700 hover:underline">
          Lihat stok proyek di Dashboard realisasi
        </Link>
      )}
      {received.lines.some((l) => l.target === "stock") && (
        <Link href="/stok" className="text-sm font-medium text-brand-700 hover:underline">
          Lihat di halaman Stok
        </Link>
      )}
    </section>
  );
}
