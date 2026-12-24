"use client";

import { useMemo, useState, useTransition } from "react";
import DraftBanner from "@/components/DraftBanner";
import { useFormDraft } from "@/lib/use-form-draft";
import type { Employee } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  canCreateInDept,
  type EmployeeLite,
  type Sprint,
  type Task,
  type TaskStatus,
} from "@/lib/tasks";
import {
  workstreamColorStyle,
  workstreamKey,
  type TaskWorkstream,
} from "@/lib/task-workstreams";
import { newChecklistItemId, type TaskChecklistItem } from "@/lib/task-checklist";
import {
  FREQUENCY_LABEL,
  RECURRENCE_FREQUENCIES,
  SHIFT_HOLIDAY_LABEL,
  WEEKDAY_OPTIONS,
  isoWeekday,
  previewOccurrences,
  type HolidayShift,
  type RecurrenceFrequency,
  type TaskRecurrence,
} from "@/lib/task-recurrence";
import { groupKpiChoices, kpiChoiceLabel, type KpiChoice } from "@/lib/kpi-choices";
import { createTask, saveTaskRecurrence, updateTask, type TaskInput } from "./actions";
import PeoplePicker from "./PeoplePicker";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-100";

// Jendela tambah / ubah tugas. Di HP tampil penuh layar.
export default function TaskForm({
  task,
  me,
  employees,
  departments,
  sprints,
  programs = [],
  kpis = [],
  workstreams = [],
  holidays = [],
  today,
  recurrenceMigrationReady = false,
  defaultSprintId,
  defaultDeptCode,
  defaultStatus,
  defaultWorkstream,
  defaultProgramId,
  onClose,
  onSaved,
  onRecurrenceSaved,
}: {
  task: Task | null; // null = tugas baru
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
  sprints: Sprint[];
  programs?: { id: string; name: string }[]; // program berjalan (Program & Prioritas)
  kpis?: KpiChoice[];
  workstreams?: TaskWorkstream[];
  holidays?: string[];
  today?: string;
  recurrenceMigrationReady?: boolean;
  defaultSprintId: number | null;
  defaultDeptCode?: string;
  defaultStatus?: TaskStatus;
  defaultWorkstream?: string;
  defaultProgramId?: string | null;
  onClose: () => void;
  onSaved: (task: Task, isNew: boolean) => void;
  onRecurrenceSaved?: (recurrence: TaskRecurrence, spawnedTask?: Task) => void;
}) {
  const people = (role: "pic" | "support") =>
    task ? task.task_people.filter((p) => p.role === role).map((p) => p.employee_id) : [];

  const initialDept =
    task?.dept_code ??
    (defaultDeptCode && canCreateInDept(defaultDeptCode, me) ? defaultDeptCode : null) ??
    me.dept_code ??
    departments[0]?.code ??
    "";

  const [input, setInput] = useState<TaskInput>(() => ({
    dept_code: initialDept,
    title: task?.title ?? "",
    workstream: task?.workstream ?? defaultWorkstream ?? "",
    output: task?.output ?? "",
    status: task?.status ?? defaultStatus ?? "not_started",
    start_date: task?.start_date ?? "",
    deadline: task?.deadline ?? "",
    is_priority: task?.is_priority ?? false,
    sprint_id: task ? task.sprint_id : defaultSprintId,
    program_id: task ? (task.project_id ?? task.program_id ?? null) : (defaultProgramId ?? null),
    kpi_item_id: task?.kpi_item_id ?? null,
    notes: task?.notes ?? "",
    pics: task ? people("pic") : [me.id],
    supports: people("support"),
  }));
  const [customWsMode, setCustomWsMode] = useState(false);
  const [pickerFor, setPickerFor] = useState<"pic" | "support" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const todayIso = today ?? new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const [mode, setMode] = useState<"one_off" | "recurring">("one_off");
  const [recFreq, setRecFreq] = useState<RecurrenceFrequency>("weekly");
  const [recInterval, setRecInterval] = useState(14);
  const [recWeekdays, setRecWeekdays] = useState<number[]>(() => [isoWeekday(todayIso)]);
  const [recDayOfMonth, setRecDayOfMonth] = useState<number>(() => Number(todayIso.slice(8, 10)) || 1);
  const [recMonthEnd, setRecMonthEnd] = useState(false);
  const [recDuration, setRecDuration] = useState(0);
  const [recShift, setRecShift] = useState<HolidayShift>("next_workday");
  const [recSkipOpen, setRecSkipOpen] = useState(true);
  const [recStartOn, setRecStartOn] = useState(todayIso);
  const [recEndOn, setRecEndOn] = useState("");
  const [recSpawnNow, setRecSpawnNow] = useState(true);
  const [recChecklistText, setRecChecklistText] = useState("");

  const holidaySet = useMemo(() => new Set(holidays), [holidays]);
  const recPreview = useMemo(() => {
    if (mode !== "recurring" || recFreq === "after_completion") return [];
    const anchor = recStartOn && recStartOn > todayIso ? recStartOn : todayIso;
    return previewOccurrences(
      {
        frequency: recFreq,
        interval_value: recInterval,
        weekdays: recWeekdays,
        day_of_month: recMonthEnd ? null : recDayOfMonth,
        is_month_end: recMonthEnd,
        duration_days: recDuration,
        shift_holiday: recShift,
        start_on: recStartOn || todayIso,
        end_on: recEndOn || null,
      },
      anchor,
      holidaySet,
      3,
    );
  }, [mode, recFreq, recInterval, recWeekdays, recDayOfMonth, recMonthEnd, recDuration, recShift, recStartOn, recEndOn, todayIso, holidaySet]);

  const toggleRecWeekday = (iso: number) =>
    setRecWeekdays((cur) =>
      cur.includes(iso) ? cur.filter((x) => x !== iso) : [...cur, iso].sort((a, b) => a - b),
    );

  const initialNewInput = (): TaskInput => ({
    dept_code: me.dept_code ?? departments[0]?.code ?? "",
    title: "",
    workstream: "",
    output: "",
    status: "not_started",
    start_date: "",
    deadline: "",
    is_priority: false,
    sprint_id: defaultSprintId,
    program_id: null,
    kpi_item_id: null,
    notes: "",
    pics: [me.id],
    supports: [],
  });

  const draft = useFormDraft({
    employeeId: me.id,
    formKey: "tugas-baru",
    enabled: !task,
    value: input,
    hasContent: (d) =>
      Boolean(
        d.title.trim() ||
          d.workstream.trim() ||
          d.output.trim() ||
          d.notes.trim() ||
          d.deadline ||
          d.start_date,
      ),
    onRestore: (d) => setInput((cur) => ({ ...cur, ...d })),
  });

  const set = <K extends keyof TaskInput>(key: K, value: TaskInput[K]) =>
    setInput((cur) => ({ ...cur, [key]: value }));
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.full_name ?? "?";
  const canMoveDept = me.app_role === "admin" || me.app_role === "ceo";
  const deptOptions = departments.filter((d) => (task ? canMoveDept || d.code === task.dept_code : canCreateInDept(d.code, me)));
  const deptWorkstreams = workstreams
    .filter((w) => w.is_active && w.dept_code === input.dept_code)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "id"));
  const matchedWs = deptWorkstreams.find((w) => workstreamKey(w.name) === workstreamKey(input.workstream));
  const isCustomWsValue = Boolean(input.workstream.trim()) && !matchedWs;

  const togglePerson = (role: "pic" | "support", id: string) => {
    const key = role === "pic" ? "pics" : "supports";
    const other = role === "pic" ? "supports" : "pics";
    setInput((cur) => ({
      ...cur,
      [key]: cur[key].includes(id) ? cur[key].filter((x) => x !== id) : [...cur[key], id],
      // Satu orang tidak bisa sekaligus PIC dan support.
      [other]: cur[other].filter((x) => x !== id),
    }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      if (!task && mode === "recurring") {
        const checklist: TaskChecklistItem[] = recChecklistText
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 50)
          .map((text) => ({ id: newChecklistItemId(), text, done: false, done_at: null }));
        const res = await saveTaskRecurrence(
          null,
          {
            dept_code: input.dept_code,
            title: input.title,
            workstream: input.workstream,
            output: input.output,
            is_priority: input.is_priority,
            program_id: input.program_id,
            kpi_item_id: input.kpi_item_id ?? null,
            notes: input.notes,
            checklist,
            pic_ids: input.pics,
            support_ids: input.supports,
            frequency: recFreq,
            interval_value: recInterval,
            weekdays: recWeekdays,
            day_of_month: recMonthEnd ? null : recDayOfMonth,
            is_month_end: recMonthEnd,
            duration_days: recDuration,
            shift_holiday: recShift,
            skip_if_open: recSkipOpen,
            start_on: recStartOn || todayIso,
            end_on: recEndOn,
            is_active: true,
          },
          { spawnNow: recSpawnNow },
        );
        if (!res.ok) return setError(res.message);
        draft.clear();
        if (onRecurrenceSaved) {
          onRecurrenceSaved(res.recurrence, res.spawnedTask);
        } else if (res.spawnedTask) {
          onSaved(res.spawnedTask, true);
        } else {
          onClose();
        }
        return;
      }

      const res = task ? await updateTask(task.id, input) : await createTask(input);
      if (!res.ok) return setError(res.message);
      if (!task) draft.clear();
      onSaved(res.task, !task);
    });
  };

  const chips = (role: "pic" | "support") => {
    const ids = role === "pic" ? input.pics : input.supports;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {ids.map((id) => (
          <span
            key={id}
            className="flex items-center gap-1 rounded-full border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-900"
          >
            {nameOf(id)}
            <button
              type="button"
              aria-label={`Lepas ${nameOf(id)}`}
              onClick={() => togglePerson(role, id)}
              className="text-brand-700 hover:text-red-700"
            >
              ×
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={() => setPickerFor(pickerFor === role ? null : role)}
          className="rounded-full border border-dashed border-slate-400 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
        >
          {pickerFor === role ? "Selesai memilih" : "+ Pilih"}
        </button>
      </div>
    );
  };

  return (
    <div className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4">
      <form
        onSubmit={submit}
        className="anim-modal flex max-h-full w-full flex-col overflow-hidden bg-white shadow-xl sm:max-h-[90vh] sm:max-w-2xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="font-semibold text-slate-900">
            {task ? `Ubah tugas ${task.code ?? ""}` : "Tambah tugas"}
          </h2>
          <button type="button" onClick={onClose} className="text-xl leading-none text-slate-500" aria-label="Tutup">
            ×
          </button>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto px-4 py-4 text-sm">
          <DraftBanner
            compact
            savedAt={draft.restoredAt}
            onDiscard={() => draft.discard(() => setInput(initialNewInput()))}
          />

          {/* Pilihan jenis tugas: Sekali jalan vs Berulang (Rutin) */}
          {!task && recurrenceMigrationReady && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs font-semibold text-slate-700">Jenis tugas</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMode("one_off")}
                  className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                    mode === "one_off" ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Sekali jalan
                </button>
                <button
                  type="button"
                  onClick={() => setMode("recurring")}
                  className={`rounded-md px-3 py-1 font-semibold transition-colors ${
                    mode === "recurring" ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  ↻ Berulang (Rutin)
                </button>
              </div>
            </div>
          )}

          <label className="flex flex-col gap-1 font-medium text-slate-700">
            Judul tugas
            <textarea
              value={input.title}
              onChange={(e) => set("title", e.target.value)}
              required
              rows={2}
              className={inputClass}
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 font-medium text-slate-700">
              Departemen
              <select
                value={input.dept_code}
                onChange={(e) => set("dept_code", e.target.value)}
                disabled={deptOptions.length <= 1}
                className={inputClass}
              >
                {deptOptions.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.code} · {d.name}
                  </option>
                ))}
              </select>
            </label>
            {mode === "one_off" || task ? (
              <>
                <label className="flex flex-col gap-1 font-medium text-slate-700">
                  Status
                  <select
                    value={input.status}
                    onChange={(e) => set("status", e.target.value as TaskInput["status"])}
                    className={inputClass}
                  >
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 font-medium text-slate-700">
                  Tanggal mulai
                  <input
                    type="date"
                    value={input.start_date}
                    onChange={(e) => set("start_date", e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 font-medium text-slate-700">
                  Deadline
                  <input
                    type="date"
                    value={input.deadline}
                    onChange={(e) => set("deadline", e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 font-medium text-slate-700">
                  Periode
                  <select
                    value={input.sprint_id ?? ""}
                    onChange={(e) => set("sprint_id", e.target.value ? Number(e.target.value) : null)}
                    className={inputClass}
                  >
                    <option value="">Tanpa periode</option>
                    {sprints.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({formatDate(s.start_date)} - {formatDate(s.end_date)})
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <label className="flex flex-col gap-1 font-medium text-slate-700">
                Frekuensi pengulangan
                <select
                  value={recFreq}
                  onChange={(e) => setRecFreq(e.target.value as RecurrenceFrequency)}
                  className={inputClass}
                >
                  {RECURRENCE_FREQUENCIES.map((f) => (
                    <option key={f} value={f}>
                      {FREQUENCY_LABEL[f]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(programs.length > 0 || input.program_id) && (
              <label className="flex flex-col gap-1 font-medium text-slate-700">
                Proyek / Program
                <select
                  value={input.program_id ?? ""}
                  onChange={(e) => set("program_id", e.target.value || null)}
                  className={inputClass}
                >
                  <option value="">Tanpa proyek / program</option>
                  {input.program_id && !programs.some((p) => p.id === input.program_id) && (
                    <option value={input.program_id}>(proyek saat ini)</option>
                  )}
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 self-end rounded-lg border border-slate-300 px-3 py-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={input.is_priority}
                onChange={(e) => set("is_priority", e.target.checked)}
                className="h-4 w-4 accent-amber-600"
              />
              Prioritas
            </label>
          </div>

          {/* Pengaturan jadwal rutin (khusus mode Berulang pada tugas baru) */}
          {!task && mode === "recurring" && (
            <div className="anim-page-in flex flex-col gap-3 rounded-xl border border-brand-300 bg-brand-50/50 p-3.5 text-xs">
              <p className="font-bold text-brand-900">Aturan Pengulangan Otomatis</p>

              {recFreq === "daily_workday" && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">
                  Tip: untuk cek harian ringan, Anda juga bisa membuat 1 tugas <strong>Mingguan</strong> dengan 5 sub-tugas
                  (Senin–Jumat) agar papan tetap ringkas.
                </p>
              )}

              {(recFreq === "weekly" || recFreq === "biweekly") && (
                <div className="flex flex-col gap-1">
                  <span className="font-semibold text-slate-700">Pilih hari</span>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAY_OPTIONS.map((w) => {
                      const active = recWeekdays.includes(w.iso);
                      return (
                        <button
                          key={w.iso}
                          type="button"
                          onClick={() => toggleRecWeekday(w.iso)}
                          className={`rounded-lg border px-2.5 py-1 font-semibold ${
                            active
                              ? "border-brand-700 bg-brand-700 text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {w.short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {(recFreq === "monthly" || recFreq === "quarterly") && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 font-semibold text-slate-700">
                    Tanggal
                    <input
                      type="number"
                      min={1}
                      max={31}
                      disabled={recMonthEnd}
                      value={recDayOfMonth}
                      onChange={(e) => setRecDayOfMonth(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm disabled:bg-slate-100"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={recMonthEnd}
                      onChange={(e) => setRecMonthEnd(e.target.checked)}
                      className="h-4 w-4 accent-brand-700"
                    />
                    Selalu di akhir bulan
                  </label>
                </div>
              )}

              {recFreq === "after_completion" && (
                <label className="flex flex-wrap items-center gap-2 font-semibold text-slate-700">
                  Buat siklus baru setelah
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={recInterval}
                    onChange={(e) => setRecInterval(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm"
                  />
                  hari sejak tugas sebelumnya selesai.
                </label>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="flex flex-col gap-1 font-semibold text-slate-700">
                  Mulai berlaku
                  <input
                    type="date"
                    value={recStartOn}
                    onChange={(e) => setRecStartOn(e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 font-semibold text-slate-700">
                  Berhenti pada <span className="font-normal text-slate-500">(opsional)</span>
                  <input
                    type="date"
                    value={recEndOn}
                    onChange={(e) => setRecEndOn(e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 font-semibold text-slate-700">
                  Lama pengerjaan (hari)
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={recDuration}
                    onChange={(e) => setRecDuration(Math.max(0, Math.min(90, Number(e.target.value) || 0)))}
                    className={inputClass}
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 font-semibold text-slate-700">
                Jika jatuh di akhir pekan / hari libur
                <select
                  value={recShift}
                  onChange={(e) => setRecShift(e.target.value as HolidayShift)}
                  className={inputClass}
                >
                  {(Object.keys(SHIFT_HOLIDAY_LABEL) as HolidayShift[]).map((k) => (
                    <option key={k} value={k}>
                      {SHIFT_HOLIDAY_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 font-semibold text-slate-700">
                Sub-tugas / Checklist bawaan <span className="font-normal text-slate-500">(1 baris = 1 item, opsional)</span>
                <textarea
                  rows={2}
                  value={recChecklistText}
                  onChange={(e) => setRecChecklistText(e.target.value)}
                  placeholder={"Cek dashboard perangkat\nCatat temuan di log kerja"}
                  className={inputClass}
                />
              </label>

              <div className="flex flex-col gap-1.5 rounded-lg border border-brand-200 bg-white p-2.5 text-slate-700">
                {recFreq !== "after_completion" && (
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={recSkipOpen}
                      onChange={(e) => setRecSkipOpen(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-brand-700"
                    />
                    <span>Jangan buat siklus baru jika tugas sebelumnya belum selesai</span>
                  </label>
                )}
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={recSpawnNow}
                    onChange={(e) => setRecSpawnNow(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-brand-700"
                  />
                  <span>Langsung buat kartu untuk siklus terdekat sekarang (otomatis masuk periode bi-weekly yang sesuai)</span>
                </label>
                {recPreview.length > 0 && (
                  <p className="border-t border-slate-100 pt-1.5 text-slate-600">
                    <span className="font-semibold text-brand-900">Pratinjau 3 jadwal berikutnya: </span>
                    {recPreview.map((d, i) => (
                      <span key={d}>
                        {i > 0 && " · "}
                        <strong className="text-slate-800">{formatDate(d)}</strong>
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </div>
          )}

          {(kpis.length > 0 || input.kpi_item_id != null) && (
            <div className="rounded-xl border border-brand-300 bg-brand-50/70 p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-brand-900">KPI Terkait</span>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                  Disarankan · Opsional
                </span>
              </div>
              <select
                aria-label="KPI Terkait"
                value={input.kpi_item_id ?? ""}
                onChange={(e) => set("kpi_item_id", e.target.value ? Number(e.target.value) : null)}
                className={`${inputClass} border-brand-300`}
              >
                <option value="">— Belum dihubungkan ke KPI —</option>
                {input.kpi_item_id != null && !kpis.some((k) => k.id === input.kpi_item_id) && (
                  <option value={input.kpi_item_id}>(KPI saat ini)</option>
                )}
                {groupKpiChoices(kpis, input.dept_code).map((g) => (
                  <optgroup
                    key={g.dept}
                    label={g.isPrimary ? `KPI Departemen ${g.dept} (utama)` : `KPI Departemen ${g.dept}`}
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
                Hubungkan tugas ini ke KPI agar progres tugas dan jam log kerja otomatis terpantau di halaman KPI.
              </p>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <p className="font-medium text-slate-700">PIC (minimal satu)</p>
            {chips("pic")}
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="font-medium text-slate-700">Support</p>
            {chips("support")}
          </div>
          {pickerFor && (
            <div className="anim-page-in rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="mb-2 text-xs font-semibold text-slate-600">
                Pilih {pickerFor === "pic" ? "PIC" : "support"} (klik nama untuk memilih / melepas)
              </p>
              <PeoplePicker
                employees={employees}
                departments={departments}
                myDept={me.dept_code}
                selected={pickerFor === "pic" ? input.pics : input.supports}
                onPick={(id) => togglePerson(pickerFor, id)}
              />
            </div>
          )}

          {/* Pilihan Workstream berwarna (sesuai departemen) */}
          <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Workstream / Kategori {input.dept_code}
              </span>
              {deptWorkstreams.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCustomWsMode((v) => !v)}
                  className="text-[11px] font-medium text-brand-700 hover:underline"
                >
                  {customWsMode || isCustomWsValue ? "Pilih dari daftar" : "+ Tulis manual"}
                </button>
              )}
            </div>

            {deptWorkstreams.length > 0 && !customWsMode && !isCustomWsValue ? (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => set("workstream", "")}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    !input.workstream.trim()
                      ? "border-slate-700 bg-slate-800 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Tanpa workstream
                </button>
                {deptWorkstreams.map((w) => {
                  const st = workstreamColorStyle(w.color);
                  const active = workstreamKey(input.workstream) === workstreamKey(w.name);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      title={w.description ?? undefined}
                      onClick={() => set("workstream", w.name)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-all ${
                        active
                          ? `${st.badge} ring-2 ring-brand-600/40`
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 rounded-full ${st.dot}`} />
                      {w.name}
                    </button>
                  );
                })}
              </div>
            ) : (
              <input
                value={input.workstream}
                onChange={(e) => set("workstream", e.target.value)}
                placeholder="Nama workstream / kategori (boleh kosong)"
                className={inputClass}
              />
            )}
          </div>

          <label className="flex flex-col gap-1 font-medium text-slate-700">
            Output <span className="font-normal text-slate-500">(boleh kosong)</span>
            <textarea value={input.output} onChange={(e) => set("output", e.target.value)} rows={2} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 font-medium text-slate-700">
            Keterangan <span className="font-normal text-slate-500">(boleh kosong)</span>
            <textarea value={input.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className={inputClass} />
          </label>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3">
          {error && <p className="anim-pop-in text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending}
              className="flex-1 rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending
                ? "Menyimpan..."
                : task
                  ? "Simpan perubahan"
                  : mode === "recurring"
                    ? "Simpan tugas rutin"
                    : "Tambah tugas"}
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
