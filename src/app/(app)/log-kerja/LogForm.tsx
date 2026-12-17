"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { addWorkLog, adminUpdateWorkLog, updateWorkLog, type FormState } from "./actions";
import type { LogChoices, LogTaskChoice } from "@/lib/work-log-choices";
import { groupKpiChoices, kpiChoiceLabel } from "@/lib/kpi-choices";
import { normalizeText } from "@/lib/search";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

// Isian jam/menit: lebar tetap supaya tidak terjepit di kolom sempit (mis. Beranda).
const numberClass = inputClass.replace("w-full", "w-20 shrink-0");

type Defaults = {
  log_date: string;
  activity: string;
  minutes: number;
  proof: string | null;
  task_id?: string | null;
  project_id?: string | null;
  kpi_item_id?: number | null;
};

type Choice = { id: string; label: string; status?: string };

// Pemilih tugas dengan pencarian cepat (tugas Berjalan di urutan teratas).
function SearchableTaskSelect({
  options,
  current,
  resetSignal,
  onSelect,
}: {
  options: LogTaskChoice[];
  current: Choice | null;
  resetSignal?: number;
  onSelect?: (task: LogTaskChoice | null) => void;
}) {
  const list = useMemo(
    () => (current && !options.some((o) => o.id === current.id) ? [current, ...options] : options),
    [options, current],
  );
  const [selectedId, setSelectedId] = useState(current?.id ?? "");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (resetSignal) {
      setSelectedId("");
      setQuery("");
      setOpen(false);
    }
  }, [resetSignal]);

  const selected = list.find((o) => o.id === selectedId) ?? null;
  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return list.slice(0, 30);
    return list.filter((o) => normalizeText(o.label).includes(q)).slice(0, 30);
  }, [list, query]);

  if (list.length === 0) return null;

  return (
    <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
      <span>
        Tugas <span className="font-normal text-slate-500">(boleh kosong · ketik untuk mencari)</span>
      </span>
      <input type="hidden" name="task_id" value={selectedId} />
      {selected ? (
        <div className="anim-fade-in flex items-center justify-between gap-2 rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          <span className="min-w-0 truncate font-medium">{selected.label}</span>
          <button
            type="button"
            onClick={() => {
              setSelectedId("");
              setQuery("");
              setOpen(true);
              onSelect?.(null);
            }}
            className="shrink-0 text-xs font-semibold text-brand-700 hover:underline"
          >
            Ganti
          </button>
        </div>
      ) : (
        <div className="relative">
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder="Cari kode atau judul tugas saya..."
            aria-label="Cari dan pilih tugas"
            className={inputClass}
          />
          {open && (
            <ul className="anim-pop-in absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-lg">
              <li>
                <button
                  type="button"
                  onMouseDown={() => {
                    setSelectedId("");
                    setOpen(false);
                    onSelect?.(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-xs text-slate-500 hover:bg-slate-50"
                >
                  Tidak tertaut ke tugas
                </button>
              </li>
              {filtered.length === 0 ? (
                <li className="px-3 py-2 text-xs text-slate-400">Tidak ada tugas yang cocok.</li>
              ) : (
                filtered.map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      onMouseDown={() => {
                        setSelectedId(o.id);
                        setQuery("");
                        setOpen(false);
                        onSelect?.(o);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-slate-800 hover:bg-brand-50 hover:text-brand-900"
                    >
                      <span className="min-w-0 truncate">{o.label}</span>
                      {o.status === "on_going" && (
                        <span className="shrink-0 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                          Berjalan
                        </span>
                      )}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// Pilihan opsional proyek. Tautan lama tetap ditawarkan supaya mengubah log tidak diam-diam melepasnya.
function LinkSelect({ name, label, options, current }: { name: string; label: string; options: Choice[]; current: Choice | null }) {
  const list = current && !options.some((o) => o.id === current.id) ? [current, ...options] : options;
  if (list.length === 0) return null;
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
      {label} <span className="font-normal text-slate-500">(boleh kosong)</span>
      <select name={name} defaultValue={current?.id ?? ""} className={inputClass}>
        <option value="">Tidak ada</option>
        {list.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// Kolom isian yang sama untuk form catat baru dan form ubah.
function LogFields({
  today,
  defaults,
  choices,
  currentTask,
  currentProject,
  resetSignal,
}: {
  today: string;
  defaults?: Defaults;
  choices?: LogChoices;
  currentTask?: Choice | null;
  currentProject?: Choice | null;
  resetSignal?: number;
}) {
  const [kpiId, setKpiId] = useState<string>(defaults?.kpi_item_id != null ? String(defaults.kpi_item_id) : "");
  const [kpiFromTask, setKpiFromTask] = useState(false);

  useEffect(() => {
    if (resetSignal) {
      setKpiId("");
      setKpiFromTask(false);
    }
  }, [resetSignal]);

  const handleTaskSelect = (task: LogTaskChoice | null) => {
    if (task?.kpi_item_id != null) {
      setKpiId(String(task.kpi_item_id));
      setKpiFromTask(true);
    } else if (kpiFromTask) {
      setKpiId("");
      setKpiFromTask(false);
    }
  };

  return (
    <>
      {/* @container: susunan mengikuti lebar kotak form, bukan lebar layar. */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-[1fr_auto]">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Tanggal
          <input
            type="date"
            name="log_date"
            defaultValue={defaults?.log_date ?? today}
            max={today}
            required
            className={inputClass}
          />
        </label>
        <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Durasi
          <div className="flex items-center gap-2">
            <input
              type="number"
              name="hours"
              min={0}
              max={24}
              step={1}
              inputMode="numeric"
              placeholder="0"
              aria-label="Jam"
              defaultValue={defaults ? Math.floor(defaults.minutes / 60) : undefined}
              className={numberClass}
            />
            <span className="text-slate-500">jam</span>
            <input
              type="number"
              name="minutes"
              min={0}
              max={59}
              step={1}
              inputMode="numeric"
              placeholder="0"
              aria-label="Menit"
              defaultValue={defaults ? defaults.minutes % 60 : undefined}
              className={numberClass}
            />
            <span className="text-slate-500">menit</span>
          </div>
        </div>
        </div>
      </div>

      <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        Aktivitas
        <textarea
          name="activity"
          required
          rows={2}
          placeholder="Contoh: Rapat dengan BUMDES Amanah"
          defaultValue={defaults?.activity}
          className={inputClass}
        />
      </label>

      {choices && (
        <>
          <SearchableTaskSelect
            options={choices.tasks}
            current={currentTask ?? null}
            resetSignal={resetSignal}
            onSelect={handleTaskSelect}
          />
          {(choices.kpis.length > 0 || kpiId) && (
            <div className="rounded-xl border border-brand-300 bg-brand-50/70 p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-brand-900">KPI Terkait</span>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                  {kpiFromTask ? "Otomatis dari Tugas" : "Disarankan · Opsional"}
                </span>
              </div>
              <select
                name="kpi_item_id"
                aria-label="KPI Terkait"
                value={kpiId}
                onChange={(e) => {
                  setKpiId(e.target.value);
                  setKpiFromTask(false);
                }}
                className={`${inputClass} border-brand-300 text-sm`}
              >
                <option value="">— Belum dihubungkan ke KPI —</option>
                {kpiId && !choices.kpis.some((k) => String(k.id) === kpiId) && (
                  <option value={kpiId}>(KPI saat ini)</option>
                )}
                {groupKpiChoices(choices.kpis, choices.myDept).map((g) => (
                  <optgroup
                    key={g.dept}
                    label={g.isPrimary ? `KPI Departemen Anda (${g.dept})` : `KPI Departemen ${g.dept}`}
                  >
                    {g.items.map((k) => (
                      <option key={k.id} value={k.id}>
                        {kpiChoiceLabel(k)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-brand-800/90">
                Bila memilih Tugas yang sudah punya KPI, pilihan ini terisi otomatis. Anda juga bisa memilih KPI langsung.
              </p>
            </div>
          )}
          <LinkSelect name="project_id" label="Proyek" options={choices.projects} current={currentProject ?? null} />
        </>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        Bukti <span className="font-normal text-slate-500">(link atau keterangan, boleh kosong)</span>
        <input
          type="text"
          name="proof"
          placeholder="https://..."
          defaultValue={defaults?.proof ?? undefined}
          className={inputClass}
        />
      </label>
    </>
  );
}

export default function LogForm({ today, choices }: { today: string; choices?: LogChoices }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addWorkLog, null);
  const formRef = useRef<HTMLFormElement>(null);
  const [resetSignal, setResetSignal] = useState(0);

  // Kosongkan aktivitas, durasi, dan bukti setelah tersimpan; tanggal dibiarkan.
  useEffect(() => {
    if (state?.ok && formRef.current) {
      const form = formRef.current;
      for (const name of ["activity", "hours", "minutes", "proof", "project_id"]) {
        const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
        if (el) el.value = "";
      }
      setResetSignal((n) => n + 1);
    }
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-3">
      <LogFields today={today} choices={choices} resetSignal={resetSignal} />

      {state && (
        <p
          className={`anim-pop-in rounded-lg px-3 py-2 text-sm ${
            state.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-700"
          }`}
        >
          {state.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending ? "Menyimpan..." : "Simpan log"}
      </button>
    </form>
  );
}

export function EditLogForm({
  id,
  today,
  defaults,
  choices,
  currentTask,
  currentProject,
  adminMode,
  onDone,
  onSaved,
}: {
  id: string;
  today: string;
  defaults: Defaults;
  choices?: LogChoices;
  currentTask?: Choice | null;
  currentProject?: Choice | null;
  adminMode: boolean; // koreksi admin: wajib alasan dan tercatat di audit_log
  onDone: () => void;
  onSaved?: () => void;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    adminMode ? adminUpdateWorkLog : updateWorkLog,
    null,
  );

  useEffect(() => {
    if (state?.ok) {
      onSaved?.();
      onDone();
    }
  }, [state, onDone, onSaved]);

  return (
    <form action={formAction} className="anim-page-in flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <LogFields
        today={today}
        defaults={defaults}
        // Koreksi admin tidak mengubah tautan (hanya tanggal, aktivitas, durasi, bukti).
        choices={adminMode ? undefined : choices}
        currentTask={currentTask}
        currentProject={currentProject}
      />

      {adminMode && (
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Alasan koreksi <span className="font-normal text-slate-500">(wajib, tercatat di riwayat)</span>
          <textarea name="reason" required rows={2} className={inputClass} />
        </label>
      )}

      {state && !state.ok && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.message}</p>}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="flex-1 rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
        >
          {pending ? "Menyimpan..." : "Simpan perubahan"}
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={pending}
          className="rounded-lg border border-slate-300 px-4 py-2.5 font-medium text-slate-700 hover:bg-slate-100"
        >
          Batal
        </button>
      </div>
    </form>
  );
}
