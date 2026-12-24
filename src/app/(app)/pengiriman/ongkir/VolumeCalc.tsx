"use client";

import { useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { VOLUME_DIVISORS, volumetricKg } from "@/lib/shipments";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";

// Berat volume: ekspedisi menagih berat aktual atau berat volume, mana yang lebih besar.
export default function VolumeCalc() {
  const [p, setP] = useState(50);
  const [l, setL] = useState(40);
  const [t, setT] = useState(60);
  const [actual, setActual] = useState(0);
  const [div, setDiv] = useState(6000);
  const vol = volumetricKg(p, l, t, div);
  const charged = Math.max(vol, Math.ceil(actual || 0));
  const num = (set: (n: number) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(Number(e.target.value) || 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className={labelClass}>
          Panjang (cm)
          <input type="number" min={0} inputMode="decimal" value={p || ""} onChange={num(setP)} className={inputClass} />
        </label>
        <label className={labelClass}>
          Lebar (cm)
          <input type="number" min={0} inputMode="decimal" value={l || ""} onChange={num(setL)} className={inputClass} />
        </label>
        <label className={labelClass}>
          Tinggi (cm)
          <input type="number" min={0} inputMode="decimal" value={t || ""} onChange={num(setT)} className={inputClass} />
        </label>
        <label className={labelClass}>
          Berat aktual (kg)
          <input type="number" min={0} inputMode="decimal" value={actual || ""} onChange={num(setActual)} className={inputClass} />
        </label>
      </div>
      <div className={labelClass}>
        <span>Ekspedisi (pembagi volume)</span>
        <SearchableSelect
          ariaLabel="Ekspedisi (pembagi volume)"
          searchable={false}
          value={String(div)}
          onChange={(v) => setDiv(Number(v))}
          className={inputClass}
          options={VOLUME_DIVISORS.map((d) => ({ value: String(d.value), label: d.label }))}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-xs text-slate-500">Berat volume</p>
          <p className="text-lg font-bold tabular-nums text-slate-900">{vol} kg</p>
        </div>
        <div className="rounded-xl bg-brand-50 p-3">
          <p className="text-xs text-slate-500">Berat yang ditagih (terbesar)</p>
          <p className="text-lg font-bold tabular-nums text-brand-800">{charged} kg</p>
        </div>
      </div>
      <p className="text-xs text-slate-500">Contoh bawaan: Aerator Mini Ø50 × 40 × 60 cm = 20 kg (pembagi 6000).</p>
    </div>
  );
}
