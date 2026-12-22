"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatDate, formatNumber } from "@/lib/format";
import {
  CULTIVATION_TYPES,
  PLN_PHASES,
  PLN_VA_OPTIONS,
  PLTS_SYSTEM_TYPES,
  ROOF_OR_LAND_TYPES,
  SURVEY_COMMODITIES,
  type FieldSurveyLocation,
  type FieldSurveyRecord,
  type PlnPhase,
  type PltsSystemType,
} from "@/lib/field-survey";
import {
  AERATOR_SPECS,
  COMMODITY_PRESETS,
  PLTS_CITIES,
  PLTS_MODULE_WP_OPTIONS,
  PLTS_TARIFF_RATES,
  buildProductRecommendations,
  calculateBudidaya,
  calculatePlts,
  defaultBudidayaInput,
  defaultPltsInput,
  type AeratorChoice,
  type BudidayaCalcInput,
  type CatalogProductLite,
  type PltsCalcInput,
  type PltsInputMode,
} from "@/lib/field-calculator";
import { saveSurveyCalcResult } from "./actions";

type Props = {
  catalog: CatalogProductLite[];
  locations: FieldSurveyLocation[];
  surveys: FieldSurveyRecord[];
  initialBudidaya?: BudidayaCalcInput | null;
  initialPlts?: PltsCalcInput | null;
  initialSurveyId?: string | null;
  initialInternetSignal?: string | null;
};

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelCls = "block text-xs font-medium text-slate-700 mb-1";

function numVal(v: string, fallback = 0): number {
  const clean = v.trim().replace(",", ".");
  if (!clean) return fallback;
  const n = Number(clean);
  return Number.isFinite(n) ? n : fallback;
}

export default function FieldCalculator({
  catalog,
  locations,
  surveys,
  initialBudidaya,
  initialPlts,
  initialSurveyId,
  initialInternetSignal,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [budInput, setBudInput] = useState<BudidayaCalcInput>(() => initialBudidaya ?? defaultBudidayaInput());
  const [pltsInput, setPltsInput] = useState<PltsCalcInput>(() => initialPlts ?? defaultPltsInput());
  const [targetSurveyId, setTargetSurveyId] = useState<string>(initialSurveyId ?? surveys[0]?.id ?? "");
  const [bridgeNotice, setBridgeNotice] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const locNameMap = useMemo(() => new Map(locations.map((l) => [l.id, l.name])), [locations]);

  const budResult = useMemo(() => calculateBudidaya(budInput), [budInput]);
  const pltsResult = useMemo(() => calculatePlts(pltsInput), [pltsInput]);
  const recommendations = useMemo(
    () =>
      buildProductRecommendations({
        budidaya: budResult,
        budidayaInput: budInput,
        plts: pltsResult,
        catalog,
        internetSignal: initialInternetSignal,
      }),
    [budResult, budInput, pltsResult, catalog, initialInternetSignal],
  );

  function applyCommodityPreset(commodity: string) {
    const preset = COMMODITY_PRESETS[commodity];
    if (preset) {
      setBudInput((prev) => ({ ...prev, ...preset, commodity }));
    } else {
      setBudInput((prev) => ({ ...prev, commodity }));
    }
  }

  function sendAeratorWattToPlts() {
    const watt = budResult.estimated_aerator_watt;
    if (watt <= 0) return;
    setPltsInput((prev) => ({
      ...prev,
      input_mode: "beban_watt",
      load_watt: watt,
    }));
    setBridgeNotice(
      `Beban ${budResult.total_aerator_units} unit ${budResult.recommended_aerator_label} (±${formatNumber(watt)} W) sudah dimasukkan ke Kalkulator PLTS.`,
    );
  }

  function handleSaveToSurvey() {
    if (!targetSurveyId) {
      setSaveMessage({ ok: false, text: "Pilih kunjungan survei terlebih dahulu untuk menyimpan hasil." });
      return;
    }
    setSaveMessage(null);
    startTransition(async () => {
      const res = await saveSurveyCalcResult(targetSurveyId, {
        saved_at: new Date().toISOString(),
        budidaya_input: budInput,
        budidaya_result: budResult,
        plts_input: pltsInput,
        plts_result: pltsResult,
        recommendations: recommendations.map((r) => ({
          category: r.category,
          title: r.title,
          quantity: r.quantityLabel,
          reason: r.reason,
          estimated_subtotal_rp: r.estimatedSubtotalRp ?? null,
        })),
      });
      if (!res.ok) {
        setSaveMessage({ ok: false, text: res.message });
        return;
      }
      setSaveMessage({ ok: true, text: "Hasil kalkulasi & rekomendasi produk tersimpan di riwayat survei." });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Bagian A: Kalkulator Budidaya */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-logo-leaf">Kalkulator 1</p>
            <h2 className="text-lg font-bold text-slate-900">Kalkulator Budidaya &amp; Kebutuhan Aerator</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Mengacu pada rumus resmi Kalkulator Budidaya Crustea (oksigen 700 mg O₂/kg/jam, Aerator Mini 357,14 kg,
              Aerator Brush 1.200–1.300 kg).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBudInput(defaultBudidayaInput())}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Reset angka
          </button>
        </div>

        {/* Preset cepat komoditas */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500">Isi cepat komoditas:</span>
          {Object.keys(COMMODITY_PRESETS).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => applyCommodityPreset(c)}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                budInput.commodity === c
                  ? "border-brand-600 bg-brand-50 text-brand-800"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-12">
          {/* Input Budidaya */}
          <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
            <div>
              <label className={labelCls}>Komoditas</label>
              <select
                value={budInput.commodity}
                onChange={(e) => applyCommodityPreset(e.target.value)}
                className={inputCls}
              >
                {SURVEY_COMMODITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Jenis Budidaya</label>
              <select
                value={budInput.cultivation_type}
                onChange={(e) =>
                  setBudInput({ ...budInput, cultivation_type: e.target.value as BudidayaCalcInput["cultivation_type"] })
                }
                className={inputCls}
              >
                {Object.entries(CULTIVATION_TYPES).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Jumlah Kolam</label>
              <input
                type="number"
                min={1}
                step={1}
                value={budInput.pond_count}
                onChange={(e) => setBudInput({ ...budInput, pond_count: Math.max(1, Math.round(numVal(e.target.value, 1))) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Luas per Kolam (m²)</label>
              <input
                type="number"
                min={1}
                step="any"
                value={budInput.pond_area_m2}
                onChange={(e) => setBudInput({ ...budInput, pond_area_m2: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Padat Tebar (ekor/m²)</label>
              <input
                type="number"
                min={0}
                step="any"
                value={budInput.stocking_density}
                onChange={(e) => setBudInput({ ...budInput, stocking_density: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Survival Rate / SR (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                value={budInput.survival_rate_pct}
                onChange={(e) => setBudInput({ ...budInput, survival_rate_pct: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Size Panen (ekor/kg)</label>
              <input
                type="number"
                min={0.1}
                step="any"
                value={budInput.harvest_size_per_kg}
                onChange={(e) => setBudInput({ ...budInput, harvest_size_per_kg: numVal(e.target.value, 1) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>FCR</label>
              <input
                type="number"
                min={0}
                step="0.05"
                value={budInput.fcr}
                onChange={(e) => setBudInput({ ...budInput, fcr: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Lama Siklus (bulan)</label>
              <input
                type="number"
                min={0.5}
                step="0.5"
                value={budInput.cycle_months}
                onChange={(e) => setBudInput({ ...budInput, cycle_months: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Pilihan Aerator</label>
              <select
                value={budInput.aerator_choice}
                onChange={(e) => setBudInput({ ...budInput, aerator_choice: e.target.value as AeratorChoice })}
                className={inputCls}
              >
                <option value="auto">Otomatis sesuai biomassa kolam</option>
                <option value="mini">Aerator Mini (357,14 kg/unit)</option>
                <option value="brush">Aerator Brush (1.200 kg/unit)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Harga Benih (Rp/ekor)</label>
              <input
                type="number"
                min={0}
                value={budInput.seed_price_rp}
                onChange={(e) => setBudInput({ ...budInput, seed_price_rp: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Harga Pakan (Rp/kg)</label>
              <input
                type="number"
                min={0}
                value={budInput.feed_price_rp}
                onChange={(e) => setBudInput({ ...budInput, feed_price_rp: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Biaya Listrik / Bulan (Rp)</label>
              <input
                type="number"
                min={0}
                step={50000}
                value={budInput.monthly_electricity_rp}
                onChange={(e) => setBudInput({ ...budInput, monthly_electricity_rp: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Harga Jual Panen (Rp/kg)</label>
              <input
                type="number"
                min={0}
                step={500}
                value={budInput.sell_price_rp}
                onChange={(e) => setBudInput({ ...budInput, sell_price_rp: numVal(e.target.value) })}
                className={inputCls}
              />
            </div>
          </div>

          {/* Ringkasan Hasil Budidaya */}
          <div className="flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/40 p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Hasil Simulasi Budidaya</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  budResult.layak ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                R/C {budResult.rc_ratio} ({budResult.layak ? "Layak" : "Perlu Evaluasi"})
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg bg-white p-2.5 border border-slate-200">
                <p className="text-[11px] text-slate-500">Total Tebar</p>
                <p className="text-sm font-bold text-slate-900">{formatNumber(budResult.jumlah_tebar)} ekor</p>
              </div>
              <div className="rounded-lg bg-white p-2.5 border border-slate-200">
                <p className="text-[11px] text-slate-500">Estimasi Panen</p>
                <p className="text-sm font-bold text-slate-900">{formatNumber(budResult.bobot_panen_kg)} kg</p>
              </div>
              <div className="rounded-lg bg-white p-2.5 border border-slate-200">
                <p className="text-[11px] text-slate-500">Kebutuhan Pakan</p>
                <p className="text-sm font-bold text-slate-900">{formatNumber(budResult.jumlah_pakan_kg)} kg</p>
              </div>
              <div className="rounded-lg bg-white p-2.5 border border-slate-200">
                <p className="text-[11px] text-slate-500">Kebutuhan Oksigen</p>
                <p className="text-sm font-bold text-slate-900">{budResult.kebutuhan_oksigen_kg_per_jam} kg O₂/jam</p>
              </div>
            </div>

            <div className="rounded-lg border border-brand-200 bg-white p-3">
              <p className="text-xs font-semibold text-brand-800">Estimasi Kebutuhan Aerator</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {budResult.total_aerator_units} unit {budResult.recommended_aerator_label}
              </p>
              <p className="text-xs text-slate-600">
                {budResult.aerator_per_kolam} unit/kolam · Total beban listrik ±
                <strong>{formatNumber(budResult.estimated_aerator_watt)} Watt</strong>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {AERATOR_SPECS[budResult.recommended_aerator_kind].description}
              </p>
              <button
                type="button"
                onClick={sendAeratorWattToPlts}
                className="mt-2.5 w-full rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                Kirim beban ±{formatNumber(budResult.estimated_aerator_watt)} W ke Kalkulator PLTS ↓
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-y-1 border-t border-brand-200/70 pt-2.5 text-xs">
              <dt className="text-slate-600">Total Pengeluaran</dt>
              <dd className="text-right font-medium text-slate-900">
                Rp {formatNumber(budResult.total_pengeluaran_rp)}
              </dd>
              <dt className="text-slate-600">Pendapatan Kotor</dt>
              <dd className="text-right font-medium text-slate-900">
                Rp {formatNumber(budResult.pendapatan_kotor_rp)}
              </dd>
              <dt className="font-semibold text-slate-800">Pendapatan Bersih</dt>
              <dd
                className={`text-right font-bold ${
                  budResult.pendapatan_bersih_rp >= 0 ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                Rp {formatNumber(budResult.pendapatan_bersih_rp)}
              </dd>
            </dl>
          </div>
        </div>
      </section>

      {/* Bagian B: Kalkulator PLTS */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-logo-leaf">Kalkulator 2</p>
            <h2 className="text-lg font-bold text-slate-900">Kalkulator PLTS &amp; Kebutuhan Listrik Tambak</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Mengacu pada parameter resmi Kalkulator PLTS Crustea (PSH lokasi, modul 300–720 Wp, batas luas atap 5,58
              m²/kWp, PR 85%).
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPltsInput(defaultPltsInput());
              setBridgeNotice(null);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Reset angka
          </button>
        </div>

        {bridgeNotice && (
          <div className="mt-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-900">
            {bridgeNotice}
          </div>
        )}

        <div className="mt-4 grid gap-5 lg:grid-cols-12">
          {/* Input PLTS */}
          <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
            <div className="sm:col-span-2">
              <label className={labelCls}>Jenis Sistem PLTS</label>
              <div className="grid grid-cols-3 gap-2">
                {(Object.entries(PLTS_SYSTEM_TYPES) as [PltsSystemType, string][]).map(([k]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPltsInput({ ...pltsInput, system_type: k })}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      pltsInput.system_type === k
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {k === "on_grid" ? "On-grid" : k === "hybrid" ? "Hybrid" : "Off-grid"}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className={labelCls}>Dasar Perhitungan</label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["tagihan", "Dari Tagihan Listrik / Bulan (Rp)"],
                    ["beban_watt", "Dari Total Beban Watt Aerator / Alat"],
                  ] as [PltsInputMode, string][]
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPltsInput({ ...pltsInput, input_mode: mode })}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      pltsInput.input_mode === mode
                        ? "border-brand-600 bg-brand-50 text-brand-900"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className={labelCls}>Kota / Wilayah (PSH)</label>
              <select
                value={pltsInput.city_id}
                onChange={(e) => setPltsInput({ ...pltsInput, city_id: e.target.value, custom_psh: null })}
                className={inputCls}
              >
                {PLTS_CITIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} · PSH {c.psh}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Tipe Modul Surya (Wp)</label>
              <select
                value={pltsInput.module_wp}
                onChange={(e) => setPltsInput({ ...pltsInput, module_wp: Number(e.target.value) })}
                className={inputCls}
              >
                {PLTS_MODULE_WP_OPTIONS.map((wp) => (
                  <option key={wp} value={wp}>
                    {wp} Wp
                  </option>
                ))}
              </select>
            </div>

            {pltsInput.input_mode === "tagihan" ? (
              <>
                <div>
                  <label className={labelCls}>Tagihan Listrik / Bulan (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    step={50000}
                    value={pltsInput.monthly_bill_rp}
                    onChange={(e) => setPltsInput({ ...pltsInput, monthly_bill_rp: numVal(e.target.value) })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Target Penghematan (%)</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    step={5}
                    value={pltsInput.target_saving_pct}
                    onChange={(e) => setPltsInput({ ...pltsInput, target_saving_pct: numVal(e.target.value, 80) })}
                    className={inputCls}
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className={labelCls}>Total Beban Listrik (Watt)</label>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={pltsInput.load_watt}
                    onChange={(e) => setPltsInput({ ...pltsInput, load_watt: numVal(e.target.value) })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Jam Nyala per Hari</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    step={1}
                    value={pltsInput.operating_hours_per_day}
                    onChange={(e) =>
                      setPltsInput({ ...pltsInput, operating_hours_per_day: Math.min(24, numVal(e.target.value, 12)) })
                    }
                    className={inputCls}
                  />
                </div>
              </>
            )}

            <div>
              <label className={labelCls}>Golongan Tarif PLN</label>
              <select
                value={pltsInput.tariff_group}
                onChange={(e) => setPltsInput({ ...pltsInput, tariff_group: e.target.value })}
                className={inputCls}
              >
                {Object.entries(PLTS_TARIFF_RATES).map(([g, rate]) => (
                  <option key={g} value={g}>
                    {g} · Rp {formatNumber(rate)}/kWh
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Daya Terpasang PLN</label>
              <select
                value={pltsInput.pln_va}
                onChange={(e) => setPltsInput({ ...pltsInput, pln_va: e.target.value })}
                className={inputCls}
              >
                {PLN_VA_OPTIONS.map((va) => (
                  <option key={va} value={va}>
                    {va}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Fase Listrik</label>
              <select
                value={pltsInput.phase}
                onChange={(e) => setPltsInput({ ...pltsInput, phase: e.target.value as PlnPhase })}
                className={inputCls}
              >
                {Object.entries(PLN_PHASES).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Jenis Atap / Lahan</label>
              <select
                value={pltsInput.roof_type}
                onChange={(e) => setPltsInput({ ...pltsInput, roof_type: e.target.value })}
                className={inputCls}
              >
                {Object.entries(ROOF_OR_LAND_TYPES).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Luas Atap / Lahan Tersedia (m², opsional)</label>
              <input
                type="number"
                min={0}
                step="any"
                value={pltsInput.roof_area_m2 ?? ""}
                onChange={(e) =>
                  setPltsInput({
                    ...pltsInput,
                    roof_area_m2: e.target.value.trim() ? numVal(e.target.value) : null,
                  })
                }
                placeholder="Kosongkan jika belum diukur"
                className={inputCls}
              />
            </div>

            {pltsInput.system_type !== "on_grid" && (
              <div>
                <label className={labelCls}>Durasi Cadangan Baterai (jam)</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  step={1}
                  value={pltsInput.backup_hours}
                  onChange={(e) => setPltsInput({ ...pltsInput, backup_hours: numVal(e.target.value, 8) })}
                  className={inputCls}
                />
              </div>
            )}
          </div>

          {/* Ringkasan Hasil PLTS */}
          <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Estimasi Sistem PLTS</h3>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                {pltsResult.phase_label} · PSH {pltsResult.psh}
              </span>
            </div>

            {pltsResult.capped_by_roof && (
              <p className="rounded-lg border border-amber-300 bg-amber-100/70 px-2.5 py-1.5 text-xs text-amber-950">
                Jumlah modul dibatasi oleh luas atap/lahan yang tersedia (acuan 5,58 m²/kWp).
              </p>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">Kapasitas Sistem PV</p>
                <p className="text-base font-bold text-slate-900">{pltsResult.system_kwp} kWp</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">Jumlah Modul</p>
                <p className="text-base font-bold text-slate-900">
                  {pltsResult.module_count} × {pltsResult.module_wp} Wp
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">Kebutuhan Area Panel</p>
                <p className="text-sm font-bold text-slate-900">±{pltsResult.required_area_m2} m²</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">
                  {pltsResult.battery_kwh > 0 ? "Estimasi Baterai" : "Produksi / Bulan"}
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {pltsResult.battery_kwh > 0
                    ? `${pltsResult.battery_kwh} kWh`
                    : `${formatNumber(pltsResult.monthly_production_kwh)} kWh`}
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-y-1.5 border-t border-amber-200/80 pt-2.5 text-xs">
              <dt className="text-slate-600">Estimasi Penghematan / Bln</dt>
              <dd className="text-right font-semibold text-emerald-700">
                Rp {formatNumber(pltsResult.monthly_saving_rp)}
              </dd>
              <dt className="text-slate-600">Estimasi Biaya Sistem</dt>
              <dd className="text-right font-bold text-slate-900">
                Rp {formatNumber(pltsResult.estimated_cost_rp)}
              </dd>
              <dt className="text-slate-600">Estimasi Payback</dt>
              <dd className="text-right font-medium text-slate-900">
                {pltsResult.payback_years ? `${pltsResult.payback_years} tahun` : "—"}
              </dd>
              <dt className="text-slate-600">CO₂ Dihindari / Tahun</dt>
              <dd className="text-right font-medium text-slate-900">
                {formatNumber(pltsResult.co2_avoided_kg_per_year)} kg
              </dd>
            </dl>
            <p className="text-[11px] text-slate-500">
              Estimasi awal untuk diskusi di lapangan, bukan penawaran harga final.
            </p>
          </div>
        </div>
      </section>

      {/* Bagian C: Rekomendasi Produk Otomatis & Simpan ke Survei */}
      <section className="rounded-2xl border border-brand-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-logo-leaf">Rekomendasi Otomatis</p>
            <h2 className="text-lg font-bold text-slate-900">Paket Produk Crustea yang Disarankan</h2>
          </div>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {recommendations.map((rec) => (
            <div key={rec.category} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div>
                <span className="inline-block rounded-full bg-brand-100 px-2.5 py-0.5 text-[11px] font-semibold text-brand-800">
                  {rec.category === "aerator" ? "Aerasi" : rec.category === "plts" ? "Energi Surya" : "Monitoring IoT"}
                </span>
                <h3 className="mt-2 text-sm font-bold text-slate-900">{rec.title}</h3>
                <p className="mt-0.5 text-xs font-semibold text-brand-700">{rec.quantityLabel}</p>
                <p className="mt-1.5 text-xs text-slate-600">{rec.reason}</p>
              </div>
              {rec.matchedProduct && (
                <div className="mt-3 border-t border-slate-200 pt-2 text-xs text-slate-700">
                  <p className="text-[11px] text-slate-500">
                    Katalog: {rec.matchedProduct.code} — {rec.matchedProduct.name}
                  </p>
                  {rec.estimatedSubtotalRp ? (
                    <p className="font-semibold text-slate-900">
                      Est. Rp {formatNumber(rec.estimatedSubtotalRp)}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Simpan hasil ke kunjungan survei */}
        <div className="mt-4 flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className={labelCls}>Simpan hasil kalkulasi ini ke riwayat kunjungan survei</label>
            <select
              value={targetSurveyId}
              onChange={(e) => setTargetSurveyId(e.target.value)}
              className={inputCls}
              disabled={surveys.length === 0}
            >
              {surveys.length === 0 ? (
                <option value="">Belum ada catatan survei — buat di tab Riwayat Lokasi dulu</option>
              ) : (
                surveys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {locNameMap.get(s.location_id) ?? "Lokasi"} · {formatDate(s.survey_date)}
                  </option>
                ))
              )}
            </select>
          </div>
          <button
            type="button"
            disabled={isPending || surveys.length === 0 || !targetSurveyId}
            onClick={handleSaveToSurvey}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {isPending ? "Menyimpan..." : "Simpan hasil ke survei"}
          </button>
        </div>

        {saveMessage && (
          <p
            className={`mt-2 text-xs font-medium ${
              saveMessage.ok ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {saveMessage.text}
          </p>
        )}
      </section>
    </div>
  );
}
