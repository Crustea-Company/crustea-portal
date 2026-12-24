"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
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
  OWNERSHIP_TYPES,
  hasAssetIotInfo,
  type ConnectionType,
  type DataPlanPayer,
  type OwnershipType,
} from "@/lib/asset-iot";
import { saveAsset, type AssetInput } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const selectClass = `${inputClass} h-[46px]`;
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-slate-700";
const hintClass = "font-normal text-slate-500";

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
  const [form, setForm] = useState<AssetInput>({
    name: asset?.name ?? "",
    category: asset?.category ?? "ebii",
    product_code: asset?.product_code ?? "",
    received_on: asset?.received_on ?? today,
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
  });
  const [attachments, setAttachments] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(initialAttachments, employeeId),
  );
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<AssetInput>) => setForm((f) => ({ ...f, ...patch }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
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
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <label className={labelClass}>
        Nama aset
        <input type="text" required value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="mis. EBII System unit #3" className={inputClass} />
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
            options={Object.entries(ASSET_CATEGORIES).map(([k, v]) => ({ value: k, label: v }))}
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
          Tanggal serah terima (BAST)
          <input type="date" required max={today} value={form.received_on} onChange={(e) => set({ received_on: e.target.value })} className={selectClass} />
        </label>
        <label className={labelClass}>
          Lokasi
          <input type="text" value={form.location} onChange={(e) => set({ location: e.target.value })} placeholder="mis. Gudang Bogor" className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>
            Penanggung jawab <span className={hintClass}>(boleh kosong)</span>
          </span>
          <input type="text" value={form.holder} onChange={(e) => set({ holder: e.target.value, holder_id: "" })} className={inputClass} />
        </label>
        {people.length > 0 && (
          <div className={`${labelClass} sm:col-span-2`}>
            <span>
              Pemegang karyawan <span className={hintClass}>(boleh kosong; mengisi kolom di atas)</span>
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
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            ID perangkat / Dashboard EBII
            <input
              type="text"
              value={form.device_uid ?? ""}
              onChange={(e) => set({ device_uid: e.target.value })}
              placeholder="mis. EBII-SRG-01"
              className={inputClass}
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
            Operator SIM
            <input
              type="text"
              value={form.sim_operator ?? ""}
              onChange={(e) => set({ sim_operator: e.target.value })}
              placeholder="mis. Telkomsel, XL, Indosat"
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Nomor SIM / ICCID
            <input
              type="text"
              value={form.sim_number ?? ""}
              onChange={(e) => set({ sim_number: e.target.value })}
              placeholder="mis. 0812-xxxx-xxxx"
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Masa aktif paket data s.d.
            <input
              type="date"
              value={form.data_plan_expires_on ?? ""}
              onChange={(e) => set({ data_plan_expires_on: e.target.value })}
              className={selectClass}
            />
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
        Catatan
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
