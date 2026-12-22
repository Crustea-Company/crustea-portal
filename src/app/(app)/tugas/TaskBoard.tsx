"use client";

import { kpiChoiceLabel, type KpiChoice } from "@/lib/kpi-choices";

import Link from "next/link";
import { checklistProgress } from "@/lib/task-checklist";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Highlight from "@/components/Highlight";
import { useWorkTimer } from "@/components/WorkTimerProvider";
import type { Employee } from "@/lib/auth";
import { formatHours } from "@/lib/ats";
import { formatDate, formatNumber } from "@/lib/format";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  SORT_DIR_LABEL,
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_STYLE,
  canDeleteTask,
  canEditTask,
  compareTasks,
  defaultSprint,
  isOverdue,
  type EmployeeLite,
  type SortDir,
  type Sprint,
  type Task,
  type TaskNote,
  type TaskSort,
  type TaskStatus,
} from "@/lib/tasks";
import {
  defaultTaskLogActivity,
  formatCompactMinutes,
  groupLogsByTask,
  type TaskLogSummary,
  type TaskWorkLog,
} from "@/lib/task-logs";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { deleteTask, updateTaskStatus } from "./actions";
import BulkBar from "./BulkBar";
import BulkTaskSheet from "./BulkTaskSheet";
import QuickTaskLogModal from "./QuickTaskLogModal";
import TaskDetailDrawer from "./TaskDetailDrawer";
import TaskForm from "./TaskForm";

export type Filters = {
  dept: string;
  sprint: string;
  pic: string; // "" = semua, "saya" = saya (PIC/support), atau id karyawan
  status: "" | TaskStatus;
  overdue: boolean;
  priorityOnly: boolean;
  from: string;
  to: string;
  sort: TaskSort;
  dir: SortDir;
  view: "list" | "kanban" | "pic";
  q: string;
};

type GroupBy = "dept" | "status" | "none";

const VIEWS: { key: Filters["view"]; label: string }[] = [
  { key: "list", label: "Daftar" },
  { key: "kanban", label: "Kanban" },
  { key: "pic", label: "Per PIC" },
];

type Props = {
  tasks: Task[];
  workLogs: TaskWorkLog[];
  workLogAttachments?: Record<string, ModuleAttachmentRow[]>;
  notes: TaskNote[];
  reminders: { task_id: string; remind_at: string }[];
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
  sprints: Sprint[];
  programs: { id: string; name: string }[];
  kpis?: KpiChoice[];
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  today: string;
  scope: string;
  initial: Partial<Filters>;
  guide?: React.ReactNode;
};

function scopeCovers(
  scope: string,
  sprint: string,
  sprints: { id: number; end_date: string | null }[],
  today: string,
): boolean {
  if (scope === "semua" || scope === sprint) return true;
  if (scope !== "berjalan") return false;
  const s = sprints.find((x) => String(x.id) === sprint);
  return !!s && !!s.end_date && s.end_date >= today;
}

const control =
  "h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

function toQuery(filters: Filters): URLSearchParams {
  const qs = new URLSearchParams();
  if (filters.dept) qs.set("dept", filters.dept);
  qs.set("sprint", filters.sprint);
  if (filters.pic) qs.set("pic", filters.pic);
  if (filters.status) qs.set("status", filters.status);
  if (filters.overdue) qs.set("terlambat", "1");
  if (filters.priorityOnly) qs.set("prioritas", "1");
  if (filters.from) qs.set("dari", filters.from);
  if (filters.to) qs.set("sampai", filters.to);
  if (filters.sort !== "deadline") {
    qs.set("urut", { priority: "prioritas", title: "judul", newest: "terbaru" }[filters.sort]);
  }
  if (filters.dir === "desc") qs.set("arah", "turun");
  if (filters.view !== "list") qs.set("tampilan", filters.view);
  if (filters.q.trim()) qs.set("cari", filters.q.trim());
  return qs;
}

function firstName(full: string): string {
  const parts = full.trim().split(/\s+/);
  return parts[0] || full;
}

function initials(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function TaskBoard(props: Props) {
  const { departments, sprints, programs, kpis = [], me, today, employees } = props;
  const router = useRouter();

  const [tasks, setTasks] = useState<Task[]>(props.tasks);
  const [workLogs, setWorkLogs] = useState<TaskWorkLog[]>(props.workLogs);
  const [logAttachments, setLogAttachments] = useState<Record<string, ModuleAttachmentRow[]>>(
    () => props.workLogAttachments ?? {},
  );
  const [notesByTask, setNotesByTask] = useState(() => {
    const map = new Map<string, TaskNote[]>();
    for (const n of props.notes) map.set(n.task_id, [...(map.get(n.task_id) ?? []), n]);
    return map;
  });
  const [reminders, setReminders] = useState(
    () => new Map(props.reminders.map((r) => [r.task_id, r.remind_at])),
  );

  const [filters, setFilters] = useState<Filters>(() => ({
    dept: props.initial.dept ?? "",
    sprint: props.initial.sprint ?? String(defaultSprint(sprints, today)?.id ?? "semua"),
    pic: props.initial.pic ?? "",
    status: props.initial.status ?? "",
    overdue: props.initial.overdue ?? false,
    priorityOnly: props.initial.priorityOnly ?? false,
    from: props.initial.from ?? "",
    to: props.initial.to ?? "",
    sort: props.initial.sort ?? "deadline",
    dir: props.initial.dir ?? "asc",
    view: props.initial.view ?? "list",
    q: props.initial.q ?? "",
  }));
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  const [groupBy, setGroupBy] = useState<GroupBy>(() => (props.initial.pic === "saya" ? "none" : "dept"));
  const [showMoreFilters, setShowMoreFilters] = useState(
    Boolean(props.initial.status || props.initial.from || props.initial.to || (props.initial.pic && props.initial.pic !== "saya")),
  );
  const [showExcel, setShowExcel] = useState(false);

  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [quickLogTask, setQuickLogTask] = useState<Task | null>(null);
  const [donePromptTask, setDonePromptTask] = useState<Task | null>(null);
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [flashTaskId, setFlashTaskId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!flashTaskId) return;
    const t = setTimeout(() => setFlashTaskId(null), 950);
    return () => clearTimeout(t);
  }, [flashTaskId]);

  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const { timer: activeTimer, start: startWorkTimer, openFinish: openFinishTimer } = useWorkTimer();

  const timerStateOf = (taskId: string): "none" | "running" | "paused" => {
    if (activeTimer?.task_id !== taskId) return "none";
    return activeTimer.running_since ? "running" : "paused";
  };

  const handleTaskTimer = (t: Task) => {
    if (activeTimer?.task_id === t.id) {
      openFinishTimer();
      return;
    }
    void startWorkTimer({
      activity: defaultTaskLogActivity(t),
      taskId: t.id,
      kpiItemId: t.kpi_item_id ?? null,
    });
  };

  const nameOf = useMemo(() => {
    const map = new Map(employees.map((e) => [e.id, e.full_name]));
    return (id: string) => map.get(id) ?? "?";
  }, [employees]);

  const sprintName = useMemo(() => {
    const map = new Map(sprints.map((s) => [s.id, s.name]));
    return (id: number | null) => (id == null ? null : (map.get(id) ?? null));
  }, [sprints]);

  const programName = useMemo(() => {
    const map = new Map(programs.map((p) => [p.id, p.name]));
    return (id: string | null | undefined) => (id ? (map.get(id) ?? null) : null);
  }, [programs]);

  const kpiInfo = useMemo(() => {
    const map = new Map(kpis.map((k) => [k.id, k]));
    return (id: number | null | undefined) => (id == null ? null : (map.get(id) ?? null));
  }, [kpis]);

  const logsByTask = useMemo(() => groupLogsByTask(workLogs, me.id), [workLogs, me.id]);

  // Link #task-<id> dari notifikasi/riwayat/dashboard: gulir, sorot, dan langsung buka panel detailnya.
  useEffect(() => {
    const match = window.location.hash.match(/^#task-(.+)$/);
    if (!match) return;
    const id = match[1];
    const exists = tasks.some((t) => t.id === id);
    if (exists) {
      setDetailTaskId(id);
      setHighlightId(id);
      const el = document.getElementById(`task-${id}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      const timer = setTimeout(() => setHighlightId(null), 4000);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.history.replaceState(null, "", `/tugas?${toQuery(filters)}${window.location.hash}`);
  }, [filters]);

  const changeSprint = (sprint: string) => {
    set("sprint", sprint);
    router.replace(`/tugas?${toQuery({ ...filters, sprint })}`, { scroll: false });
  };

  const covered = scopeCovers(props.scope, filters.sprint, sprints, today);
  const reloading = useRef<string | null>(null);
  useEffect(() => {
    if (covered || reloading.current === filters.sprint) return;
    reloading.current = filters.sprint;
    router.replace(`/tugas?${toQuery(filters)}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [covered, filters.sprint]);

  const changeStatus = useCallback((task: Task, status: TaskStatus) => {
    const previous = task.status;
    setMessage(null);
    setTasks((ts) => ts.map((t) => (t.id === task.id ? { ...t, status } : t)));
    startTransition(async () => {
      const result = await updateTaskStatus(task.id, status);
      if (!result.ok) {
        setTasks((ts) => ts.map((t) => (t.id === task.id ? { ...t, status: previous } : t)));
        setMessage({ ok: false, text: result.message });
        return;
      }
      setFlashTaskId(task.id);
      // Tawaran ramah catat Log Kerja saat tugas ditandai Selesai.
      if (status === "done" && previous !== "done") {
        setDonePromptTask({ ...task, status: "done" });
      }
    });
  }, []);

  const removeTask = useCallback((task: Task) => {
    if (!window.confirm(`Hapus tugas ${task.code ?? ""} "${task.title}"? Tindakan ini tercatat di riwayat.`)) return;
    setMessage(null);
    startTransition(async () => {
      const res = await deleteTask(task.id);
      if (!res.ok) return setMessage({ ok: false, text: res.message });
      setTasks((ts) => ts.filter((t) => t.id !== task.id));
      setMessage({ ok: true, text: `Tugas ${task.code ?? ""} dihapus.` });
    });
  }, []);

  // Tugas dalam cakupan sprint aktif (untuk menghitung badge tab fokus cepat).
  const sprintTasks = useMemo(
    () =>
      tasks.filter((t) =>
        filters.sprint === "semua"
          ? true
          : filters.sprint === "tanpa"
            ? t.sprint_id == null
            : String(t.sprint_id) === filters.sprint,
      ),
    [tasks, filters.sprint],
  );

  const isMyTask = useCallback(
    (t: Task) => t.task_people.some((p) => p.employee_id === me.id),
    [me.id],
  );

  const focusCounts = useMemo(
    () => ({
      mine: sprintTasks.filter((t) => isMyTask(t) && t.status !== "done").length,
      all: sprintTasks.length,
      overdue: sprintTasks.filter((t) => isOverdue(t, today)).length,
      priority: sprintTasks.filter((t) => t.is_priority && t.status !== "done").length,
    }),
    [sprintTasks, isMyTask, today],
  );

  const picOptions = useMemo(() => {
    const ids = new Set(
      tasks.flatMap((t) => t.task_people.filter((p) => p.role === "pic").map((p) => p.employee_id)),
    );
    return employees.filter((e) => ids.has(e.id));
  }, [tasks, employees]);

  const terms = useMemo(() => searchTerms(filters.q), [filters.q]);
  const visible = useMemo(() => {
    const matches = (t: Task) => {
      if (terms.length === 0) return true;
      const people = t.task_people.map((p) => nameOf(p.employee_id)).join(" ");
      const hay = normalizeText([t.code, t.title, t.workstream, t.output, t.notes, people].filter(Boolean).join(" "));
      return terms.every((w) => hay.includes(w));
    };
    return sprintTasks
      .filter(matches)
      .filter((t) => !filters.dept || t.dept_code === filters.dept)
      .filter((t) =>
        !filters.pic
          ? true
          : filters.pic === "saya"
            ? t.task_people.some((p) => p.employee_id === me.id)
            : t.task_people.some((p) => p.role === "pic" && p.employee_id === filters.pic),
      )
      .filter((t) => !filters.status || t.status === filters.status)
      .filter((t) => !filters.overdue || isOverdue(t, today))
      .filter((t) => !filters.priorityOnly || t.is_priority)
      .filter((t) => !filters.from || (!!t.deadline && t.deadline >= filters.from))
      .filter((t) => !filters.to || (!!t.deadline && t.deadline <= filters.to))
      .sort((a, b) => compareTasks(a, b, filters.sort, filters.dir));
  }, [sprintTasks, filters, me.id, today, terms, nameOf]);

  const overdueCount = visible.filter((t) => isOverdue(t, today)).length;
  const visibleLoggedMinutes = visible.reduce(
    (sum, t) => sum + (logsByTask.get(t.id)?.totalMinutes ?? 0),
    0,
  );

  const extraFilterCount = [
    filters.pic && filters.pic !== "saya",
    filters.status,
    filters.from,
    filters.to,
    filters.sort !== "deadline",
    filters.dir !== "asc",
  ].filter(Boolean).length;

  const activeFocus: "mine" | "all" | "overdue" | "priority" = filters.overdue
    ? "overdue"
    : filters.priorityOnly
      ? "priority"
      : filters.pic === "saya"
        ? "mine"
        : "all";

  const pickFocus = (mode: "mine" | "all" | "overdue" | "priority") => {
    setFilters((f) => ({
      ...f,
      pic: mode === "mine" ? "saya" : "",
      overdue: mode === "overdue",
      priorityOnly: mode === "priority",
    }));
    if (mode === "mine") setGroupBy("none");
    else if (mode === "all") setGroupBy("dept");
  };

  // Grouping untuk tampilan Daftar.
  const listGroups = useMemo(() => {
    if (groupBy === "none") return [{ key: "all", label: "", tasks: visible }];
    if (groupBy === "status") {
      return STATUS_ORDER.map((s) => ({
        key: s,
        label: STATUS_LABEL[s],
        tasks: visible.filter((t) => t.status === s),
      })).filter((g) => g.tasks.length > 0);
    }
    return departments
      .map((d) => ({
        key: d.code,
        label: `${d.code} · ${d.name}`,
        tasks: visible.filter((t) => t.dept_code === d.code),
      }))
      .filter((g) => g.tasks.length > 0);
  }, [groupBy, visible, departments]);

  const toggleSelect = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectableVisible = visible.filter((t) => canEditTask(t, me));
  const selectedTasks = tasks.filter((t) => selected.has(t.id));

  const detailTask = detailTaskId ? (tasks.find((t) => t.id === detailTaskId) ?? null) : null;

  const replaceTasks = useCallback((updated: Task[]) => {
    const byId = new Map(updated.map((t) => [t.id, t]));
    setTasks((ts) => ts.map((t) => byId.get(t.id) ?? t));
  }, []);
  const dropTasks = useCallback((ids: string[]) => {
    const gone = new Set(ids);
    setTasks((ts) => ts.filter((t) => !gone.has(t.id)));
  }, []);

  const handleQuickLogSaved = (log: TaskWorkLog, msg: string, attachments?: ModuleAttachmentRow[]) => {
    setWorkLogs((prev) => [log, ...prev]);
    if (attachments && attachments.length > 0) {
      setLogAttachments((prev) => ({ ...prev, [log.id]: attachments }));
    }
    if (log.task_id) setFlashTaskId(log.task_id);
    setQuickLogTask(null);
    setDonePromptTask(null);
    setMessage({ ok: true, text: msg });
  };

  return (
    <main className={`mx-auto max-w-6xl px-4 pt-5 ${selectMode ? "pb-48" : "pb-24"}`}>
      {/* Header bersih dengan tombol Tambah Tugas langsung terlihat */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tugas</h1>
          <p className="text-xs text-slate-500">
            {formatNumber(visible.length)} tugas
            {overdueCount > 0 && (
              <>
                {" · "}
                <span className="font-semibold text-red-700">{formatNumber(overdueCount)} terlambat</span>
              </>
            )}
            {visibleLoggedMinutes > 0 && (
              <>
                {" · "}
                <span className="font-semibold text-brand-800">
                  {formatHours(visibleLoggedMinutes)} jam tercatat di Log Kerja
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-800"
          >
            + Tambah tugas
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectMode((m) => !m);
              setSelected(new Set());
            }}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
              selectMode
                ? "border-brand-700 bg-brand-700 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {selectMode ? "Selesai pilih" : "Pilih banyak"}
          </button>
          <button
            type="button"
            onClick={() => setShowExcel((v) => !v)}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
              showExcel
                ? "border-brand-600 bg-brand-50 text-brand-800"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            Excel
          </button>
          <Link
            href="/tugas/riwayat"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Riwayat
          </Link>
        </div>
      </div>

      {props.guide && <div className="mb-3">{props.guide}</div>}

      {showExcel && (
        <div className="anim-page-in mb-3 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-xs">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-slate-800">Ubah banyak tugas lewat Excel</p>
            <button type="button" onClick={() => setShowExcel(false)} className="text-xs text-slate-500 hover:text-slate-800">
              Tutup
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Ekspor tugas yang sedang tampil ({formatNumber(visible.length)}), ubah di Excel, lalu impor kembali dengan pratinjau.
          </p>
          <BulkTaskSheet
            tasks={visible}
            ctx={{
              employees: employees.map((e) => ({ id: e.id, full_name: e.full_name })),
              departments,
              sprints: sprints.map((s) => ({ id: s.id, name: s.name })),
              programs,
              kpis: kpis.map((k) => ({ id: k.id, name: kpiChoiceLabel(k) })),
            }}
            exportedBy={nameOf(me.id)}
            today={today}
          />
        </div>
      )}

      {/* 4 Tab Fokus Cepat (1 klik) */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Fokus tugas">
        {(
          [
            { key: "mine", label: "Tugas Saya", count: focusCounts.mine, tone: "brand" },
            { key: "all", label: "Semua Tim", count: focusCounts.all, tone: "slate" },
            { key: "overdue", label: "Terlambat", count: focusCounts.overdue, tone: "red" },
            { key: "priority", label: "Prioritas", count: focusCounts.priority, tone: "amber" },
          ] as const
        ).map((tab) => {
          const active = activeFocus === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => pickFocus(tab.key)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? tab.tone === "red"
                    ? "border-red-700 bg-red-700 text-white"
                    : tab.tone === "amber"
                      ? "border-amber-600 bg-amber-600 text-white"
                      : "border-brand-700 bg-brand-700 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-brand-500 hover:text-brand-800"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
                  active
                    ? "bg-white/20 text-white"
                    : tab.tone === "red" && tab.count > 0
                      ? "bg-red-100 text-red-800"
                      : tab.tone === "amber" && tab.count > 0
                        ? "bg-amber-100 text-amber-900"
                        : "bg-slate-100 text-slate-600"
                }`}
              >
                {formatNumber(tab.count)}
              </span>
            </button>
          );
        })}

        {/* Pemilih tampilan langsung terlihat di kanan atas */}
        <div className="ml-auto inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs shadow-2xs">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              aria-pressed={filters.view === v.key}
              onClick={() => set("view", v.key)}
              className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                filters.view === v.key ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1 Baris Filter Ringkas (tidak lagi memakan 35% layar) */}
      <div className="mb-4 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={filters.q}
            onChange={(e) => set("q", e.target.value)}
            placeholder="Cari judul, kode, output, PIC..."
            aria-label="Cari tugas"
            className={`${control} min-w-[180px] flex-1`}
          />
          <select
            aria-label="Sprint"
            value={filters.sprint}
            onChange={(e) => changeSprint(e.target.value)}
            className={`${control} max-w-[230px]`}
          >
            <option value="semua">Semua sprint</option>
            {sprints.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
              </option>
            ))}
            <option value="tanpa">Tanpa sprint</option>
          </select>
          <select
            aria-label="Departemen"
            value={filters.dept}
            onChange={(e) => set("dept", e.target.value)}
            className={`${control} max-w-[190px]`}
          >
            <option value="">Semua departemen</option>
            {departments.map((d) => (
              <option key={d.code} value={d.code}>
                {d.code} · {d.name}
              </option>
            ))}
          </select>

          {filters.view === "list" && (
            <select
              aria-label="Kelompokkan daftar"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupBy)}
              className={control}
            >
              <option value="dept">Kelompok: Departemen</option>
              <option value="status">Kelompok: Status</option>
              <option value="none">Tanpa kelompok</option>
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
              showMoreFilters || extraFilterCount > 0
                ? "border-brand-600 bg-brand-50 text-brand-800"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <span>Filter lain</span>
            {extraFilterCount > 0 && (
              <span className="rounded-full bg-brand-700 px-1.5 text-[10px] text-white">{extraFilterCount}</span>
            )}
          </button>
        </div>

        {/* Panel filter lanjutan (buka-tutup) */}
        {showMoreFilters && (
          <div className="anim-page-in grid grid-cols-1 gap-2 border-t border-slate-100 pt-2 sm:grid-cols-2 lg:grid-cols-6">
            <select
              aria-label="PIC"
              value={filters.pic}
              onChange={(e) => set("pic", e.target.value)}
              className={control}
            >
              <option value="">Semua PIC</option>
              <option value="saya">Saya (PIC / Support)</option>
              {picOptions.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name}
                  {e.is_active ? "" : " (nonaktif)"}
                </option>
              ))}
            </select>

            <select
              aria-label="Status"
              value={filters.status}
              onChange={(e) => set("status", e.target.value as Filters["status"])}
              className={control}
            >
              <option value="">Semua status</option>
              {STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>

            <select
              aria-label="Urutkan berdasarkan"
              value={filters.sort}
              onChange={(e) => set("sort", e.target.value as TaskSort)}
              className={control}
            >
              <option value="deadline">Urut: Deadline</option>
              <option value="priority">Urut: Prioritas</option>
              <option value="title">Urut: Judul A-Z</option>
              <option value="newest">Urut: Terbaru dibuat</option>
            </select>

            <select
              aria-label="Arah urutan"
              value={filters.dir}
              onChange={(e) => set("dir", e.target.value as SortDir)}
              className={control}
            >
              <option value="asc">{SORT_DIR_LABEL[filters.sort][0]}</option>
              <option value="desc">{SORT_DIR_LABEL[filters.sort][1]}</option>
            </select>

            <label className={`${control} flex items-center gap-1.5 text-slate-500`}>
              <span className="shrink-0 text-xs">Dari</span>
              <input
                type="date"
                aria-label="Deadline dari"
                value={filters.from}
                onChange={(e) => set("from", e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 outline-none"
              />
            </label>

            <label className={`${control} flex items-center gap-1.5 text-slate-500`}>
              <span className="shrink-0 text-xs">Sampai</span>
              <input
                type="date"
                aria-label="Deadline sampai"
                value={filters.to}
                onChange={(e) => set("to", e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 outline-none"
              />
            </label>
          </div>
        )}
      </div>

      {!covered && (
        <p className="anim-fade-in mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Memuat tugas untuk pilihan sprint ini…
        </p>
      )}

      {message && (
        <div
          className={`anim-pop-in mb-3 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium ${
            message.ok
              ? "border-brand-200 bg-brand-50 text-brand-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} className="text-xs underline">
            Tutup
          </button>
        </div>
      )}

      {/* Konten Utama */}
      {visible.length === 0 ? (
        <div
          key={`${activeFocus}-${filters.view}-empty`}
          className="anim-fade-in rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500"
        >
          Tidak ada tugas yang cocok dengan filter ini.
        </div>
      ) : filters.view === "list" ? (
        <div key={`${activeFocus}-list-${groupBy}`} className="anim-page-in flex flex-col gap-5">
          {listGroups.map((g) => (
            <section key={g.key}>
              {g.label && (
                <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <span>{g.label}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold normal-case text-slate-600">
                    {formatNumber(g.tasks.length)}
                  </span>
                </h2>
              )}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs divide-y divide-slate-100">
                {g.tasks.map((t) => (
                  <TaskListRow
                    key={t.id}
                    task={t}
                    notesCount={(notesByTask.get(t.id) ?? []).length}
                    hasReminder={reminders.has(t.id)}
                    logSummary={logsByTask.get(t.id)}
                    today={today}
                    me={me}
                    nameOf={nameOf}
                    highlight={terms}
                    highlighted={highlightId === t.id}
                    flashing={flashTaskId === t.id}
                    selectMode={selectMode}
                    selected={selected.has(t.id)}
                    onToggleSelect={() => toggleSelect(t.id)}
                    onChangeStatus={(s) => changeStatus(t, s)}
                    onOpenDetail={() => setDetailTaskId(t.id)}
                    onOpenQuickLog={() => setQuickLogTask(t)}
                    timerState={timerStateOf(t.id)}
                    onTimerClick={() => handleTaskTimer(t)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : filters.view === "kanban" ? (
        /* Kanban Terpadu (4 kolom, tidak 7 papan bertumpuk) */
        <div
          key={`${activeFocus}-kanban`}
          className="anim-page-in -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0"
        >
          {STATUS_ORDER.map((status) => {
            const col = visible.filter((t) => t.status === status);
            return (
              <div
                key={status}
                className="flex w-[84%] shrink-0 snap-start flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50/90 p-2.5 sm:w-[46%] lg:w-auto"
              >
                <div className="flex items-center justify-between px-1">
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[status]}`}>
                    {STATUS_LABEL[status]}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">{formatNumber(col.length)}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {col.map((t) => (
                    <KanbanCard
                      key={t.id}
                      task={t}
                      notesCount={(notesByTask.get(t.id) ?? []).length}
                      logSummary={logsByTask.get(t.id)}
                      today={today}
                      me={me}
                      nameOf={nameOf}
                      highlight={terms}
                      flashing={flashTaskId === t.id}
                      selectMode={selectMode}
                      selected={selected.has(t.id)}
                      onToggleSelect={() => toggleSelect(t.id)}
                      onChangeStatus={(s) => changeStatus(t, s)}
                      onOpenDetail={() => setDetailTaskId(t.id)}
                      onOpenQuickLog={() => setQuickLogTask(t)}
                      timerState={timerStateOf(t.id)}
                      onTimerClick={() => handleTaskTimer(t)}
                    />
                  ))}
                  {col.length === 0 && (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                      Kosong
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Tampilan Per PIC Terpadu */
        <div key={`${activeFocus}-pic`} className="anim-page-in">
          <UnifiedPicColumns
            tasks={visible}
            onlyPic={filters.pic === "saya" ? me.id : filters.pic}
            nameOf={nameOf}
            logsByTask={logsByTask}
            renderCard={(t) => (
              <KanbanCard
                key={t.id}
                task={t}
                notesCount={(notesByTask.get(t.id) ?? []).length}
                logSummary={logsByTask.get(t.id)}
                today={today}
                me={me}
                nameOf={nameOf}
                highlight={terms}
                flashing={flashTaskId === t.id}
                selectMode={selectMode}
                selected={selected.has(t.id)}
                onToggleSelect={() => toggleSelect(t.id)}
                onChangeStatus={(s) => changeStatus(t, s)}
                onOpenDetail={() => setDetailTaskId(t.id)}
                onOpenQuickLog={() => setQuickLogTask(t)}
                timerState={timerStateOf(t.id)}
                onTimerClick={() => handleTaskTimer(t)}
              />
            )}
          />
        </div>
      )}

      {/* Panel Detail Samping (Slide-over) */}
      {detailTask && (
        <TaskDetailDrawer
          key={detailTask.id}
          task={detailTask}
          notes={notesByTask.get(detailTask.id) ?? []}
          reminder={reminders.get(detailTask.id) ?? null}
          logSummary={logsByTask.get(detailTask.id)}
          today={today}
          me={me}
          employees={employees}
          departments={departments}
          nameOf={nameOf}
          sprintName={sprintName}
          programName={programName}
          kpiInfo={kpiInfo}
          kpis={kpis}
          attachmentsByLog={logAttachments}
          onClose={() => setDetailTaskId(null)}
          onChangeStatus={changeStatus}
          onTaskChange={(updated) => setTasks((ts) => ts.map((t) => (t.id === updated.id ? updated : t)))}
          onNotesChange={(taskId, list) => setNotesByTask((m) => new Map(m).set(taskId, list))}
          onReminderChange={(taskId, at) =>
            setReminders((m) => {
              const next = new Map(m);
              if (at) next.set(taskId, at);
              else next.delete(taskId);
              return next;
            })
          }
          onEdit={(t) => setEditing(t)}
          onDelete={removeTask}
          onOpenQuickLog={(t) => setQuickLogTask(t)}
        />
      )}

      {/* Modal Catat Log Kerja Cepat */}
      {quickLogTask && (
        <QuickTaskLogModal
          task={quickLogTask}
          today={today}
          employeeId={me.id}
          onClose={() => setQuickLogTask(null)}
          onSaved={handleQuickLogSaved}
        />
      )}

      {/* Modal Tambah / Ubah Tugas */}
      {editing && (
        <TaskForm
          task={editing === "new" ? null : editing}
          me={me}
          employees={employees}
          departments={departments}
          sprints={sprints}
          programs={programs}
          kpis={kpis}
          defaultSprintId={
            filters.sprint !== "semua" && filters.sprint !== "tanpa" ? Number(filters.sprint) : null
          }
          onClose={() => setEditing(null)}
          onSaved={(task, isNew) => {
            setTasks((ts) => (isNew ? [task, ...ts] : ts.map((t) => (t.id === task.id ? task : t))));
            setFlashTaskId(task.id);
            setEditing(null);
            setMessage({
              ok: true,
              text: isNew ? `Tugas ${task.code ?? ""} ditambahkan.` : `Tugas ${task.code ?? ""} disimpan.`,
            });
          }}
        />
      )}

      {/* Tawaran Catat Log Kerja saat tugas ditandai Selesai */}
      {donePromptTask && !quickLogTask && !selectMode && (
        <div className="anim-pop-in fixed bottom-4 right-4 z-40 max-w-sm rounded-2xl border border-brand-600 bg-white p-3.5 shadow-xl">
          <p className="text-xs font-bold text-brand-800">Tugas ditandai Selesai!</p>
          <p className="mt-0.5 line-clamp-2 text-xs text-slate-700">
            Mau sekalian catat pekerjaan{" "}
            <strong>
              {donePromptTask.code ? `${donePromptTask.code} · ` : ""}
              {donePromptTask.title}
            </strong>{" "}
            ke Log Kerja (ATS)?
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setQuickLogTask(donePromptTask);
                setDonePromptTask(null);
              }}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              + Catat Log Sekarang
            </button>
            <button
              type="button"
              onClick={() => setDonePromptTask(null)}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
            >
              Nanti saja
            </button>
          </div>
        </div>
      )}

      {/* Bilah Ubah Massal */}
      {selectMode && (
        <BulkBar
          selectedIds={[...selected]}
          deletableIds={selectedTasks.filter((t) => canDeleteTask(t, me)).map((t) => t.id)}
          visibleCount={selectableVisible.length}
          onSelectAll={() => setSelected(new Set(selectableVisible.map((t) => t.id)))}
          onClear={() => setSelected(new Set())}
          onExit={() => {
            setSelectMode(false);
            setSelected(new Set());
          }}
          onUpdated={replaceTasks}
          onDeleted={dropTasks}
          onMessage={setMessage}
          me={me}
          employees={employees}
          departments={departments}
          sprints={sprints}
        />
      )}
    </main>
  );
}

// ---------- Baris Tugas Ringkas (Tampilan Daftar Baru) ----------

function TaskListRow({
  task,
  notesCount,
  hasReminder,
  logSummary,
  today,
  me,
  nameOf,
  highlight,
  highlighted,
  flashing,
  selectMode,
  selected,
  onToggleSelect,
  onChangeStatus,
  onOpenDetail,
  onOpenQuickLog,
  timerState,
  onTimerClick,
}: {
  task: Task;
  notesCount: number;
  hasReminder: boolean;
  logSummary?: TaskLogSummary;
  today: string;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  nameOf: (id: string) => string;
  highlight: string[];
  highlighted: boolean;
  flashing: boolean;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  onChangeStatus: (s: TaskStatus) => void;
  onOpenDetail: () => void;
  onOpenQuickLog: () => void;
  timerState: "none" | "running" | "paused";
  onTimerClick: () => void;
}) {
  const overdue = isOverdue(task, today);
  const editable = canEditTask(task, me);
  const pics = task.task_people.filter((p) => p.role === "pic").map((p) => nameOf(p.employee_id));
  const loggedText = formatCompactMinutes(logSummary?.totalMinutes ?? 0);
  const cl = checklistProgress(task.checklist);

  return (
    <div
      id={`task-${task.id}`}
      onClick={onOpenDetail}
      className={`group flex cursor-pointer flex-col gap-2 px-3.5 py-2.5 transition-colors hover:bg-brand-50/40 md:flex-row md:items-center md:gap-3 ${
        selected
          ? "bg-brand-50"
          : highlighted
            ? "bg-amber-50"
            : overdue
              ? "bg-red-50/20"
              : ""
      } ${flashing ? "anim-flash" : ""}`}
    >
      {/* Bagian Kiri: Checkbox, Status, Kode, Judul, Badge */}
      <div className="flex min-w-0 flex-1 items-start gap-2.5 md:items-center">
        {selectMode && editable && (
          <input
            type="checkbox"
            checked={selected}
            onClick={(e) => e.stopPropagation()}
            onChange={onToggleSelect}
            aria-label={`Pilih tugas ${task.code ?? task.title}`}
            className="mt-1 h-4 w-4 shrink-0 accent-brand-700 md:mt-0"
          />
        )}

        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
          {editable ? (
            <select
              aria-label={`Ubah status ${task.title}`}
              value={task.status}
              onChange={(e) => onChangeStatus(e.target.value as TaskStatus)}
              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold outline-none ${STATUS_STYLE[task.status]}`}
            >
              {STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          ) : (
            <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[task.status]}`}>
              {STATUS_LABEL[task.status]}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {task.code && (
              <span className="font-mono text-[11px] font-semibold text-slate-400">
                <Highlight text={task.code} terms={highlight} />
              </span>
            )}
            <p
              className={`min-w-0 text-sm font-medium group-hover:text-brand-800 ${
                task.status === "done" ? "text-slate-500 line-through" : "text-slate-900"
              }`}
            >
              <Highlight text={task.title} terms={highlight} />
            </p>
            {task.is_priority && (
              <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-bold text-amber-900">
                Prioritas
              </span>
            )}
            {overdue && (
              <span className="rounded bg-red-100 px-1.5 py-0.2 text-[10px] font-bold text-red-700">
                Terlambat
              </span>
            )}
            {cl.total > 0 && (
              <span
                title={`Sub-tugas: ${cl.done} dari ${cl.total} selesai`}
                className={`rounded px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                  cl.done === cl.total ? "bg-brand-100 text-brand-800" : "bg-slate-100 text-slate-700"
                }`}
              >
                ☑ {cl.done}/{cl.total}
              </span>
            )}
            {notesCount > 0 && (
              <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-medium text-slate-600">
                💬 {notesCount}
              </span>
            )}
            {hasReminder && (
              <span className="rounded bg-violet-100 px-1.5 py-0.2 text-[10px] font-medium text-violet-800">
                🔔
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Bagian Kanan: Jam Log, Deadline, PIC, tombol + Log */}
      <div className="flex flex-wrap items-center justify-between gap-2 pl-1 text-xs md:shrink-0 md:justify-end md:pl-0">
        <div className="flex items-center gap-2.5">
          {loggedText && (
            <span
              title={`Total log kerja tercatat: ${formatHours(logSummary!.totalMinutes)} jam`}
              className="rounded-md bg-brand-50 px-1.5 py-0.5 font-semibold tabular-nums text-brand-800"
            >
              ⏱ {loggedText}
            </span>
          )}

          <span
            className={`w-[72px] text-right tabular-nums ${
              overdue ? "font-bold text-red-700" : "text-slate-500"
            }`}
          >
            {task.deadline ? formatDate(task.deadline) : "–"}
          </span>

          {pics.length > 0 ? (
            <span
              title={`PIC: ${pics.join(", ")}`}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-1 pr-2 text-[11px] font-medium text-slate-700"
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-brand-700 text-[9px] font-bold text-white">
                {initials(pics[0])}
              </span>
              <span className="max-w-[80px] truncate">{firstName(pics[0])}</span>
              {pics.length > 1 && <span className="text-slate-400">+{pics.length - 1}</span>}
            </span>
          ) : (
            <span className="text-slate-400">–</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTimerClick();
            }}
            title={
              timerState === "running"
                ? "Timer sedang berjalan — klik untuk selesai & simpan"
                : timerState === "paused"
                  ? "Timer dijeda — klik untuk selesai & simpan"
                  : "Mulai Timer Kerja untuk tugas ini"
            }
            className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
              timerState !== "none"
                ? "border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200"
                : "border-slate-200 bg-white text-slate-700 hover:border-brand-600 hover:text-brand-800"
            }`}
          >
            {timerState === "running" ? "⏱ Aktif" : timerState === "paused" ? "⏸ Dijeda" : "▶ Timer"}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenQuickLog();
            }}
            title="Catat Log Kerja (ATS) untuk tugas ini"
            className="rounded-lg border border-brand-600/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-800 transition-colors hover:border-brand-700 hover:bg-brand-700 hover:text-white"
          >
            + Log
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Kartu Ringkas untuk Kanban & Per PIC ----------

function KanbanCard({
  task,
  notesCount,
  logSummary,
  today,
  me,
  nameOf,
  highlight,
  flashing,
  selectMode,
  selected,
  onToggleSelect,
  onChangeStatus,
  onOpenDetail,
  onOpenQuickLog,
  timerState,
  onTimerClick,
}: {
  task: Task;
  notesCount: number;
  logSummary?: TaskLogSummary;
  today: string;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  nameOf: (id: string) => string;
  highlight: string[];
  flashing: boolean;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  onChangeStatus: (s: TaskStatus) => void;
  onOpenDetail: () => void;
  onOpenQuickLog: () => void;
  timerState: "none" | "running" | "paused";
  onTimerClick: () => void;
}) {
  const overdue = isOverdue(task, today);
  const editable = canEditTask(task, me);
  const pics = task.task_people.filter((p) => p.role === "pic").map((p) => nameOf(p.employee_id));
  const loggedText = formatCompactMinutes(logSummary?.totalMinutes ?? 0);
  const cl = checklistProgress(task.checklist);

  return (
    <article
      id={`task-${task.id}`}
      onClick={onOpenDetail}
      className={`card-hover cursor-pointer rounded-xl border bg-white p-2.5 text-xs shadow-2xs transition-colors hover:border-brand-500 ${
        selected ? "border-brand-600 bg-brand-50/40" : overdue ? "border-red-300" : "border-slate-200"
      } ${flashing ? "anim-flash" : ""}`}
    >
      <div className="mb-1 flex flex-wrap items-center gap-1">
        {selectMode && editable && (
          <input
            type="checkbox"
            checked={selected}
            onClick={(e) => e.stopPropagation()}
            onChange={onToggleSelect}
            aria-label={`Pilih tugas ${task.code ?? task.title}`}
            className="h-3.5 w-3.5 accent-brand-700"
          />
        )}
        <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-bold text-slate-600">{task.dept_code}</span>
        {task.code && (
          <span className="font-mono text-[10px] text-slate-400">
            <Highlight text={task.code} terms={highlight} />
          </span>
        )}
        {task.is_priority && (
          <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-bold text-amber-900">Prioritas</span>
        )}
        {overdue && (
          <span className="rounded bg-red-100 px-1.5 py-0.2 text-[10px] font-bold text-red-700">Terlambat</span>
        )}
      </div>

      <p className="font-medium leading-snug text-slate-900">
        <Highlight text={task.title} terms={highlight} />
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
        <span className={overdue ? "font-semibold text-red-700" : ""}>
          {task.deadline ? formatDate(task.deadline) : "Tanpa deadline"}
        </span>
        {pics.length > 0 && <span className="truncate">· {pics.map(firstName).join(", ")}</span>}
        {cl.total > 0 && (
          <span
            title={`Sub-tugas: ${cl.done} dari ${cl.total} selesai`}
            className={`rounded px-1 font-semibold tabular-nums ${
              cl.done === cl.total ? "bg-brand-100 text-brand-800" : "bg-slate-100 text-slate-700"
            }`}
          >
            ☑ {cl.done}/{cl.total}
          </span>
        )}
        {notesCount > 0 && <span>· 💬 {notesCount}</span>}
        {loggedText && (
          <span className="rounded bg-brand-50 px-1 font-semibold text-brand-800">⏱ {loggedText}</span>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2" onClick={(e) => e.stopPropagation()}>
        {editable ? (
          <select
            aria-label="Ubah status"
            value={task.status}
            onChange={(e) => onChangeStatus(e.target.value as TaskStatus)}
            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[task.status]}`}
          >
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        ) : (
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[task.status]}`}>
            {STATUS_LABEL[task.status]}
          </span>
        )}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onTimerClick}
            title={timerState !== "none" ? "Timer aktif — klik untuk selesai & simpan" : "Mulai Timer Kerja"}
            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
              timerState !== "none"
                ? "border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200"
                : "border-slate-200 bg-white text-slate-700 hover:border-brand-600 hover:text-brand-800"
            }`}
          >
            {timerState === "running" ? "⏱ Aktif" : timerState === "paused" ? "⏸ Dijeda" : "▶ Timer"}
          </button>
          <button
            type="button"
            onClick={onOpenQuickLog}
            className="rounded-md border border-brand-600/40 bg-white px-2 py-0.5 text-[11px] font-semibold text-brand-800 hover:bg-brand-700 hover:text-white"
          >
            + Log
          </button>
        </div>
      </div>
    </article>
  );
}

// ---------- Kolom Per PIC Terpadu ----------

function UnifiedPicColumns({
  tasks,
  onlyPic,
  nameOf,
  logsByTask,
  renderCard,
}: {
  tasks: Task[];
  onlyPic: string;
  nameOf: (id: string) => string;
  logsByTask: Map<string, TaskLogSummary>;
  renderCard: (t: Task) => React.ReactNode;
}) {
  const columns = new Map<string, Task[]>();
  for (const t of tasks) {
    const pics = t.task_people.filter((p) => p.role === "pic").map((p) => p.employee_id);
    for (const id of pics.length ? pics : [""]) {
      if (onlyPic && id !== onlyPic) continue;
      columns.set(id, [...(columns.get(id) ?? []), t]);
    }
  }
  const ordered = [...columns.entries()].sort(([a], [b]) =>
    !a ? 1 : !b ? -1 : nameOf(a).localeCompare(nameOf(b), "id"),
  );

  return (
    <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:scroll-px-0 md:px-0">
      {ordered.map(([id, picTasks]) => {
        const totalMins = picTasks.reduce((sum, t) => sum + (logsByTask.get(t.id)?.totalMinutes ?? 0), 0);
        return (
          <div
            key={id || "tanpa-pic"}
            className="flex w-[86%] shrink-0 snap-start flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50/90 p-2.5 md:w-72"
          >
            <div className="flex items-baseline justify-between gap-2 px-1">
              <span className="truncate text-sm font-bold text-slate-800">{id ? nameOf(id) : "Tanpa PIC"}</span>
              <span className="shrink-0 text-[11px] text-slate-500">
                {picTasks.length} tugas
                {totalMins > 0 && ` · ${formatCompactMinutes(totalMins)}`}
              </span>
            </div>
            <div className="flex flex-col gap-2">{picTasks.map((t) => renderCard(t))}</div>
          </div>
        );
      })}
    </div>
  );
}
