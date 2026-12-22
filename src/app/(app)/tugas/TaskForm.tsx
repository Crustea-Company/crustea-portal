"use client";

import { useState, useTransition } from "react";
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
import { groupKpiChoices, kpiChoiceLabel, type KpiChoice } from "@/lib/kpi-choices";
import { createTask, updateTask, type TaskInput } from "./actions";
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
  defaultSprintId,
  defaultDeptCode,
  defaultStatus,
  defaultWorkstream,
  defaultProgramId,
  onClose,
  onSaved,
}: {
  task: Task | null; // null = tugas baru
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
  sprints: Sprint[];
  programs?: { id: string; name: string }[]; // program berjalan (Program & Prioritas)
  kpis?: KpiChoice[];
  workstreams?: TaskWorkstream[];
  defaultSprintId: number | null;
  defaultDeptCode?: string;
  defaultStatus?: TaskStatus;
  defaultWorkstream?: string;
  defaultProgramId?: string | null;
  onClose: () => void;
  onSaved: (task: Task, isNew: boolean) => void;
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
    program_id: task ? (task.program_id ?? null) : (defaultProgramId ?? null),
    kpi_item_id: task?.kpi_item_id ?? null,
    notes: task?.notes ?? "",
    pics: task ? people("pic") : [me.id],
    supports: people("support"),
  }));
  const [customWsMode, setCustomWsMode] = useState(false);
  const [pickerFor, setPickerFor] = useState<"pic" | "support" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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
            {(programs.length > 0 || input.program_id) && (
              <label className="flex flex-col gap-1 font-medium text-slate-700">
                Program
                <select
                  value={input.program_id ?? ""}
                  onChange={(e) => set("program_id", e.target.value || null)}
                  className={inputClass}
                >
                  <option value="">Tanpa program</option>
                  {input.program_id && !programs.some((p) => p.id === input.program_id) && (
                    <option value={input.program_id}>(program saat ini)</option>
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
              {pending ? "Menyimpan..." : task ? "Simpan perubahan" : "Tambah tugas"}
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
