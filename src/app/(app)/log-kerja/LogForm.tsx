"use client";

import { useActionState, useEffect, useRef } from "react";
import { addWorkLog, adminUpdateWorkLog, updateWorkLog, type FormState } from "./actions";
import type { LogChoices } from "@/lib/work-log-choices";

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
};

type Choice = { id: string; label: string };

// Pilihan opsional tugas/proyek. Tautan lama yang sudah tidak ada di daftar (mis. tugas selesai) tetap ditawarkan
// supaya mengubah log tidak diam-diam melepasnya.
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
}: {
  today: string;
  defaults?: Defaults;
  choices?: LogChoices;
  currentTask?: Choice | null;
  currentProject?: Choice | null;
}) {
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
          <LinkSelect name="task_id" label="Tugas" options={choices.tasks} current={currentTask ?? null} />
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

  // Kosongkan aktivitas, durasi, dan bukti setelah tersimpan; tanggal dibiarkan.
  useEffect(() => {
    if (state?.ok && formRef.current) {
      const form = formRef.current;
      for (const name of ["activity", "hours", "minutes", "proof", "task_id", "project_id"]) {
        const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
        if (el) el.value = "";
      }
    }
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-3">
      <LogFields today={today} choices={choices} />

      {state && (
        <p className={`text-sm ${state.ok ? "text-brand-700" : "text-red-700"}`}>{state.message}</p>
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
}: {
  id: string;
  today: string;
  defaults: Defaults;
  choices?: LogChoices;
  currentTask?: Choice | null;
  currentProject?: Choice | null;
  adminMode: boolean; // koreksi admin: wajib alasan dan tercatat di audit_log
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    adminMode ? adminUpdateWorkLog : updateWorkLog,
    null,
  );

  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);

  return (
    <form action={formAction} className="flex flex-col gap-3">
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

      {state && !state.ok && <p className="text-sm text-red-700">{state.message}</p>}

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
