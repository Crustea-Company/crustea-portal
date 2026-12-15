"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import RupiahInput from "@/components/requests/RupiahInput";
import { PROJECT_TYPES, TYPE_LABEL } from "@/lib/aquaculture";
import { formatNumber } from "@/lib/format";
import { TARGET_DIVISIONS, allocationKey, quarterLabel, type QuarterTarget, type TargetSource } from "@/lib/kpi";
import { TECH_FAMILIES, type TechFamily } from "@/lib/sales";
import {
  composeStrategyNote,
  parseStrategyLinkValue,
  parseStrategyNote,
  serializeStrategyLink,
  type StrategyProductOption,
  type StrategyProjectOption,
} from "@/lib/strategy-realization";
import { saveTarget, type SourceInput } from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-slate-700";

const rp = (n: number) => `Rp${formatNumber(Math.abs(n))}`;

type StrategyDraft = SourceInput["strategies"][number] & { auto_link: string };
type SourceDraft = Omit<SourceInput, "strategies"> & { strategies: StrategyDraft[] };

const toDrafts = (sources: TargetSource[]): SourceDraft[] =>
  sources.map((s) => ({
    id: s.id,
    name: s.name,
    division: s.division,
    weight: s.weight,
    target_amount: s.target_amount,
    alloc_label: s.alloc_label,
    from_sales: s.from_sales,
    strategies: s.strategies.map((g) => {
      const parsed = parseStrategyNote(g.note);
      return {
        id: g.id,
        strategy: g.strategy,
        projection: g.projection,
        note: parsed.cleanNote,
        auto_link: serializeStrategyLink(parsed.link),
        realization: g.realization,
        realization_note: g.realization_note ?? "",
      };
    }),
  }));

const toSubmitSources = (drafts: SourceDraft[]): SourceInput[] =>
  drafts.map((s) => ({
    ...s,
    strategies: s.strategies.map(({ auto_link, ...g }) => ({
      ...g,
      note: composeStrategyNote(g.note, parseStrategyLinkValue(auto_link)),
    })),
  }));

// Ubah target total, sumber (bobot, divisi PIC), dan strategi satu kuartal (admin, CEO).
export default function TargetEditor({
  target,
  sources,
  revenueLabels,
  labelUse,
  products,
  projects,
  onSaved,
}: {
  target: QuarterTarget;
  sources: TargetSource[];
  revenueLabels: string[];
  labelUse: Record<string, number>;
  products: StrategyProductOption[];
  projects: StrategyProjectOption[];
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [total, setTotal] = useState(target.total);
  const [notes, setNotes] = useState(target.notes ?? "");
  const [rows, setRows] = useState<SourceDraft[]>(() => toDrafts(sources));
  const [expandedIdx, setExpandedIdx] = useState<number | null>(0);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!lastAdded) return;
    const t = setTimeout(() => setLastAdded(null), 950);
    return () => clearTimeout(t);
  }, [lastAdded]);

  const setRow = (i: number, patch: Partial<SourceDraft>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setStrategy = (i: number, k: number, patch: Partial<StrategyDraft>) =>
    setRow(i, { strategies: rows[i].strategies.map((g, j) => (j === k ? { ...g, ...patch } : g)) });

  const suggestedNameForLink = (val: string): string => {
    const link = parseStrategyLinkValue(val);
    if (!link) return "";
    if (link.kind === "product") return products.find((p) => p.code === link.code)?.name ?? "";
    if (link.kind === "family") return TECH_FAMILIES[link.family];
    if (link.kind === "project") {
      const p = projects.find((x) => x.id === link.id);
      return p ? p.name : "";
    }
    return `Proyek ${TYPE_LABEL[link.type]}`;
  };

  const weightSum = rows.reduce((s, r) => s + (r.weight ?? 0), 0);
  const projSum = rows.reduce((s, r) => s + r.strategies.reduce((a, g) => a + g.projection, 0), 0);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setTotal(target.total);
          setNotes(target.notes ?? "");
          setRows(toDrafts(sources));
          setExpandedIdx(sources.length <= 2 ? 0 : null);
          setError("");
          setOpen(true);
        }}
        className="rounded-lg border border-brand-600 bg-white px-3.5 py-2 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50"
      >
        Ubah target & strategi
      </button>
    );
  }

  return (
    <div className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setPending(true);
          const res = await saveTarget(target.id, { total, notes, sources: toSubmitSources(rows) });
          setPending(false);
          if (!res.ok) return setError(res.message);
          setOpen(false);
          onSaved?.();
          router.refresh();
        }}
        className="anim-modal flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
      >
        {/* Header modal tetap */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Ubah target & strategi · {quarterLabel(target)}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Klik salah satu sumber di bawah untuk membuka atau menutup rincian bobot dan strateginya.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            aria-label="Tutup"
          >
            ✕
          </button>
        </div>

        {/* Isi scrollable */}
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {/* Target total & ringkasan langsung */}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2">
            <label className={labelClass}>
              Target total {quarterLabel(target)}
              <RupiahInput value={total} onChange={setTotal} />
            </label>
            <label className={labelClass}>
              Catatan kuartal (opsional)
              <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Mis. asumsi kurs atau fokus kuartal" className={inputClass} />
            </label>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:col-span-2">
              <span className={`font-semibold tabular-nums ${weightSum === 100 ? "text-logo-leaf" : "text-amber-700"}`}>
                Total bobot: {formatNumber(weightSum)}% {weightSum === 100 ? "(Pas 100%)" : "(Belum 100%)"}
              </span>
              <span className="tabular-nums text-slate-600">
                Total proyeksi strategi: <strong className="text-slate-900">{rp(projSum)}</strong>
              </span>
            </div>
          </div>

          {/* Daftar sumber (accordion) */}
          <div className="flex flex-col gap-2.5">
            {rows.map((r, i) => {
              const isOpen = expandedIdx === i;
              const rowProj = r.strategies.reduce((a, g) => a + g.projection, 0);
              const old = sources.find((s) => s.id === r.id)?.alloc_label ?? "";
              const used = labelUse[allocationKey(old)] ?? 0;
              const now = allocationKey(r.alloc_label || r.name);
              const labelWarning = used > 0 && now !== allocationKey(old);

              return (
                <fieldset
                  key={r.id ?? `new-${i}`}
                  className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${
                    lastAdded === `s-${i}` ? "anim-page-in anim-flash" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedIdx(isOpen ? null : i)}
                    className="flex w-full items-center justify-between gap-3 bg-slate-50/70 px-3.5 py-3 text-left transition-colors hover:bg-slate-100/70"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`inline-block text-xs text-brand-700 transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`}>
                        ▸
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">{r.name || "Sumber baru (belum dinamai)"}</p>
                        <p className="text-xs text-slate-500">
                          {r.division || "Divisi belum dipilih"}
                          {r.weight != null ? ` · Bobot ${formatNumber(r.weight)}%` : ""}
                          {` · ${r.strategies.length} strategi`}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-700">Proyeksi {rp(rowProj)}</span>
                  </button>

                  {isOpen && (
                    <div className="anim-page-in flex flex-col gap-3 border-t border-slate-200 p-3.5">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <label className={`${labelClass} sm:col-span-2`}>
                          Nama sumber
                          <input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="Mis. Penjualan alat" className={inputClass} />
                        </label>
                        <label className={labelClass}>
                          Divisi PIC
                          <select value={r.division} onChange={(e) => setRow(i, { division: e.target.value })} className={inputClass}>
                            {!r.division && <option value="">Pilih divisi</option>}
                            {TARGET_DIVISIONS.map((d) => (
                              <option key={d}>{d}</option>
                            ))}
                          </select>
                        </label>
                        <label className={labelClass}>
                          Bobot (%)
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            max={100}
                            value={r.weight ?? ""}
                            placeholder="opsional"
                            onChange={(e) => setRow(i, { weight: e.target.value === "" ? null : Number(e.target.value) })}
                            className={inputClass}
                          />
                        </label>
                        <label className={`${labelClass} sm:col-span-2`}>
                          Target alokasi tetap (opsional)
                          <RupiahInput value={r.target_amount ?? 0} onChange={(n) => setRow(i, { target_amount: n || null })} />
                          <span className="font-normal text-slate-500">Kosongkan agar target dihitung otomatis dari bobot × total.</span>
                        </label>
                        <label className={`${labelClass} sm:col-span-2`}>
                          Label alokasi pendapatan
                          <input
                            list="target-alloc-labels"
                            value={r.alloc_label}
                            placeholder={r.name}
                            onChange={(e) => setRow(i, { alloc_label: e.target.value })}
                            className={inputClass}
                          />
                          {labelWarning && (
                            <span className="font-normal text-amber-700">
                              {used} pendapatan kuartal ini memakai label &quot;{old}&quot;. Jika diganti, pendapatan itu pindah ke Alokasi lain.
                            </span>
                          )}
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 sm:col-span-4">
                          <input
                            type="checkbox"
                            checked={r.from_sales}
                            onChange={(e) =>
                              setRows((rs) =>
                                rs.map((x, j) => ({
                                  ...x,
                                  from_sales: j === i ? e.target.checked : e.target.checked ? false : x.from_sales,
                                })),
                              )
                            }
                            className="h-4 w-4 accent-brand-700"
                          />
                          <span>Ambil realisasi otomatis dari Pipeline penjualan</span>
                        </label>
                      </div>

                      {/* Strategi di sumber ini */}
                      <div className="flex flex-col gap-2.5 rounded-xl bg-slate-50 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-700">Daftar strategi ({r.strategies.length})</p>
                          <button
                            type="button"
                            onClick={() => {
                              const nextK = r.strategies.length;
                              setRow(i, {
                                strategies: [
                                  ...r.strategies,
                                  { id: null, strategy: "", projection: 0, note: "", auto_link: "", realization: null, realization_note: "" },
                                ],
                              });
                              setLastAdded(`g-${i}-${nextK}`);
                            }}
                            className="text-xs font-semibold text-brand-700 hover:underline"
                          >
                            + Tambah strategi
                          </button>
                        </div>

                        {r.strategies.length === 0 ? (
                          <p className="text-xs italic text-slate-500">Belum ada strategi di sumber ini.</p>
                        ) : (
                          r.strategies.map((g, k) => (
                            <div
                              key={g.id ?? `g-${k}`}
                              className={`flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-2.5 ${
                                lastAdded === `g-${i}-${k}` ? "anim-page-in anim-flash" : ""
                              }`}
                            >
                              <div className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_11rem_auto]">
                                <input
                                  value={g.strategy}
                                  placeholder="Nama strategi"
                                  onChange={(e) => setStrategy(i, k, { strategy: e.target.value })}
                                  className={`${inputClass} col-span-2 sm:col-span-1`}
                                />
                                <RupiahInput value={g.projection} onChange={(n) => setStrategy(i, k, { projection: n })} />
                                <button
                                  type="button"
                                  onClick={() => setRow(i, { strategies: r.strategies.filter((_, j) => j !== k) })}
                                  className="rounded-lg px-2 text-sm text-red-600 hover:bg-red-50"
                                  aria-label="Hapus strategi"
                                >
                                  ✕
                                </button>
                              </div>
                              <label className={labelClass}>
                                <span>
                                  Tautkan sumber otomatis{" "}
                                  <span className="font-normal text-slate-500">
                                    (ambil realisasi otomatis dari Produk atau Proyek)
                                  </span>
                                </span>
                                <select
                                  value={g.auto_link}
                                  onChange={(e) => {
                                    const nextLink = e.target.value;
                                    const patch: Partial<StrategyDraft> = { auto_link: nextLink };
                                    if (!g.strategy.trim() && nextLink) {
                                      patch.strategy = suggestedNameForLink(nextLink);
                                    }
                                    setStrategy(i, k, patch);
                                  }}
                                  className={inputClass}
                                >
                                  <option value="">Otomatis dari nama strategi / isi manual</option>
                                  <optgroup label="Kelompok produk (/produk)">
                                    {(Object.keys(TECH_FAMILIES) as TechFamily[])
                                      .filter((f) => f !== "other")
                                      .map((f) => (
                                        <option key={`family:${f}`} value={`family:${f}`}>
                                          Semua {TECH_FAMILIES[f]}
                                        </option>
                                      ))}
                                  </optgroup>
                                  {products.length > 0 && (
                                    <optgroup label="Produk spesifik (/produk)">
                                      {products.map((p) => (
                                        <option key={`product:${p.code}`} value={`product:${p.code}`}>
                                          {p.name}
                                        </option>
                                      ))}
                                    </optgroup>
                                  )}
                                  <optgroup label="Jenis proyek (/projects)">
                                    {PROJECT_TYPES.map((pt) => (
                                      <option key={`project_type:${pt}`} value={`project_type:${pt}`}>
                                        Semua proyek {TYPE_LABEL[pt]}
                                      </option>
                                    ))}
                                  </optgroup>
                                  {projects.length > 0 && (
                                    <optgroup label="Proyek spesifik (/projects)">
                                      {projects.map((p) => (
                                        <option key={`project:${p.id}`} value={`project:${p.id}`}>
                                          {p.number ? `${p.number} · ` : ""}
                                          {p.name} ({TYPE_LABEL[p.type]})
                                        </option>
                                      ))}
                                    </optgroup>
                                  )}
                                </select>
                              </label>
                              <textarea
                                value={g.note}
                                rows={1}
                                placeholder="Catatan / indikator strategi (opsional)"
                                onChange={(e) => setStrategy(i, k, { note: e.target.value })}
                                className={inputClass}
                              />
                              <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                                <label className={labelClass}>
                                  <span>
                                    Realisasi manual{" "}
                                    <span className="font-normal text-slate-400">(kosongkan = otomatis)</span>
                                  </span>
                                  <RupiahInput value={g.realization ?? 0} onChange={(n) => setStrategy(i, k, { realization: n || null })} />
                                </label>
                                <label className={labelClass}>
                                  Progres / keterangan
                                  <textarea
                                    value={g.realization_note}
                                    rows={1}
                                    placeholder="Opsional"
                                    onChange={(e) => setStrategy(i, k, { realization_note: e.target.value })}
                                    className={inputClass}
                                  />
                                </label>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Hapus sumber "${r.name || "baru"}" beserta strateginya?`)) {
                              setRows((rs) => rs.filter((_, j) => j !== i));
                              setExpandedIdx(null);
                            }
                          }}
                          className="text-xs font-medium text-red-600 hover:underline"
                        >
                          Hapus sumber ini
                        </button>
                      </div>
                    </div>
                  )}
                </fieldset>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              const nextIdx = rows.length;
              setRows((rs) => [
                ...rs,
                { id: null, name: "", division: "", weight: null, target_amount: null, alloc_label: "", from_sales: false, strategies: [] },
              ]);
              setExpandedIdx(nextIdx);
              setLastAdded(`s-${nextIdx}`);
            }}
            className="self-start rounded-lg border border-brand-600 px-3.5 py-2 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50"
          >
            + Tambah sumber target
          </button>

          {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>

        {/* Footer modal tetap */}
        <div className="flex items-center gap-2 border-t border-slate-200 bg-white px-5 py-3.5">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
          >
            {pending ? "Menyimpan..." : "Simpan target"}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
          >
            Batal
          </button>
        </div>

        <datalist id="target-alloc-labels">
          {[...new Set([...sources.map((s) => s.alloc_label), ...revenueLabels])].map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
      </form>
    </div>
  );
}
