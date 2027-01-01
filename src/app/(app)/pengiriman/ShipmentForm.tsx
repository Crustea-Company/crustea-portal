"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import DatePreview from "@/components/DatePreview";
import SearchableSelect, { type SelectOption } from "@/components/SearchableSelect";
import RupiahInput from "@/components/requests/RupiahInput";
import { formatNumber } from "@/lib/format";
import { ASSET_STATUS_LABEL } from "@/lib/sales";
import {
  ITEM_UNITS,
  PAID_BY_LABEL,
  SHIPMENT_STAGE_LABEL,
  findRates,
  isShippableAssetStatus,
  stockShortage,
  type PaidBy,
  type ShipmentItem,
  type ShipmentOption,
  type ShippingRate,
} from "@/lib/shipments";
import type { AssetChoice, LeadChoice, StockChoice } from "@/lib/shipments-data";
import { saveShipment, type ShipmentInput } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const hintClass = "font-normal text-slate-500";
const SMALL =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100";

export type BookEntry = { name: string; detail: string | null };

export type ShipmentFormProps = {
  initial: ShipmentInput;
  id?: string;
  optionsLocked?: boolean; // ongkir sudah disetujui
  departed?: boolean; // sudah Dalam perjalanan / Diterima: stok tidak dipotong otomatis lagi
  // TechOps/F&A/admin (canManageStock): boleh menandai "Kurangi stok" dan menautkan aset (dijaga database, migrasi 055).
  canLinkStockAssets?: boolean;
  contacts: BookEntry[];
  locations: BookEntry[];
  rates: ShippingRate[];
  assets: AssetChoice[];
  stockItems: StockChoice[];
  leads: LeadChoice[]; // hanya lead yang sudah closing
  projects: { id: string; number: string; name: string }[];
};

const emptyItem = (): ShipmentItem => ({
  name: "",
  qty: 1,
  unit: "Unit",
  asset_id: null,
});
const emptyOption = (): ShipmentOption => ({
  courier: "",
  service: "",
  price: 0,
  eta: "",
  note: "",
});

export default function ShipmentForm({
  initial,
  id,
  optionsLocked,
  departed = false,
  canLinkStockAssets = false,
  contacts,
  locations,
  rates,
  assets,
  stockItems,
  leads,
  projects,
}: ShipmentFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<ShipmentInput>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const set = (p: Partial<ShipmentInput>) => setForm((f) => ({ ...f, ...p }));
  const contactBy = useMemo(
    () => new Map(contacts.map((c) => [c.name.trim().toLowerCase(), c.detail])),
    [contacts],
  );
  const locationBy = useMemo(
    () =>
      new Map(locations.map((c) => [c.name.trim().toLowerCase(), c.detail])),
    [locations],
  );
  const assetBy = useMemo(
    () => new Map(assets.map((a) => [a.id, a])),
    [assets],
  );
  const stockBy = useMemo(
    () => new Map(stockItems.map((x) => [x.id, x])),
    [stockItems],
  );
  const sortedLeads = useMemo(
    () =>
      [...leads].sort(
        (a, b) =>
          b.number.localeCompare(a.number, "id", { numeric: true }) ||
          a.customer.localeCompare(b.customer, "id"),
      ),
    [leads],
  );
  const leadBy = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const lead = form.lead_id ? leadBy.get(form.lead_id) : undefined;

  // Lead dipilih: isi keperluan, penerima, dan alat (bila masih kosong) dari lead; kiriman lead tidak memotong stok.
  function pickLead(leadId: string) {
    const l = leadBy.get(leadId);
    setForm((f) => {
      const blankItems = f.items.every((it) => !it.name.trim());
      return {
        ...f,
        lead_id: leadId,
        purpose: f.purpose || (l ? `${l.number} · ${l.customer}` : ""),
        receiver_name: f.receiver_name || l?.customer || "",
        receiver_phone: f.receiver_phone || l?.contact || "",
        receiver_location: f.receiver_location || l?.location || "",
        items: (l && blankItems ? l.items : f.items).map((it) => ({
          ...it,
          deduct_stock: leadId && !it.stock_move_id ? false : it.deduct_stock,
        })),
      };
    });
  }

  // Sumber alat: "" = lainnya, "stock:<id>" = barang stok, "asset:<id>" = aset Crustea.
  function pickSource(i: number, value: string) {
    const [kind, sid] = value.split(":");
    const it = form.items[i];
    if (kind === "stock") {
      const x = stockBy.get(sid);
      setItem(i, {
        stock_item_id: sid,
        asset_id: null,
        name: it.name || x?.name || "",
        unit: it.unit || x?.unit || "Unit",
      });
    } else if (kind === "asset") {
      const a = assetBy.get(sid);
      setItem(i, {
        asset_id: sid,
        stock_item_id: null,
        deduct_stock: false,
        name: it.name || a?.name || "",
      });
    } else {
      setItem(i, { asset_id: null, stock_item_id: null, deduct_stock: false });
    }
  }

  // Nama dari buku alamat: isi no. HP / alamat yang masih kosong.
  function pickContact(side: "sender" | "receiver", name: string) {
    const detail = contactBy.get(name.trim().toLowerCase());
    setForm((f) => ({
      ...f,
      [`${side}_name`]: name,
      [`${side}_phone`]: f[`${side}_phone`] || detail || "",
    }));
  }
  function pickLocation(side: "sender" | "receiver", name: string) {
    const detail = locationBy.get(name.trim().toLowerCase());
    setForm((f) => ({
      ...f,
      [`${side}_location`]: name,
      [`${side}_address`]: f[`${side}_address`] || detail || "",
    }));
  }
  const setItem = (i: number, p: Partial<ShipmentItem>) =>
    setForm((f) => ({
      ...f,
      items: f.items.map((it, j) => (j === i ? { ...it, ...p } : it)),
    }));
  const setOption = (i: number, p: Partial<ShipmentOption>) =>
    setForm((f) => ({
      ...f,
      options: f.options.map((o, j) => (j === i ? { ...o, ...p } : o)),
    }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setPending(true);
    const res = await saveShipment(form, id ?? null);
    if (!res.ok) {
      setPending(false);
      return setError(res.message);
    }
    router.push(`/pengiriman/${res.id}`);
    router.refresh();
  }

  const party = (side: "sender" | "receiver", title: string) => (
    <fieldset className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-900">
        {title}
      </legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className={labelClass}>
          Nama
          <input
            type="text"
            list="book-contacts"
            autoComplete="off"
            value={form[`${side}_name`]}
            onChange={(e) => pickContact(side, e.target.value)}
            placeholder="Pilih atau ketik nama"
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          No. HP
          <input
            type="text"
            inputMode="tel"
            value={form[`${side}_phone`]}
            onChange={(e) => set({ [`${side}_phone`]: e.target.value })}
            placeholder="08…"
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Lokasi
          <input
            type="text"
            list="book-locations"
            autoComplete="off"
            value={form[`${side}_location`]}
            onChange={(e) => pickLocation(side, e.target.value)}
            placeholder={
              side === "sender"
                ? "mis. Workshop Vendor Surabaya / Workshop Tangerang"
                : "mis. Tambak Indramayu / alamat customer"
            }
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Alamat lengkap
          <input
            type="text"
            value={form[`${side}_address`]}
            onChange={(e) => set({ [`${side}_address`]: e.target.value })}
            placeholder="Jalan, desa, kecamatan, kota"
            className={inputClass}
          />
        </label>
      </div>
    </fieldset>
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <datalist id="book-contacts">
        {contacts.map((c) => (
          <option key={c.name} value={c.name}>
            {c.detail ?? ""}
          </option>
        ))}
      </datalist>
      <datalist id="book-locations">
        {locations.map((c) => (
          <option key={c.name} value={c.name}>
            {c.detail ?? ""}
          </option>
        ))}
      </datalist>

      <label className={labelClass}>
        <span>
          Keperluan{" "}
          <span className={hintClass}>
            (mis. Pesanan Gracielia, Pameran DKP Jateng, Kembalikan ke workshop)
          </span>
        </span>
        <input
          type="text"
          required
          value={form.purpose}
          onChange={(e) => set({ purpose: e.target.value })}
          className={inputClass}
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-start">
        <div className={labelClass}>
          <span>
            Lead penjualan{" "}
            <span className={hintClass}>(closing, opsional)</span>
          </span>
          <SearchableSelect
            ariaLabel="Lead penjualan"
            value={form.lead_id}
            onChange={pickLead}
            searchPlaceholder="Cari lead penjualan…"
            className={inputClass}
            options={[
              { value: "", label: "Tidak terkait penjualan" },
              ...sortedLeads.map((l) => ({
                value: l.id,
                label: `${l.number} · ${l.customer} · ${l.stageLabel}`,
              })),
            ]}
          />
          {lead && !lead.paid && (
            <span className="rounded-lg bg-brand-50 px-2 py-1 text-xs font-normal text-brand-900">
              Lead ini belum Lunas (Closing / DP). Pengiriman tetap boleh
              diproses; setelah barang diterima customer, Sales menindaklanjuti
              pelunasan.
            </span>
          )}
        </div>
        <div className={labelClass}>
          <span>
            Proyek <span className={hintClass}>(opsional)</span>
          </span>
          <SearchableSelect
            ariaLabel="Proyek"
            value={form.project_id}
            onChange={(v) => set({ project_id: v })}
            searchPlaceholder="Cari proyek…"
            className={inputClass}
            options={[
              { value: "", label: "Tidak terkait proyek" },
              ...projects.map((p) => ({
                value: p.id,
                label: `${p.number} · ${p.name}`,
              })),
            ]}
          />
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-slate-700">
          Alat yang dikirim{" "}
          <span className={hintClass}>
            (pilih sumbernya: barang stok, aset Crustea, atau lainnya)
          </span>
        </legend>
        {form.items.map((it, i) => {
          const selectedStock = it.stock_item_id ? stockBy.get(it.stock_item_id) : undefined;
          const selectedAsset = it.asset_id ? assetBy.get(it.asset_id) : undefined;
          const isLeadProduct = Boolean(
            lead && selectedStock?.product_code && lead.productCodes.includes(selectedStock.product_code),
          );
          const willDeduct =
            !it.stock_move_id &&
            !departed &&
            ((isLeadProduct && !lead?.workOrderDone) || !!it.deduct_stock);
          const shortage = selectedStock && willDeduct ? stockShortage(it.qty, selectedStock.onHand) : 0;
          const assetOptions = assets.filter(
            (a) => (canLinkStockAssets && isShippableAssetStatus(a.status)) || a.id === it.asset_id,
          );
          return (
            <div
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[minmax(0,1fr)_5rem_6rem]"
            >
              <input
                type="text"
                value={it.name}
                onChange={(e) => setItem(i, { name: e.target.value })}
                placeholder="Nama alat, mis. EBII, Mini Aerator"
                aria-label={`Alat ${i + 1}`}
                className={`${inputClass} col-span-2 sm:col-span-1`}
              />
              <input
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={it.qty ?? ""}
                onChange={(e) =>
                  setItem(i, {
                    qty: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                disabled={!!it.stock_move_id || (!canLinkStockAssets && !!it.deduct_stock)}
                aria-label={`Jumlah alat ${i + 1}`}
                placeholder="Jml"
                className={inputClass}
              />
              <SearchableSelect
                value={it.unit ?? ""}
                onChange={(v) => setItem(i, { unit: v })}
                ariaLabel={`Satuan alat ${i + 1}`}
                searchable={false}
                className={inputClass}
                options={[...new Set([...ITEM_UNITS, it.unit ?? ""])]
                  .filter(Boolean)
                  .map((u) => ({ value: u, label: u }))}
              />
              <div className="col-span-2 flex flex-col gap-1 sm:col-span-3">
                <div className="flex items-center gap-2">
                  <SearchableSelect
                    value={
                      it.stock_item_id
                        ? `stock:${it.stock_item_id}`
                        : it.asset_id
                          ? `asset:${it.asset_id}`
                          : ""
                    }
                    onChange={(v) => pickSource(i, v)}
                    disabled={!!it.stock_move_id || (!canLinkStockAssets && !!it.deduct_stock)}
                    ariaLabel={`Sumber alat ${i + 1}`}
                    searchPlaceholder="Cari barang stok atau aset…"
                    className={`${inputClass} min-w-0 flex-1 text-sm`}
                    options={[
                      { value: "", label: "Sumber: lainnya (tanpa stok/aset)" },
                      ...stockItems.map(
                        (x): SelectOption => ({
                          value: `stock:${x.id}`,
                          label: `${x.code} · ${x.name} (stok: ${formatNumber(x.onHand)} ${x.unit})`,
                          group: "Barang stok",
                        }),
                      ),
                      ...assetOptions.map(
                        (a): SelectOption => ({
                          value: `asset:${a.id}`,
                          label: `${a.code ?? "Belum ada kode"} · ${a.name}${a.status !== "registered" ? ` [${ASSET_STATUS_LABEL[a.status]}]` : ""}${a.location ? ` · ${a.location}` : ""}${a.activeShipment ? ` (sedang dikirim di ${a.activeShipment.number})` : ""}`,
                          group: "Aset Crustea",
                        }),
                      ),
                    ]}
                  />
                  {form.items.length > 1 && !it.stock_move_id && (
                    <button
                      type="button"
                      onClick={() =>
                        set({ items: form.items.filter((_, j) => j !== i) })
                      }
                      className="shrink-0 px-1 text-sm font-medium text-red-700 hover:underline"
                    >
                      Hapus
                    </button>
                  )}
                </div>
                {selectedAsset && (
                  <>
                    <span className="text-xs text-slate-500">
                      Saat kiriman diterima: lokasi &amp; penerima aset ikut pindah, status Terdaftar otomatis menjadi
                      Ditempatkan (atau Rusak bila kondisi Rusak berat).
                    </span>
                    {selectedAsset.activeShipment && (
                      <span className="rounded-lg bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900">
                        Perhatian: aset ini sedang terdaftar di pengiriman aktif {selectedAsset.activeShipment.number} (
                        {SHIPMENT_STAGE_LABEL[selectedAsset.activeShipment.stage]}).
                      </span>
                    )}
                  </>
                )}
                {it.stock_item_id && (
                  <>
                    {it.stock_move_id ? (
                      <span className="text-xs text-slate-500">
                        Stok sudah dipotong saat berangkat: jumlah dan barang stok terkunci. Bila jumlah yang dikirim
                        berbeda, TechOps/F&amp;A mencatat penyesuaian di menu Stok.
                      </span>
                    ) : departed && !it.deduct_stock && !isLeadProduct ? (
                      <span className="text-xs text-slate-500">
                        Kiriman sudah berangkat: stok tidak dipotong otomatis lagi. Bila barang ini keluar dari stok,
                        TechOps/F&amp;A mencatatnya di menu Stok.
                      </span>
                    ) : isLeadProduct ? (
                      <span className="text-xs text-slate-600">
                        {lead?.workOrderDone
                          ? "Kiriman penjualan (Work order sudah berjalan): stok tidak dipotong dua kali bila sudah keluar saat Work order."
                          : "Kiriman penjualan: stok produk ini otomatis berkurang saat kiriman masuk Dalam perjalanan (saat Work order nanti tidak dipotong dua kali)."}
                      </span>
                    ) : !canLinkStockAssets ? (
                      <span className="text-xs text-slate-500">
                        {it.deduct_stock
                          ? "Stok dipotong saat dikirim (ditandai TechOps/F&A): jumlah dan barang stok terkunci."
                          : "Bila barang ini keluar dari stok (sampel, hibah, ganti unit), minta TechOps/F&A menandai Kurangi stok."}
                      </span>
                    ) : (
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={!!it.deduct_stock}
                          onChange={(e) =>
                            setItem(i, { deduct_stock: e.target.checked })
                          }
                          className="h-4 w-4 accent-brand-700"
                        />
                        Kurangi stok saat dikirim (sampel, hibah, ganti unit; bukan pindah gudang / pameran)
                      </label>
                    )}
                    {selectedStock && !it.stock_move_id && shortage > 0 && (
                      <span className="rounded-lg bg-orange-50 px-2 py-1 text-xs font-medium text-orange-900">
                        Stok tercatat saat ini {formatNumber(selectedStock.onHand)} {selectedStock.unit} (kurang{" "}
                        {formatNumber(shortage)} {selectedStock.unit}). Pengiriman tetap bisa dilanjutkan, tetapi stok
                        akan tercatat minus dan TechOps/F&amp;A akan dinotifikasi.
                      </span>
                    )}
                    {selectedStock && !it.stock_move_id && shortage === 0 && willDeduct && (
                      <span className="text-xs text-brand-800">
                        Stok tersedia saat ini: {formatNumber(selectedStock.onHand)} {selectedStock.unit}.
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => set({ items: [...form.items, emptyItem()] })}
          className={`self-start ${SMALL}`}
        >
          + Tambah alat
        </button>
      </fieldset>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          Berat
          <input
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            value={form.weight ?? ""}
            onChange={(e) =>
              set({
                weight: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            className={inputClass}
          />
        </label>
        <div className={labelClass}>
          <span>Satuan berat</span>
          <SearchableSelect
            ariaLabel="Satuan berat"
            searchable={false}
            value={form.weight_unit}
            onChange={(v) => set({ weight_unit: v as "kg" | "koli" })}
            className={inputClass}
            options={[
              { value: "kg", label: "kg" },
              { value: "koli", label: "koli" },
            ]}
          />
        </div>
        <label className={`${labelClass} col-span-2 sm:col-span-1`}>
          <span>
            Rencana kirim <span className={hintClass}>(opsional)</span>
          </span>
          <input
            type="date"
            value={form.ship_date}
            onChange={(e) => set({ ship_date: e.target.value })}
            className={inputClass}
          />
          <DatePreview value={form.ship_date} compact />
        </label>
      </div>

      {party("sender", "Pengirim / titik jemput (gudang Crustea atau workshop vendor)")}
      {party("receiver", "Penerima (customer / lokasi tujuan)")}

      <fieldset className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
        <legend className="px-1 text-sm font-semibold text-slate-900">
          Penanggung ongkir
        </legend>
        <div className="flex flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:gap-4">
          {(["finance", "employee", "customer"] as PaidBy[]).map((key) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="radio"
                name="paid_by"
                disabled={optionsLocked && !canLinkStockAssets}
                checked={(form.paid_by ?? "") === key}
                onChange={() => set({ paid_by: key })}
                className="h-4 w-4 accent-brand-700"
              />
              <span>{PAID_BY_LABEL[key]}</span>
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-500">
          {form.paid_by === "customer"
            ? "Ongkir ditanggung customer: tidak perlu persetujuan ongkir F&A. Operasional/TechOps menginfokan biaya ongkir ke Sales/customer dan langsung booking (target SLA 1×24 jam)."
            : "Ongkir ditanggung perusahaan (F&A langsung atau ditalangi karyawan): ajukan opsi ongkir di bawah untuk disetujui F&A."}
        </p>
      </fieldset>

      {optionsLocked ? (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          Opsi ongkir terkunci karena sudah disetujui F&A.
        </p>
      ) : (
        <fieldset className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
          <legend className="px-1 text-sm font-semibold text-slate-900">
            Opsi ongkir{" "}
            <span className={hintClass}>
              (cari yang ekonomis, ajukan minimal 2 ke F&A)
            </span>
          </legend>
          <RateFinder
            rates={rates}
            onPick={(o) =>
              set({
                options: [
                  ...form.options.filter((x) => x.courier.trim()),
                  o,
                ].slice(0, 6),
              })
            }
          />
          {form.options.map((o, i) => (
            <div
              key={i}
              className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-[1fr_1fr_10rem_5rem_auto]"
            >
              <input
                type="text"
                value={o.courier}
                onChange={(e) => setOption(i, { courier: e.target.value })}
                placeholder="Ekspedisi / travel"
                aria-label={`Ekspedisi opsi ${i + 1}`}
                className={inputClass}
              />
              <input
                type="text"
                value={o.service}
                onChange={(e) => setOption(i, { service: e.target.value })}
                placeholder="Layanan"
                aria-label={`Layanan opsi ${i + 1}`}
                className={inputClass}
              />
              <RupiahInput
                id={`opt-price-${i}`}
                value={o.price}
                onChange={(n) => setOption(i, { price: n })}
              />
              <input
                type="text"
                value={o.eta}
                onChange={(e) => setOption(i, { eta: e.target.value })}
                placeholder="Hari"
                aria-label={`Estimasi hari opsi ${i + 1}`}
                className={inputClass}
              />
              <button
                type="button"
                onClick={() =>
                  set({ options: form.options.filter((_, j) => j !== i) })
                }
                className="text-sm font-medium text-red-700 hover:underline"
              >
                Hapus
              </button>
              <input
                type="text"
                value={o.note}
                onChange={(e) => setOption(i, { note: e.target.value })}
                placeholder="Catatan (mis. ada pick up, tarif per kg min. 10 kg)"
                aria-label={`Catatan opsi ${i + 1}`}
                className={`${inputClass} col-span-2 text-sm sm:col-span-5`}
              />
            </div>
          ))}
          {form.options.length < 6 && (
            <button
              type="button"
              onClick={() => set({ options: [...form.options, emptyOption()] })}
              className={`self-start ${SMALL}`}
            >
              + Opsi manual
            </button>
          )}
        </fieldset>
      )}

      <label className={labelClass}>
        <span>
          Catatan{" "}
          <span className={hintClass}>
            (packing, foto packing, komponen yang dipisah, dll.)
          </span>
        </span>
        <textarea
          rows={3}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
          className={inputClass}
        />
      </label>

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending
          ? "Menyimpan..."
          : id
            ? "Simpan perubahan"
            : form.paid_by === "customer"
              ? "Simpan permintaan pengiriman"
              : "Kirim permintaan ke F&A"}
      </button>
    </form>
  );
}

// Cari di tabel tarif (kota asal + tujuan), lalu pakai sebagai opsi ongkir.
export function RateFinder({
  rates,
  onPick,
}: {
  rates: ShippingRate[];
  onPick?: (o: ShipmentOption) => void;
}) {
  const origins = useMemo(
    () => [...new Set(rates.map((r) => r.origin))].sort(),
    [rates],
  );
  const [origin, setOrigin] = useState("");
  const [dest, setDest] = useState("");
  const found = dest.trim() ? findRates(rates, origin, dest).slice(0, 12) : [];
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <SearchableSelect
          value={origin}
          onChange={setOrigin}
          ariaLabel="Kota asal"
          searchPlaceholder="Cari kota asal…"
          className={inputClass}
          options={[
            { value: "", label: "Semua kota asal" },
            ...origins.map((o) => ({ value: o, label: o })),
          ]}
        />
        <input
          type="search"
          value={dest}
          onChange={(e) => setDest(e.target.value)}
          placeholder="Cek ongkir: ketik kota tujuan, mis. Subang"
          aria-label="Kota tujuan"
          className={inputClass}
        />
      </div>
      {dest.trim() &&
        (found.length === 0 ? (
          <p className="text-sm text-slate-500">
            Belum ada tarif tersimpan untuk tujuan ini. Cek di rajaongkir.com /
            berdu.id / cek-ongkir.com, lalu isi sebagai opsi manual.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
            {found.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="font-medium text-slate-900">
                    {r.courier} {r.service}
                  </span>{" "}
                  <span className="text-slate-500">
                    · {r.origin} → {r.destination}
                    {r.eta_days ? ` · ${r.eta_days} hari` : ""}
                    {r.notes ? ` · ${r.notes}` : ""}
                  </span>
                  {r.conclusion && (
                    <span className="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">
                      {r.conclusion === "cheapest" ? "Termurah" : "Rekomendasi"}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums">
                    Rp{formatNumber(r.final_price)}
                  </span>
                  {onPick && (
                    <button
                      type="button"
                      onClick={() =>
                        onPick({
                          courier: r.courier,
                          service: r.service ?? "",
                          price: r.final_price,
                          eta: r.eta_days ?? "",
                          note: [
                            r.notes,
                            `tarif ${r.origin} → ${r.destination}`,
                          ]
                            .filter(Boolean)
                            .join(" · "),
                        })
                      }
                      className={SMALL}
                    >
                      Pakai
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
