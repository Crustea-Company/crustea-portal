"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import RupiahInput from "@/components/requests/RupiahInput";
import { createQuarter } from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

// Buat target kuartal baru (admin, CEO). Sumber & strategi disalin dari kuartal terakhir.
export default function NewQuarter({ defaultYear, defaultQuarter }: { defaultYear: number; defaultQuarter: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(defaultYear);
  const [quarter, setQuarter] = useState(defaultQuarter);
  const [total, setTotal] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-xl border border-brand-600 bg-white px-3.5 py-2 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50"
      >
        + Kuartal baru
      </button>
    );
  }

  return (
    <div className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setPending(true);
          const res = await createQuarter(year, quarter, total);
          setPending(false);
          if (!res.ok) return setError(res.message);
          setOpen(false);
          router.push(`/kpi/target?q=${res.id}`);
          router.refresh();
        }}
        className="anim-modal flex w-full max-w-md flex-col gap-3.5 rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Buat target kuartal baru</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Sumber, bobot, dan daftar strategi akan disalin otomatis dari kuartal terakhir.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
            aria-label="Tutup"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Tahun
            <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className={inputClass} />
          </label>
          <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            <span>Kuartal</span>
            <SearchableSelect
              ariaLabel="Kuartal"
              searchable={false}
              value={String(quarter)}
              onChange={(v) => setQuarter(Number(v))}
              className={inputClass}
              options={[
                { value: "1", label: "Q1 (Jan–Mar)" },
                { value: "2", label: "Q2 (Apr–Jun)" },
                { value: "3", label: "Q3 (Jul–Sep)" },
                { value: "4", label: "Q4 (Okt–Des)" },
              ]}
            />
          </div>
        </div>

        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Target total kuartal (Rp)
          <RupiahInput value={total} onChange={setTotal} />
        </label>

        {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
          >
            {pending ? "Membuat..." : "Buat kuartal"}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
          >
            Batal
          </button>
        </div>
      </form>
    </div>
  );
}
