"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import RupiahInput from "@/components/requests/RupiahInput";
import type { ReferralOwner } from "@/lib/commission";
import { formatDate, formatNumber } from "@/lib/format";
import { LEAD_SOURCES, MAX_LEAD_ITEMS, isLeadLocked, type Lead, type LeadInput, type LeadItem, type LeadSource } from "@/lib/sales";
import {
  DATA_CONSENT_OPTIONS,
  ORDER_CHANNELS,
  POWER_SOURCES,
  SIGNAL_QUALITIES,
  hasPondSpecs,
  type DataConsentStatus,
  type OrderChannel,
  type PondSpecs,
} from "@/lib/sales-order";
import { saveLead } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-100 disabled:text-slate-500";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const hintClass = "font-normal text-slate-500";

export type LeadFormOptions = {
  products: { code: string; name: string }[];
  referrals: ReferralOwner[];
  people: { id: string; full_name: string }[]; // pilihan Order Owner / PIC sales
  projects?: { id: string; number: string; name: string; type: string }[];
};

export type LeadFormProps = LeadFormOptions & {
  meId: string;
  today: string;
  initial?: {
    id: string;
    input: LeadInput;
    locked: boolean;
    stageDates?: { closed_on?: string | null; paid_on?: string | null; installed_on?: string | null };
  }; // locked = sudah closing
  onDone?: (id: string) => void;
  onCancel?: () => void;
  defaultOpenSection?: "pond_specs" | "consent";
};

export function leadToFormInitial(lead: Lead): NonNullable<LeadFormProps["initial"]> {
  return {
    id: lead.id,
    locked: isLeadLocked(lead),
    stageDates: {
      closed_on: lead.closed_on,
      paid_on: lead.paid_on,
      installed_on: lead.installed_on,
    },
    input: {
      lead_date: lead.lead_date,
      source: lead.source,
      referral_code: lead.referral_code ?? "",
      customer: lead.customer,
      contact: lead.contact ?? "",
      location: lead.location ?? "",
      items: lead.items,
      sales_id: lead.sales_id,
      notes: lead.notes ?? "",
      order_channel: lead.order_channel,
      project_id: lead.project_id ?? "",
      pond_specs: lead.pond_specs,
      data_consent_status: lead.data_consent_status,
      data_consent_at: lead.data_consent_at ?? "",
      data_consent_note: lead.data_consent_note ?? "",
    },
  };
}

export default function LeadForm({
  meId,
  today,
  products,
  referrals,
  people,
  projects = [],
  initial,
  onDone,
  onCancel,
  defaultOpenSection,
}: LeadFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<LeadInput>(
    initial?.input ?? {
      lead_date: today,
      source: "dm",
      referral_code: "",
      customer: "",
      contact: "",
      location: "",
      items: [{ product_code: null, units: 1, value: 0 }],
      sales_id: meId,
      notes: "",
      order_channel: "direct",
      project_id: "",
      pond_specs: {},
      data_consent_status: "pending",
      data_consent_at: "",
      data_consent_note: "",
    },
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const locked = initial?.locked ?? false;
  const refName = new Map(referrals.map((r) => [r.code, r.name]));
  const code = form.referral_code.trim().toUpperCase();
  const channel: OrderChannel = form.order_channel ?? "direct";
  const channelInfo = ORDER_CHANNELS[channel];
  const ownerRoleLabel =
    channelInfo.ownerRole.trim().toLowerCase() === "order owner"
      ? "Order Owner"
      : `Order Owner — ${channelInfo.ownerRole}`;
  const specs: PondSpecs = form.pond_specs ?? {};
  const consentStatus: DataConsentStatus = form.data_consent_status ?? "pending";
  const dateConflicts = [
    initial?.stageDates?.closed_on && form.lead_date && form.lead_date > initial.stageDates.closed_on
      ? `closing (${formatDate(initial.stageDates.closed_on)})`
      : null,
    initial?.stageDates?.paid_on && form.lead_date && form.lead_date > initial.stageDates.paid_on
      ? `lunas (${formatDate(initial.stageDates.paid_on)})`
      : null,
    initial?.stageDates?.installed_on && form.lead_date && form.lead_date > initial.stageDates.installed_on
      ? `instalasi/BAST (${formatDate(initial.stageDates.installed_on)})`
      : null,
  ].filter(Boolean) as string[];

  const set = (patch: Partial<LeadInput>) => setForm((f) => ({ ...f, ...patch }));
  const setSpec = (patch: Partial<PondSpecs>) => setForm((f) => ({ ...f, pond_specs: { ...(f.pond_specs ?? {}), ...patch } }));
  const setItem = (i: number, patch: Partial<LeadItem>) =>
    setForm((f) => ({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const totalUnits = form.items.reduce((s, it) => s + it.units, 0);
  const totalValue = form.items.reduce((s, it) => s + it.value, 0);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (code && !refName.has(code)) return setError(`Kode referral "${code}" tidak dikenal.`);
    setPending(true);
    const res = await saveLead(form, initial?.id ?? null);
    if (!res.ok) {
      setError(res.message);
      setPending(false);
      return;
    }
    if (onDone) {
      setPending(false);
      onDone(res.id);
      router.refresh();
      return;
    }
    router.push(`/penjualan/${res.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>
            Tanggal lead masuk <span className="text-red-600">*</span>
          </span>
          <input
            type="date"
            required
            max={today}
            value={form.lead_date}
            onChange={(e) => set({ lead_date: e.target.value })}
            className={inputClass}
          />
          <DatePreview value={form.lead_date} compact />
          {dateConflicts.length > 0 && (
            <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-normal text-amber-900">
              ⚠ Tanggal lead masuk lebih baru daripada tanggal {dateConflicts.join(", ")}. Pastikan urutan tanggal sudah benar.
            </span>
          )}
        </label>
        <div className={labelClass}>
          <span>Sumber lead</span>
          <SearchableSelect
            ariaLabel="Sumber lead"
            value={form.source}
            onChange={(v) => set({ source: v as LeadSource })}
            searchPlaceholder="Cari sumber lead…"
            className={inputClass}
            options={Object.entries(LEAD_SOURCES).map(([k, v]) => ({ value: k, label: v }))}
          />
        </div>
      </div>

      {/* Jalur Order & Tautan Proyek (SOP Order hingga After Sales) */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-brand-200/80 bg-brand-50/40 p-3.5 sm:grid-cols-2">
        <div className={labelClass}>
          <span>Jalur order</span>
          <SearchableSelect
            ariaLabel="Jalur order"
            searchable={false}
            value={channel}
            onChange={(v) => set({ order_channel: v as OrderChannel })}
            className={inputClass}
            options={(Object.entries(ORDER_CHANNELS) as [OrderChannel, (typeof ORDER_CHANNELS)[OrderChannel]][]).map(([k, v]) => ({
              value: k,
              label: v.label,
            }))}
          />
          <span className="text-xs font-normal text-slate-600">{channelInfo.hint}</span>
        </div>

        <div className={labelClass}>
          <span>
            Proyek tertaut{" "}
            <span className={hintClass}>
              {channel === "csr_grant" || channel === "p4g" ? "(disarankan untuk program/P4G)" : "(opsional)"}
            </span>
          </span>
          <SearchableSelect
            ariaLabel="Proyek tertaut"
            value={form.project_id ?? ""}
            onChange={(v) => set({ project_id: v })}
            searchPlaceholder="Cari proyek…"
            className={inputClass}
            options={[
              { value: "", label: "Tidak ditautkan ke proyek" },
              ...projects.map((p) => ({
                value: p.id,
                label: `${p.number} · ${p.name}`,
              })),
            ]}
          />
          <span className="text-xs font-normal text-slate-600">
            Menghubungkan order teknologi ini dengan program CSR, Hibah, atau P4G di Project Management.
          </span>
        </div>
      </div>

      <label className={labelClass}>
        <span>
          Kode referral{" "}
          <span className={hintClass}>{form.source === "referral" ? "(wajib untuk lead referral)" : "(boleh kosong)"}</span>
        </span>
        <input
          type="text"
          disabled={locked}
          value={form.referral_code}
          onChange={(e) => set({ referral_code: e.target.value.toUpperCase() })}
          placeholder="CRU-NAMA"
          list="referral-codes"
          className={`${inputClass} font-mono uppercase`}
        />
        <datalist id="referral-codes">
          {referrals.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </datalist>
        {code && (
          <span className={refName.has(code) ? "font-normal text-brand-700" : "font-normal text-red-700"}>
            {refName.get(code) ?? "Kode tidak dikenal"}
            {refName.has(code) ? " · berhak mengklaim komisi penjualan ini" : ""}
          </span>
        )}
      </label>

      <label className={labelClass}>
        <span>
          Nama customer <span className="text-red-600">*</span>
        </span>
        <input type="text" required value={form.customer} onChange={(e) => set({ customer: e.target.value })} className={inputClass} />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>
            Kontak <span className={hintClass}>(no. HP / WA)</span>
          </span>
          <input type="text" value={form.contact} onChange={(e) => set({ contact: e.target.value })} className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>
            Lokasi <span className={hintClass}>(tambak / kota)</span>
          </span>
          <input type="text" value={form.location} onChange={(e) => set({ location: e.target.value })} className={inputClass} />
        </label>
      </div>

      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-slate-700">
          Produk yang diminati <span className="text-red-600">*</span> <span className={hintClass}>(satu baris per produk; jumlah unit minimal 1; nilai = total baris itu, Rp excl. VAT, perkiraan dulu)</span>
        </legend>
        {form.items.map((it, i) => (
          <div key={i} className="grid min-w-0 grid-cols-[minmax(0,1fr)_5rem] gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_11rem_auto]">
            <SearchableSelect
              disabled={locked}
              value={it.product_code ?? ""}
              onChange={(v) => setItem(i, { product_code: v || null })}
              ariaLabel={`Produk ${i + 1}`}
              searchPlaceholder="Cari produk…"
              className={inputClass}
              options={[
                { value: "", label: "Belum tahu" },
                ...products.map((p) => ({
                  value: p.code,
                  label: p.name,
                })),
              ]}
            />
            <input
              type="number"
              required
              min={1}
              step={1}
              inputMode="numeric"
              disabled={locked}
              value={it.units || ""}
              onChange={(e) => setItem(i, { units: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
              aria-label={`Jumlah unit produk ${i + 1}`}
              placeholder="Unit"
              className={inputClass}
            />
            <div className="col-span-2 sm:col-span-1">
              {locked ? (
                <input disabled value={`Rp${it.value.toLocaleString("id-ID")}`} aria-label={`Nilai produk ${i + 1}`} className={inputClass} />
              ) : (
                <RupiahInput id={`lead-value-${i}`} value={it.value} onChange={(n) => setItem(i, { value: n })} />
              )}
            </div>
            {!locked && form.items.length > 1 && (
              <button
                type="button"
                onClick={() => set({ items: form.items.filter((_, j) => j !== i) })}
                className="col-span-2 justify-self-start text-sm font-medium text-red-700 hover:underline sm:col-span-1 sm:self-center"
              >
                Hapus
              </button>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!locked && form.items.length < MAX_LEAD_ITEMS ? (
            <button
              type="button"
              onClick={() => set({ items: [...form.items, { product_code: null, units: 1, value: 0 }] })}
              className="rounded-lg border border-dashed border-brand-600 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
            >
              + Tambah produk
            </button>
          ) : (
            <span />
          )}
          <span className="text-sm text-slate-600">
            Total {formatNumber(totalUnits)} unit · <span className="font-semibold text-slate-900">Rp{formatNumber(totalValue)}</span>
          </span>
        </div>
        {locked && (
          <p className="text-xs text-slate-500">
            Produk, unit, nilai, dan kode referral terkunci setelah closing (dasar komisi dan realisasi penjualan).
          </p>
        )}
      </fieldset>

      <div className={labelClass}>
        <span>
          {ownerRoleLabel} <span className={hintClass}>(satu-satunya pintu kontak ke customer)</span>
        </span>
        <SearchableSelect
          ariaLabel="Order Owner"
          value={form.sales_id}
          onChange={(v) => set({ sales_id: v })}
          searchPlaceholder="Cari Order Owner…"
          className={inputClass}
          options={people.map((p) => ({ value: p.id, label: p.full_name }))}
        />
      </div>

      {/* Bagian lipat 1: Data Teknis & Baseline Tambak (SOP Tahap 1 & 2) */}
      <details
        id="data-teknis"
        open={defaultOpenSection === "pond_specs" || hasPondSpecs(specs)}
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
          <span>📋 Data Teknis &amp; Baseline Tambak (opsional)</span>
          <span className="text-xs font-normal text-brand-700">Buka / tutup ▾</span>
        </summary>
        <p className="mt-1.5 text-xs text-slate-600">
          Catat kondisi lokasi untuk cek teknis &amp; angka baseline pra-pasang agar manfaat teknologi bisa dibuktikan saat after sales.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            Komoditas
            <input
              type="text"
              value={specs.commodity ?? ""}
              onChange={(e) => setSpec({ commodity: e.target.value })}
              placeholder="mis. Udang Vaname, Nila"
              className={inputClass}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className={labelClass}>
              Jumlah kolam
              <input
                type="text"
                value={specs.pond_count ?? ""}
                onChange={(e) => setSpec({ pond_count: e.target.value })}
                placeholder="mis. 4 kolam"
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              Luas kolam (m²)
              <input
                type="text"
                value={specs.pond_area_m2 ?? ""}
                onChange={(e) => setSpec({ pond_area_m2: e.target.value })}
                placeholder="mis. 2×140 m²"
                className={inputClass}
              />
            </label>
          </div>

          <div className={labelClass}>
            <span>Sumber &amp; fasa listrik</span>
            <SearchableSelect
              ariaLabel="Sumber dan fasa listrik"
              searchable={false}
              value={specs.power_source ?? ""}
              onChange={(v) => setSpec({ power_source: v })}
              className={inputClass}
              options={[
                { value: "", label: "Belum diisi" },
                ...POWER_SOURCES.map((s) => ({ value: s, label: s })),
              ]}
            />
          </div>
          <label className={labelClass}>
            Kapasitas daya / MCB
            <input
              type="text"
              value={specs.power_capacity ?? ""}
              onChange={(e) => setSpec({ power_capacity: e.target.value })}
              placeholder="mis. 2200 VA / MCB 10A"
              className={inputClass}
            />
          </label>

          <div className={`${labelClass} sm:col-span-2`}>
            <span>Kualitas sinyal seluler di lokasi</span>
            <SearchableSelect
              ariaLabel="Kualitas sinyal seluler di lokasi"
              searchable={false}
              value={specs.signal_quality ?? ""}
              onChange={(v) => setSpec({ signal_quality: v })}
              className={inputClass}
              options={[
                { value: "", label: "Belum diisi" },
                ...SIGNAL_QUALITIES.map((s) => ({ value: s, label: s })),
              ]}
            />
          </div>

          <label className={labelClass}>
            Baseline biaya energi / siklus
            <input
              type="text"
              value={specs.baseline_energy ?? ""}
              onChange={(e) => setSpec({ baseline_energy: e.target.value })}
              placeholder="mis. Listrik Rp3,5 jt/siklus"
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Baseline SR / kematian / panen
            <input
              type="text"
              value={specs.baseline_production ?? ""}
              onChange={(e) => setSpec({ baseline_production: e.target.value })}
              placeholder="mis. SR 70%, panen 1,2 ton/siklus"
              className={inputClass}
            />
          </label>
        </div>
      </details>

      {/* Bagian lipat 2: Persetujuan Penggunaan Data & Konten (UU PDP) */}
      <details
        id="persetujuan-data"
        open={defaultOpenSection === "consent" || consentStatus !== "pending"}
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
          <span>🛡️ Persetujuan Data &amp; Konten — UU PDP (opsional)</span>
          <span className="text-xs font-normal text-brand-700">Buka / tutup ▾</span>
        </summary>
        <p className="mt-1.5 text-xs text-slate-600">
          {DATA_CONSENT_OPTIONS[consentStatus].note}
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className={labelClass}>
            <span>Status persetujuan tertulis</span>
            <SearchableSelect
              ariaLabel="Status persetujuan tertulis"
              searchable={false}
              value={consentStatus}
              onChange={(v) =>
                set({
                  data_consent_status: v as DataConsentStatus,
                  data_consent_at:
                    v === "pending" ? "" : (form.data_consent_at || today),
                })
              }
              className={inputClass}
              options={(Object.entries(DATA_CONSENT_OPTIONS) as [DataConsentStatus, (typeof DATA_CONSENT_OPTIONS)[DataConsentStatus]][]).map(
                ([k, v]) => ({ value: k, label: v.label }),
              )}
            />
          </div>
          <label className={labelClass}>
            Tanggal persetujuan / pencabutan
            <input
              type="date"
              max={today}
              disabled={consentStatus === "pending"}
              value={form.data_consent_at ?? ""}
              onChange={(e) => set({ data_consent_at: e.target.value })}
              className={inputClass}
            />
            <DatePreview value={form.data_consent_at} compact />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Ruang lingkup izin / catatan
            <input
              type="text"
              value={form.data_consent_note ?? ""}
              onChange={(e) => set({ data_consent_note: e.target.value })}
              placeholder="mis. Boleh tampilkan nama tambak, foto kolam, dan data EBII untuk laporan/konten"
              className={inputClass}
            />
          </label>
        </div>
      </details>

      <label className={labelClass}>
        <span>
          Catatan <span className={hintClass}>(kebutuhan, tindak lanjut, dll.)</span>
        </span>
        <textarea rows={3} value={form.notes} onChange={(e) => set({ notes: e.target.value })} className={inputClass} />
      </label>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className={onCancel ? "flex flex-wrap items-center justify-end gap-2" : "flex"}>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Batal
          </button>
        )}
        <button
          type="submit"
          disabled={pending}
          className={`rounded-lg bg-brand-700 px-4 font-semibold text-white hover:bg-brand-800 disabled:opacity-60 ${onCancel ? "py-2.5 text-sm" : "w-full py-3"}`}
        >
          {pending ? "Menyimpan..." : initial ? "Simpan perubahan" : "Simpan lead"}
        </button>
      </div>
    </form>
  );
}
