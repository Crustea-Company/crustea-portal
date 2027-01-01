"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import RupiahInput from "@/components/requests/RupiahInput";
import { REVENUE_STATUS, type Revenue } from "@/lib/kpi";
import { deleteRevenue, saveRevenue, type RevenueInput } from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition-colors focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-100 disabled:text-slate-500";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";

// Tombol + form catat / ubah pendapatan (F&A, admin, CEO).
export default function RevenueEditor({
  revenue,
  labels,
  defaultDate,
  onSaved,
}: {
  revenue: Revenue | null;
  labels: string[];
  defaultDate: string;
  onSaved?: (action: "save" | "delete", id: string | null) => void;
}) {
  const router = useRouter();
  const init = (): RevenueInput => ({
    revenue_date: revenue?.revenue_date ?? defaultDate,
    amount: revenue?.amount ?? 0,
    allocation: revenue?.allocation ?? "",
    status: revenue?.status ?? "paid",
    description: revenue?.description ?? "",
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<RevenueInput>(init);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<RevenueInput>) => setForm((f) => ({ ...f, ...patch }));
  // Cermin baris Pemasukan jurnal proyek (audit I-2, migrasi 078): di sini hanya alokasi & status.
  const fromJournal = Boolean(revenue?.project_tx_id);
  const options = form.allocation && !labels.includes(form.allocation) ? [...labels, form.allocation] : labels;

  async function run(kind: "save" | "delete", action: () => Promise<{ ok: true } | { ok: false; message: string }>) {
    setError("");
    setPending(true);
    const res = await action();
    setPending(false);
    if (!res.ok) return setError(res.message);
    setOpen(false);
    onSaved?.(kind, revenue?.id ?? null);
    router.refresh();
  }

  if (!open) {
    return revenue ? (
      <button
        type="button"
        onClick={() => {
          setForm(init());
          setError("");
          setOpen(true);
        }}
        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50"
      >
        Ubah
      </button>
    ) : (
      <button
        type="button"
        onClick={() => {
          setForm(init());
          setError("");
          setOpen(true);
        }}
        className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800 sm:text-sm"
      >
        + Catat pendapatan
      </button>
    );
  }

  return (
    <div className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run("save", () => saveRevenue(form, revenue?.id ?? null));
        }}
        className="anim-modal flex max-h-[90vh] w-full max-w-md flex-col gap-3.5 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">{revenue ? "Ubah catatan pendapatan" : "Catat pendapatan baru"}</h2>
            <p className="mt-0.5 text-xs text-slate-500">Hanya pendapatan berstatus Lunas (PAID) yang dihitung ke target kuartal.</p>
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

        {fromJournal && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Catatan ini berasal dari jurnal proyek. Keterangan, tanggal, dan nilai diubah di jurnal proyek; di sini Anda cukup mengatur alokasi dan status lunasnya.
          </p>
        )}

        <label className={labelClass}>
          Keterangan
          <input
            value={form.description}
            disabled={fromJournal}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="Mis. Termin 1 proyek tambak X"
            className={inputClass}
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            Tanggal
            <input type="date" value={form.revenue_date} disabled={fromJournal} onChange={(e) => set({ revenue_date: e.target.value })} className={inputClass} />
            <DatePreview value={form.revenue_date} compact />
          </label>
          <label className={labelClass}>
            Nilai (Rp)
            {fromJournal ? (
              <input value={form.amount.toLocaleString("id-ID")} disabled className={inputClass} />
            ) : (
              <RupiahInput value={form.amount} onChange={(n) => set({ amount: n })} />
            )}
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-slate-700">Status pembayaran</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Status pembayaran">
            {(Object.keys(REVENUE_STATUS) as RevenueInput["status"][]).map((s) => {
              const active = form.status === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => set({ status: s })}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                    active
                      ? s === "paid"
                        ? "border-logo-leaf bg-brand-50 text-brand-900"
                        : "border-amber-500 bg-amber-50 text-amber-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {REVENUE_STATUS[s]}
                </button>
              );
            })}
          </div>
        </div>

        <div className={labelClass}>
          <span>Alokasi (sumber target)</span>
          <SearchableSelect
            ariaLabel="Alokasi sumber target"
            searchPlaceholder="Cari sumber target…"
            value={form.allocation}
            onChange={(v) => set({ allocation: v })}
            className={inputClass}
            options={[
              { value: "", label: "Belum dipilih / lainnya" },
              ...options.map((l) => ({ value: l, label: l })),
            ]}
          />
          <span className="text-xs font-normal text-slate-500">Penjualan teknologi tidak perlu dicatat di sini karena otomatis dari Pipeline penjualan.</span>
        </div>

        {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
          >
            {pending ? "Menyimpan..." : "Simpan"}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
          >
            Batal
          </button>
          {revenue && !fromJournal && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm("Hapus catatan pendapatan ini?")) run("delete", () => deleteRevenue(revenue.id));
              }}
              className="ml-auto rounded-lg px-3 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
            >
              Hapus
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
