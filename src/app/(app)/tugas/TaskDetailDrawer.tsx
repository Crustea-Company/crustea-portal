"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import DraftBanner from "@/components/DraftBanner";
import MentionText from "@/components/MentionText";
import MentionTextarea from "@/components/MentionTextarea";
import QuickNewProjectBox from "@/components/QuickNewProjectBox";
import SearchableSelect from "@/components/SearchableSelect";
import type { QuickProjectCreated } from "@/app/(app)/projects/workspace-actions";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import { useWorkTimer } from "@/components/WorkTimerProvider";
import type { Employee } from "@/lib/auth";
import { formatDuration, formatHours } from "@/lib/ats";
import { formatDate, formatDateTime } from "@/lib/format";
import { isLegacyUrlCovered, type ModuleAttachmentRow } from "@/lib/module-attachments";
import { defaultTaskLogActivity, type TaskLogSummary } from "@/lib/task-logs";
import { useFormDraft } from "@/lib/use-form-draft";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_STYLE,
  canCreateInDept,
  canDeleteTask,
  canEditTask,
  isOverdue,
  type EmployeeLite,
  type Task,
  type TaskNote,
  type TaskStatus,
} from "@/lib/tasks";
import { groupKpiChoices, kpiChoiceLabel, type KpiChoice } from "@/lib/kpi-choices";
import { workstreamColorStyle, type TaskWorkstream } from "@/lib/task-workstreams";
import { describeRecurrence, type TaskRecurrence } from "@/lib/task-recurrence";
import { addNote, clearReminder, delegateTask, deleteNote, duplicateTask, setReminder, updateNote, updateTaskKpi, updateTaskProject } from "./actions";
import PeoplePicker from "./PeoplePicker";
import TaskChecklistPanel from "./TaskChecklistPanel";

const isUrl = (s: string) => /^https?:\/\//i.test(s);

function tomorrowAt9(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return `${d.toISOString().slice(0, 10)}T09:00`;
}

function toWibInput(iso: string): string {
  return new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 16);
}

export default function TaskDetailDrawer({
  task,
  notes,
  reminder,
  logSummary,
  today,
  me,
  memberProjectIds,
  leadProjectIds,
  employees,
  departments,
  nameOf,
  sprintName,
  programName,
  programs = [],
  onProjectCreated,
  kpiInfo,
  kpis = [],
  workstreams = [],
  recurrence = null,
  siblingCycles = [],
  attachmentsByLog = {},
  onClose,
  onChangeStatus,
  onTaskChange,
  onNotesChange,
  onReminderChange,
  onEdit,
  onDelete,
  onOpenQuickLog,
  onDuplicated,
  onOpenRecurrence,
  onSelectTask,
}: {
  task: Task;
  notes: TaskNote[];
  reminder: string | null;
  logSummary?: TaskLogSummary;
  today: string;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  memberProjectIds?: Set<string>;
  leadProjectIds?: Set<string>;
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
  nameOf: (id: string) => string;
  sprintName: (id: number | null) => string | null;
  programName: (id: string | null | undefined) => string | null;
  programs?: { id: string; name: string; dept_code?: string | null; color?: string | null; sort_order?: number | null }[];
  onProjectCreated?: (project: QuickProjectCreated) => void;
  kpiInfo?: (id: number | null | undefined) => KpiChoice | null;
  kpis?: KpiChoice[];
  workstreams?: TaskWorkstream[];
  recurrence?: TaskRecurrence | null;
  siblingCycles?: Task[];
  attachmentsByLog?: Record<string, ModuleAttachmentRow[]>;
  onClose: () => void;
  onChangeStatus: (task: Task, status: TaskStatus) => void;
  onTaskChange: (task: Task) => void;
  onNotesChange: (taskId: string, notes: TaskNote[]) => void;
  onReminderChange: (taskId: string, remindAt: string | null) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onOpenQuickLog: (task: Task) => void;
  onDuplicated?: (task: Task) => void;
  onOpenRecurrence?: (recurrenceId: string) => void;
  onSelectTask?: (taskId: string) => void;
}) {
  const [subPanel, setSubPanel] = useState<null | "delegate" | "reminder" | "kpi">(null);
  const [draftNote, setDraftNote] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState("");
  const [pickedDelegate, setPickedDelegate] = useState<string | null>(null);
  const [pickedKpiId, setPickedKpiId] = useState<string>(task.kpi_item_id != null ? String(task.kpi_item_id) : "");
  const [remValue, setRemValue] = useState(reminder ? toWibInput(reminder) : tomorrowAt9(today));
  const [flashNoteId, setFlashNoteId] = useState<string | null>(null);
  const [newProjectSeed, setNewProjectSeed] = useState<string | null>(null);
  const [extraPrograms, setExtraPrograms] = useState<QuickProjectCreated[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { timer, start: startTimer, openFinish } = useWorkTimer();
  const [startingTimer, setStartingTimer] = useState(false);

  const noteDraft = useFormDraft<string>({
    employeeId: me.id,
    formKey: `task-note-${task.id}`,
    value: draftNote,
    hasContent: (s) => s.trim().length > 0,
    onRestore: (s) => setDraftNote(s),
  });

  const isThisTaskTimer = timer?.task_id === task.id;
  const handleTimerClick = async () => {
    if (isThisTaskTimer) {
      openFinish();
      return;
    }
    setStartingTimer(true);
    try {
      await startTimer({
        activity: defaultTaskLogActivity(task),
        taskId: task.id,
        kpiItemId: task.kpi_item_id ?? null,
      });
    } finally {
      setStartingTimer(false);
    }
  };

  useEffect(() => {
    if (!flashNoteId) return;
    const t = setTimeout(() => setFlashNoteId(null), 950);
    return () => clearTimeout(t);
  }, [flashNoteId]);

  useEffect(() => {
    setSubPanel(null);
    setErr(null);
    setPickedDelegate(null);
    setPickedKpiId(task.kpi_item_id != null ? String(task.kpi_item_id) : "");
    setRemValue(reminder ? toWibInput(reminder) : tomorrowAt9(today));
  }, [task.id, task.kpi_item_id, reminder, today]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const overdue = isOverdue(task, today);
  const editable = canEditTask(task, me, memberProjectIds);
  const deletable = canDeleteTask(task, me, leadProjectIds);
  const canDuplicate = canCreateInDept(task.dept_code, me);

  const handleDuplicate = () =>
    start(async () => {
      setErr(null);
      const res = await duplicateTask(task.id);
      if (!res.ok) return setErr(res.message);
      onDuplicated?.(res.task);
    });
  const pics = task.task_people.filter((p) => p.role === "pic");
  const supports = task.task_people.filter((p) => p.role === "support");
  const sprint = sprintName(task.sprint_id);
  void workstreams;
  const allProjects = [
    ...programs,
    ...extraPrograms.filter((ep) => !programs.some((p) => p.id === ep.id)),
  ];
  const linkedProjectId = task.project_id ?? task.program_id ?? null;
  const linkedProject = linkedProjectId ? allProjects.find((p) => p.id === linkedProjectId) ?? null : null;
  const program = linkedProject?.name ?? programName(linkedProjectId);
  const projectColorKey = linkedProject?.color === "brand" ? "green" : (linkedProject?.color ?? "slate");
  const projectStyle = workstreamColorStyle(projectColorKey);
  const sortedProjects = [...allProjects].sort((a, b) => {
    const aMatch = a.dept_code === task.dept_code ? 0 : 1;
    const bMatch = b.dept_code === task.dept_code ? 0 : 1;
    if (aMatch !== bMatch) return aMatch - bMatch;
    return (
      (a.dept_code ?? "ZZZ").localeCompare(b.dept_code ?? "ZZZ") ||
      (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
      a.name.localeCompare(b.name, "id")
    );
  });
  const kpi = kpiInfo ? kpiInfo(task.kpi_item_id) : null;
  const sops = task.sop_codes ?? [];
  const logs = logSummary?.logs ?? [];
  const totalMinutes = logSummary?.totalMinutes ?? 0;

  const changeProjectQuick = (nextProjectId: string) =>
    start(async () => {
      setErr(null);
      const res = await updateTaskProject(task.id, nextProjectId || null);
      if (!res.ok) return setErr(res.message);
      onTaskChange({ ...task, project_id: res.project_id, program_id: null });
    });

  const saveQuickKpi = () =>
    start(async () => {
      setErr(null);
      const nextId = pickedKpiId ? Number(pickedKpiId) : null;
      const res = await updateTaskKpi(task.id, nextId);
      if (!res.ok) return setErr(res.message);
      onTaskChange({ ...task, kpi_item_id: res.kpi_item_id });
      setSubPanel(null);
    });

  const submitNote = () =>
    start(async () => {
      setErr(null);
      const res = await addNote(task.id, draftNote);
      if (!res.ok) return setErr(res.message);
      onNotesChange(task.id, [...notes, res.note]);
      setFlashNoteId(res.note.id);
      setDraftNote("");
      noteDraft.clear();
    });

  const saveEditNote = (id: string) =>
    start(async () => {
      setErr(null);
      const res = await updateNote(id, editNoteText);
      if (!res.ok) return setErr(res.message);
      onNotesChange(task.id, notes.map((n) => (n.id === id ? res.note : n)));
      setEditingNoteId(null);
    });

  const removeNote = (note: TaskNote) =>
    start(async () => {
      if (!window.confirm("Hapus catatan ini?")) return;
      setErr(null);
      const res = await deleteNote(note.id);
      if (!res.ok) return setErr(res.message);
      onNotesChange(task.id, notes.filter((n) => n.id !== note.id));
    });

  const submitDelegate = () =>
    start(async () => {
      if (!pickedDelegate) return;
      setErr(null);
      const res = await delegateTask(task.id, pickedDelegate);
      if (!res.ok) return setErr(res.message);
      onTaskChange({
        ...task,
        task_people: [...task.task_people, { employee_id: pickedDelegate, role: "pic" }],
      });
      setPickedDelegate(null);
      setSubPanel(null);
    });

  const saveRem = () =>
    start(async () => {
      setErr(null);
      const res = await setReminder(task.id, remValue);
      if (!res.ok) return setErr(res.message);
      onReminderChange(task.id, res.remind_at);
      setSubPanel(null);
    });

  const removeRem = () =>
    start(async () => {
      setErr(null);
      const res = await clearReminder(task.id);
      if (!res.ok) return setErr(res.message);
      onReminderChange(task.id, null);
      setSubPanel(null);
    });

  return (
    <div className="anim-fade-in fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={onClose}>
      <aside
        onClick={(e) => e.stopPropagation()}
        aria-label={`Detail tugas ${task.code ?? task.title}`}
        className="anim-drawer-right flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
      >
        {/* Header panel */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{task.dept_code}</span>
            {task.code && <span className="font-mono font-semibold text-slate-500">{task.code}</span>}
            {sprint && <span className="text-slate-500">· {sprint}</span>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel detail"
            className="rounded-lg px-2 py-1 text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        {/* Isi panel (scrollable) */}
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
          {/* Judul & Status & Aksi */}
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {program && linkedProjectId && (
                <Link
                  href={`/projects?proyek=${linkedProjectId}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold hover:opacity-90 ${projectStyle.badge}`}
                >
                  <span className={`h-2 w-2 rounded-full ${projectStyle.dot}`} />
                  {program}
                </Link>
              )}
              {task.recurrence_id && (
                <span className="rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-800">
                  ↻ Rutin
                </span>
              )}
              {task.is_priority && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                  Prioritas
                </span>
              )}
              {overdue && (
                <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                  Terlambat
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold leading-snug text-slate-900">{task.title}</h2>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {editable ? (
                <SearchableSelect
                  ariaLabel="Ubah status tugas"
                  value={task.status}
                  onChange={(v) => {
                    const next = v as TaskStatus;
                    onChangeStatus(task, next);
                    if (next === "pending") setSubPanel("reminder");
                  }}
                  options={STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
                  searchable={false}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_STYLE[task.status]}`}
                />
              ) : (
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_STYLE[task.status]}`}>
                  {STATUS_LABEL[task.status]}
                </span>
              )}

              <button
                type="button"
                onClick={() => onOpenQuickLog(task)}
                className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-800"
              >
                + Catat Log Kerja
              </button>
              <button
                type="button"
                onClick={handleTimerClick}
                disabled={startingTimer}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  isThisTaskTimer
                    ? "border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200"
                    : "border-brand-600/40 bg-white text-brand-800 hover:bg-brand-50"
                }`}
              >
                {isThisTaskTimer
                  ? timer?.running_since
                    ? "⏱ Selesai Timer"
                    : "⏸ Timer Dijeda"
                  : startingTimer
                    ? "Memulai..."
                    : "▶ Mulai Timer"}
              </button>
              {editable && kpis.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPickedKpiId(task.kpi_item_id != null ? String(task.kpi_item_id) : "");
                    setSubPanel((p) => (p === "kpi" ? null : "kpi"));
                  }}
                  className="rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                >
                  {kpi ? "Ubah KPI" : "+ Hubungkan KPI"}
                </button>
              )}

              {editable && (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(task)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Ubah
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubPanel((p) => (p === "delegate" ? null : "delegate"))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Delegasikan
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSubPanel((p) => (p === "reminder" ? null : "reminder"))}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {reminder ? "Ubah pengingat" : "Pengingat"}
              </button>
              {canDuplicate && onDuplicated && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={handleDuplicate}
                  title="Salin tugas beserta sub-tugas (checklist bersih) menjadi tugas baru"
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Duplikat
                </button>
              )}
              {deletable && (
                <button
                  type="button"
                  onClick={() => {
                    onDelete(task);
                    onClose();
                  }}
                  className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  Hapus
                </button>
              )}
            </div>
          </div>

          {err && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}

          {/* Sub-panel Delegasi */}
          {subPanel === "delegate" && editable && (
            <div className="anim-page-in flex flex-col gap-2 rounded-xl border border-brand-200 bg-brand-50/60 p-3 text-xs">
              <p className="font-semibold text-slate-800">Delegasikan (tambah PIC baru)</p>
              <PeoplePicker
                employees={employees}
                departments={departments}
                myDept={me.dept_code}
                selected={pickedDelegate ? [pickedDelegate] : []}
                disabled={pics.map((p) => p.employee_id)}
                disabledLabel="sudah PIC"
                suggestions={supports.map((p) => p.employee_id)}
                suggestionLabel="Support tugas ini"
                onPick={setPickedDelegate}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!pickedDelegate || pending}
                  onClick={submitDelegate}
                  className="rounded-lg bg-brand-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  {pending ? "Memproses..." : pickedDelegate ? `Delegasikan ke ${nameOf(pickedDelegate)}` : "Pilih orang"}
                </button>
                <button
                  type="button"
                  onClick={() => setSubPanel(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-600"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {/* Sub-panel Pengingat pribadi */}
          {subPanel === "reminder" && (
            <div className="anim-page-in flex flex-col gap-2 rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs">
              <label className="flex flex-col gap-1 font-semibold text-violet-900">
                Pengingat pribadi (hanya untuk Anda)
                <input
                  type="datetime-local"
                  value={remValue}
                  onChange={(e) => setRemValue(e.target.value)}
                  className="rounded-lg border border-violet-200 bg-white px-2.5 py-2 text-sm text-slate-900"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={saveRem}
                  className="rounded-lg bg-violet-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  Simpan pengingat
                </button>
                {reminder && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={removeRem}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700"
                  >
                    Hapus pengingat
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSubPanel(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-600"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {/* Informasi utama tugas */}
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <div>
              <dt className="text-slate-500">Deadline</dt>
              <dd className={`mt-0.5 font-semibold ${overdue ? "text-red-700" : "text-slate-900"}`}>
                {formatDate(task.deadline)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Tanggal mulai</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{formatDate(task.start_date)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-500">PIC</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {pics.length ? pics.map((p) => nameOf(p.employee_id)).join(", ") : "-"}
              </dd>
            </div>
            {supports.length > 0 && (
              <div className="col-span-2">
                <dt className="text-slate-500">Support</dt>
                <dd className="mt-0.5 text-slate-800">{supports.map((p) => nameOf(p.employee_id)).join(", ")}</dd>
              </div>
            )}
            {(program || editable) && (
              <div className="col-span-2">
                <dt className="text-slate-500">Proyek / Ruang Kerja</dt>
                <dd className="mt-1 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {editable ? (
                      <SearchableSelect
                        ariaLabel="Ubah proyek / ruang kerja tugas"
                        disabled={pending}
                        value={linkedProjectId ?? ""}
                        onChange={(v) => changeProjectQuick(v)}
                        searchPlaceholder="Cari proyek/ruang kerja…"
                        options={[
                          { value: "", label: "— Tanpa proyek / ruang kerja —" },
                          ...(linkedProjectId && !sortedProjects.some((p) => p.id === linkedProjectId)
                            ? [{ value: linkedProjectId, label: program ?? "(proyek saat ini)" }]
                            : []),
                          ...sortedProjects.map((p) => ({
                            value: p.id,
                            label: p.dept_code && p.dept_code !== task.dept_code ? `${p.dept_code} · ${p.name}` : p.name,
                          })),
                        ]}
                        footerAction={{
                          label: (q) => (q ? `+ Tambah proyek "${q}"` : "+ Tambah proyek baru"),
                          onClick: (q) => setNewProjectSeed(q),
                        }}
                        className="max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900"
                      />
                    ) : (
                      <span className="font-medium text-slate-800">{program ?? "–"}</span>
                    )}
                    {linkedProjectId && (
                      <Link
                        href={`/projects?proyek=${linkedProjectId}`}
                        className="text-xs font-semibold text-brand-700 hover:underline"
                      >
                        Buka proyek ↗
                      </Link>
                    )}
                  </div>
                  {editable && newProjectSeed !== null && (
                    <QuickNewProjectBox
                      initialName={newProjectSeed}
                      defaultDeptCode={task.dept_code || me.dept_code}
                      departments={departments}
                      canChooseDept={me.app_role === "admin" || me.app_role === "ceo"}
                      canCrossDept={me.app_role === "admin" || me.app_role === "ceo" || me.app_role === "head"}
                      onCreated={(proj) => {
                        setExtraPrograms((cur) => (cur.some((x) => x.id === proj.id) ? cur : [...cur, proj]));
                        onProjectCreated?.(proj);
                        setNewProjectSeed(null);
                        changeProjectQuick(proj.id);
                      }}
                      onCancel={() => setNewProjectSeed(null)}
                    />
                  )}
                </dd>
              </div>
            )}
            {task.output && (
              <div className="col-span-2">
                <dt className="text-slate-500">Output / target hasil</dt>
                <dd className="mt-0.5 whitespace-pre-line text-slate-900">{task.output}</dd>
              </div>
            )}
            {task.notes && (
              <div className="col-span-2">
                <dt className="text-slate-500">Keterangan</dt>
                <dd className="mt-0.5 whitespace-pre-line text-slate-800">{task.notes}</dd>
              </div>
            )}
            {sops.length > 0 && (
              <div className="col-span-2">
                <dt className="text-slate-500">SOP terkait</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {sops.map((code) => (
                    <Link
                      key={code}
                      href={`/prosedur?sop=${encodeURIComponent(code)}`}
                      className="rounded-md bg-brand-50 px-2 py-0.5 font-medium text-brand-800 hover:underline"
                    >
                      {code}
                    </Link>
                  ))}
                </dd>
              </div>
            )}
            {reminder && (
              <div className="col-span-2">
                <dt className="text-violet-700">Pengingat pribadi Anda</dt>
                <dd className="mt-0.5 font-semibold text-violet-900">{formatDateTime(reminder)}</dd>
              </div>
            )}
          </dl>

          {/* Info Jadwal Tugas Rutin & riwayat siklus lain */}
          {task.recurrence_id && (
            <section className="flex flex-col gap-2 rounded-xl border border-brand-200 bg-brand-50/50 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-brand-900">
                    ↻ Bagian dari Tugas Rutin
                    {recurrence && !recurrence.is_active && (
                      <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        Dijeda
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-slate-700">
                    {recurrence ? describeRecurrence(recurrence) : "Jadwal induk sudah dihapus (histori kartu tetap tersimpan)."}
                    {task.recurrence_occurrence_date && (
                      <> · Siklus <strong>{formatDate(task.recurrence_occurrence_date)}</strong></>
                    )}
                  </p>
                </div>
                {recurrence && onOpenRecurrence && (
                  <button
                    type="button"
                    onClick={() => onOpenRecurrence(recurrence.id)}
                    className="rounded-lg border border-brand-300 bg-white px-2.5 py-1 font-semibold text-brand-800 hover:bg-brand-100"
                  >
                    Lihat jadwal induk
                  </button>
                )}
              </div>

              {siblingCycles.length > 0 && (
                <div className="border-t border-brand-200/70 pt-2">
                  <p className="mb-1 text-[11px] font-semibold text-slate-600">
                    Riwayat siklus lain yang terlihat ({siblingCycles.length}):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {siblingCycles.slice(0, 6).map((sib) => (
                      <button
                        key={sib.id}
                        type="button"
                        onClick={() => onSelectTask?.(sib.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:border-brand-500 hover:text-brand-800"
                      >
                        <span className={`inline-block h-1.5 w-1.5 rounded-full ${sib.status === "done" ? "bg-brand-600" : "bg-amber-500"}`} />
                        <span>{formatDate(sib.recurrence_occurrence_date ?? sib.deadline)}</span>
                        <span className="text-slate-400">({STATUS_LABEL[sib.status]})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Bagian Sub-tugas (Checklist) */}
          <TaskChecklistPanel
            task={task}
            today={today}
            editable={editable}
            onSaved={(checklist) => onTaskChange({ ...task, checklist })}
          />

          {/* Bagian Shortcut KPI terkait tugas ini */}
          <section className="flex flex-col gap-2.5 rounded-xl border border-brand-300/80 bg-brand-50/50 p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">KPI Terkait</h3>
                  {!kpi && (
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-800">
                      Disarankan
                    </span>
                  )}
                </div>
                {kpi ? (
                  <p className="mt-0.5 text-xs font-medium text-brand-900">
                    <Link href={`/kpi?dept=${kpi.dept_code}`} className="hover:underline">
                      {kpiChoiceLabel(kpi)}
                    </Link>
                  </p>
                ) : (
                  <p className="mt-0.5 text-xs text-slate-600">Belum terhubung ke KPI.</p>
                )}
              </div>
              {editable && kpis.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPickedKpiId(task.kpi_item_id != null ? String(task.kpi_item_id) : "");
                    setSubPanel((p) => (p === "kpi" ? null : "kpi"));
                  }}
                  className={
                    kpi
                      ? "rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                      : "rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                  }
                >
                  {subPanel === "kpi" ? "Tutup" : kpi ? "Ubah KPI" : "+ Hubungkan KPI"}
                </button>
              )}
            </div>

            {subPanel === "kpi" && editable && kpis.length > 0 && (
              <div className="anim-page-in flex flex-col gap-2 rounded-lg border border-brand-200 bg-white p-2.5 text-xs">
                <SearchableSelect
                  ariaLabel="Pilih KPI Terkait"
                  value={pickedKpiId}
                  onChange={setPickedKpiId}
                  searchPlaceholder="Cari KPI…"
                  options={[
                    { value: "", label: "— Lepas / Tanpa KPI —" },
                    ...groupKpiChoices(kpis, task.dept_code).flatMap((g) => {
                      const group = g.isPrimary ? `KPI Departemen ${g.dept} (utama)` : `KPI Departemen ${g.dept}`;
                      return g.items.map((item) => ({
                        value: String(item.id),
                        label: kpiChoiceLabel(item),
                        group,
                      }));
                    }),
                  ]}
                  className="w-full rounded-lg border border-brand-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={saveQuickKpi}
                    className="rounded-lg bg-brand-700 px-3 py-1.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    {pending ? "Menyimpan..." : "Simpan KPI"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubPanel(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Progres tugas &amp; jam log kerja otomatis terhubung ke KPI ini.</span>
              <Link href={`/kpi?dept=${kpi?.dept_code ?? task.dept_code}`} className="font-semibold text-brand-700 hover:underline">
                Buka KPI →
              </Link>
            </div>
          </section>

          {/* Bagian Log Kerja terkait tugas ini */}
          <section className="flex flex-col gap-2.5 rounded-xl border border-brand-200/80 bg-brand-50/30 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Log Kerja di Tugas Ini</h3>
                <p className="text-xs text-slate-600">
                  {totalMinutes > 0
                    ? `Total tercatat: ${formatHours(totalMinutes)} jam (${logs.length} catatan)`
                    : "Belum ada log kerja tercatat untuk tugas ini."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenQuickLog(task)}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                + Catat Log
              </button>
            </div>

            {logs.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {logs.map((l) => (
                  <li key={l.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                      <span>
                        <strong className="text-slate-800">{nameOf(l.employee_id)}</strong> · {formatDate(l.log_date)}
                        {l.is_correction && (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Koreksi
                          </span>
                        )}
                      </span>
                      <span className="font-bold text-brand-800">{formatDuration(l.minutes)}</span>
                    </div>
                    <p className="mt-0.5 whitespace-pre-line text-slate-800">{l.activity}</p>
                    {(() => {
                      const atts = attachmentsByLog[l.id] ?? [];
                      const showText = Boolean(l.proof && !isLegacyUrlCovered(l.proof, atts));
                      if (!showText && atts.length === 0) return null;
                      return (
                        <div className="mt-1 flex flex-col gap-1">
                          {showText && l.proof && (
                            <p className="truncate text-[11px] text-slate-500">
                              Bukti:{" "}
                              {isUrl(l.proof) ? (
                                <a href={l.proof} target="_blank" rel="noreferrer" className="text-brand-700 underline">
                                  {l.proof}
                                </a>
                              ) : (
                                l.proof
                              )}
                            </p>
                          )}
                          {atts.length > 0 && (
                            <ModuleAttachmentList
                              attachments={atts}
                              folderHref={`/log-kerja/${l.id}/lampiran`}
                              compact
                            />
                          )}
                        </div>
                      );
                    })()}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>
                {me.app_role === "staff"
                  ? "Menampilkan catatan log kerja milik Anda sendiri."
                  : "Menampilkan log kerja sesuai hak akses Anda."}
              </span>
              <Link href="/log-kerja" className="font-semibold text-brand-700 hover:underline">
                Buka Log Kerja →
              </Link>
            </div>
          </section>

          {/* Bagian Catatan / Komentar */}
          <section className="flex flex-col gap-2.5">
            <h3 className="text-sm font-bold text-slate-900">Catatan &amp; Diskusi ({notes.length})</h3>
            {notes.length === 0 && <p className="text-xs text-slate-500">Belum ada catatan pada tugas ini.</p>}
            {notes.map((n) => {
              const mine = n.author_id === me.id;
              return (
                <div
                  key={n.id}
                  className={`rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs ${
                    flashNoteId === n.id ? "anim-page-in anim-flash" : ""
                  }`}
                >
                  <p className="text-slate-500">
                    <span className="font-semibold text-slate-800">{nameOf(n.author_id)}</span> ·{" "}
                    {formatDateTime(n.created_at)}
                    {n.updated_at && " (diubah)"}
                  </p>
                  {editingNoteId === n.id ? (
                    <div className="mt-1.5 flex flex-col gap-1.5">
                      <textarea
                        rows={2}
                        value={editNoteText}
                        onChange={(e) => setEditNoteText(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => saveEditNote(n.id)}
                          className="rounded-lg bg-brand-700 px-3 py-1 font-semibold text-white"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-600"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <MentionText text={n.body} people={employees} className="mt-1 whitespace-pre-line text-slate-800" />
                      {(mine || me.app_role === "admin") && (
                        <div className="mt-1.5 flex gap-2.5">
                          {mine && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(n.id);
                                setEditNoteText(n.body);
                              }}
                              className="font-medium text-brand-700 hover:underline"
                            >
                              Ubah
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeNote(n)}
                            className="font-medium text-red-700 hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}

            <div className="flex flex-col gap-2">
              <DraftBanner
                compact
                savedAt={noteDraft.restoredAt}
                onDiscard={() => noteDraft.discard(() => setDraftNote(""))}
              />
              <MentionTextarea
                rows={2}
                value={draftNote}
                onChange={setDraftNote}
                people={employees}
                excludeEmployeeId={me.id}
                placeholder="Tambahkan catatan (ketik @ untuk sebut rekan kerja; PIC aktif otomatis mendapat notifikasi)..."
                ariaLabel="Catatan tugas"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
              />
              <button
                type="button"
                disabled={pending || !draftNote.trim()}
                onClick={submitNote}
                className="self-start rounded-lg bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
              >
                {pending ? "Mengirim..." : "Kirim catatan"}
              </button>
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
