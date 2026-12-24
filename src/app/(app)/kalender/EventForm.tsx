"use client";

import { useState, useTransition } from "react";
import AutoUrlInput from "@/components/AutoUrlInput";
import SearchableSelect from "@/components/SearchableSelect";
import type { Employee } from "@/lib/auth";
import type { EmployeeLite } from "@/lib/tasks";
import { EVENT_VISIBILITY, jakartaParts, type CalEvent, type EventVisibility } from "@/lib/calendar";
import { saveEvent, type EventInput } from "./actions";
import PeoplePicker from "../tugas/PeoplePicker";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[15px] outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-100 md:text-sm";

function initial(ev: CalEvent | null, me: Pick<Employee, "id" | "dept_code">, date: string): EventInput {
  if (!ev) {
    return {
      title: "",
      all_day: false,
      start_date: date,
      start_time: "09:00",
      end_date: "",
      end_time: "10:00",
      location: "",
      meet_url: "",
      note: "",
      visibility: "company",
      dept_code: me.dept_code ?? "",
      people: [],
    };
  }
  const s = jakartaParts(ev.starts_at);
  const e = ev.ends_at ? jakartaParts(ev.ends_at) : null;
  return {
    title: ev.title,
    all_day: ev.all_day,
    start_date: s.date,
    start_time: ev.all_day ? "" : s.time,
    end_date: e && e.date !== s.date ? e.date : "",
    end_time: ev.all_day || !e ? "" : e.time,
    location: ev.location ?? "",
    meet_url: ev.meet_url ?? "",
    note: ev.note ?? "",
    visibility: ev.visibility,
    dept_code: ev.dept_code ?? me.dept_code ?? "",
    people: ev.people.map((p) => p.id),
  };
}

// Jendela tambah / ubah acara. Di HP tampil penuh layar.
export default function EventForm({
  event,
  me,
  employees,
  departments,
  defaultDate,
  onClose,
  onSaved,
}: {
  event: CalEvent | null; // null = acara baru
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
  defaultDate: string;
  onClose: () => void;
  onSaved: (id: string, startMonth: string) => void;
}) {
  const [input, setInput] = useState<EventInput>(() => initial(event, me, defaultDate));
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof EventInput>(key: K, value: EventInput[K]) => setInput((cur) => ({ ...cur, [key]: value }));
  const nameOf = (id: string) =>
    employees.find((e) => e.id === id)?.full_name ?? event?.people.find((p) => p.id === id)?.full_name ?? "?";
  const anyDept = me.app_role === "admin" || me.app_role === "ceo";
  const visOptions = (Object.keys(EVENT_VISIBILITY) as EventVisibility[]).filter((v) => v !== "dept" || anyDept || me.dept_code);
  const togglePerson = (id: string) =>
    setInput((cur) => ({ ...cur, people: cur.people.includes(id) ? cur.people.filter((x) => x !== id) : [...cur.people, id] }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveEvent(input, event?.id ?? null);
      if (!res.ok) return setError(res.message);
      onSaved(res.id, input.start_date.slice(0, 7));
    });
  };

  const label = "flex flex-col gap-1 font-medium text-slate-700";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4">
      <form
        onSubmit={submit}
        className="flex max-h-full w-full flex-col overflow-hidden bg-white shadow-xl sm:max-h-[90vh] sm:max-w-xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="font-semibold text-slate-900">{event ? "Ubah acara" : "Tambah acara"}</h2>
          <button type="button" onClick={onClose} className="text-xl leading-none text-slate-500" aria-label="Tutup">
            ×
          </button>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto px-4 py-4 text-[15px] md:text-sm">
          <label className={label}>
            Judul acara
            <input value={input.title} onChange={(e) => set("title", e.target.value)} required maxLength={200} className={inputClass} />
          </label>

          <label className="flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={input.all_day}
              onChange={(e) => set("all_day", e.target.checked)}
              className="h-4 w-4 accent-brand-700"
            />
            Sepanjang hari
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Tanggal mulai
              <input type="date" value={input.start_date} onChange={(e) => set("start_date", e.target.value)} required className={inputClass} />
            </label>
            {!input.all_day && (
              <label className={label}>
                Jam mulai (WIB)
                <input type="time" value={input.start_time} onChange={(e) => set("start_time", e.target.value)} required className={inputClass} />
              </label>
            )}
            <label className={label}>
              <span>
                Tanggal selesai <span className="font-normal text-slate-500">(bila beda hari)</span>
              </span>
              <input
                type="date"
                value={input.end_date}
                min={input.start_date}
                onChange={(e) => set("end_date", e.target.value)}
                className={inputClass}
              />
            </label>
            {!input.all_day && (
              <label className={label}>
                Jam selesai
                <input type="time" value={input.end_time} onChange={(e) => set("end_time", e.target.value)} className={inputClass} />
              </label>
            )}
          </div>

          <label className={label}>
            <span>
              Tempat <span className="font-normal text-slate-500">(boleh kosong)</span>
            </span>
            <input value={input.location} onChange={(e) => set("location", e.target.value)} className={inputClass} />
          </label>
          <label className={label}>
            <span>
              Link meeting <span className="font-normal text-slate-500">(Google Meet/Zoom, boleh kosong)</span>
            </span>
            <AutoUrlInput
              ariaLabel="Link meeting"
              value={input.meet_url}
              onChange={(v) => set("meet_url", v)}
              placeholder="https://meet.google.com/..."
              className={inputClass}
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className={label}>
              <span>Siapa yang melihat</span>
              <SearchableSelect
                value={input.visibility}
                onChange={(v) => set("visibility", v as EventVisibility)}
                searchable={false}
                ariaLabel="Siapa yang melihat"
                className={inputClass}
                options={visOptions.map((v) => ({ value: v, label: EVENT_VISIBILITY[v].label }))}
              />
            </div>
            {input.visibility === "dept" && (
              <div className={label}>
                <span>Departemen</span>
                <SearchableSelect
                  value={input.dept_code}
                  onChange={(v) => set("dept_code", v)}
                  disabled={!anyDept}
                  ariaLabel="Departemen"
                  searchPlaceholder="Cari departemen…"
                  className={inputClass}
                  options={departments
                    .filter((d) => anyDept || d.code === me.dept_code)
                    .map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` }))}
                />
              </div>
            )}
          </div>
          <p className="-mt-1 text-[13px] text-slate-500 md:text-xs">{EVENT_VISIBILITY[input.visibility].hint}</p>

          <div className="flex flex-col gap-1.5">
            <p className="font-medium text-slate-700">
              Peserta <span className="font-normal text-slate-500">(mendapat notifikasi undangan)</span>
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {input.people.map((id) => (
                <span
                  key={id}
                  className="flex items-center gap-1 rounded-full border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-900"
                >
                  {nameOf(id)}
                  <button type="button" aria-label={`Lepas ${nameOf(id)}`} onClick={() => togglePerson(id)} className="text-brand-700 hover:text-red-700">
                    ×
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => setPicking(!picking)}
                className="rounded-full border border-dashed border-slate-400 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                {picking ? "Selesai memilih" : "+ Pilih"}
              </button>
            </div>
          </div>
          {picking && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="mb-2 text-xs font-semibold text-slate-600">Pilih peserta (klik nama untuk memilih / melepas)</p>
              <PeoplePicker
                employees={employees}
                departments={departments}
                myDept={me.dept_code}
                selected={input.people}
                onPick={togglePerson}
              />
            </div>
          )}

          <label className={label}>
            <span>
              Catatan <span className="font-normal text-slate-500">(agenda, persiapan; boleh kosong)</span>
            </span>
            <textarea value={input.note} onChange={(e) => set("note", e.target.value)} rows={3} className={inputClass} />
          </label>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3">
          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending}
              className="flex-1 rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Menyimpan..." : event ? "Simpan perubahan" : "Tambah acara"}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className="rounded-lg border border-slate-300 px-4 py-2.5 font-medium text-slate-700 hover:bg-slate-100"
            >
              Batal
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
