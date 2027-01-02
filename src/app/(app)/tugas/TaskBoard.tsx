"use client";

import { kpiChoiceLabel, type KpiChoice } from "@/lib/kpi-choices";

import Link from "next/link";
import { checklistProgress } from "@/lib/task-checklist";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Highlight from "@/components/Highlight";
import SearchableSelect from "@/components/SearchableSelect";
import TaskStatusFilterButtons from "@/components/TaskStatusFilterButtons";
import { useWorkTimer } from "@/components/WorkTimerProvider";
import type { Employee } from "@/lib/auth";
import { formatHours } from "@/lib/ats";
import { formatDate, formatNumber } from "@/lib/format";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_STYLE,
  canCreateInDept,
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
  workstreamColorStyle,
  type TaskWorkstream,
  type WorkstreamColor,
} from "@/lib/task-workstreams";
import { canManagePeriods } from "@/lib/task-periods";
import { FREQUENCY_SHORT_LABEL, type TaskRecurrence } from "@/lib/task-recurrence";
import {
  defaultTaskLogActivity,
  formatCompactMinutes,
  groupLogsByTask,
  type TaskLogSummary,
  type TaskWorkLog,
} from "@/lib/task-logs";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { deleteTask, updateTaskProject, updateTaskStatus } from "./actions";
import type { QuickProjectCreated } from "@/app/(app)/projects/workspace-actions";
import BulkBar from "./BulkBar";
import BulkTaskSheet from "./BulkTaskSheet";
import PeriodManagerModal from "./PeriodManagerModal";
import QuickAddCard from "./QuickAddCard";
import QuickTaskLogModal from "./QuickTaskLogModal";
import TaskDetailDrawer from "./TaskDetailDrawer";
import TaskForm from "./TaskForm";
import RecurrenceManagerModal from "./RecurrenceManagerModal";

export type ProjectOption = {
  id: string;
  number?: string | null;
  name: string;
  dept_code?: string | null;
  color?: string | null;
  sort_order?: number | null;
  stage?: string | null;
};

export type Filters = {
  dept: string;
  sprint: string;
  pic: string; // "" = semua, "saya" = saya (PIC/support), atau id karyawan
  status: "" | TaskStatus;
  program: string; // "" = semua, "__tanpa__" = tanpa proyek, atau project id
  overdue: boolean;
  priorityOnly: boolean;
  kind: "" | "one_off" | "recurring";
  from: string;
  to: string;
  sort: TaskSort;
  dir: SortDir;
  view: "list" | "project" | "kanban" | "pic";
  q: string;
};

type GroupBy = "program" | "dept" | "kpi" | "status" | "none";
type KanbanSwimlane = "none" | "program" | "dept";

type NewTaskPreset = {
  isNew: true;
  deptCode?: string;
  status?: TaskStatus;
  programId?: string | null;
};

type ProjectBadge = {
  id: string;
  name: string;
  color: WorkstreamColor;
};

const VIEWS: { key: Filters["view"]; label: string }[] = [
  { key: "list", label: "Daftar" },
  { key: "project", label: "Per Proyek" },
  { key: "kanban", label: "Kanban" },
  { key: "pic", label: "Per PIC" },
];

const VALID_COLORS = new Set<WorkstreamColor>([
  "green",
  "blue",
  "purple",
  "yellow",
  "pink",
  "orange",
  "red",
  "teal",
  "slate",
]);

function projectColor(color: string | null | undefined): WorkstreamColor {
  if (!color) return "slate";
  if (color === "brand") return "green";
  if (color === "amber") return "yellow";
  return VALID_COLORS.has(color as WorkstreamColor) ? (color as WorkstreamColor) : "slate";
}

type Props = {
  tasks: Task[];
  workLogs: TaskWorkLog[];
  workLogAttachments?: Record<string, ModuleAttachmentRow[]>;
  notes: TaskNote[];
  reminders: { task_id: string; remind_at: string }[];
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
  sprints: Sprint[];
  programs: ProjectOption[];
  memberProjectIds?: string[];
  leadProjectIds?: string[];
  kpis?: KpiChoice[];
  workstreams?: TaskWorkstream[];
  workstreamMigrationReady?: boolean;
  recurrences?: TaskRecurrence[];
  recurrenceMigrationReady?: boolean;
  holidays?: string[];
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
  if (filters.program) qs.set("proyek", filters.program);
  if (filters.overdue) qs.set("terlambat", "1");
  if (filters.priorityOnly) qs.set("prioritas", "1");
  if (filters.kind === "recurring") qs.set("jenis", "rutin");
  else if (filters.kind === "one_off") qs.set("jenis", "sekali");
  if (filters.from) qs.set("dari", filters.from);
  if (filters.to) qs.set("sampai", filters.to);
  if (filters.sort !== "deadline") {
    qs.set(
      "urut",
      { updated: "diperbarui", priority: "prioritas", title: "judul", newest: "terbaru" }[filters.sort],
    );
  }
  if (filters.dir === "desc") qs.set("arah", "turun");
  if (filters.view !== "list") qs.set("tampilan", filters.view === "project" ? "proyek" : filters.view);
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
  const { departments, kpis = [], me, today, employees } = props;
  const [programs, setPrograms] = useState<ProjectOption[]>(props.programs);
  const [memberProjectIds, setMemberProjectIds] = useState<string[]>(() => props.memberProjectIds ?? []);
  const [leadProjectIds, setLeadProjectIds] = useState<string[]>(() => props.leadProjectIds ?? []);
  useEffect(() => setPrograms(props.programs), [props.programs]);
  useEffect(() => setMemberProjectIds(props.memberProjectIds ?? []), [props.memberProjectIds]);
  useEffect(() => setLeadProjectIds(props.leadProjectIds ?? []), [props.leadProjectIds]);

  const memberProjectSet = useMemo(() => new Set(memberProjectIds), [memberProjectIds]);
  const leadProjectSet = useMemo(() => new Set(leadProjectIds), [leadProjectIds]);
  const router = useRouter();

  const handleProjectCreated = (proj: QuickProjectCreated) => {
    setPrograms((cur) => (cur.some((p) => p.id === proj.id) ? cur : [...cur, proj]));
    setMemberProjectIds((cur) => (cur.includes(proj.id) ? cur : [...cur, proj.id]));
    setLeadProjectIds((cur) => (cur.includes(proj.id) ? cur : [...cur, proj.id]));
    setMessage({ ok: true, text: `Proyek baru "${proj.name}" berhasil dibuat.` });
  };

  const [tasks, setTasks] = useState<Task[]>(props.tasks);
  const [sprints, setSprints] = useState<Sprint[]>(props.sprints);
  const [recurrences, setRecurrences] = useState<TaskRecurrence[]>(() => props.recurrences ?? []);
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
    program: props.initial.program ?? "",
    overdue: props.initial.overdue ?? false,
    priorityOnly: props.initial.priorityOnly ?? false,
    kind: props.initial.kind ?? "",
    from: props.initial.from ?? "",
    to: props.initial.to ?? "",
    sort: props.initial.sort ?? "deadline",
    dir: props.initial.dir ?? "asc",
    view: props.initial.view ?? "list",
    q: props.initial.q ?? "",
  }));
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  const [groupBy, setGroupBy] = useState<GroupBy>(() =>
    props.initial.dept ? "program" : props.initial.pic === "saya" ? "none" : "dept",
  );
  const [kanbanSwimlane, setKanbanSwimlane] = useState<KanbanSwimlane>("none");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [showPeriodModal, setShowPeriodModal] = useState(false);
  const [showRecurrenceModal, setShowRecurrenceModal] = useState(false);
  const [focusRecurrenceId, setFocusRecurrenceId] = useState<string | null>(null);
  const [hideEmptyProjectCols, setHideEmptyProjectCols] = useState(true);

  const [showMoreFilters, setShowMoreFilters] = useState(
    Boolean(
      props.initial.status ||
        props.initial.program ||
        props.initial.from ||
        props.initial.to ||
        (props.initial.pic && props.initial.pic !== "saya"),
    ),
  );
  const [showExcel, setShowExcel] = useState(false);

  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [quickLogTask, setQuickLogTask] = useState<Task | null>(null);
  const [donePromptTask, setDonePromptTask] = useState<Task | null>(null);
  const [editing, setEditing] = useState<Task | NewTaskPreset | null>(null);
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

  const programMap = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);
  const programName = useCallback(
    (id: string | null | undefined) => (id ? (programMap.get(id)?.name ?? null) : null),
    [programMap],
  );
  const projectBadgeOf = useCallback(
    (task: Pick<Task, "project_id" | "program_id">): ProjectBadge | null => {
      const pid = task.project_id ?? task.program_id;
      if (!pid) return null;
      const p = programMap.get(pid);
      if (!p) return null;
      return { id: p.id, name: p.name, color: projectColor(p.color) };
    },
    [programMap],
  );

  const kpiInfo = useMemo(() => {
    const map = new Map(kpis.map((k) => [k.id, k]));
    return (id: number | null | undefined) => (id == null ? null : (map.get(id) ?? null));
  }, [kpis]);

  const logsByTask = useMemo(() => groupLogsByTask(workLogs, me.id), [workLogs, me.id]);

  const recurrenceMap = useMemo(
    () => new Map(recurrences.map((r) => [r.id, r])),
    [recurrences],
  );
  const activeRecurrenceCount = useMemo(
    () => recurrences.filter((r) => r.is_active).length,
    [recurrences],
  );
  const recurrenceBadgeOf = useCallback(
    (t: Task): string | null => {
      if (!t.recurrence_id) return null;
      const rec = recurrenceMap.get(t.recurrence_id);
      return rec ? `↻ ${FREQUENCY_SHORT_LABEL[rec.frequency]}` : "↻ Rutin";
    },
    [recurrenceMap],
  );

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
    if (task.status === status) return;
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
      if (result.spawnedTask) {
        const spawned = result.spawnedTask;
        setTasks((ts) => (ts.some((x) => x.id === spawned.id) ? ts : [spawned, ...ts]));
        if (result.spawnedRecurrence) {
          const updatedRec = result.spawnedRecurrence;
          setRecurrences((rs) => rs.map((r) => (r.id === updatedRec.id ? updatedRec : r)));
        }
        setMessage({
          ok: true,
          text: `Tugas selesai! Siklus berikutnya (${spawned.code ?? "baru"}) otomatis dibuat dengan deadline ${formatDate(spawned.deadline)}.`,
        });
      }
      // Tawaran ramah catat Log Kerja saat tugas ditandai Selesai.
      if (status === "done" && previous !== "done") {
        setDonePromptTask({ ...task, status: "done" });
      }
    });
  }, []);

  const changeProject = useCallback((task: Task, nextProjectId: string | null) => {
    const clean = nextProjectId || null;
    const current = task.project_id ?? task.program_id ?? null;
    if (current === clean) return;
    const prevProjectId = task.project_id;
    const prevProgramId = task.program_id;
    setMessage(null);
    setTasks((ts) =>
      ts.map((t) => (t.id === task.id ? { ...t, project_id: clean, program_id: null } : t)),
    );
    startTransition(async () => {
      const result = await updateTaskProject(task.id, clean);
      if (!result.ok) {
        setTasks((ts) =>
          ts.map((t) =>
            t.id === task.id ? { ...t, project_id: prevProjectId, program_id: prevProgramId } : t,
          ),
        );
        setMessage({ ok: false, text: result.message });
        return;
      }
      setFlashTaskId(task.id);
    });
  }, []);

  const handleQuickCreated = useCallback((task: Task) => {
    setTasks((ts) => [task, ...ts]);
    setFlashTaskId(task.id);
    setMessage({ ok: true, text: `Tugas ${task.code ?? ""} "${task.title}" ditambahkan.` });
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
  // Tugas yang lolos semua filter KECUALI filter proyek (dipakai untuk menghitung jumlah badge filter cepat proyek).
  const preProjectVisible = useMemo(() => {
    const matches = (t: Task) => {
      if (terms.length === 0) return true;
      const people = t.task_people.map((p) => nameOf(p.employee_id)).join(" ");
      const proj = programName(t.project_id ?? t.program_id);
      const hay = normalizeText([t.code, t.title, proj, t.workstream, t.output, t.notes, people].filter(Boolean).join(" "));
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
      .filter((t) =>
        !filters.kind
          ? true
          : filters.kind === "recurring"
            ? Boolean(t.recurrence_id)
            : !t.recurrence_id,
      )
      .filter((t) => !filters.from || (!!t.deadline && t.deadline >= filters.from))
      .filter((t) => !filters.to || (!!t.deadline && t.deadline <= filters.to));
  }, [sprintTasks, filters, me.id, today, terms, nameOf, programName]);

  const programsInScope = useMemo(() => {
    const usedIds = new Set(
      preProjectVisible.map((t) => t.project_id ?? t.program_id).filter((id): id is string => Boolean(id)),
    );
    const list = filters.dept
      ? programs.filter((p) => p.dept_code === filters.dept || usedIds.has(p.id))
      : programs;
    return [...list].sort((a, b) => {
      const sa = a.sort_order ?? 100;
      const sb = b.sort_order ?? 100;
      if (sa !== sb) return sa - sb;
      if (!filters.dept && (a.dept_code ?? "") !== (b.dept_code ?? "")) {
        return (a.dept_code ?? "ZZZ").localeCompare(b.dept_code ?? "ZZZ");
      }
      return a.name.localeCompare(b.name, "id");
    });
  }, [programs, filters.dept, preProjectVisible]);

  const visible = useMemo(() => {
    return preProjectVisible
      .filter((t) =>
        !filters.program
          ? true
          : filters.program === "__tanpa__"
            ? !(t.project_id ?? t.program_id)
            : (t.project_id ?? t.program_id) === filters.program,
      )
      .sort((a, b) => compareTasks(a, b, filters.sort, filters.dir));
  }, [preProjectVisible, filters.program, filters.sort, filters.dir]);

  const overdueCount = visible.filter((t) => isOverdue(t, today)).length;
  const visibleLoggedMinutes = visible.reduce(
    (sum, t) => sum + (logsByTask.get(t.id)?.totalMinutes ?? 0),
    0,
  );

  const extraFilterCount = [
    filters.dept,
    filters.pic && filters.pic !== "saya",
    filters.program,
    filters.kind,
  ].filter(Boolean).length;

  const hasResettableFilters =
    extraFilterCount > 0 ||
    Boolean(filters.q.trim()) ||
    Boolean(filters.status) ||
    filters.overdue ||
    filters.priorityOnly ||
    filters.sort !== "deadline" ||
    filters.dir !== "asc";

  const resetFilters = () => {
    setFilters((f) => ({
      ...f,
      q: "",
      dept: "",
      pic: "",
      status: "",
      program: "",
      overdue: false,
      priorityOnly: false,
      kind: "",
      from: "",
      to: "",
      sort: "deadline",
      dir: "asc",
    }));
  };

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
    else if (mode === "all") setGroupBy(filters.dept ? "program" : "dept");
  };

  const changeDept = (dept: string) => {
    setFilters((f) => ({ ...f, dept, program: "" }));
    if (dept && groupBy === "dept") setGroupBy("program");
    else if (!dept && groupBy === "program" && filters.pic !== "saya") setGroupBy("dept");
  };

  const toggleCollapse = (key: string) =>
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Grouping untuk tampilan Daftar (mendukung 5 mode + warna proyek + tombol tambah cepat).
  type TaskGroupSection = {
    key: string;
    label: string;
    description?: string | null;
    color?: WorkstreamColor | null;
    projectId?: string | null;
    tasks: Task[];
    preset?: NewTaskPreset;
  };

  const defaultSprintId =
    filters.sprint !== "semua" && filters.sprint !== "tanpa" ? Number(filters.sprint) : null;
  const quickDeptCode =
    filters.dept && canCreateInDept(filters.dept, me)
      ? filters.dept
      : (me.dept_code ?? departments[0]?.code ?? "TO");

  const listGroups = useMemo<TaskGroupSection[]>(() => {
    if (groupBy === "none") return [{ key: "all", label: "", tasks: visible }];
    if (groupBy === "status") {
      return STATUS_ORDER.map((s) => ({
        key: `status:${s}`,
        label: STATUS_LABEL[s],
        tasks: visible.filter((t) => t.status === s),
        preset: { isNew: true as const, deptCode: quickDeptCode, status: s },
      })).filter((g) => g.tasks.length > 0);
    }
    if (groupBy === "program") {
      const sections: TaskGroupSection[] = programsInScope
        .map((p) => {
          const deptCode = p.dept_code && canCreateInDept(p.dept_code, me) ? p.dept_code : quickDeptCode;
          return {
            key: `prog:${p.id}`,
            label: filters.dept ? p.name : p.dept_code ? `${p.dept_code} · ${p.name}` : p.name,
            color: projectColor(p.color),
            projectId: p.id,
            tasks: visible.filter((t) => (t.project_id ?? t.program_id) === p.id),
            preset: { isNew: true as const, deptCode, programId: p.id },
          };
        })
        .filter((g) => g.tasks.length > 0);
      const noProg = visible.filter((t) => !(t.project_id ?? t.program_id));
      if (noProg.length > 0) {
        sections.push({
          key: "prog:__tanpa__",
          label: "Tanpa proyek",
          color: "slate",
          tasks: noProg,
          preset: { isNew: true, deptCode: quickDeptCode, programId: null },
        });
      }
      return sections;
    }
    if (groupBy === "kpi") {
      const sections: TaskGroupSection[] = kpis
        .map((k) => ({
          key: `kpi:${k.id}`,
          label: kpiChoiceLabel(k),
          tasks: visible.filter((t) => t.kpi_item_id === k.id),
        }))
        .filter((g) => g.tasks.length > 0);
      const noKpi = visible.filter((t) => t.kpi_item_id == null);
      if (noKpi.length > 0) {
        sections.push({
          key: "kpi:__tanpa__",
          label: "Belum terhubung KPI",
          tasks: noKpi,
        });
      }
      return sections;
    }
    return departments
      .map((d) => ({
        key: `dept:${d.code}`,
        label: `${d.code} · ${d.name}`,
        tasks: visible.filter((t) => t.dept_code === d.code),
        preset: canCreateInDept(d.code, me) ? { isNew: true as const, deptCode: d.code } : undefined,
      }))
      .filter((g) => g.tasks.length > 0);
  }, [groupBy, visible, departments, programsInScope, filters.dept, kpis, quickDeptCode, me]);

  // Sekat (Swimlane) untuk tampilan Kanban.
  const kanbanLanes = useMemo<TaskGroupSection[]>(() => {
    if (kanbanSwimlane === "none") return [{ key: "all", label: "", tasks: visible }];
    if (kanbanSwimlane === "program") {
      const lanes: TaskGroupSection[] = programsInScope
        .map((p) => {
          const deptCode = p.dept_code && canCreateInDept(p.dept_code, me) ? p.dept_code : quickDeptCode;
          return {
            key: `lane-prog:${p.id}`,
            label: filters.dept ? p.name : p.dept_code ? `${p.dept_code} · ${p.name}` : p.name,
            color: projectColor(p.color),
            projectId: p.id,
            tasks: visible.filter((t) => (t.project_id ?? t.program_id) === p.id),
            preset: { isNew: true as const, deptCode, programId: p.id },
          };
        })
        .filter((g) => g.tasks.length > 0);
      const noProg = visible.filter((t) => !(t.project_id ?? t.program_id));
      if (noProg.length > 0) {
        lanes.push({
          key: "lane-prog:__tanpa__",
          label: "Tanpa proyek",
          color: "slate",
          tasks: noProg,
          preset: { isNew: true, deptCode: quickDeptCode, programId: null },
        });
      }
      return lanes;
    }
    return departments
      .map((d) => ({
        key: `lane-dept:${d.code}`,
        label: `${d.code} · ${d.name}`,
        tasks: visible.filter((t) => t.dept_code === d.code),
        preset: canCreateInDept(d.code, me) ? { isNew: true as const, deptCode: d.code } : undefined,
      }))
      .filter((g) => g.tasks.length > 0);
  }, [kanbanSwimlane, visible, programsInScope, filters.dept, departments, quickDeptCode, me]);

  // Kolom papan Per Proyek / Ruang Kerja (ala Trello).
  const allProjectColumns = useMemo(() => {
    const byProject = new Map<string, Task[]>();
    for (const t of visible) {
      const k = t.project_id ?? t.program_id ?? "";
      byProject.set(k, [...(byProject.get(k) ?? []), t]);
    }
    const cols: {
      key: string;
      name: string;
      projectId: string | null;
      code: string | null;
      color: WorkstreamColor;
      deptCode: string;
      tasks: Task[];
    }[] = [];

    for (const p of programsInScope) {
      if (filters.program && filters.program !== p.id) continue;
      const colTasks = byProject.get(p.id) ?? [];
      // Saat "Semua departemen" dipilih, sembunyikan kolom kosong agar papan tetap ringkas.
      if (!filters.dept && colTasks.length === 0) continue;
      cols.push({
        key: p.id,
        name: filters.dept ? p.name : p.dept_code ? `${p.dept_code} · ${p.name}` : p.name,
        projectId: p.id,
        code: p.number ?? null,
        color: projectColor(p.color),
        deptCode: p.dept_code && canCreateInDept(p.dept_code, me) ? p.dept_code : quickDeptCode,
        tasks: colTasks,
      });
    }

    const ungrouped = byProject.get("") ?? [];
    if ((!filters.program || filters.program === "__tanpa__") && (ungrouped.length > 0 || cols.length === 0)) {
      cols.push({
        key: "__tanpa__",
        name: "Tanpa proyek",
        projectId: null,
        code: null,
        color: "slate",
        deptCode: quickDeptCode,
        tasks: ungrouped,
      });
    }
    return cols;
  }, [programsInScope, visible, filters.program, filters.dept, quickDeptCode, me]);

  const emptyProjectColCount = useMemo(
    () => allProjectColumns.filter((c) => c.tasks.length === 0).length,
    [allProjectColumns],
  );
  const nonEmptyProjectColCount = allProjectColumns.length - emptyProjectColCount;

  // Secara default sembunyikan kolom kosong bila sudah ada kolom terisi.
  const projectColumns = useMemo(() => {
    if (!hideEmptyProjectCols || nonEmptyProjectColCount === 0 || Boolean(filters.program)) {
      return allProjectColumns;
    }
    return allProjectColumns.filter((c) => c.tasks.length > 0);
  }, [allProjectColumns, hideEmptyProjectCols, nonEmptyProjectColCount, filters.program]);

  const handleDragStart = (task: Task, e: React.DragEvent) => {
    if (!canEditTask(task, me, memberProjectSet)) return;
    setDragTaskId(task.id);
    e.dataTransfer.setData("text/plain", task.id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragEnd = () => {
    setDragTaskId(null);
    setDragOverKey(null);
  };

  const handleDropStatus = (targetStatus: TaskStatus, e: React.DragEvent, targetProjectId?: string | null) => {
    e.preventDefault();
    const id = dragTaskId || e.dataTransfer.getData("text/plain");
    setDragTaskId(null);
    setDragOverKey(null);
    if (!id) return;
    const task = tasks.find((t) => t.id === id);
    if (!task || !canEditTask(task, me, memberProjectSet)) return;
    if (task.status !== targetStatus) changeStatus(task, targetStatus);
    if (targetProjectId !== undefined && (task.project_id ?? task.program_id ?? null) !== targetProjectId) {
      changeProject(task, targetProjectId);
    }
  };

  const handleDropProject = (targetProjectId: string | null, e: React.DragEvent) => {
    e.preventDefault();
    const id = dragTaskId || e.dataTransfer.getData("text/plain");
    setDragTaskId(null);
    setDragOverKey(null);
    if (!id) return;
    const task = tasks.find((t) => t.id === id);
    if (!task || !canEditTask(task, me, memberProjectSet)) return;
    changeProject(task, targetProjectId);
  };

  const activeCollapsibleKeys =
    filters.view === "list" && groupBy !== "none"
      ? listGroups.map((g) => g.key)
      : filters.view === "kanban" && kanbanSwimlane !== "none"
        ? kanbanLanes.map((g) => g.key)
        : [];
  const allCollapsed =
    activeCollapsibleKeys.length > 0 && activeCollapsibleKeys.every((k) => collapsed.has(k));

  const toggleAllCollapsed = () => {
    if (allCollapsed) setCollapsed(new Set());
    else setCollapsed(new Set(activeCollapsibleKeys));
  };

  const toggleSelect = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectableVisible = visible.filter((t) => canEditTask(t, me, memberProjectSet));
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
            onClick={() => setEditing({ isNew: true, deptCode: quickDeptCode })}
            className="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-800"
          >
            + Tambah tugas
          </button>
          <button
            type="button"
            onClick={() => {
              setFocusRecurrenceId(null);
              setShowRecurrenceModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <span className="text-brand-700" aria-hidden="true">↻</span>
            <span>Tugas Rutin</span>
            {activeRecurrenceCount > 0 && (
              <span className="rounded-full bg-brand-100 px-1.5 py-0.2 text-[10px] font-bold tabular-nums text-brand-800">
                {activeRecurrenceCount}
              </span>
            )}
          </button>
          <Link
            href="/projects"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <span>Proyek</span>
            <span aria-hidden="true" className="text-slate-400">↗</span>
          </Link>
          {canManagePeriods(me) && (
            <button
              type="button"
              onClick={() => setShowPeriodModal(true)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Periode
            </button>
          )}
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

      {/* Baris Filter Minimalis: Search, Periode, Status, Sortir selalu tampil */}
      <div className="mb-4 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={filters.q}
            onChange={(e) => set("q", e.target.value)}
            placeholder="Cari judul, kode, output, PIC..."
            aria-label="Cari tugas"
            className={`${control} min-w-[200px] flex-1`}
          />
          <SearchableSelect
            ariaLabel="Periode"
            value={filters.sprint}
            onChange={changeSprint}
            searchPlaceholder="Cari periode…"
            className={`${control} max-w-[200px]`}
            options={[
              { value: "semua", label: "Semua periode" },
              ...sprints.map((s) => ({
                value: String(s.id),
                label: s.name,
              })),
              { value: "tanpa", label: "Tanpa periode" },
            ]}
          />
          <TaskStatusFilterButtons
            value={filters.status}
            onChange={(next) => set("status", next)}
          />
          <SearchableSelect
            ariaLabel="Urutkan berdasarkan"
            searchable={false}
            value={`${filters.sort}:${filters.dir}`}
            onChange={(v) => {
              const [sort, dir] = v.split(":") as [TaskSort, SortDir];
              setFilters((f) => ({ ...f, sort, dir }));
            }}
            className={`${control} max-w-[240px] text-xs font-semibold text-slate-700`}
            options={[
              { value: "deadline:asc", label: "Deadline: Terdekat dulu" },
              { value: "deadline:desc", label: "Deadline: Terjauh dulu" },
              { value: "newest:asc", label: "Dibuat: Terbaru dulu" },
              { value: "newest:desc", label: "Dibuat: Terlama dulu" },
              { value: "updated:asc", label: "Diperbarui: Terbaru dulu" },
              { value: "updated:desc", label: "Diperbarui: Terlama dulu" },
              { value: "title:asc", label: "Judul: A–Z" },
              { value: "title:desc", label: "Judul: Z–A" },
              { value: "priority:asc", label: "Prioritas: Di atas" },
              { value: "priority:desc", label: "Prioritas: Di bawah" },
            ]}
          />

          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            aria-expanded={showMoreFilters}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
              showMoreFilters || extraFilterCount > 0
                ? "border-brand-600 bg-brand-50 text-brand-900"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <span aria-hidden>⛃</span>
            <span>Filter{extraFilterCount > 0 ? ` (${extraFilterCount})` : ""}</span>
          </button>

          {hasResettableFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="h-9 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              Reset
            </button>
          )}
        </div>

        {/* Panel filter lanjutan (buka-tutup) */}
        {showMoreFilters && (
          <div className="anim-page-in flex flex-col gap-2 border-t border-slate-100 pt-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <SearchableSelect
                ariaLabel="Departemen"
                value={filters.dept}
                onChange={changeDept}
                searchPlaceholder="Cari departemen…"
                className={control}
                options={[
                  { value: "", label: "Semua departemen" },
                  ...departments.map((d) => ({
                    value: d.code,
                    label: `${d.code} · ${d.name}`,
                  })),
                ]}
              />

              <SearchableSelect
                ariaLabel="Proyek / Ruang Kerja"
                value={filters.program}
                onChange={(v) => set("program", v)}
                searchPlaceholder="Cari proyek/ruang kerja…"
                className={control}
                options={[
                  { value: "", label: "Semua proyek / ruang kerja" },
                  ...programsInScope.map((p) => ({
                    value: p.id,
                    label: filters.dept ? p.name : p.dept_code ? `${p.dept_code} · ${p.name}` : p.name,
                  })),
                  { value: "__tanpa__", label: "Tanpa proyek" },
                ]}
              />

              <SearchableSelect
                ariaLabel="PIC"
                value={filters.pic}
                onChange={(v) => set("pic", v)}
                searchPlaceholder="Cari PIC…"
                className={control}
                options={[
                  { value: "", label: "Semua PIC" },
                  { value: "saya", label: "Saya (PIC / Support)" },
                  ...picOptions.map((e) => ({
                    value: e.id,
                    label: `${e.full_name}${e.is_active ? "" : " (nonaktif)"}`,
                  })),
                ]}
              />

              {filters.view === "list" && (
                <SearchableSelect
                  ariaLabel="Kelompokkan daftar"
                  searchable={false}
                  value={groupBy}
                  onChange={(v) => {
                    setGroupBy(v as GroupBy);
                    setCollapsed(new Set());
                  }}
                  className={control}
                  options={[
                    { value: "program", label: "Kelompok: Proyek / Ruang Kerja" },
                    { value: "dept", label: "Kelompok: Departemen" },
                    { value: "kpi", label: "Kelompok: KPI" },
                    { value: "status", label: "Kelompok: Status" },
                    { value: "none", label: "Tanpa kelompok" },
                  ]}
                />
              )}

              {filters.view === "kanban" && (
                <SearchableSelect
                  ariaLabel="Sekat papan Kanban"
                  searchable={false}
                  value={kanbanSwimlane}
                  onChange={(v) => {
                    setKanbanSwimlane(v as KanbanSwimlane);
                    setCollapsed(new Set());
                  }}
                  className={control}
                  options={[
                    { value: "none", label: "Sekat: Tanpa sekat" },
                    { value: "program", label: "Sekat: Proyek / Ruang Kerja" },
                    { value: "dept", label: "Sekat: Departemen" },
                  ]}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white p-0.5 text-xs"
                role="group"
                aria-label="Filter jenis tugas"
              >
                {(
                  [
                    ["", "Semua"],
                    ["one_off", "Sekali jalan"],
                    ["recurring", "↻ Rutin"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k || "all"}
                    type="button"
                    onClick={() => set("kind", k)}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      filters.kind === k ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {activeCollapsibleKeys.length > 1 && (
                <button
                  type="button"
                  onClick={toggleAllCollapsed}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {allCollapsed ? "Buka semua" : "Lipat semua"}
                </button>
              )}
            </div>

            {/* Strip Filter Cepat Proyek & Ruang Kerja saat 1 departemen dipilih */}
            {filters.dept && programsInScope.length > 0 && (() => {
              const noProjCount = preProjectVisible.filter((t) => !(t.project_id ?? t.program_id)).length;
              return (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                  <span className="mr-0.5 text-[11px] font-semibold text-slate-500">Proyek {filters.dept}:</span>
                  <button
                    type="button"
                    onClick={() => set("program", "")}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      !filters.program
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    Semua ({formatNumber(preProjectVisible.length)})
                  </button>
                  {programsInScope.map((p) => {
                    const st = workstreamColorStyle(projectColor(p.color));
                    const count = preProjectVisible.filter((t) => (t.project_id ?? t.program_id) === p.id).length;
                    const active = filters.program === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        title={p.number ? `${p.number} · ${p.name}` : p.name}
                        onClick={() => set("program", active ? "" : p.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-all ${
                          active
                            ? `${st.badge} ring-2 ring-brand-600/40`
                            : count === 0
                              ? "border-slate-200 bg-white text-slate-500 opacity-65 hover:opacity-100"
                              : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                        <span>{p.name}</span>
                        <span className="text-[10px] opacity-75 tabular-nums">({formatNumber(count)})</span>
                      </button>
                    );
                  })}
                  {(noProjCount > 0 || filters.program === "__tanpa__") && (
                    <button
                      type="button"
                      onClick={() => set("program", filters.program === "__tanpa__" ? "" : "__tanpa__")}
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        filters.program === "__tanpa__"
                          ? "border-slate-700 bg-slate-800 text-white"
                          : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      Tanpa proyek ({formatNumber(noProjCount)})
                    </button>
                  )}
                  <Link
                    href="/projects"
                    className="ml-auto text-[11px] font-semibold text-brand-700 hover:underline"
                  >
                    Kelola proyek ↗
                  </Link>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {!covered && (
        <p className="anim-fade-in mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Memuat tugas untuk pilihan periode ini…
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
      {visible.length === 0 && filters.view !== "project" && filters.view !== "kanban" ? (
        <div
          key={`${activeFocus}-${filters.view}-empty`}
          className="anim-fade-in rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500"
        >
          Tidak ada tugas yang cocok dengan filter ini.
        </div>
      ) : filters.view === "list" ? (
        <div key={`${activeFocus}-list-${groupBy}`} className="anim-page-in flex flex-col gap-4">
          {listGroups.map((g) => {
            const isCollapsed = Boolean(g.label) && collapsed.has(g.key);
            const wsStyle = g.color ? workstreamColorStyle(g.color) : null;
            return (
              <section key={g.key}>
                {g.label && (
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleCollapse(g.key)}
                      title={g.description ?? "Klik untuk lipat / buka kelompok"}
                      className="flex min-w-0 items-center gap-2 text-left text-xs font-bold uppercase tracking-wider text-slate-600 hover:text-brand-800"
                    >
                      <span className="inline-block w-3 text-center text-[10px] text-slate-400">
                        {isCollapsed ? "▸" : "▾"}
                      </span>
                      {wsStyle && (
                        <span className={`h-2.5 w-6 shrink-0 rounded-full ${wsStyle.bar}`} aria-hidden="true" />
                      )}
                      <span className="truncate">{g.label}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold normal-case text-slate-600 tabular-nums">
                        {formatNumber(g.tasks.length)}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      {g.projectId && (
                        <Link
                          href={`/projects?proyek=${g.projectId}`}
                          className="rounded-md px-2 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-brand-800"
                        >
                          Buka ↗
                        </Link>
                      )}
                      {g.preset && (
                        <button
                          type="button"
                          onClick={() => setEditing(g.preset!)}
                          className="rounded-md px-2 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-50"
                        >
                          + Tambah
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {!isCollapsed && (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs divide-y divide-slate-100">
                    {g.tasks.map((t) => (
                      <TaskListRow
                        key={t.id}
                        task={t}
                        memberProjectIds={memberProjectSet}
                        projectBadge={projectBadgeOf(t)}
                        recurrenceBadge={recurrenceBadgeOf(t)}
                        hideProjectBadge={groupBy === "program"}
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
                )}
              </section>
            );
          })}
        </div>
      ) : filters.view === "project" ? (
        /* Papan Per Proyek / Ruang Kerja (Kolom ke samping ala Trello + Drag-and-Drop + Quick Add) */
        <div key={`${activeFocus}-project-${filters.dept}`} className="anim-page-in flex flex-col gap-3">
          {!filters.dept ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50/60 px-3 py-2 text-xs text-slate-700">
              <span className="font-semibold text-brand-900">Papan departemen:</span>
              {departments.map((d) => (
                <button
                  key={d.code}
                  type="button"
                  onClick={() => changeDept(d.code)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                    d.code === me.dept_code
                      ? "border-brand-600 bg-brand-700 text-white hover:bg-brand-800"
                      : "border-slate-200 bg-white text-slate-700 hover:border-brand-500 hover:text-brand-800"
                  }`}
                >
                  {d.code}
                  {d.code === me.dept_code ? " (Saya)" : ""}
                </button>
              ))}
              <span className="ml-auto hidden text-[11px] text-slate-500 sm:inline">
                Seret kartu antar kolom untuk memindahkan proyek
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-700">
                  Menampilkan {formatNumber(projectColumns.length)} proyek
                  {hideEmptyProjectCols && emptyProjectColCount > 0 && nonEmptyProjectColCount > 0 && !filters.program
                    ? " terisi"
                    : ""}
                </span>
                {emptyProjectColCount > 0 && nonEmptyProjectColCount > 0 && !filters.program && (
                  <button
                    type="button"
                    onClick={() => setHideEmptyProjectCols((v) => !v)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                      hideEmptyProjectCols
                        ? "border-brand-600 bg-white text-brand-800 hover:bg-brand-50"
                        : "border-brand-700 bg-brand-700 text-white hover:bg-brand-800"
                    }`}
                  >
                    {hideEmptyProjectCols
                      ? `Tampilkan ${formatNumber(emptyProjectColCount)} proyek kosong`
                      : `Sembunyikan ${formatNumber(emptyProjectColCount)} proyek kosong`}
                  </button>
                )}
              </div>
              <span className="hidden text-[11px] text-slate-500 sm:inline">
                Seret kartu antar kolom untuk memindahkan proyek
              </span>
            </div>
          )}

          <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 md:mx-0 md:scroll-px-0 md:px-0">
            {projectColumns.map((col) => {
              const wsStyle = workstreamColorStyle(col.color);
              const dropKey = `proj-col:${col.key}`;
              const isDragOver = dragOverKey === dropKey;
              return (
                <div
                  key={col.key}
                  onDragOver={(e) => {
                    if (!dragTaskId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverKey !== dropKey) setDragOverKey(dropKey);
                  }}
                  onDragLeave={() => {
                    if (dragOverKey === dropKey) setDragOverKey(null);
                  }}
                  onDrop={(e) => handleDropProject(col.projectId, e)}
                  className={`flex w-[86%] shrink-0 snap-start flex-col gap-2 rounded-2xl border border-t-4 p-2.5 transition-colors sm:w-[48%] md:w-76 ${wsStyle.border} ${
                    isDragOver
                      ? "border-brand-500 bg-brand-50/70 ring-2 ring-brand-400/50"
                      : "border-slate-200 bg-slate-50/90"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 px-1">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${wsStyle.dot}`} />
                        <h2 className="truncate text-sm font-bold text-slate-800" title={col.name}>
                          {col.name}
                        </h2>
                      </div>
                      {col.code && (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">{col.code}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {col.projectId && (
                        <Link
                          href={`/projects?proyek=${col.projectId}`}
                          title="Buka ruang kerja proyek"
                          className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-slate-400 hover:bg-white hover:text-brand-700"
                        >
                          ↗
                        </Link>
                      )}
                      <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 shadow-2xs tabular-nums">
                        {formatNumber(col.tasks.length)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    {col.tasks.map((t) => (
                      <KanbanCard
                        key={t.id}
                        task={t}
                        memberProjectIds={memberProjectSet}
                        projectBadge={projectBadgeOf(t)}
                        recurrenceBadge={recurrenceBadgeOf(t)}
                        hideProjectBadge
                        draggable={canEditTask(t, me, memberProjectSet)}
                        dragging={dragTaskId === t.id}
                        onDragStart={(e) => handleDragStart(t, e)}
                        onDragEnd={handleDragEnd}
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
                    {col.tasks.length === 0 && (
                      <p className="rounded-xl border border-dashed border-slate-200 bg-white/50 p-3 text-center text-xs text-slate-400">
                        Belum ada tugas
                      </p>
                    )}
                  </div>

                  {canCreateInDept(col.deptCode, me) && (
                    <QuickAddCard
                      deptCode={col.deptCode}
                      status={filters.status || "not_started"}
                      sprintId={defaultSprintId}
                      programId={col.projectId}
                      isPriority={filters.priorityOnly}
                      onCreated={handleQuickCreated}
                      onOpenFullForm={() =>
                        setEditing({
                          isNew: true,
                          deptCode: col.deptCode,
                          status: filters.status || "not_started",
                          programId: col.projectId,
                        })
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : filters.view === "kanban" ? (
        /* Kanban (4 kolom status + opsi Sekat/Swimlane + Drag-and-Drop + Quick Add ala Trello) */
        <div key={`${activeFocus}-kanban-${kanbanSwimlane}`} className="anim-page-in flex flex-col gap-5">
          {kanbanLanes.map((lane) => {
            const isCollapsed = Boolean(lane.label) && collapsed.has(lane.key);
            const laneWsStyle = lane.color ? workstreamColorStyle(lane.color) : null;
            const laneProjectTarget =
              kanbanSwimlane === "program" ? (lane.preset?.programId ?? null) : undefined;
            const laneDeptCode = lane.preset?.deptCode ?? quickDeptCode;
            const laneProgramId =
              kanbanSwimlane === "program"
                ? (lane.preset?.programId ?? null)
                : filters.program && filters.program !== "__tanpa__"
                  ? filters.program
                  : null;

            return (
              <section key={lane.key}>
                {lane.label && (
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleCollapse(lane.key)}
                      title={lane.description ?? "Klik untuk lipat / buka sekat"}
                      className="flex min-w-0 items-center gap-2 text-left text-xs font-bold uppercase tracking-wider text-slate-700 hover:text-brand-800"
                    >
                      <span className="inline-block w-3 text-center text-[10px] text-slate-400">
                        {isCollapsed ? "▸" : "▾"}
                      </span>
                      {laneWsStyle && (
                        <span className={`h-2.5 w-6 shrink-0 rounded-full ${laneWsStyle.bar}`} aria-hidden="true" />
                      )}
                      <span className="truncate">{lane.label}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold normal-case text-slate-600 tabular-nums">
                        {formatNumber(lane.tasks.length)}
                      </span>
                    </button>
                    {lane.projectId && (
                      <Link
                        href={`/projects?proyek=${lane.projectId}`}
                        className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-brand-800"
                      >
                        Buka ↗
                      </Link>
                    )}
                  </div>
                )}

                {!isCollapsed && (
                  <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
                    {STATUS_ORDER.map((status) => {
                      const col = lane.tasks.filter((t) => t.status === status);
                      const dropKey = `kb:${lane.key}:${status}`;
                      const isDragOver = dragOverKey === dropKey;
                      return (
                        <div
                          key={status}
                          onDragOver={(e) => {
                            if (!dragTaskId) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragOverKey !== dropKey) setDragOverKey(dropKey);
                          }}
                          onDragLeave={() => {
                            if (dragOverKey === dropKey) setDragOverKey(null);
                          }}
                          onDrop={(e) => handleDropStatus(status, e, laneProjectTarget)}
                          className={`flex w-[84%] shrink-0 snap-start flex-col gap-2 rounded-2xl border p-2.5 transition-colors sm:w-[46%] lg:w-auto ${
                            isDragOver
                              ? "border-brand-500 bg-brand-50/70 ring-2 ring-brand-400/50"
                              : "border-slate-200 bg-slate-50/90"
                          }`}
                        >
                          <div className="flex items-center justify-between px-1">
                            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[status]}`}>
                              {STATUS_LABEL[status]}
                            </span>
                            <span className="text-xs font-semibold text-slate-500 tabular-nums">
                              {formatNumber(col.length)}
                            </span>
                          </div>
                          <div className="flex flex-col gap-2">
                            {col.map((t) => (
                              <KanbanCard
                                key={t.id}
                                task={t}
                                memberProjectIds={memberProjectSet}
                                projectBadge={projectBadgeOf(t)}
                                recurrenceBadge={recurrenceBadgeOf(t)}
                                hideProjectBadge={kanbanSwimlane === "program"}
                                draggable={canEditTask(t, me, memberProjectSet)}
                                dragging={dragTaskId === t.id}
                                onDragStart={(e) => handleDragStart(t, e)}
                                onDragEnd={handleDragEnd}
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
                              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-400">
                                Kosong
                              </p>
                            )}
                          </div>
                          {canCreateInDept(laneDeptCode, me) && (
                            <QuickAddCard
                              deptCode={laneDeptCode}
                              status={status}
                              sprintId={defaultSprintId}
                              programId={laneProgramId}
                              isPriority={filters.priorityOnly}
                              onCreated={handleQuickCreated}
                              onOpenFullForm={() =>
                                setEditing({
                                  isNew: true,
                                  deptCode: laneDeptCode,
                                  status,
                                  programId: laneProgramId,
                                })
                              }
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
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
                memberProjectIds={memberProjectSet}
                projectBadge={projectBadgeOf(t)}
                recurrenceBadge={recurrenceBadgeOf(t)}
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
          memberProjectIds={memberProjectSet}
          leadProjectIds={leadProjectSet}
          employees={employees}
          departments={departments}
          programs={programs}
          onProjectCreated={handleProjectCreated}
          nameOf={nameOf}
          sprintName={sprintName}
          programName={programName}
          kpiInfo={kpiInfo}
          kpis={kpis}
          recurrence={detailTask.recurrence_id ? (recurrenceMap.get(detailTask.recurrence_id) ?? null) : null}
          siblingCycles={
            detailTask.recurrence_id
              ? tasks
                  .filter((x) => x.recurrence_id === detailTask.recurrence_id && x.id !== detailTask.id)
                  .sort((a, b) =>
                    (b.recurrence_occurrence_date ?? b.deadline ?? "").localeCompare(
                      a.recurrence_occurrence_date ?? a.deadline ?? "",
                    ),
                  )
              : []
          }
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
          onDuplicated={(copy) => {
            setTasks((ts) => [copy, ...ts]);
            setDetailTaskId(copy.id);
            setFlashTaskId(copy.id);
            setMessage({
              ok: true,
              text: `Salinan tugas ${copy.code ?? ""} berhasil dibuat beserta checklist bersih.`,
            });
          }}
          onOpenRecurrence={(recId) => {
            setDetailTaskId(null);
            setFocusRecurrenceId(recId);
            setShowRecurrenceModal(true);
          }}
          onSelectTask={(id) => setDetailTaskId(id)}
        />
      )}

      {/* Modal Kelola Tugas Rutin (Berulang) */}
      {showRecurrenceModal && (
        <RecurrenceManagerModal
          recurrences={recurrences}
          employees={employees}
          departments={departments}
          programs={programs}
          onProjectCreated={handleProjectCreated}
          kpis={kpis}
          holidays={props.holidays ?? []}
          defaultDept={filters.dept || me.dept_code || ""}
          focusId={focusRecurrenceId}
          today={today}
          me={me}
          migrationReady={props.recurrenceMigrationReady ?? false}
          onClose={() => {
            setShowRecurrenceModal(false);
            setFocusRecurrenceId(null);
          }}
          onChanged={(next, msg) => {
            setRecurrences(next);
            if (msg) setMessage({ ok: true, text: msg });
          }}
          onSpawned={(task, updatedRec, msg) => {
            setTasks((ts) => (ts.some((x) => x.id === task.id) ? ts : [task, ...ts]));
            setRecurrences((rs) =>
              rs.some((r) => r.id === updatedRec.id)
                ? rs.map((r) => (r.id === updatedRec.id ? updatedRec : r))
                : [updatedRec, ...rs],
            );
            setFlashTaskId(task.id);
            setMessage({ ok: true, text: msg });
          }}
        />
      )}

      {/* Modal Kelola Periode Bi-weekly */}
      {showPeriodModal && (
        <PeriodManagerModal
          periods={sprints}
          today={today}
          me={me}
          onClose={() => setShowPeriodModal(false)}
          onChanged={(next, msg) => {
            setSprints(next);
            if (msg) setMessage({ ok: true, text: msg });
          }}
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
          task={"isNew" in editing ? null : editing}
          me={me}
          employees={employees}
          departments={departments}
          sprints={sprints}
          programs={programs}
          onProjectCreated={handleProjectCreated}
          kpis={kpis}
          holidays={props.holidays ?? []}
          today={today}
          recurrenceMigrationReady={props.recurrenceMigrationReady ?? false}
          defaultSprintId={defaultSprintId}
          defaultDeptCode={"isNew" in editing ? editing.deptCode : undefined}
          defaultStatus={"isNew" in editing ? editing.status : undefined}
          defaultProgramId={"isNew" in editing ? editing.programId : undefined}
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
          onRecurrenceSaved={(rec, spawned) => {
            setRecurrences((rs) => [rec, ...rs]);
            if (spawned) {
              setTasks((ts) => (ts.some((x) => x.id === spawned.id) ? ts : [spawned, ...ts]));
              setFlashTaskId(spawned.id);
            }
            setEditing(null);
            setMessage({
              ok: true,
              text: spawned
                ? `Jadwal tugas rutin "${rec.title}" disimpan & kartu siklus pertama (${spawned.code ?? "baru"}) langsung dibuat.`
                : `Jadwal tugas rutin "${rec.title}" disimpan.`,
            });
          }}
        />
      )}

      {/* Tawaran Catat Log Kerja saat tugas ditandai Selesai */}
      {donePromptTask && !quickLogTask && !selectMode && (
        <div className="anim-pop-in fixed bottom-20 left-4 right-4 z-40 rounded-2xl border border-brand-600 bg-white p-3.5 shadow-xl sm:left-auto sm:max-w-sm lg:bottom-6">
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
          deletableIds={selectedTasks.filter((t) => canDeleteTask(t, me, leadProjectSet)).map((t) => t.id)}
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
          programs={programs}
          activeDept={filters.dept}
        />
      )}
    </main>
  );
}

// ---------- Baris Tugas Ringkas (Tampilan Daftar Baru) ----------

function TaskListRow({
  task,
  memberProjectIds,
  projectBadge,
  recurrenceBadge,
  hideProjectBadge = false,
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
  memberProjectIds?: Set<string>;
  projectBadge?: ProjectBadge | null;
  recurrenceBadge?: string | null;
  hideProjectBadge?: boolean;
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
  const editable = canEditTask(task, me, memberProjectIds);
  const pics = task.task_people.filter((p) => p.role === "pic").map((p) => nameOf(p.employee_id));
  const loggedText = formatCompactMinutes(logSummary?.totalMinutes ?? 0);
  const cl = checklistProgress(task.checklist);
  const projStyle = projectBadge ? workstreamColorStyle(projectBadge.color) : null;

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
            <SearchableSelect
              ariaLabel={`Ubah status ${task.title}`}
              searchable={false}
              value={task.status}
              onChange={(v) => onChangeStatus(v as TaskStatus)}
              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold outline-none ${STATUS_STYLE[task.status]}`}
              menuClassName="min-w-[140px]"
              options={STATUS_ORDER.map((s) => ({
                value: s,
                label: STATUS_LABEL[s],
              }))}
            />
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
            {projectBadge && !hideProjectBadge && projStyle && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.2 text-[10px] font-semibold ${projStyle.badge}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${projStyle.dot}`} />
                <Highlight text={projectBadge.name} terms={highlight} />
              </span>
            )}
            {recurrenceBadge && (
              <span
                title="Tugas rutin berulang otomatis"
                className="rounded-full border border-brand-200 bg-brand-50 px-1.5 py-0.2 text-[10px] font-semibold text-brand-800"
              >
                {recurrenceBadge}
              </span>
            )}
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
  memberProjectIds,
  projectBadge,
  recurrenceBadge,
  hideProjectBadge = false,
  draggable = false,
  dragging = false,
  onDragStart,
  onDragEnd,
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
  memberProjectIds?: Set<string>;
  projectBadge?: ProjectBadge | null;
  recurrenceBadge?: string | null;
  hideProjectBadge?: boolean;
  draggable?: boolean;
  dragging?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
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
  const editable = canEditTask(task, me, memberProjectIds);
  const pics = task.task_people.filter((p) => p.role === "pic").map((p) => nameOf(p.employee_id));
  const loggedText = formatCompactMinutes(logSummary?.totalMinutes ?? 0);
  const cl = checklistProgress(task.checklist);
  const projStyle = projectBadge ? workstreamColorStyle(projectBadge.color) : null;

  return (
    <article
      id={`task-${task.id}`}
      draggable={draggable && !selectMode}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpenDetail}
      className={`card-hover rounded-xl border bg-white p-2.5 text-xs shadow-2xs transition-all hover:border-brand-500 ${
        draggable && !selectMode ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${dragging ? "opacity-50 ring-2 ring-brand-400" : ""} ${
        selected ? "border-brand-600 bg-brand-50/40" : overdue ? "border-red-300" : "border-slate-200"
      } ${flashing ? "anim-flash" : ""}`}
    >
      {/* Bar warna proyek di atas kartu (ala label warna Trello) */}
      {projectBadge && projStyle && (
        <div className="mb-1.5 flex items-center gap-1.5">
          <span className={`h-1.5 w-9 shrink-0 rounded-full ${projStyle.bar}`} aria-hidden="true" />
          {!hideProjectBadge && (
            <span className="truncate text-[10px] font-semibold text-slate-500">
              <Highlight text={projectBadge.name} terms={highlight} />
            </span>
          )}
        </div>
      )}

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
        {recurrenceBadge && (
          <span className="rounded bg-brand-50 px-1.5 py-0.2 text-[10px] font-semibold text-brand-800">
            {recurrenceBadge}
          </span>
        )}
        {task.is_priority && (
          <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-bold text-amber-900">Prioritas</span>
        )}
        {overdue && (
          <span className="rounded bg-red-100 px-1.5 py-0.2 text-[10px] font-bold text-red-700">Terlambat</span>
        )}
      </div>

      <p
        className={`font-medium leading-snug ${
          task.status === "done" ? "text-slate-500 line-through" : "text-slate-900"
        }`}
      >
        <Highlight text={task.title} terms={highlight} />
      </p>

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {task.deadline && (
            <span className={overdue ? "font-semibold text-red-700" : ""}>{formatDate(task.deadline)}</span>
          )}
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
          {notesCount > 0 && <span>💬 {notesCount}</span>}
          {loggedText && (
            <span className="rounded bg-brand-50 px-1 font-semibold text-brand-800">⏱ {loggedText}</span>
          )}
        </div>

        {/* Bulatan inisial PIC di pojok kanan (ala kartu Trello) */}
        {pics.length > 0 && (
          <div className="flex shrink-0 -space-x-1" title={`PIC: ${pics.join(", ")}`}>
            {pics.slice(0, 3).map((name, i) => (
              <span
                key={`${name}-${i}`}
                className="flex h-5 w-5 items-center justify-center rounded-full border border-white bg-brand-700 text-[9px] font-bold text-white"
              >
                {initials(name)}
              </span>
            ))}
            {pics.length > 3 && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white bg-slate-200 text-[9px] font-bold text-slate-700">
                +{pics.length - 3}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2" onClick={(e) => e.stopPropagation()}>
        {editable ? (
          <SearchableSelect
            ariaLabel="Ubah status"
            searchable={false}
            value={task.status}
            onChange={(v) => onChangeStatus(v as TaskStatus)}
            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[task.status]}`}
            menuClassName="min-w-[140px]"
            options={STATUS_ORDER.map((s) => ({
              value: s,
              label: STATUS_LABEL[s],
            }))}
          />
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
