"use client";

import SearchableSelect from "@/components/SearchableSelect";
import { formatNumber } from "@/lib/format";
import { chargeLineLabel, chargeWhen, type ChargeInput, type ChargeProject } from "@/lib/project-charge";
import type { RequestKind } from "@/lib/requests";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

// "Dibebankan ke proyek" (audit I-1, dinas I-9): opsional. Biaya otomatis masuk jurnal proyek (lihat chargeWhen).
export default function ProjectChargeInput({
  projects,
  value,
  onChange,
  kind,
}: {
  projects: ChargeProject[];
  value: ChargeInput;
  onChange: (v: ChargeInput) => void;
  kind: RequestKind;
}) {
  const project = projects.find((p) => p.id === value.project_id) ?? null;
  return (
    <fieldset className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
      <legend className="px-1 text-sm font-medium text-slate-700">
        Biaya proyek? <span className="font-normal text-slate-500">(opsional)</span>
      </legend>
      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        <span>Dibebankan ke proyek</span>
        <SearchableSelect
          value={value.project_id}
          onChange={(v) => onChange({ project_id: v, budget_line_id: "" })}
          ariaLabel="Dibebankan ke proyek"
          searchPlaceholder="Cari proyek…"
          className={inputClass}
          options={[
            { value: "", label: "Bukan biaya proyek" },
            ...projects.map((p) => ({
              value: p.id,
              label: `${p.number ? `${p.number} · ` : ""}${p.name}`,
            })),
          ]}
        />
      </div>
      {project && (
        <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          <span>Pos anggaran</span>
          <SearchableSelect
            value={value.budget_line_id}
            onChange={(v) => onChange({ ...value, budget_line_id: v })}
            ariaLabel="Pos anggaran"
            searchPlaceholder="Cari pos anggaran…"
            className={inputClass}
            options={[
              { value: "", label: "Di luar anggaran / belum tahu" },
              ...project.lines.map((l) => ({
                value: l.id,
                label: `${chargeLineLabel(l)} (anggaran Rp${formatNumber(l.amount)})${l.kind === "capex" ? " · Capex" : ""}`,
              })),
            ]}
          />
          {project.lines.length === 0 && (
            <span className="font-normal text-slate-500">Proyek ini belum punya anggaran; biaya dicatat di luar anggaran.</span>
          )}
        </div>
      )}
      {project && (
        <p className="text-sm text-slate-500">
          Saat {chargeWhen(kind)}, nilainya otomatis masuk jurnal proyek {project.number} (tidak perlu diketik ulang).
        </p>
      )}
    </fieldset>
  );
}
