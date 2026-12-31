"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import QuickNewProjectBox from "@/components/QuickNewProjectBox";
import SearchableSelect, { type SelectOption } from "@/components/SearchableSelect";
import type { QuickProjectCreated } from "@/app/(app)/projects/workspace-actions";
import type { Employee } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { groupKpiChoices, kpiChoiceLabel, type KpiChoice } from "@/lib/kpi-choices";
import { canCreateInDept, type EmployeeLite, type Task } from "@/lib/tasks";
import { newChecklistItemId, type TaskChecklistItem } from "@/lib/task-checklist";
import {
  FREQUENCY_LABEL,
  RECURRENCE_FREQUENCIES,
  SHIFT_HOLIDAY_LABEL,
  WEEKDAY_OPTIONS,
  canDeleteRecurrence,
  canManageRecurrence,
  describeRecurrence,
  isoWeekday,
  previewOccurrences,
  type HolidayShift,
  type RecurrenceFrequency,
  type TaskRecurrence,
} from "@/lib/task-recurrence";
import { workstreamColorStyle, workstreamKey, type TaskWorkstream } from "@/lib/task-workstreams";
import {
  deleteTaskRecurrence,
  saveTaskRecurrence,
  spawnRecurrenceNow,
  toggleTaskRecurrenceActive,
  type RecurrenceInput,
} from "./actions";
import PeoplePicker from "./PeoplePicker";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-100";

function checklistToLines(items: TaskChecklistItem[] | null | undefined): string {
  return (items ?? [])
    .map((it) => it.text.trim())
    .filter(Boolean)
    .join("\n");
}

function linesToChecklist(raw: string): TaskChecklistItem[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 50)
    .map((text) => ({ id: newChecklistItemId(), text, done: false, done_at: null }));
}

export default function RecurrenceManagerModal({
  recurrences,
  employees,
  departments,
  programs = [],
  onProjectCreated,
  kpis = [],
  workstreams = [],
  holidays = [],
  defaultDept,
  focusId,
  today,
  me,
  migrationReady,
  onClose,
  onChanged,
  onSpawned,
}: {
  recurrences: TaskRecurrence[];
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
  programs?: { id: string; name: string }[];
  onProjectCreated?: (project: QuickProjectCreated) => void;
  kpis?: KpiChoice[];
  workstreams?: TaskWorkstream[];
  holidays?: string[];
  defaultDept: string;
  focusId?: string | null;
  today: string;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  migrationReady: boolean;
  onClose: () => void;
  onChanged: (next: TaskRecurrence[], msg?: string) => void;
  onSpawned: (task: Task, updatedRec: TaskRecurrence, msg: string) => void;
}) {
  const [deptFilter, setDeptFilter] = useState(defaultDept);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused">("all");
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<RecurrenceInput | null>(null);
  const [checklistText, setChecklistText] = useState("");
  const [spawnNow, setSpawnNow] = useState(true);
  const [pickerFor, setPickerFor] = useState<"pic" | "support" | null>(null);
  const [newProjectSeed, setNewProjectSeed] = useState<string | null>(null);
  const [extraPrograms, setExtraPrograms] = useState<QuickProjectCreated[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const holidaySet = useMemo(() => new Set(holidays), [holidays]);
  const nameOf = useMemo(() => {
    const map = new Map(employees.map((e) => [e.id, e.full_name]));
    return (id: string) => map.get(id) ?? "?";
  }, [employees]);

  useEffect(() => {
    if (!focusId) return;
    const target = recurrences.find((r) => r.id === focusId);
    if (target) {
      setDeptFilter(target.dept_code);
      setStatusFilter("all");
    }
  }, [focusId, recurrences]);

  const filtered = useMemo(() => {
    return recurrences
      .filter((r) => !deptFilter || r.dept_code === deptFilter)
      .filter((r) =>
        statusFilter === "all" ? true : statusFilter === "active" ? r.is_active : !r.is_active,
      )
      .sort(
        (a, b) =>
          Number(b.is_active) - Number(a.is_active) ||
          (a.next_run_on ?? "9999-12-31").localeCompare(b.next_run_on ?? "9999-12-31") ||
          a.title.localeCompare(b.title, "id"),
      );
  }, [recurrences, deptFilter, statusFilter]);

  const defaultCreateDept =
    (deptFilter && canCreateInDept(deptFilter, me) ? deptFilter : null) ??
    me.dept_code ??
    departments[0]?.code ??
    "TO";

  const startNew = () => {
    const todayDay = Number(today.slice(8, 10)) || 1;
    setEditingId("new");
    setForm({
      dept_code: defaultCreateDept,
      title: "",
      workstream: "",
      output: "",
      is_priority: false,
      program_id: null,
      kpi_item_id: null,
      notes: "",
      checklist: [],
      pic_ids: [me.id],
      support_ids: [],
      frequency: "weekly",
      interval_value: 14,
      weekdays: [isoWeekday(today)],
      day_of_month: todayDay,
      is_month_end: false,
      duration_days: 0,
      shift_holiday: "next_workday",
      skip_if_open: true,
      start_on: today,
      end_on: "",
      is_active: true,
    });
    setChecklistText("");
    setSpawnNow(true);
    setPickerFor(null);
    setError(null);
  };

  const startEdit = (rec: TaskRecurrence) => {
    setEditingId(rec.id);
    setForm({
      dept_code: rec.dept_code,
      title: rec.title,
      workstream: rec.workstream ?? "",
      output: rec.output ?? "",
      is_priority: rec.is_priority,
      program_id: rec.project_id ?? rec.program_id ?? null,
      kpi_item_id: rec.kpi_item_id,
      notes: rec.notes ?? "",
      checklist: rec.checklist ?? [],
      pic_ids: rec.pic_ids,
      support_ids: rec.support_ids ?? [],
      frequency: rec.frequency,
      interval_value: rec.interval_value || 14,
      weekdays: rec.weekdays?.length ? rec.weekdays : [isoWeekday(rec.start_on || today)],
      day_of_month: rec.day_of_month ?? 1,
      is_month_end: rec.is_month_end,
      duration_days: rec.duration_days ?? 0,
      shift_holiday: rec.shift_holiday ?? "next_workday",
      skip_if_open: rec.skip_if_open ?? true,
      start_on: rec.start_on || today,
      end_on: rec.end_on ?? "",
      is_active: rec.is_active,
    });
    setChecklistText(checklistToLines(rec.checklist));
    setSpawnNow(false);
    setPickerFor(null);
    setError(null);
  };

  const setField = <K extends keyof RecurrenceInput>(key: K, val: RecurrenceInput[K]) =>
    setForm((cur) => (cur ? { ...cur, [key]: val } : cur));

  const toggleWeekday = (iso: number) => {
    setForm((cur) => {
      if (!cur) return cur;
      const exists = cur.weekdays.includes(iso);
      const next = exists ? cur.weekdays.filter((x) => x !== iso) : [...cur.weekdays, iso].sort((a, b) => a - b);
      return { ...cur, weekdays: next };
    });
  };

  const togglePerson = (role: "pic" | "support", empId: string) => {
    setForm((cur) => {
      if (!cur) return cur;
      const key = role === "pic" ? "pic_ids" : "support_ids";
      const other = role === "pic" ? "support_ids" : "pic_ids";
      return {
        ...cur,
        [key]: cur[key].includes(empId) ? cur[key].filter((x) => x !== empId) : [...cur[key], empId],
        [other]: cur[other].filter((x) => x !== empId),
      };
    });
  };

  const previewDates = useMemo(() => {
    if (!form) return [];
    return previewOccurrences(
      {
        frequency: form.frequency,
        interval_value: form.interval_value,
        weekdays: form.weekdays,
        day_of_month: form.is_month_end ? null : form.day_of_month,
        is_month_end: form.is_month_end,
        duration_days: form.duration_days,
        shift_holiday: form.shift_holiday,
        start_on: form.start_on || today,
        end_on: form.end_on || null,
      },
      form.start_on && form.start_on > today ? form.start_on : today,
      holidaySet,
      3,
    );
  }, [form, today, holidaySet]);

  const canMoveDept = me.app_role === "admin" || me.app_role === "ceo";
  const formDeptOptions = form
    ? departments.filter((d) =>
        editingId === "new" ? canCreateInDept(d.code, me) : canMoveDept || d.code === form.dept_code,
      )
    : [];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError(null);
    const payload: RecurrenceInput = {
      ...form,
      checklist: linesToChecklist(checklistText),
    };
    startTransition(async () => {
      const res = await saveTaskRecurrence(editingId === "new" ? null : editingId, payload, {
        spawnNow: editingId === "new" && spawnNow,
      });
      if (!res.ok) return setError(res.message);

      const nextList =
        editingId === "new"
          ? [res.recurrence, ...recurrences]
          : recurrences.map((r) => (r.id === res.recurrence.id ? res.recurrence : r));

      if (res.spawnedTask) {
        onSpawned(
          res.spawnedTask,
          res.recurrence,
          `Jadwal rutin "${res.recurrence.title}" disimpan & kartu siklus pertama (${res.spawnedTask.code ?? "baru"}) langsung dibuat.`,
        );
      } else {
        onChanged(
          nextList,
          editingId === "new"
            ? `Jadwal rutin "${res.recurrence.title}" ditambahkan.`
            : `Jadwal rutin "${res.recurrence.title}" diperbarui (berlaku untuk siklus berikutnya).`,
        );
      }
      setEditingId(null);
      setForm(null);
    });
  };

  const handleToggleActive = (rec: TaskRecurrence) => {
    setError(null);
    setBusyId(rec.id);
    startTransition(async () => {
      const res = await toggleTaskRecurrenceActive(rec.id, !rec.is_active);
      setBusyId(null);
      if (!res.ok) return setError(res.message);
      onChanged(
        recurrences.map((r) => (r.id === res.recurrence.id ? res.recurrence : r)),
        res.recurrence.is_active
          ? `Jadwal rutin "${rec.title}" diaktifkan kembali.`
          : `Jadwal rutin "${rec.title}" dijeda sementara.`,
      );
    });
  };

  const handleSpawnNow = (rec: TaskRecurrence) => {
    setError(null);
    setBusyId(rec.id);
    startTransition(async () => {
      const res = await spawnRecurrenceNow(rec.id);
      setBusyId(null);
      if (!res.ok) return setError(res.message);
      onSpawned(
        res.task,
        res.recurrence,
        `Kartu tugas rutin ${res.task.code ?? ""} ("${res.task.title}") dibuat dengan deadline ${formatDate(res.task.deadline)}.`,
      );
    });
  };

  const handleDelete = (rec: TaskRecurrence) => {
    if (
      !window.confirm(
        `Hapus jadwal rutin "${rec.title}"? Kartu tugas lama yang sudah pernah dibuat tidak ikut terhapus dan riwayatnya tetap aman.`,
      )
    ) {
      return;
    }
    setError(null);
    setBusyId(rec.id);
    startTransition(async () => {
      const res = await deleteTaskRecurrence(rec.id);
      setBusyId(null);
      if (!res.ok) return setError(res.message);
      onChanged(
        recurrences.filter((r) => r.id !== rec.id),
        `Jadwal rutin "${rec.title}" dihapus.`,
      );
      if (editingId === rec.id) {
        setEditingId(null);
        setForm(null);
      }
    });
  };

  return (
    <div
      className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="anim-modal flex max-h-[92vh] w-full flex-col overflow-hidden bg-white shadow-xl sm:max-w-3xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Kelola Tugas Rutin (Berulang)</h2>
            <p className="text-xs text-slate-500">
              Setiap jadwal otomatis melahirkan kartu tugas baru saat waktunya tiba agar riwayat per siklus tetap tercatat.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg px-2 py-1 text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        {/* Bilah filter & tombol tambah */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              ariaLabel="Filter departemen jadwal rutin"
              value={deptFilter}
              onChange={setDeptFilter}
              searchPlaceholder="Cari departemen…"
              className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-brand-600"
              options={[
                { value: "", label: "Semua departemen" },
                ...departments.map((d) => ({
                  value: d.code,
                  label: `${d.code} · ${d.name}`,
                })),
              ]}
            />
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {(
                [
                  ["all", "Semua"],
                  ["active", "Aktif"],
                  ["paused", "Dijeda"],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStatusFilter(k)}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    statusFilter === k ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {migrationReady && (
            <button
              type="button"
              onClick={startNew}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              + Tambah jadwal rutin
            </button>
          )}
        </div>

        {/* Isi scrollable */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {!migrationReady && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <p className="font-bold">Database Tugas Berulang belum diaktifkan</p>
              <p className="mt-1">
                Jalankan file migrasi <code className="rounded bg-amber-100 px-1 py-0.5">migrations/118_tugas_berulang.sql</code> di
                Supabase SQL Editor terlebih dahulu, lalu muat ulang halaman ini.
              </p>
            </div>
          )}

          {error && (
            <p className="anim-pop-in rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          {/* Form Tambah / Ubah Jadwal */}
          {editingId !== null && form && (
            <form
              onSubmit={handleSave}
              className="anim-page-in flex flex-col gap-3 rounded-xl border border-brand-300 bg-brand-50/40 p-4 text-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-brand-900">
                  {editingId === "new" ? "Tambah jadwal tugas rutin baru" : "Ubah jadwal tugas rutin"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setForm(null);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Batal
                </button>
              </div>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Judul tugas rutin
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setField("title", e.target.value)}
                  placeholder="Contoh: Cek dashboard monitoring & meeting weekly WO"
                  className={inputClass}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>Departemen</span>
                  <SearchableSelect
                    ariaLabel="Departemen"
                    value={form.dept_code}
                    onChange={(v) => setField("dept_code", v)}
                    disabled={formDeptOptions.length <= 1}
                    searchPlaceholder="Cari departemen…"
                    className={inputClass}
                    options={formDeptOptions.map((d) => ({
                      value: d.code,
                      label: `${d.code} · ${d.name}`,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>Frekuensi pengulangan</span>
                  <SearchableSelect
                    ariaLabel="Frekuensi pengulangan"
                    searchable={false}
                    value={form.frequency}
                    onChange={(v) => setField("frequency", v as RecurrenceFrequency)}
                    className={inputClass}
                    options={RECURRENCE_FREQUENCIES.map((f) => ({
                      value: f,
                      label: FREQUENCY_LABEL[f],
                    }))}
                  />
                </div>
              </div>

              {/* Pengaturan kontekstual sesuai frekuensi */}
              {form.frequency === "daily_workday" && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Tip: untuk pengecekan harian ringan, Anda juga bisa memilih <strong>Mingguan</strong> dengan 5 sub-tugas
                  (Senin–Jumat) supaya papan tugas tetap ringkas.
                </p>
              )}

              {(form.frequency === "weekly" || form.frequency === "biweekly") && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    Pilih hari ({form.frequency === "biweekly" ? "setiap 2 minggu" : "setiap minggu"})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAY_OPTIONS.map((w) => {
                      const active = form.weekdays.includes(w.iso);
                      return (
                        <button
                          key={w.iso}
                          type="button"
                          onClick={() => toggleWeekday(w.iso)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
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

              {(form.frequency === "monthly" || form.frequency === "quarterly") && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    Tanggal
                    <input
                      type="number"
                      min={1}
                      max={31}
                      disabled={form.is_month_end}
                      value={form.day_of_month ?? 1}
                      onChange={(e) => setField("day_of_month", Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm disabled:bg-slate-100"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.is_month_end}
                      onChange={(e) => setField("is_month_end", e.target.checked)}
                      className="h-4 w-4 accent-brand-700"
                    />
                    Selalu di akhir bulan (tgl 28/29/30/31)
                  </label>
                </div>
              )}

              {form.frequency === "after_completion" && (
                <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
                  Buat kartu berikutnya setelah
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={form.interval_value}
                    onChange={(e) => setField("interval_value", Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                  hari sejak tugas sebelumnya ditandai Selesai.
                </label>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Mulai berlaku
                  <input
                    type="date"
                    required
                    value={form.start_on}
                    onChange={(e) => setField("start_on", e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Berhenti pada <span className="font-normal text-slate-500">(opsional)</span>
                  <input
                    type="date"
                    value={form.end_on}
                    onChange={(e) => setField("end_on", e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Lama pengerjaan (hari)
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={form.duration_days}
                    onChange={(e) => setField("duration_days", Math.max(0, Math.min(90, Number(e.target.value) || 0)))}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>Jika jatuh di akhir pekan / hari libur</span>
                  <SearchableSelect
                    ariaLabel="Jika jatuh di akhir pekan / hari libur"
                    searchable={false}
                    value={form.shift_holiday}
                    onChange={(v) => setField("shift_holiday", v as HolidayShift)}
                    className={inputClass}
                    options={(Object.keys(SHIFT_HOLIDAY_LABEL) as HolidayShift[]).map((k) => ({
                      value: k,
                      label: SHIFT_HOLIDAY_LABEL[k],
                    }))}
                  />
                </div>

                <label className="flex items-center gap-2 self-end rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.is_priority}
                    onChange={(e) => setField("is_priority", e.target.checked)}
                    className="h-4 w-4 accent-amber-600"
                  />
                  Tandai Prioritas di setiap siklus
                </label>
              </div>

              {/* PIC & Support */}
              <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                <div>
                  <span className="font-semibold text-slate-700">PIC (minimal satu):</span>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {form.pic_ids.map((id) => (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1 rounded-full border border-brand-300 bg-brand-50 px-2.5 py-0.5 font-medium text-brand-900"
                      >
                        {nameOf(id)}
                        <button type="button" onClick={() => togglePerson("pic", id)} className="text-brand-700 hover:text-red-700">
                          ×
                        </button>
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPickerFor(pickerFor === "pic" ? null : "pic")}
                      className="rounded-full border border-dashed border-slate-400 px-2.5 py-0.5 text-slate-600 hover:bg-slate-100"
                    >
                      {pickerFor === "pic" ? "Selesai" : "+ Pilih PIC"}
                    </button>
                  </div>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Support:</span>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {form.support_ids.map((id) => (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 font-medium text-slate-800"
                      >
                        {nameOf(id)}
                        <button type="button" onClick={() => togglePerson("support", id)} className="text-slate-600 hover:text-red-700">
                          ×
                        </button>
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPickerFor(pickerFor === "support" ? null : "support")}
                      className="rounded-full border border-dashed border-slate-400 px-2.5 py-0.5 text-slate-600 hover:bg-slate-100"
                    >
                      {pickerFor === "support" ? "Selesai" : "+ Pilih Support"}
                    </button>
                  </div>
                </div>
                {pickerFor && (
                  <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <PeoplePicker
                      employees={employees}
                      departments={departments}
                      myDept={me.dept_code}
                      selected={pickerFor === "pic" ? form.pic_ids : form.support_ids}
                      onPick={(id) => togglePerson(pickerFor, id)}
                    />
                  </div>
                )}
              </div>

              {/* Proyek / Ruang Kerja */}
              <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <span>Proyek / Ruang Kerja</span>
                <SearchableSelect
                  ariaLabel="Proyek / Ruang Kerja"
                  value={form.program_id ?? ""}
                  onChange={(v) => setField("program_id", v || null)}
                  searchPlaceholder="Cari proyek/ruang kerja…"
                  className={inputClass}
                  options={[
                    { value: "", label: "— Tanpa proyek / ruang kerja —" },
                    ...[
                      ...programs,
                      ...extraPrograms.filter((ep) => !programs.some((p) => p.id === ep.id)),
                    ].map((p) => ({
                      value: p.id,
                      label: p.name,
                    })),
                  ]}
                  footerAction={{
                    label: (q) => (q ? `+ Tambah proyek "${q}"` : "+ Tambah proyek baru"),
                    onClick: (q) => setNewProjectSeed(q),
                  }}
                />
                {newProjectSeed !== null && (
                  <QuickNewProjectBox
                    initialName={newProjectSeed}
                    defaultDeptCode={form.dept_code || me.dept_code}
                    departments={departments}
                    canChooseDept={me.app_role === "admin" || me.app_role === "ceo"}
                    canCrossDept={me.app_role === "admin" || me.app_role === "ceo" || me.app_role === "head"}
                    onCreated={(proj) => {
                      setExtraPrograms((cur) => (cur.some((x) => x.id === proj.id) ? cur : [...cur, proj]));
                      onProjectCreated?.(proj);
                      setField("program_id", proj.id);
                      setNewProjectSeed(null);
                    }}
                    onCancel={() => setNewProjectSeed(null)}
                  />
                )}
              </div>

              {kpis.length > 0 && (
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>
                    KPI Terkait <span className="font-normal text-slate-500">(opsional)</span>
                  </span>
                  <SearchableSelect
                    ariaLabel="KPI Terkait"
                    value={form.kpi_item_id != null ? String(form.kpi_item_id) : ""}
                    onChange={(v) => setField("kpi_item_id", v ? Number(v) : null)}
                    searchPlaceholder="Cari KPI…"
                    className={inputClass}
                    options={[
                      { value: "", label: "— Belum dihubungkan ke KPI —" },
                      ...groupKpiChoices(kpis, form.dept_code).flatMap((g) => {
                        const groupLabel = g.isPrimary ? `KPI Departemen ${g.dept} (utama)` : `KPI Departemen ${g.dept}`;
                        return g.items.map((k): SelectOption => ({
                          value: String(k.id),
                          label: kpiChoiceLabel(k),
                          group: groupLabel,
                        }));
                      }),
                    ]}
                  />
                </div>
              )}

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Sub-tugas / Checklist bawaan <span className="font-normal text-slate-500">(1 baris = 1 item, otomatis bersih di tiap siklus)</span>
                <textarea
                  rows={3}
                  value={checklistText}
                  onChange={(e) => setChecklistText(e.target.value)}
                  placeholder={"Contoh:\nCek status perangkat online/offline\nCek alert sensor suhu & DO\nCatat temuan di log kerja"}
                  className={inputClass}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Output / target hasil <span className="font-normal text-slate-500">(opsional)</span>
                  <textarea
                    rows={2}
                    value={form.output}
                    onChange={(e) => setField("output", e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Keterangan <span className="font-normal text-slate-500">(opsional)</span>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setField("notes", e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              {/* Pengaman & Pratinjau */}
              <div className="flex flex-col gap-2 rounded-lg border border-brand-200 bg-white p-3 text-xs">
                {form.frequency !== "after_completion" && (
                  <label className="flex items-start gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.skip_if_open}
                      onChange={(e) => setField("skip_if_open", e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-brand-700"
                    />
                    <span>
                      <strong>Jangan buat siklus baru jika tugas sebelumnya belum selesai</strong> (mencegah kartu menumpuk di papan).
                    </span>
                  </label>
                )}
                {editingId === "new" && (
                  <label className="flex items-start gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={spawnNow}
                      onChange={(e) => setSpawnNow(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-brand-700"
                    />
                    <span>
                      <strong>Langsung buat kartu untuk siklus terdekat sekarang</strong> supaya langsung terlihat di halaman Tugas.
                    </span>
                  </label>
                )}
                {previewDates.length > 0 && form.frequency !== "after_completion" && (
                  <div className="border-t border-slate-100 pt-2 text-slate-600">
                    <span className="font-semibold text-brand-900">Pratinjau 3 jadwal berikutnya: </span>
                    {previewDates.map((d, i) => (
                      <span key={d}>
                        {i > 0 && " · "}
                        <strong className="text-slate-800">{formatDate(d)}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {pending ? "Menyimpan..." : editingId === "new" ? "Simpan jadwal rutin" : "Simpan perubahan"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setForm(null);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            </form>
          )}

          {/* Daftar jadwal rutin */}
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Belum ada jadwal tugas rutin pada filter ini.</p>
              <p className="mt-1">
                Klik <strong>+ Tambah jadwal rutin</strong> (atau pilih mode <strong>Berulang</strong> saat menambah tugas baru)
                untuk menjadwalkan pekerjaan rutin seperti cek dashboard atau meeting mingguan.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {filtered.map((rec) => {
                const editable = canManageRecurrence(rec, me);
                const deletable = canDeleteRecurrence(rec, me);
                const wsMeta = workstreams.find(
                  (w) => w.dept_code === rec.dept_code && workstreamKey(w.name) === workstreamKey(rec.workstream),
                );
                const wsStyle = rec.workstream ? workstreamColorStyle(wsMeta?.color) : null;
                const isFocused = focusId === rec.id;
                const isBusy = pending && busyId === rec.id;

                return (
                  <li
                    key={rec.id}
                    className={`rounded-xl border p-3.5 text-xs transition-colors ${
                      isFocused
                        ? "border-brand-500 bg-brand-50/50 ring-2 ring-brand-200"
                        : rec.is_active
                          ? "border-slate-200 bg-white"
                          : "border-slate-200 bg-slate-50/80 opacity-80"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-700">
                            {rec.dept_code}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              rec.is_active ? "bg-brand-100 text-brand-800" : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            {rec.is_active ? "Aktif" : "Dijeda"}
                          </span>
                          <span className="rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 font-semibold text-brand-900">
                            ↻ {describeRecurrence(rec)}
                          </span>
                          {rec.workstream && wsStyle && (
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${wsStyle.badge}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${wsStyle.dot}`} />
                              {wsMeta?.name ?? rec.workstream}
                            </span>
                          )}
                          {rec.is_priority && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">Prioritas</span>
                          )}
                        </div>

                        <p className="text-sm font-bold text-slate-900">{rec.title}</p>

                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
                          <span>
                            PIC: <strong className="text-slate-800">{rec.pic_ids.map(nameOf).join(", ")}</strong>
                          </span>
                          {rec.frequency !== "after_completion" && (
                            <span>
                              Berikutnya:{" "}
                              <strong className="text-brand-800">
                                {rec.next_run_on ? formatDate(rec.next_run_on) : "Selesai"}
                              </strong>
                            </span>
                          )}
                          {rec.last_generated_on && (
                            <span>Terakhir dibuat: {formatDate(rec.last_generated_on)}</span>
                          )}
                          {(rec.checklist?.length ?? 0) > 0 && (
                            <span>☑ {rec.checklist.length} sub-tugas bawaan</span>
                          )}
                          {rec.skip_if_open && rec.frequency !== "after_completion" && (
                            <span className="text-slate-500">· Tunggu siklus lama selesai</span>
                          )}
                        </div>
                      </div>

                      {editable && migrationReady && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSpawnNow(rec)}
                            title="Langsung buat kartu tugas siklus berikutnya sekarang"
                            className="rounded-lg border border-brand-600/40 bg-brand-50 px-2.5 py-1 font-semibold text-brand-800 hover:bg-brand-700 hover:text-white disabled:opacity-50"
                          >
                            {isBusy ? "..." : "+ Buat sekarang"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => startEdit(rec)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Ubah
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(rec)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {rec.is_active ? "Jeda" : "Aktifkan"}
                          </button>
                          {deletable && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(rec)}
                              className="rounded-lg border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-50"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
