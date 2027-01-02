"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import RupiahInput from "@/components/requests/RupiahInput";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { ASSET_CATEGORIES, type Asset, type AssetCategory, type ProductOption } from "@/lib/sales";
import {
  CONNECTION_TYPES,
  DATA_PLAN_PAYERS,
  DEFAULT_WARRANTY_MONTHS,
  OWNERSHIP_TYPES,
  addMonthsIso,
  hasAssetIotInfo,
  hasAssetWarrantyInfo,
  type AssetCustomField,
  type ConnectionType,
  type DataPlanPayer,
  type OwnershipType,
} from "@/lib/asset-iot";
import { formatDate } from "@/lib/format";
import { saveAsset, type AssetInput } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 sm:text-sm";
const selectClass = `${inputClass} h-[40px]`;
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-slate-700";
const hintClass = "text-xs font-normal text-slate-500";

// Serah terima aset baru (BAST) atau ubah data aset.
export default function AssetForm({
  today,
  employeeId,
  asset,
  initialAttachments = [],
  people = [],
  products = [],
  onDone,
}: {
  today: string;
  employeeId: string;
  asset?: Asset;
  initialAttachments?: ModuleAttachmentRow[];
  people?: { id: string; full_name: string }[];
  products?: ProductOption[];
  onDone?: () => void;
}) {
  const router = useRouter();
  const initialReceived = asset?.received_on ?? today;
  const [warrantyTouched, setWarrantyTouched] = useState(Boolean(asset));
  const [form, setForm] = useState<AssetInput>({
    name: asset?.name ?? "",
    category: asset?.category ?? "ebii",
    product_code: asset?.product_code ?? "",
    received_on: initialReceived,
    location: asset?.location ?? "",
    holder: asset?.holder ?? "",
    holder_id: asset?.holder_id ?? "",
    value: asset?.value ?? 0,
    useful_life_months: asset?.useful_life_months ?? 0,
    reference: asset?.reference ?? "",
    notes: asset?.notes ?? "",
    device_uid: asset?.device_uid ?? "",
    connection_type: asset?.connection_type ?? "",
    sim_number: asset?.sim_number ?? "",
    sim_operator: asset?.sim_operator ?? "",
    data_plan_expires_on: asset?.data_plan_expires_on ?? "",
    data_plan_payer: asset?.data_plan_payer ?? "",
    ownership_type: asset?.ownership_type ?? "",
    imei: asset?.imei ?? "",
    warranty_expires_on: asset?.warranty_expires_on ?? (asset ? "" : addMonthsIso(initialReceived, DEFAULT_WARRANTY_MONTHS)),
    vendor_name: asset?.vendor_name ?? "",
    custom_fields: asset?.custom_fields ?? [],
  });
  const [attachments, setAttachments] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(initialAttachments, employeeId),
  );
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [warrantyHint, setWarrantyHint] = useState("");
  const set = (patch: Partial<AssetInput>) => setForm((f) => ({ ...f, ...patch }));

  const customFields: AssetCustomField[] = form.custom_fields ?? [];

  function updateCustomField(idx: number, patch: Partial<AssetCustomField>) {
    set({
      custom_fields: customFields.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    });
  }

  function addCustomField() {
    set({ custom_fields: [...customFields, { label: "", value: "" }] });
  }

  function removeCustomField(idx: number) {
    set({ custom_fields: customFields.filter((_, i) => i !== idx) });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError("Nama aset wajib diisi.");
    if (!form.received_on) return setError("Tanggal serah terima (BAST) wajib diisi.");
    if (form.received_on > today) return setError("Tanggal serah terima (BAST) tidak boleh melewati hari ini.");
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    setError("");
    setPending(true);
    const res = await saveAsset(form, asset?.id ?? null, formItemsToModuleAttachments(attachments));
    setPending(false);
    if (!res.ok) return setError(res.message);
    if (asset) {
      onDone?.();
      router.refresh();
    } else {
      router.push(`/aset/${res.id}`);
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <label className={labelClass}>
        <span>
          Nama aset <span className="text-red-600">*</span>
        </span>
        <input type="text" required value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="mis. EBII System unit #3 / PLTS 20 kWp" className={inputClass} />
      </label>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        <div className={labelClass}>
          <span>Kategori</span>
          <SearchableSelect
            ariaLabel="Kategori"
            value={form.category}
            onChange={(v) => set({ category: v as AssetCategory })}
            searchPlaceholder="Cari kategori…"
            className={selectClass}
            options={(Object.keys(ASSET_CATEGORIES) as AssetCategory[])
              .sort((a, b) =>
                a === "other"
                  ? 1
                  : b === "other"
                    ? -1
                    : ASSET_CATEGORIES[a].localeCompare(ASSET_CATEGORIES[b], "id"),
              )
              .map((k) => ({ value: k, label: ASSET_CATEGORIES[k] }))}
          />
        </div>
        {products.length > 0 && (
          <div className={labelClass}>
            <span>
              Produk / Model <span className={hintClass}>(opsional, dari /produk)</span>
            </span>
            <SearchableSelect
              ariaLabel="Produk / Model"
              value={form.product_code ?? ""}
              onChange={(v) => set({ product_code: v })}
              searchPlaceholder="Cari produk / model…"
              className={selectClass}
              options={[
                { value: "", label: "Tidak terhubung ke produk" },
                ...products.map((p) => ({ value: p.code, label: p.name })),
              ]}
            />
          </div>
        )}
        <label className={labelClass}>
          <span>
            Tanggal serah terima (BAST) <span className="text-red-600">*</span>
          </span>
          <input
            type="date"
            required
            max={today}
            value={form.received_on}
            onChange={(e) => {
              const nextDate = e.target.value;
              set({
                received_on: nextDate,
                ...(!warrantyTouched && nextDate
                  ? { warranty_expires_on: addMonthsIso(nextDate, DEFAULT_WARRANTY_MONTHS) }
                  : {}),
              });
            }}
            className={selectClass}
          />
          <DatePreview value={form.received_on} compact />
        </label>
        <label className={labelClass}>
          <span>Lokasi</span>
          <input type="text" value={form.location} onChange={(e) => set({ location: e.target.value })} placeholder="mis. Gudang Bogor / Tambak Serang" className={selectClass} />
        </label>
        <label className={labelClass}>
          <span>
            Penanggung jawab <span className={hintClass}>(boleh kosong)</span>
          </span>
          <input type="text" value={form.holder} onChange={(e) => set({ holder: e.target.value, holder_id: "" })} className={selectClass} />
        </label>
        {people.length > 0 && (
          <div className={labelClass}>
            <span>
              Pemegang karyawan <span className={hintClass}>(opsional)</span>
            </span>
            <SearchableSelect
              ariaLabel="Pemegang karyawan"
              value={form.holder_id ?? ""}
              onChange={(v) => {
                const p = people.find((x) => x.id === v);
                set({ holder_id: v, ...(p ? { holder: p.full_name } : {}) });
              }}
              searchPlaceholder="Cari karyawan…"
              className={selectClass}
              options={[
                { value: "", label: "Bukan karyawan / belum ada" },
                ...people.map((p) => ({ value: p.id, label: p.full_name })),
              ]}
            />
          </div>
        )}
      </div>
      {asset && asset.status !== "received" && (
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
          <div className={labelClass}>
            <label htmlFor="asset-value">Nilai perolehan</label>
            <RupiahInput id="asset-value" value={form.value} onChange={(n) => set({ value: n })} />
          </div>
          <label className={labelClass}>
            <span>
              Umur manfaat <span className={hintClass}>(bulan, untuk penyusutan)</span>
            </span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={form.useful_life_months || ""}
              onChange={(e) => set({ useful_life_months: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
              className={inputClass}
            />
          </label>
        </div>
      )}
      <label className={labelClass}>
        <span>
          Referensi <span className={hintClass}>(No. PO / GRN / link BAST)</span>
        </span>
        <input type="text" value={form.reference} onChange={(e) => set({ reference: e.target.value })} className={inputClass} />
      </label>

      {/* Blok Garansi, IMEI, Vendor Pemasang & Kolom Bebas (migrasi 124) */}
      <details
        open={
          !asset ||
          form.category === "solar" ||
          form.category === "smart_energy" ||
          form.category === "ebii" ||
          hasAssetWarrantyInfo(asset ?? {})
        }
        className="rounded-xl border border-brand-200/80 bg-brand-50/30 p-3.5"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
          <span>🛡️ Garansi, IMEI, Vendor Pemasang &amp; Detail Bebas</span>
          <span className="text-xs font-normal text-brand-700">Buka / tutup ▾</span>
        </summary>
        <p className="mt-1 text-xs text-slate-600">
          Tanggal habis garansi otomatis dihitung +6 bulan dari BAST (bisa diubah sesuai perjanjian) agar muncul pengingat saat mendekati / melewati masa garansi.
        </p>
        <div className="mt-3 grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
          <div className={labelClass}>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="asset-warranty-expires" className="text-sm font-medium text-slate-700">
                Tanggal habis garansi
              </label>
              <button
                type="button"
                onClick={() => {
                  const auto = addMonthsIso(form.received_on, DEFAULT_WARRANTY_MONTHS);
                  if (auto) {
                    set({ warranty_expires_on: auto });
                    setWarrantyTouched(true);
                    setWarrantyHint(`Diisi otomatis: ${formatDate(auto)} (+6 bln dari BAST ${formatDate(form.received_on)}).`);
                  } else {
                    setWarrantyHint("Isi Tanggal serah terima (BAST) dulu untuk menghitung otomatis.");
                  }
                }}
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-brand-700 hover:underline"
              >
                Hitung +6 bln BAST
              </button>
            </div>
            <input
              id="asset-warranty-expires"
              type="date"
              value={form.warranty_expires_on ?? ""}
              onChange={(e) => {
                setWarrantyTouched(true);
                setWarrantyHint("");
                set({ warranty_expires_on: e.target.value });
              }}
              className={selectClass}
            />
            <DatePreview value={form.warranty_expires_on} compact />
            {warrantyHint && <p className="text-xs font-normal text-brand-800">✓ {warrantyHint}</p>}
          </div>
          <label className={labelClass}>
            <span>IMEI Inverter / Modem / Serial Utama</span>
            <input
              type="text"
              value={form.imei ?? ""}
              onChange={(e) => set({ imei: e.target.value })}
              placeholder="mis. 865213059812345 / INV-2026-01"
              className={selectClass}
            />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            <span>Vendor Pemasang / Subkontraktor (mis. HSP)</span>
            <input
              type="text"
              value={form.vendor_name ?? ""}
              onChange={(e) => set({ vendor_name: e.target.value })}
              placeholder="mis. HSP / PT Mitra Surya / Tim Internal Crustea"
              className={selectClass}
            />
          </label>
        </div>

        {/* Kolom bebas (key-value) untuk spesifikasi / detail tambahan perangkat */}
        <div className="mt-3.5 border-t border-brand-200/70 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-slate-700">Detail / Kolom Bebas Lainnya <span className={hintClass}>(opsional)</span></p>
              <p className="text-xs text-slate-500">
                Tambahkan spesifikasi khusus perangkat yang belum ada kolomnya (mis. Kapasitas Panel, Merek Inverter, Lokasi MCB).
              </p>
            </div>
            <button
              type="button"
              onClick={addCustomField}
              className="rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-50"
            >
              + Tambah kolom bebas
            </button>
          </div>

          {customFields.length > 0 && (
            <div className="mt-2.5 flex flex-col gap-2">
              {customFields.map((cf, idx) => (
                <div key={idx} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
                  <input
                    type="text"
                    value={cf.label}
                    onChange={(e) => updateCustomField(idx, { label: e.target.value })}
                    placeholder="Nama detail (mis. Merek Inverter)"
                    aria-label={`Nama detail ${idx + 1}`}
                    className={selectClass}
                  />
                  <input
                    type="text"
                    value={cf.value}
                    onChange={(e) => updateCustomField(idx, { value: e.target.value })}
                    placeholder="Isi detail (mis. Growatt 20kW)"
                    aria-label={`Isi detail ${idx + 1}`}
                    className={selectClass}
                  />
                  <button
                    type="button"
                    onClick={() => removeCustomField(idx)}
                    aria-label={`Hapus detail ${idx + 1}`}
                    className="h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    Hapus
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>

      {/* Paket C (SOP Hal. 5, 7–8): Tracker perangkat IoT, kartu SIM/kuota, & kepemilikan */}
      <details
        open={form.category === "ebii" || form.category === "smart_energy" || hasAssetIotInfo(asset ?? {})}
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
          <span>📡 Konektivitas IoT, Kartu SIM, &amp; Kepemilikan (opsional)</span>
          <span className="text-xs font-normal text-brand-700">Buka / tutup ▾</span>
        </summary>
        <p className="mt-1 text-xs text-slate-600">
          Isi untuk perangkat EBII / Smart Energy agar sistem otomatis memberi pengingat perpanjangan paket data di H-7 dan H-2.
        </p>
        <div className="mt-3 grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            <span>ID perangkat / Dashboard EBII</span>
            <input
              type="text"
              value={form.device_uid ?? ""}
              onChange={(e) => set({ device_uid: e.target.value })}
              placeholder="mis. EBII-SRG-01"
              className={selectClass}
            />
          </label>
          <div className={labelClass}>
            <span>Status kepemilikan perangkat</span>
            <SearchableSelect
              ariaLabel="Status kepemilikan perangkat"
              searchable={false}
              value={form.ownership_type ?? ""}
              onChange={(v) => set({ ownership_type: v as OwnershipType | "" })}
              className={selectClass}
              options={[
                { value: "", label: "Belum dipilih" },
                ...(Object.entries(OWNERSHIP_TYPES) as [OwnershipType, string][]).map(([k, v]) => ({ value: k, label: v })),
              ]}
            />
          </div>
          <div className={labelClass}>
            <span>Jenis koneksi</span>
            <SearchableSelect
              ariaLabel="Jenis koneksi"
              searchable={false}
              value={form.connection_type ?? ""}
              onChange={(v) => set({ connection_type: v as ConnectionType | "" })}
              className={selectClass}
              options={[
                { value: "", label: "Belum dipilih" },
                ...(Object.entries(CONNECTION_TYPES) as [ConnectionType, string][]).map(([k, v]) => ({ value: k, label: v })),
              ]}
            />
          </div>
          <label className={labelClass}>
            <span>Operator SIM</span>
            <input
              type="text"
              value={form.sim_operator ?? ""}
              onChange={(e) => set({ sim_operator: e.target.value })}
              placeholder="mis. Telkomsel, XL, Indosat"
              className={selectClass}
            />
          </label>
          <label className={labelClass}>
            <span>Nomor SIM / ICCID</span>
            <input
              type="text"
              value={form.sim_number ?? ""}
              onChange={(e) => set({ sim_number: e.target.value })}
              placeholder="mis. 0812-xxxx-xxxx"
              className={selectClass}
            />
          </label>
          <label className={labelClass}>
            <span>Masa aktif paket data s.d.</span>
            <input
              type="date"
              value={form.data_plan_expires_on ?? ""}
              onChange={(e) => set({ data_plan_expires_on: e.target.value })}
              className={selectClass}
            />
            <DatePreview value={form.data_plan_expires_on} compact />
          </label>
          <div className={`${labelClass} sm:col-span-2`}>
            <span>Penanggung biaya paket data</span>
            <SearchableSelect
              ariaLabel="Penanggung biaya paket data"
              searchable={false}
              value={form.data_plan_payer ?? ""}
              onChange={(v) => set({ data_plan_payer: v as DataPlanPayer | "" })}
              className={selectClass}
              options={[
                { value: "", label: "Belum dipilih" },
                ...(Object.entries(DATA_PLAN_PAYERS) as [DataPlanPayer, string][]).map(([k, v]) => ({ value: k, label: v })),
              ]}
            />
          </div>
        </div>
      </details>
      <div className={labelClass}>
        <span>
          Foto &amp; dokumen aset <span className={hintClass}>(opsional · foto unit, BAST, garansi, manual di Drive atau link)</span>
        </span>
        <FileOrLinkInput
          compact
          items={attachments}
          onChange={setAttachments}
          onUploadingChange={setUploading}
          uploadContext={{ module: "asset", purpose: "proof", employeeId }}
        />
      </div>
      <label className={labelClass}>
        Catatan umum
        <textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} className={inputClass} />
      </label>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending || uploading} className="rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60">
          {pending ? "Menyimpan..." : uploading ? "Menunggu unggahan..." : asset ? "Simpan perubahan" : "Simpan serah terima"}
        </button>
        {asset && (
          <button type="button" onClick={onDone} className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-700">
            Batal
          </button>
        )}
      </div>
    </form>
  );
}
