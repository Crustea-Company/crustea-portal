"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import FormattedNumberInput from "@/components/FormattedNumberInput";
import SearchableSelect from "@/components/SearchableSelect";
import { DEPT_ORDER, type KpiItem } from "@/lib/kpi";
import { deleteKpiItem, saveKpiItem, type KpiInput } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const hint = "font-normal text-slate-500";

export type KpiFormOptions = {
  depts: string[]; // departemen yang boleh dipilih pengguna ini
  people: { id: string; full_name: string; dept_code: string | null }[];
  objectives: { code: string; objective: string; dept_code: string }[];
  programs: { id: string; name: string }[];
  allocLabels: string[]; // label alokasi sumber target kuartal
};

// Tambah / ubah item KPI (admin, CEO, head departemen item; dicek juga oleh aturan database write_kpi).
export default function KpiItemForm({
  item,
  defaultDept,
  options,
  onDone,
  onSaved,
}: {
  item: KpiItem | null;
  defaultDept: string;
  options: KpiFormOptions;
  onDone: () => void;
  onSaved?: (kind: "create" | "update" | "delete") => void;
}) {
  const router = useRouter();
  const [f, setF] = useState<KpiInput>({
    objective_code: item?.objective_code ?? "",
    objective: item?.objective ?? "",
    dept_code: item?.dept_code ?? (options.depts.includes(defaultDept) ? defaultDept : options.depts[0]),
    item: item?.item ?? "",
    pic_type: item?.pic_type ?? "person",
    pic_id: item?.pic_id ?? "",
    target_value: item?.target_value ?? null,
    target_unit: item?.target_unit ?? "",
    target_period: item?.target_period === "quarter" || item?.target_period === "year" ? item.target_period : "",
    target_weeks: item?.target_weeks ?? "",
    program_id: item?.project_id ?? item?.program_id ?? "",
    alloc_label: item?.alloc_label ?? "",
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<KpiInput>) => setF((x) => ({ ...x, ...patch }));
  const objectives = options.objectives.filter((o) => o.dept_code === f.dept_code);
  const people = [...options.people].sort(
    (a, b) => Number(b.dept_code === f.dept_code) - Number(a.dept_code === f.dept_code) || a.full_name.localeCompare(b.full_name),
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setPending(true);
    const res = await saveKpiItem(f, item?.id ?? null);
    setPending(false);
    if (!res.ok) return setError(res.message);
    onSaved?.(item ? "update" : "create");
    onDone();
    router.refresh();
  }

  async function remove() {
    if (!item || !confirm(`Hapus item KPI "${item.item}"? Tindakan ini tidak bisa dibatalkan.`)) return;
    setPending(true);
    const res = await deleteKpiItem(item.id);
    setPending(false);
    if (!res.ok) return setError(res.message);
    onSaved?.("delete");
    onDone();
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="anim-page-in flex flex-col gap-4 rounded-2xl border border-brand-200 bg-brand-50/40 p-4">
      <div className="flex items-center justify-between gap-2 border-b border-brand-200/70 pb-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{item ? "Ubah detail item KPI" : "Tambah item KPI baru"}</h3>
          <p className="text-xs text-slate-600">Tentukan objective, uraian indikator, PIC penanggung jawab, dan target capaiannya.</p>
        </div>
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg px-2.5 py-1 text-sm font-medium text-slate-600 transition-colors hover:bg-white/80 hover:text-slate-900"
        >
          Tutup
        </button>
      </div>

      {/* Kelompok 1: Identitas & Objective */}
      <div className="flex flex-col gap-3">
        <p className="text-xs font-semibold text-brand-900">1. Objective & uraian KPI</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_11rem_1fr] sm:items-end">
          <div className={labelClass}>
            <span>Departemen</span>
            <SearchableSelect
              ariaLabel="Departemen"
              searchable={false}
              value={f.dept_code}
              onChange={(v) => set({ dept_code: v })}
              className={inputClass}
              options={[...DEPT_ORDER].sort((a, b) => a.localeCompare(b, "id")).filter((d) => options.depts.includes(d)).map((d) => ({ value: d, label: d }))}
            />
          </div>
          <label className={labelClass}>
            <span>
              Kode objective <span className={hint}>(mis. BDS-A.1)</span>
            </span>
            <input
              required
              list={`kpi-obj-${item?.id ?? "baru"}`}
              value={f.objective_code}
              onChange={(e) => {
                const code = e.target.value;
                const found = objectives.find((o) => o.code === code);
                set({ objective_code: code, ...(found ? { objective: found.objective } : {}) });
              }}
              className={inputClass}
            />
            <datalist id={`kpi-obj-${item?.id ?? "baru"}`}>
              {objectives.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.objective}
                </option>
              ))}
            </datalist>
          </label>
          <label className={labelClass}>
            Nama objective
            <input required value={f.objective} onChange={(e) => set({ objective: e.target.value })} className={inputClass} />
          </label>
        </div>
        <label className={labelClass}>
          Uraian item KPI
          <textarea
            required
            rows={2}
            value={f.item}
            onChange={(e) => set({ item: e.target.value })}
            placeholder="Contoh: Mendapatkan 20 prospek tambak baru di wilayah Jawa Tengah"
            className={inputClass}
          />
        </label>
      </div>

      {/* Kelompok 2: PIC & Target */}
      <div className="flex flex-col gap-3 border-t border-brand-200/60 pt-3">
        <p className="text-xs font-semibold text-brand-900">2. Penanggung jawab (PIC) & target</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className={labelClass}>
            <span>PIC</span>
            <SearchableSelect
              ariaLabel="PIC"
              placeholder="Pilih PIC"
              searchPlaceholder="Cari PIC…"
              value={f.pic_type === "department" ? "__dept" : f.pic_id}
              onChange={(v) =>
                v === "__dept" ? set({ pic_type: "department", pic_id: "" }) : set({ pic_type: "person", pic_id: v })
              }
              className={inputClass}
              options={[
                { value: "__dept", label: `Departemen ${f.dept_code} (semua anggota)` },
                ...people.map((p) => ({ value: p.id, label: `${p.full_name}${p.dept_code ? ` (${p.dept_code})` : ""}` })),
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className={labelClass}>
              Target angka
              <FormattedNumberInput
                allowDecimal
                ariaLabel="Target angka"
                value={f.target_value ?? ""}
                placeholder="opsional"
                onChange={(v) => set({ target_value: v === "" ? null : Number(v) })}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              Satuan
              <input value={f.target_unit} onChange={(e) => set({ target_unit: e.target.value })} placeholder="mis. lead, unit, Rp" className={inputClass} />
            </label>
          </div>
          <div className={labelClass}>
            <span>Periode target</span>
            <SearchableSelect
              ariaLabel="Periode target"
              searchable={false}
              value={f.target_period}
              onChange={(v) => set({ target_period: v as KpiInput["target_period"] })}
              className={inputClass}
              options={[
                { value: "", label: "Tidak ditentukan" },
                { value: "quarter", label: "Per kuartal" },
                { value: "year", label: "Per tahun" },
              ]}
            />
          </div>
          <label className={labelClass}>
            <span>
              Minggu target <span className={hint}>(mis. 9-W1;9-W2)</span>
            </span>
            <input value={f.target_weeks} onChange={(e) => set({ target_weeks: e.target.value })} placeholder="bulan-minggu" className={inputClass} />
          </label>
        </div>
      </div>

      {/* Kelompok 3: Keterkaitan opsional */}
      <div className="flex flex-col gap-3 border-t border-brand-200/60 pt-3">
        <p className="text-xs font-semibold text-brand-900">3. Tautan proyek / program &amp; realisasi otomatis (opsional)</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className={labelClass}>
            <span>Proyek / Program terkait</span>
            <SearchableSelect
              ariaLabel="Proyek / Program terkait"
              searchPlaceholder="Cari proyek / program…"
              value={f.program_id}
              onChange={(v) => set({ program_id: v })}
              className={inputClass}
              options={[
                { value: "", label: "Tanpa proyek / program" },
                ...options.programs.map((p) => ({ value: p.id, label: p.name })),
                ...(f.program_id && !options.programs.some((p) => p.id === f.program_id)
                  ? [{ value: f.program_id, label: "Proyek saat ini" }]
                  : []),
              ]}
            />
          </div>
          <div className={labelClass}>
            <span>
              Ambil angka otomatis dari Target kuartal <span className={hint}>(untuk KPI pendapatan)</span>
            </span>
            <SearchableSelect
              ariaLabel="Alokasi target kuartal"
              searchPlaceholder="Cari sumber target…"
              value={f.alloc_label}
              onChange={(v) => set({ alloc_label: v })}
              className={inputClass}
              options={[
                { value: "", label: "Diisi manual oleh PIC" },
                ...options.allocLabels.map((l) => ({ value: l, label: l })),
                ...(f.alloc_label && !options.allocLabels.includes(f.alloc_label)
                  ? [{ value: f.alloc_label, label: f.alloc_label }]
                  : []),
              ]}
            />
          </div>
        </div>
      </div>

      {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
        >
          {pending ? "Menyimpan..." : item ? "Simpan perubahan" : "Tambah item KPI"}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          Batal
        </button>
        {item && (
          <button
            type="button"
            disabled={pending}
            onClick={remove}
            className="ml-auto rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-60"
          >
            Hapus item
          </button>
        )}
      </div>
    </form>
  );
}

// Tombol "+ Tambah item KPI" yang dapat dikendalikan dari luar atau mandiri.
export function NewKpiItem({
  defaultDept,
  options,
  open: controlledOpen,
  onOpenChange,
}: {
  defaultDept: string;
  options: KpiFormOptions;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
      >
        + Tambah item KPI
      </button>
    );
  }
  return <KpiItemForm item={null} defaultDept={defaultDept} options={options} onDone={() => setOpen(false)} />;
}
