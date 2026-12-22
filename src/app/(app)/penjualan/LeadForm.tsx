"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import RupiahInput from "@/components/requests/RupiahInput";
import type { ReferralOwner } from "@/lib/commission";
import { formatNumber } from "@/lib/format";
import { LEAD_SOURCES, MAX_LEAD_ITEMS, type LeadInput, type LeadItem, type LeadSource } from "@/lib/sales";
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

export type LeadFormProps = {
  meId: string;
  today: string;
  products: { code: string; name: string }[];
  referrals: ReferralOwner[];
  people: { id: string; full_name: string }[]; // pilihan Order Owner / PIC sales
  projects?: { id: string; number: string; name: string; type: string }[];
  initial?: { id: string; input: LeadInput; locked: boolean }; // locked = sudah closing
};

export default function LeadForm({
  meId,
  today,
  products,
  referrals,
  people,
  projects = [],
  initial,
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
  const specs: PondSpecs = form.pond_specs ?? {};
  const consentStatus: DataConsentStatus = form.data_consent_status ?? "pending";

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
    router.push(`/penjualan/${res.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          Tanggal lead masuk
          <input
            type="date"
            required
            max={today}
            value={form.lead_date}
            onChange={(e) => set({ lead_date: e.target.value })}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Sumber lead
          <select value={form.source} onChange={(e) => set({ source: e.target.value as LeadSource })} className={inputClass}>
            {Object.entries(LEAD_SOURCES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Jalur Order & Tautan Proyek (SOP Order hingga After Sales) */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-brand-200/80 bg-brand-50/40 p-3.5 sm:grid-cols-2">
        <label className={labelClass}>
          Jalur order
          <select
            value={channel}
            onChange={(e) => set({ order_channel: e.target.value as OrderChannel })}
            className={inputClass}
          >
            {(Object.entries(ORDER_CHANNELS) as [OrderChannel, (typeof ORDER_CHANNELS)[OrderChannel]][]).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-slate-600">{channelInfo.hint}</span>
        </label>

        <label className={labelClass}>
          <span>
            Proyek tertaut{" "}
            <span className={hintClass}>
              {channel === "csr_grant" || channel === "p4g" ? "(disarankan untuk program/P4G)" : "(opsional)"}
            </span>
          </span>
          <select
            value={form.project_id ?? ""}
            onChange={(e) => set({ project_id: e.target.value })}
            className={inputClass}
          >
            <option value="">Tidak ditautkan ke proyek</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.number} · {p.name}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-slate-600">
            Menghubungkan order teknologi ini dengan program CSR, Hibah, atau P4G di Project Management.
          </span>
        </label>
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
        Nama customer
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

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-slate-700">
          Produk yang diminati <span className={hintClass}>(satu baris per produk; nilai = total baris itu, Rp excl. VAT, perkiraan dulu)</span>
        </legend>
        {form.items.map((it, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem] gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_11rem_auto]">
            <select
              disabled={locked}
              value={it.product_code ?? ""}
              onChange={(e) => setItem(i, { product_code: e.target.value || null })}
              aria-label={`Produk ${i + 1}`}
              className={inputClass}
            >
              <option value="">Belum tahu</option>
              {products.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </select>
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

      <label className={labelClass}>
        <span>
          Order Owner — {channelInfo.ownerRole}{" "}
          <span className={hintClass}>(satu-satunya pintu kontak ke customer)</span>
        </span>
        <select value={form.sales_id} onChange={(e) => set({ sales_id: e.target.value })} className={inputClass}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name}
            </option>
          ))}
        </select>
      </label>

      {/* Bagian lipat 1: Data Teknis & Baseline Tambak (SOP Tahap 1 & 2) */}
      <details
        id="data-teknis"
        open={hasPondSpecs(specs)}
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

          <label className={labelClass}>
            Sumber &amp; fasa listrik
            <select
              value={specs.power_source ?? ""}
              onChange={(e) => setSpec({ power_source: e.target.value })}
              className={inputClass}
            >
              <option value="">Belum diisi</option>
              {POWER_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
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

          <label className={`${labelClass} sm:col-span-2`}>
            Kualitas sinyal seluler di lokasi
            <select
              value={specs.signal_quality ?? ""}
              onChange={(e) => setSpec({ signal_quality: e.target.value })}
              className={inputClass}
            >
              <option value="">Belum diisi</option>
              {SIGNAL_QUALITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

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
        open={consentStatus !== "pending"}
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
          <label className={labelClass}>
            Status persetujuan tertulis
            <select
              value={consentStatus}
              onChange={(e) =>
                set({
                  data_consent_status: e.target.value as DataConsentStatus,
                  data_consent_at:
                    e.target.value === "pending" ? "" : (form.data_consent_at || today),
                })
              }
              className={inputClass}
            >
              {(Object.entries(DATA_CONSENT_OPTIONS) as [DataConsentStatus, (typeof DATA_CONSENT_OPTIONS)[DataConsentStatus]][]).map(
                ([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ),
              )}
            </select>
          </label>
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
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending ? "Menyimpan..." : initial ? "Simpan perubahan" : "Simpan lead"}
      </button>
    </form>
  );
}
