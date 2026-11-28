"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import Highlight from "@/components/Highlight";
import RupiahInput from "@/components/requests/RupiahInput";
import { formatDate, formatNumber } from "@/lib/format";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  CONCLUSION_LABEL,
  REGION_LABEL,
  rateToInput,
  type RateInput,
} from "@/lib/bulk-rates";
import type { ShippingRate } from "@/lib/shipments";
import { deleteRate, saveRate } from "./actions";
import BulkRateSheet from "./BulkRateSheet";

export type RateRow = ShippingRate & { checked_on: string | null };

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const PRIMARY =
  "rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60";
const NEUTRAL =
  "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100";
const CHIP = "rounded-full px-3 py-1.5 text-sm font-medium";
const COLS =
  "sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_64px_120px_96px_40px]";

type Region = "all" | "jawa" | "luar_jawa";

// Daftar tarif ongkir: saring, tambah, ubah, hapus (TechOps/F&A/admin/CEO), dan Excel.
export default function RateManager({
  rates,
  canEdit,
  today,
  exportedBy,
}: {
  rates: RateRow[];
  canEdit: boolean;
  today: string;
  exportedBy: string;
}) {
  const [region, setRegion] = useState<Region>("all");
  const [origin, setOrigin] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const terms = searchTerms(query);
  const origins = useMemo(
    () => [...new Set(rates.map((r) => r.origin))].sort(),
    [rates],
  );

  const list = useMemo(
    () =>
      rates
        .filter(
          (r) =>
            (region === "all" || r.region === region) &&
            (!origin || r.origin === origin),
        )
        .filter((r) => {
          if (!terms.length) return true;
          const hay = normalizeText(
            `${r.destination} ${r.courier} ${r.service ?? ""} ${r.notes ?? ""}`,
          );
          return terms.every((t) => hay.includes(t));
        })
        .sort(
          (a, b) =>
            a.origin.localeCompare(b.origin, "id") ||
            a.destination.localeCompare(b.destination, "id") ||
            a.final_price - b.final_price,
        ),
    [rates, region, origin, terms],
  );
  const regionCount = (r: Region) =>
    rates.filter((x) => r === "all" || x.region === r).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "jawa", "luar_jawa"] as Region[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRegion(r)}
            className={`${CHIP} ${region === r ? "bg-brand-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}
          >
            {r === "all" ? "Semua" : REGION_LABEL[r]} ({regionCount(r)})
          </button>
        ))}
        {canEdit && editing !== "new" && (
          <button
            type="button"
            onClick={() => setEditing("new")}
            className={`${PRIMARY} sm:ml-auto`}
          >
            + Tarif
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <select
          value={origin}
          onChange={(e) => setOrigin(e.target.value)}
          aria-label="Kota asal"
          className={inputClass}
        >
          <option value="">Semua kota asal</option>
          {origins.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari tujuan, ekspedisi, atau layanan, mis. Subang"
          aria-label="Cari tarif"
          className={inputClass}
        />
      </div>

      {editing === "new" && (
        <RateForm today={today} onDone={() => setEditing(null)} />
      )}

      <p className="text-sm text-slate-500">{list.length} tarif</p>
      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">
          Tidak ada tarif yang cocok. Cek di rajaongkir.com / berdu.id /
          cek-ongkir.com{canEdit ? ", lalu tambahkan lewat + Tarif." : "."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div
            className={`hidden gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 sm:grid ${COLS}`}
          >
            <span>Rute</span>
            <span>Ekspedisi · layanan</span>
            <span>Hari</span>
            <span className="text-right">Harga</span>
            <span className="text-center">Tanda</span>
            <span />
          </div>
          <ul className="divide-y divide-slate-100">
            {list.map((r) => (
              <li key={r.id}>
                <div
                  className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2 text-sm ${COLS}`}
                >
                  <span className="min-w-0 truncate">
                    <span className="text-slate-500">{r.origin} → </span>
                    <span className="font-medium text-slate-900">
                      <Highlight text={r.destination} terms={terms} />
                    </span>
                  </span>
                  <span className="justify-self-end font-semibold tabular-nums text-slate-900 sm:order-4">
                    Rp{formatNumber(r.final_price)}
                    {r.discount ? (
                      <span className="block text-right text-xs font-normal text-slate-500 line-through">
                        Rp{formatNumber(r.price)}
                      </span>
                    ) : null}
                  </span>
                  <span className="min-w-0 truncate text-xs text-slate-600 sm:order-2 sm:text-sm">
                    <Highlight
                      text={`${r.courier}${r.service ? ` · ${r.service}` : ""}`}
                      terms={terms}
                    />
                    {r.notes ? (
                      <span className="block truncate text-xs text-slate-500">
                        {r.notes}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-xs text-slate-500 sm:order-3 sm:text-sm">
                    {r.eta_days ? (
                      <>
                        <span className="sm:hidden">Estimasi </span>
                        {r.eta_days} hari
                      </>
                    ) : (
                      "–"
                    )}
                  </span>
                  <span className="sm:order-5 sm:text-center">
                    {r.conclusion && (
                      <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">
                        {CONCLUSION_LABEL[r.conclusion]}
                      </span>
                    )}
                  </span>
                  <span className="justify-self-end sm:order-6">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditing(editing === r.id ? null : r.id)
                        }
                        className="text-sm font-medium text-brand-700 hover:underline"
                      >
                        Ubah
                      </button>
                    )}
                  </span>
                </div>
                {editing === r.id && (
                  <div className="border-t border-slate-100 bg-slate-50 px-4 py-3">
                    <RateForm
                      rate={r}
                      today={today}
                      onDone={() => setEditing(null)}
                    />
                    {r.checked_on && (
                      <p className="mt-2 text-xs text-slate-500">
                        Terakhir dicek {formatDate(r.checked_on)}.
                      </p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {canEdit && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">
            Ubah banyak tarif lewat Excel
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs text-slate-500">
              Ekspor tarif yang sedang tampil (ikut wilayah, kota asal, dan
              pencarian), ubah, tambah, atau tulis HAPUS di kolom Hapus, lalu
              impor kembali. Ada pratinjau dulu; belum ada yang tersimpan
              sebelum Anda menekan Terapkan.
            </p>
            <BulkRateSheet rates={list} exportedBy={exportedBy} today={today} />
          </div>
        </details>
      )}
    </div>
  );
}

function RateForm({
  rate,
  today,
  onDone,
}: {
  rate?: RateRow;
  today: string;
  onDone: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<RateInput>(
    rate
      ? rateToInput(rate)
      : {
          region: "jawa",
          origin: "Jakarta",
          destination: "",
          courier: "",
          service: "",
          eta_days: "",
          price: 0,
          discount_pct: 0,
          notes: "",
          conclusion: "",
          source: "",
          checked_on: today,
        },
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const set = (p: Partial<RateInput>) => setForm((f) => ({ ...f, ...p }));
  const finalPrice = Math.round(
    form.price * (1 - (form.discount_pct || 0) / 100),
  );

  async function save() {
    setError("");
    setPending(true);
    const res = await saveRate(form, rate?.id ?? null);
    setPending(false);
    if (!res.ok) return setError(res.message);
    onDone();
    router.refresh();
  }
  async function remove() {
    if (
      !rate ||
      !window.confirm(
        `Hapus tarif ${rate.courier} ${rate.origin} → ${rate.destination}?`,
      )
    )
      return;
    setPending(true);
    const res = await deleteRate(rate.id);
    setPending(false);
    if (!res.ok) return setError(res.message);
    onDone();
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className={labelClass}>
          Wilayah
          <select
            value={form.region}
            onChange={(e) =>
              set({ region: e.target.value as RateInput["region"] })
            }
            className={inputClass}
          >
            {Object.entries(REGION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Kota asal
          <input
            type="text"
            value={form.origin}
            onChange={(e) => set({ origin: e.target.value })}
            className={inputClass}
          />
        </label>
        <label className={`${labelClass} col-span-2`}>
          Tujuan
          <input
            type="text"
            value={form.destination}
            onChange={(e) => set({ destination: e.target.value })}
            placeholder="mis. Subang"
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Ekspedisi
          <input
            type="text"
            value={form.courier}
            onChange={(e) => set({ courier: e.target.value })}
            placeholder="mis. JNE"
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Layanan
          <input
            type="text"
            value={form.service}
            onChange={(e) => set({ service: e.target.value })}
            placeholder="mis. JTR"
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Estimasi (hari)
          <input
            type="text"
            value={form.eta_days}
            onChange={(e) => set({ eta_days: e.target.value })}
            placeholder="mis. 2-4"
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Kesimpulan
          <select
            value={form.conclusion}
            onChange={(e) =>
              set({ conclusion: e.target.value as RateInput["conclusion"] })
            }
            className={inputClass}
          >
            <option value="">-</option>
            {Object.entries(CONCLUSION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className={`${labelClass} col-span-2 sm:col-span-1`}>
          <label htmlFor={`rate-price-${rate?.id ?? "new"}`}>Harga (Rp)</label>
          <RupiahInput
            id={`rate-price-${rate?.id ?? "new"}`}
            value={form.price}
            onChange={(n) => set({ price: n })}
          />
        </div>
        <label className={labelClass}>
          Diskon (%)
          <input
            type="number"
            min={0}
            max={99}
            step="any"
            inputMode="decimal"
            value={form.discount_pct || ""}
            onChange={(e) => set({ discount_pct: Number(e.target.value) || 0 })}
            className={inputClass}
          />
        </label>
        <div className="flex flex-col justify-end gap-1 text-sm">
          <span className="font-medium text-slate-700">Setelah diskon</span>
          <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base font-semibold tabular-nums text-slate-900">
            Rp{formatNumber(finalPrice)}
          </span>
        </div>
        <label className={labelClass}>
          Dicek tanggal
          <input
            type="date"
            max={today}
            value={form.checked_on}
            onChange={(e) => set({ checked_on: e.target.value })}
            className={inputClass}
          />
        </label>
        <label className={`${labelClass} col-span-2`}>
          Catatan
          <input
            type="text"
            value={form.notes}
            onChange={(e) => set({ notes: e.target.value })}
            placeholder="mis. tarif per kg, min. 10 kg"
            className={inputClass}
          />
        </label>
        <label className={`${labelClass} col-span-2`}>
          Sumber
          <input
            type="text"
            value={form.source}
            onChange={(e) => set({ source: e.target.value })}
            placeholder="mis. rajaongkir.com"
            className={inputClass}
          />
        </label>
      </div>
      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={save}
          className={PRIMARY}
        >
          {pending
            ? "Menyimpan..."
            : rate
              ? "Simpan perubahan"
              : "Tambah tarif"}
        </button>
        <button type="button" onClick={onDone} className={NEUTRAL}>
          Batal
        </button>
        {rate && (
          <button
            type="button"
            disabled={pending}
            onClick={remove}
            className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 sm:ml-auto"
          >
            Hapus tarif
          </button>
        )}
      </div>
    </div>
  );
}
