"use client";

import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import TaskStatusFilterButtons from "@/components/TaskStatusFilterButtons";
import type { Employee } from "@/lib/auth";
import { formatDate, formatNumber } from "@/lib/format";
import { kpiChoiceLabel, type KpiChoice } from "@/lib/kpi-choices";
import { checklistProgress, newChecklistItemId, normalizeChecklist, type TaskChecklistItem } from "@/lib/task-checklist";
import { formatCompactMinutes, type TaskLogSummary } from "@/lib/task-logs";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_STYLE,
  canDeleteTask,
  canEditTask,
  isOverdue,
  type EmployeeLite,
  type Sprint,
  type Task,
  type TaskNote,
  type TaskStatus,
} from "@/lib/tasks";
import { PROJECT_COLOR_DOT, type AquaProject, type ProjectColor } from "@/lib/aquaculture";
import { saveTaskChecklist } from "@/app/(app)/tugas/actions";
import {
  inlineSetTaskPeople,
  inlineUpdateProjectTask,
  quickCreateProjectTask,
} from "./workspace-actions";
import {
  filtersMatchView,
  hasActiveTaskFilters,
  loadSavedTaskViews,
  persistSavedTaskViews,
  summarizeSavedView,
  type SavedTaskView,
  type SavedTaskViewFilters,
  type TaskGroupMode,
} from "./saved-views";
import { findSprintForDate, isTaskInCurrentPeriod } from "./sprint-utils";

// Muat tampilan beban kerja, bilah aksi massal, dan ekspor/impor Excel secara on-demand.
const BulkBar = dynamic(() => import("@/app/(app)/tugas/BulkBar"), { ssr: false });
const BulkTaskSheet = dynamic(() => import("@/app/(app)/tugas/BulkTaskSheet"), { ssr: false });
const ProjectWorkloadView = dynamic(() => import("./ProjectWorkloadView"), { ssr: false });

type GroupMode = TaskGroupMode;

const initialsOf = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

export default function ProjectTaskViews({
  mode, // "list" | "board" | "workload"
  project, // null = tampilan lintas semua proyek
  projects,
  tasks,
  notesByTask,
  logsByTask,
  recurrenceBadgeOf,
  timerStateOf,
  sprints = [],
  departments = [],
  kpis = [],
  employees,
  me,
  today,
  memberProjectIds,
  leadProjectIds,
  initialPicFilter = "",
  initialStatusFilter = "",
  initialSprintFilter = "",
  canQuickAdd,
  onSelectTask,
  onTaskCreated,
  onTaskUpdated,
  onTasksBulkUpdated,
  onTasksBulkDeleted,
  onNotify,
  onTimerClick,
  onOpenQuickLog,
  onOpenRecurrence,
  onTaskMarkedDone,
}: {
  mode: "list" | "board" | "workload";
  project: AquaProject | null;
  projects: AquaProject[];
  tasks: Task[];
  notesByTask: Map<string, TaskNote[]>;
  logsByTask?: Map<string, TaskLogSummary>;
  recurrenceBadgeOf?: (task: Task) => { id: string; label: string; title: string } | null;
  timerStateOf?: (taskId: string) => "none" | "running" | "paused";
  sprints?: Sprint[];
  departments?: { code: string; name: string }[];
  kpis?: KpiChoice[];
  employees: EmployeeLite[];
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  today: string;
  memberProjectIds: Set<string>;
  leadProjectIds?: Set<string>;
  initialPicFilter?: string;
  initialStatusFilter?: "" | TaskStatus;
  initialSprintFilter?: string;
  canQuickAdd: boolean;
  onSelectTask: (taskId: string) => void;
  onTaskCreated: (task: Task) => void;
  onTaskUpdated: (task: Task) => void;
  onTasksBulkUpdated?: (tasks: Task[]) => void;
  onTasksBulkDeleted?: (ids: string[]) => void;
  onNotify?: (msg: string) => void;
  onTimerClick?: (task: Task) => void;
  onOpenQuickLog?: (task: Task) => void;
  onOpenRecurrence?: (recurrenceId: string) => void;
  onTaskMarkedDone?: (task: Task) => void;
}) {
  const [groupBy, setGroupBy] = useState<GroupMode>(project ? "none" : "project");
  const [statusFilter, setStatusFilter] = useState<"" | TaskStatus>(initialStatusFilter);
  const [sprintFilter, setSprintFilter] = useState(initialSprintFilter); // "", "berjalan", "tanpa", atau id sprint
  const [picFilter, setPicFilter] = useState(initialPicFilter);
  const [projectFilter, setProjectFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [priorityOnly, setPriorityOnly] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [search, setSearch] = useState("");
  const [savedViews, setSavedViews] = useState<SavedTaskView[]>([]);
  const [showSaveViewForm, setShowSaveViewForm] = useState(false);
  const [newViewName, setNewViewName] = useState("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [showExcel, setShowExcel] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});
  const [picMenuTaskId, setPicMenuTaskId] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickProjectId, setQuickProjectId] = useState<string>(project?.id ?? "");
  const [quickBoardStatus, setQuickBoardStatus] = useState<TaskStatus | null>(null);
  const [quickBoardTitle, setQuickBoardTitle] = useState("");
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [touchDrag, setTouchDrag] = useState<{
    taskId: string;
    title: string;
    fromStatus: TaskStatus;
    x: number;
    y: number;
  } | null>(null);
  const touchDragRef = useRef(touchDrag);
  touchDragRef.current = touchDrag;
  const dragOverStatusRef = useRef(dragOverStatus);
  dragOverStatusRef.current = dragOverStatus;
  const suppressClickUntilRef = useRef(0);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const activeEmployees = useMemo(
    () => [...employees].filter((e) => e.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name, "id")),
    [employees],
  );
  const nameOf = useCallback(
    (id: string) => employees.find((e) => e.id === id)?.full_name ?? "Karyawan",
    [employees],
  );
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const sortedSprints = useMemo(
    () => [...sprints].sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? "") || b.id - a.id),
    [sprints],
  );
  const sprintMap = useMemo(() => new Map(sprints.map((s) => [s.id, s])), [sprints]);
  const activeSprintIds = useMemo(
    () => new Set(sprints.filter((s) => s.end_date && s.end_date >= today).map((s) => s.id)),
    [sprints, today],
  );

  const sortedAllProjects = useMemo(
    () => [...projects].sort((a, b) => a.name.localeCompare(b.name, "id")),
    [projects],
  );

  const sortedActiveProjects = useMemo(
    () =>
      projects
        .filter((p) => p.stage !== "completed" && p.stage !== "cancelled")
        .sort((a, b) => a.name.localeCompare(b.name, "id")),
    [projects],
  );

  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<Set<string>>(() => new Set());
  const toggleGroupCollapse = (key: string) => {
    setCollapsedGroupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const expandAllGroups = () => setCollapsedGroupKeys(new Set());
  const collapseAllGroups = (keys: string[]) => setCollapsedGroupKeys(new Set(keys));

  useEffect(() => {
    setSavedViews(loadSavedTaskViews(me.id));
  }, [me.id]);

  const currentFilters = useMemo<SavedTaskViewFilters>(
    () => ({
      search,
      statusFilter,
      overdueOnly,
      sprintFilter,
      picFilter,
      projectFilter: project ? "" : projectFilter,
      priorityOnly,
      hideDone,
      groupBy,
    }),
    [search, statusFilter, overdueOnly, sprintFilter, picFilter, project, projectFilter, priorityOnly, hideDone, groupBy],
  );

  const anyFilterActive = useMemo(
    () => hasActiveTaskFilters(currentFilters, Boolean(project)),
    [currentFilters, project],
  );

  const handleSaveCurrentView = () => {
    const clean = newViewName.trim();
    if (!clean) return;
    const existing = savedViews.find((v) => v.name.toLowerCase() === clean.toLowerCase());
    const nextViews = existing
      ? savedViews.map((v) =>
          v.id === existing.id ? { ...v, name: clean, filters: { ...currentFilters } } : v,
        )
      : [
          ...savedViews,
          {
            id: `view_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: clean,
            filters: { ...currentFilters },
            createdAt: new Date().toISOString(),
          },
        ];
    setSavedViews(nextViews);
    persistSavedTaskViews(me.id, nextViews);
    setNewViewName("");
    setShowSaveViewForm(false);
    onNotify?.(existing ? `Tampilan "${clean}" diperbarui.` : `Tampilan "${clean}" disimpan.`);
  };

  const handleApplySavedView = (view: SavedTaskView) => {
    const f = view.filters;
    setSearch(f.search);
    setStatusFilter(f.statusFilter);
    setOverdueOnly(f.overdueOnly);
    setSprintFilter(f.sprintFilter);
    setPicFilter(f.picFilter);
    if (!project) setProjectFilter(f.projectFilter);
    setPriorityOnly(f.priorityOnly);
    setHideDone(f.hideDone);
    if (f.groupBy) {
      setGroupBy(project && f.groupBy === "project" ? "none" : f.groupBy);
    }
    onNotify?.(`Tampilan "${view.name}" diterapkan.`);
  };

  const handleDeleteSavedView = (view: SavedTaskView) => {
    const nextViews = savedViews.filter((v) => v.id !== view.id);
    setSavedViews(nextViews);
    persistSavedTaskViews(me.id, nextViews);
    onNotify?.(`Tampilan "${view.name}" dihapus.`);
  };

  const handleResetFilters = () => {
    setSearch("");
    setStatusFilter("");
    setOverdueOnly(false);
    setSprintFilter("");
    setPicFilter("");
    setProjectFilter("");
    setPriorityOnly(false);
    setHideDone(false);
  };

  const overdueCount = useMemo(() => tasks.filter((t) => isOverdue(t, today)).length, [tasks, today]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (hideDone && t.status === "done") return false;
      if (statusFilter && t.status !== statusFilter) return false;
      if (overdueOnly && !isOverdue(t, today)) return false;
      if (!project && projectFilter === "tanpa") {
        if (t.project_id != null) return false;
      } else if (!project && projectFilter) {
        if (t.project_id !== projectFilter) return false;
      }
      if (sprintFilter === "berjalan") {
        if (!isTaskInCurrentPeriod(t, sprints, activeSprintIds, today)) return false;
      } else if (sprintFilter === "tanpa") {
        if (t.sprint_id != null) return false;
      } else if (sprintFilter) {
        if (String(t.sprint_id ?? "") !== sprintFilter) return false;
      }
      if (priorityOnly && !t.is_priority) return false;
      if (picFilter === "saya") {
        if (!t.task_people.some((p) => p.employee_id === me.id)) return false;
      } else if (picFilter) {
        if (!t.task_people.some((p) => p.employee_id === picFilter)) return false;
      }
      if (q) {
        const picNames = t.task_people.map((p) => nameOf(p.employee_id).toLowerCase()).join(" ");
        const projName = t.project_id ? (projectMap.get(t.project_id)?.name.toLowerCase() ?? "") : "";
        const hay = `${t.title} ${t.code ?? ""} ${t.output ?? ""} ${t.notes ?? ""} ${picNames} ${projName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, hideDone, statusFilter, overdueOnly, today, project, projectFilter, sprintFilter, sprints, activeSprintIds, priorityOnly, picFilter, search, me.id, nameOf, projectMap]);

  const selectableVisible = useMemo(
    () => filteredTasks.filter((t) => canEditTask(t, me, memberProjectIds)),
    [filteredTasks, me, memberProjectIds],
  );
  const selectedTasks = useMemo(
    () => tasks.filter((t) => selected.has(t.id)),
    [tasks, selected],
  );
  const toggleSelectTask = (taskId: string) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const toggleExpand = (taskId: string) => {
    setExpandedIds((cur) => {
      const next = new Set(cur);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const handlePatch = useCallback(
    (task: Task, patch: Parameters<typeof inlineUpdateProjectTask>[1]) => {
      setErr(null);
      const markedDoneNow = patch.status === "done" && task.status !== "done";
      const optimistic = { ...task, ...patch } as Task;
      onTaskUpdated(optimistic);
      start(async () => {
        const res = await inlineUpdateProjectTask(task.id, patch);
        if (!res.ok) {
          onTaskUpdated(task);
          setErr(res.message);
          return;
        }
        onTaskUpdated(res.task);
        if (markedDoneNow) onTaskMarkedDone?.(res.task);
      });
    },
    [onTaskUpdated, onTaskMarkedDone],
  );

  const draggingTask = useMemo(
    () => (draggingTaskId ? tasks.find((item) => item.id === draggingTaskId) ?? null : null),
    [draggingTaskId, tasks],
  );

  const moveTaskStatusByDrop = useCallback(
    (taskId: string, targetStatus: TaskStatus) => {
      const task = tasks.find((item) => item.id === taskId);
      if (!task || task.status === targetStatus) return;
      if (!canEditTask(task, me, memberProjectIds)) return;
      handlePatch(task, { status: targetStatus });
      onNotify?.(`"${task.title}" dipindahkan ke ${STATUS_LABEL[targetStatus]}.`);
    },
    [tasks, me, memberProjectIds, handlePatch, onNotify],
  );

  const moveTaskStatusByDropRef = useRef(moveTaskStatusByDrop);
  moveTaskStatusByDropRef.current = moveTaskStatusByDrop;

  const isTouchDragging = touchDrag !== null;
  useEffect(() => {
    if (!isTouchDragging) return;
    const onTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      e.preventDefault();
      setTouchDrag((cur) => (cur ? { ...cur, x: touch.clientX, y: touch.clientY } : null));
      const edge = 72;
      if (touch.clientY < edge) {
        window.scrollBy({ top: -12, behavior: "auto" });
      } else if (touch.clientY > window.innerHeight - edge) {
        window.scrollBy({ top: 12, behavior: "auto" });
      }
      const els = document.elementsFromPoint(touch.clientX, touch.clientY);
      let hovered: TaskStatus | null = null;
      for (const el of els) {
        const statusAttr = el.getAttribute("data-kanban-status") as TaskStatus | null;
        if (statusAttr && STATUS_ORDER.includes(statusAttr)) {
          hovered = statusAttr;
          break;
        }
      }
      setDragOverStatus(hovered);
    };
    const finishTouchDrag = (commit: boolean) => {
      const active = touchDragRef.current;
      const target = dragOverStatusRef.current;
      suppressClickUntilRef.current = Date.now() + 250;
      setTouchDrag(null);
      setDraggingTaskId(null);
      setDragOverStatus(null);
      if (commit && active && target && target !== active.fromStatus) {
        moveTaskStatusByDropRef.current(active.taskId, target);
      }
    };
    const onTouchEnd = () => finishTouchDrag(true);
    const onTouchCancel = () => finishTouchDrag(false);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchCancel);
    return () => {
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [isTouchDragging]);

  const handleTogglePic = (task: Task, empId: string) => {
    setErr(null);
    const currentPics = task.task_people.filter((p) => p.role === "pic").map((p) => p.employee_id);
    const currentSupports = task.task_people.filter((p) => p.role === "support").map((p) => p.employee_id);
    const exists = currentPics.includes(empId);
    const nextPics = exists ? currentPics.filter((id) => id !== empId) : [...currentPics, empId];
    if (nextPics.length === 0) {
      setErr("Tugas harus memiliki minimal satu PIC.");
      return;
    }
    const nextSupports = currentSupports.filter((id) => !nextPics.includes(id));
    start(async () => {
      const res = await inlineSetTaskPeople(task.id, nextPics, nextSupports);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onTaskUpdated(res.task);
    });
  };

  const handleChecklistSave = (task: Task, nextItems: TaskChecklistItem[]) => {
    setErr(null);
    const prev = task.checklist ?? [];
    onTaskUpdated({ ...task, checklist: nextItems });
    start(async () => {
      const res = await saveTaskChecklist(task.id, nextItems);
      if (!res.ok) {
        onTaskUpdated({ ...task, checklist: prev });
        setErr(res.message);
        return;
      }
      onTaskUpdated({ ...task, checklist: res.checklist });
    });
  };

  const handleQuickCreate = (titleVal: string, statusVal: TaskStatus = "not_started", onSuccess?: () => void) => {
    const clean = titleVal.trim();
    if (!clean) return;
    const targetProject = project ?? (quickProjectId ? projectMap.get(quickProjectId) ?? null : null);
    if (!targetProject) {
      setErr("Pilih proyek / ruang kerja tujuan terlebih dahulu.");
      return;
    }
    setErr(null);
    start(async () => {
      const res = await quickCreateProjectTask({
        project_id: targetProject.id,
        dept_code: targetProject.dept_code ?? me.dept_code ?? "MGT",
        title: clean,
        status: statusVal,
        pic_ids: [me.id],
      });
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onTaskCreated(res.task);
      onSuccess?.();
    });
  };

  // Pengelompokan baris untuk tampilan List
  const groups = useMemo(() => {
    const sortTasks = (arr: Task[]) =>
      [...arr].sort((a, b) => {
        // Belum selesai di atas, selesai di bawah; lalu deadline terdekat
        const doneDiff = Number(a.status === "done") - Number(b.status === "done");
        if (doneDiff !== 0) return doneDiff;
        const da = a.deadline ?? "9999-12-31";
        const db = b.deadline ?? "9999-12-31";
        return da.localeCompare(db) || a.title.localeCompare(b.title, "id");
      });

    if (groupBy === "none") {
      return [{ key: "all", label: `${filteredTasks.length} Tugas`, tasks: sortTasks(filteredTasks) }];
    }
    if (groupBy === "status") {
      return STATUS_ORDER.map((s) => ({
        key: s,
        label: STATUS_LABEL[s],
        badgeClass: STATUS_STYLE[s],
        tasks: sortTasks(filteredTasks.filter((t) => t.status === s)),
      })).filter((g) => g.tasks.length > 0);
    }
    if (groupBy === "project") {
      const byProj = new Map<string, Task[]>();
      for (const t of filteredTasks) {
        const k = t.project_id ?? "__none__";
        byProj.set(k, [...(byProj.get(k) ?? []), t]);
      }
      return [...byProj.entries()]
        .map(([k, list]) => {
          const p = projectMap.get(k);
          return {
            key: k,
            label: p ? p.name : "Tanpa Proyek",
            dotColor: p ? PROJECT_COLOR_DOT[(p.color as ProjectColor) ?? "brand"] : "bg-slate-400",
            tasks: sortTasks(list),
          };
        })
        .sort((a, b) => a.label.localeCompare(b.label, "id"));
    }
    // groupBy === "pic"
    const byPic = new Map<string, Task[]>();
    for (const t of filteredTasks) {
      const pics = t.task_people.filter((p) => p.role === "pic");
      if (pics.length === 0) {
        byPic.set("__none__", [...(byPic.get("__none__") ?? []), t]);
      } else {
        for (const p of pics) {
          byPic.set(p.employee_id, [...(byPic.get(p.employee_id) ?? []), t]);
        }
      }
    }
    return [...byPic.entries()]
      .map(([k, list]) => ({
        key: k,
        label: k === "__none__" ? "Belum ada PIC" : nameOf(k),
        tasks: sortTasks(list),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "id"));
  }, [filteredTasks, groupBy, projectMap, nameOf]);

  return (
    <div className="flex flex-col gap-3">
      {/* Bilah Filter ala ClickUp (1 baris ringkas di HP dengan tombol Filter, penuh di desktop) */}
      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari tugas, PIC, atau output..."
            className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 outline-none focus:border-brand-600 focus:bg-white md:min-w-44"
          />

          <button
            type="button"
            aria-label="Filter tugas terlambat"
            aria-pressed={overdueOnly}
            title={
              overdueOnly
                ? "Tugas terlambat aktif (klik lagi untuk semua)"
                : `Filter: Tugas terlambat${overdueCount > 0 ? ` (${overdueCount})` : ""}`
            }
            onClick={() => setOverdueOnly((v) => !v)}
            className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              overdueOnly
                ? "border-red-300 bg-red-50 text-red-700 shadow-2xs"
                : "border-slate-300 bg-white text-slate-400 hover:bg-red-50 hover:text-red-700"
            }`}
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5l3 1.5" />
            </svg>
            {overdueCount > 0 && !overdueOnly && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
            )}
          </button>

          {(() => {
            const mobileHiddenFilterCount =
              (statusFilter ? 1 : 0) +
              (!project && projectFilter ? 1 : 0) +
              (sprintFilter ? 1 : 0) +
              (picFilter ? 1 : 0) +
              (priorityOnly ? 1 : 0) +
              (hideDone ? 1 : 0);
            return (
              <button
                type="button"
                aria-expanded={mobileFiltersOpen}
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 font-medium transition md:hidden ${
                  mobileFiltersOpen || mobileHiddenFilterCount > 0
                    ? "border-brand-400 bg-brand-50 text-brand-800"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                Filter{mobileHiddenFilterCount > 0 ? ` (${mobileHiddenFilterCount})` : ""}
              </button>
            );
          })()}

          <div
            className={`${
              mobileFiltersOpen
                ? "anim-pop-in flex w-full flex-wrap items-center gap-2 border-t border-slate-100 pt-2"
                : "hidden"
            } md:contents`}
          >
            {mode === "list" && (
              <SearchableSelect
                ariaLabel="Kelompokkan daftar tugas"
                searchable={false}
                value={groupBy}
                onChange={(v) => setGroupBy(v as GroupMode)}
                options={[
                  { value: "none", label: "Grup: Tanpa grup" },
                  ...(!project ? [{ value: "project", label: "Grup: Per Proyek" }] : []),
                  { value: "status", label: "Grup: Per Status" },
                  { value: "pic", label: "Grup: Per PIC" },
                ]}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:border-slate-300"
              />
            )}

            <TaskStatusFilterButtons
              size="sm"
              value={statusFilter}
              onChange={(next) => {
                setStatusFilter(next);
                if (next === "done") setHideDone(false);
              }}
            />

          {!project && sortedAllProjects.length > 0 && (
            <SearchableSelect
              ariaLabel="Filter proyek"
              searchPlaceholder="Cari proyek…"
              value={projectFilter}
              onChange={setProjectFilter}
              options={[
                { value: "", label: "Semua proyek" },
                { value: "tanpa", label: "Tanpa proyek" },
                ...sortedAllProjects.map((p) => ({ value: p.id, label: p.name })),
              ]}
              className="h-8 max-w-44 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:border-slate-300"
            />
          )}

          {sortedSprints.length > 0 && (
            <SearchableSelect
              ariaLabel="Filter periode bi-weekly"
              searchPlaceholder="Cari periode…"
              value={sprintFilter}
              onChange={setSprintFilter}
              options={[
                { value: "", label: "Semua periode" },
                { value: "berjalan", label: "Periode berjalan" },
                { value: "tanpa", label: "Tanpa periode" },
                ...sortedSprints.map((s) => ({ value: String(s.id), label: s.name })),
              ]}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:border-slate-300"
            />
          )}

          <SearchableSelect
            ariaLabel="Filter PIC"
            searchPlaceholder="Cari nama PIC…"
            value={picFilter}
            onChange={setPicFilter}
            options={[
              { value: "", label: "Semua PIC" },
              { value: "saya", label: "Tugas Saya" },
              ...activeEmployees.map((e) => ({ value: e.id, label: e.full_name })),
            ]}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:border-slate-300"
          />

          <button
            type="button"
            onClick={() => setPriorityOnly((v) => !v)}
            className={`h-8 rounded-lg border px-2.5 font-medium transition ${
              priorityOnly
                ? "border-amber-300 bg-amber-100 text-amber-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            ⚑ Prioritas
          </button>

          <button
            type="button"
            onClick={() => setHideDone((v) => !v)}
            className={`h-8 rounded-lg border px-2.5 font-medium transition ${
              hideDone
                ? "border-brand-300 bg-brand-50 text-brand-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {hideDone ? "Selesai disembunyikan" : "Sembunyikan selesai"}
          </button>

          {mode === "list" && onTasksBulkUpdated && onTasksBulkDeleted && (
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => {
                  if (v) setSelected(new Set());
                  return !v;
                });
              }}
              className={`h-8 rounded-lg border px-2.5 font-medium transition ${
                selectMode
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {selectMode ? `Pilih banyak (${selected.size})` : "Pilih banyak"}
            </button>
          )}

          {departments.length > 0 && (
            <button
              type="button"
              onClick={() => setShowExcel((v) => !v)}
              className={`h-8 rounded-lg border px-2.5 font-medium transition ${
                showExcel
                  ? "border-brand-300 bg-brand-50 text-brand-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              Excel
            </button>
          )}
          </div>
        </div>

        {/* Baris Tampilan Tersimpan (Saved Views / Preset Filter) */}
        <div
          className={`${
            mobileFiltersOpen ? "anim-pop-in flex" : "hidden md:flex"
          } flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2`}
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <svg
              className="h-3.5 w-3.5 text-slate-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
            Tampilan tersimpan:
          </span>

          {savedViews.map((view) => {
            const active = filtersMatchView(currentFilters, view.filters, Boolean(project));
            const sprintLabel = view.filters.sprintFilter
              ? sprintMap.get(Number(view.filters.sprintFilter))?.name
              : undefined;
            const picLabel = view.filters.picFilter && view.filters.picFilter !== "saya"
              ? nameOf(view.filters.picFilter)
              : undefined;
            const projLabel = view.filters.projectFilter && view.filters.projectFilter !== "tanpa"
              ? projectMap.get(view.filters.projectFilter)?.name
              : undefined;
            const summary = summarizeSavedView(view.filters, {
              sprintName: sprintLabel,
              picName: picLabel,
              projectName: projLabel,
            });
            return (
              <div
                key={view.id}
                className={`inline-flex items-center rounded-full border transition ${
                  active
                    ? "border-brand-500 bg-brand-50 text-brand-800"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleApplySavedView(view)}
                  title={summary}
                  className="px-2.5 py-1 text-[11px] font-medium"
                >
                  {view.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSavedView(view)}
                  title={`Hapus tampilan "${view.name}"`}
                  aria-label={`Hapus tampilan ${view.name}`}
                  className="mr-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 hover:bg-red-100 hover:text-red-700"
                >
                  ×
                </button>
              </div>
            );
          })}

          {showSaveViewForm ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCurrentView();
              }}
              className="inline-flex flex-wrap items-center gap-1"
            >
              <input
                type="text"
                autoFocus
                maxLength={40}
                value={newViewName}
                onChange={(e) => setNewViewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setShowSaveViewForm(false);
                    setNewViewName("");
                  }
                }}
                placeholder="Nama tampilan (mis. Terlambat Saya)"
                className="h-7 w-52 rounded-lg border border-brand-300 bg-white px-2 text-[11px] text-slate-900 outline-none focus:border-brand-600"
              />
              <button
                type="submit"
                disabled={!newViewName.trim()}
                className="h-7 rounded-lg bg-brand-700 px-2.5 text-[11px] font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
              >
                Simpan
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSaveViewForm(false);
                  setNewViewName("");
                }}
                className="h-7 rounded-lg px-2 text-[11px] text-slate-500 hover:bg-slate-100"
              >
                Batal
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowSaveViewForm(true);
                setNewViewName("");
              }}
              className="inline-flex h-6 items-center rounded-full border border-dashed border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-600 transition hover:border-brand-400 hover:text-brand-700"
            >
              + Simpan filter saat ini
            </button>
          )}

          {anyFilterActive && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-auto text-[11px] font-medium text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800"
            >
              Reset filter
            </button>
          )}
        </div>
      </div>

      {showExcel && departments.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-slate-800">Ubah banyak tugas lewat Excel</p>
            <button
              type="button"
              onClick={() => setShowExcel(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Tutup
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Ekspor tugas yang sedang tampil ({formatNumber(filteredTasks.length)}), ubah di Excel, lalu impor kembali dengan pratinjau.
          </p>
          <BulkTaskSheet
            tasks={filteredTasks}
            ctx={{
              employees: employees.map((e) => ({ id: e.id, full_name: e.full_name })),
              departments,
              sprints: sprints.map((s) => ({ id: s.id, name: s.name })),
              programs: sortedActiveProjects.map((p) => ({ id: p.id, name: p.name })),
              kpis: kpis.map((k) => ({ id: k.id, name: kpiChoiceLabel(k) })),
            }}
            exportedBy={nameOf(me.id)}
            today={today}
          />
        </div>
      )}

      {err && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {err}
        </p>
      )}

      {/* ==================== MODE LIST (TABEL ALA CLICKUP) ==================== */}
      {mode === "list" && (
        <div className="flex flex-col gap-4">
          {groupBy !== "none" && groups.length > 0 && (() => {
            const collapsedVisibleCount = groups.filter((g) => collapsedGroupKeys.has(g.key)).length;
            const allCollapsed = collapsedVisibleCount === groups.length;
            const allExpanded = collapsedVisibleCount === 0;
            return (
              <div className="sticky top-[68px] z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-xs backdrop-blur-xs">
                <span className="text-xs font-medium text-slate-600">
                  {groups.length} kelompok
                  {collapsedVisibleCount > 0 ? ` · ${collapsedVisibleCount} tertutup` : ""}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={expandAllGroups}
                    disabled={allExpanded}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Buka semua
                  </button>
                  <button
                    type="button"
                    onClick={() => collapseAllGroups(groups.map((g) => g.key))}
                    disabled={allCollapsed}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Tutup semua
                  </button>
                </div>
              </div>
            );
          })()}
          {groups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
              {tasks.length === 0
                ? "Belum ada tugas di ruang kerja ini. Tambahkan tugas pertama Anda di bawah!"
                : "Tidak ada tugas yang cocok dengan filter saat ini."}
            </div>
          ) : (
            groups.map((grp) => {
              const isCollapsed = groupBy !== "none" && collapsedGroupKeys.has(grp.key);
              return (
              <section
                key={grp.key}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                {groupBy !== "none" && (
                  <button
                    type="button"
                    onClick={() => toggleGroupCollapse(grp.key)}
                    aria-expanded={!isCollapsed}
                    className={`flex w-full items-center justify-between gap-2 bg-slate-50/80 px-4 py-2.5 text-left transition hover:bg-slate-100/80 ${
                      isCollapsed ? "" : "border-b border-slate-100"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`inline-block shrink-0 text-[10px] text-slate-400 transition-transform ${
                          isCollapsed ? "" : "rotate-90"
                        }`}
                      >
                        ▶
                      </span>
                      {"dotColor" in grp && grp.dotColor && (
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${grp.dotColor}`} />
                      )}
                      {"badgeClass" in grp && grp.badgeClass ? (
                        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${grp.badgeClass}`}>
                          {grp.label}
                        </span>
                      ) : (
                        <h3 className="text-xs font-bold leading-snug text-slate-800">{grp.label}</h3>
                      )}
                      <span className="shrink-0 text-xs text-slate-500">({grp.tasks.length})</span>
                    </div>
                  </button>
                )}

                {!isCollapsed && (<>
                {/* Tabel Desktop & Tablet */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label={`Daftar tugas ${grp.label}`}
                  className="hidden overflow-x-auto md:block"
                >
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th scope="col" className="min-w-[260px] py-2.5 pl-4 pr-3">
                          Nama Tugas ({grp.tasks.length})
                        </th>
                        <th scope="col" className="w-36 px-2 py-2.5">
                          PIC / Assignee
                        </th>
                        <th scope="col" className="w-16 px-2 py-2.5 text-center">
                          Prioritas
                        </th>
                        <th scope="col" className="w-28 px-2 py-2.5">
                          Tgl Mulai
                        </th>
                        <th scope="col" className="w-28 px-2 py-2.5">
                          Deadline
                        </th>
                        <th scope="col" className="w-32 px-2 py-2.5">
                          Status
                        </th>
                        <th scope="col" className="w-36 pl-2 pr-4 py-2.5">
                          Log / Timer
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {grp.tasks.map((t) => {
                        const editable = canEditTask(t, me, memberProjectIds);
                        const overdue = isOverdue(t, today);
                        const checklist = normalizeChecklist(t.checklist);
                        const cl = checklistProgress(checklist);
                        const expanded = expandedIds.has(t.id);
                        const pics = t.task_people.filter((p) => p.role === "pic");
                        const noteCount = notesByTask.get(t.id)?.length ?? 0;
                        const logSum = logsByTask?.get(t.id);
                        const recBadge = recurrenceBadgeOf?.(t) ?? null;
                        const timerState = timerStateOf?.(t.id) ?? "none";
                        const sprintLabel = t.sprint_id != null ? sprintMap.get(t.sprint_id)?.name ?? null : null;
                        const isChecked = selected.has(t.id);
                        const tProj =
                          !project && groupBy !== "project" && t.project_id ? projectMap.get(t.project_id) : null;
                        const hasMetaRow =
                          Boolean(tProj) || Boolean(sprintLabel) || Boolean(recBadge) || Boolean(logSum) || cl.total > 0 || noteCount > 0;

                        return (
                          <Fragment key={t.id}>
                            <tr
                              className={`group transition-colors ${
                                selectMode && isChecked ? "bg-brand-50/50" : "hover:bg-slate-50/90"
                              }`}
                            >
                              {/* Nama Tugas + Expand Subtasks + Meta baris bawah agar judul selalu lega dibaca */}
                              <th scope="row" className="py-2.5 pl-3 pr-3 font-normal align-top">
                                <div className="flex items-start gap-2">
                                  {selectMode && (
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      disabled={!editable}
                                      onChange={() => toggleSelectTask(t.id)}
                                      aria-label={`Pilih tugas ${t.title}`}
                                      className="mt-1 h-4 w-4 shrink-0 accent-brand-700 disabled:opacity-30"
                                    />
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(t.id)}
                                    aria-expanded={expanded}
                                    aria-label={expanded ? "Tutup sub-tugas" : "Buka sub-tugas"}
                                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                                  >
                                    <span className={`inline-block transition-transform ${expanded ? "rotate-90" : ""}`}>
                                      ▸
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={!editable}
                                    onClick={() =>
                                      handlePatch(t, { status: t.status === "done" ? "on_going" : "done" })
                                    }
                                    title={t.status === "done" ? "Tandai belum selesai" : "Tandai selesai"}
                                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] transition ${
                                      t.status === "done"
                                        ? "border-brand-600 bg-brand-600 text-white"
                                        : "border-slate-300 bg-white text-transparent hover:border-brand-600"
                                    } disabled:cursor-default`}
                                  >
                                    ✓
                                  </button>

                                  <div className="min-w-0 flex-1">
                                    <button
                                      type="button"
                                      onClick={() => onSelectTask(t.id)}
                                      title={t.title}
                                      className={`line-clamp-2 w-full text-left text-sm leading-snug font-medium hover:text-brand-800 hover:underline ${
                                        t.status === "done" ? "text-slate-400 line-through" : "text-slate-900"
                                      }`}
                                    >
                                      {t.title}
                                    </button>

                                    {hasMetaRow && (
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                        {tProj && (
                                          <span
                                            title={tProj.name}
                                            className="max-w-52 truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                                          >
                                            {tProj.name}
                                          </span>
                                        )}

                                        {sprintLabel && (
                                          <span
                                            title={`Periode: ${sprintLabel}`}
                                            className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700"
                                          >
                                            {sprintLabel}
                                          </span>
                                        )}

                                        {recBadge && (
                                          <button
                                            type="button"
                                            onClick={() => onOpenRecurrence?.(recBadge.id)}
                                            title={recBadge.title}
                                            className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                          >
                                            ↻ {recBadge.label}
                                          </button>
                                        )}

                                        {logSum && (
                                          <button
                                            type="button"
                                            onClick={() => onOpenQuickLog?.(t)}
                                            title={`Total tercatat ${formatCompactMinutes(logSum.totalMinutes)} (${logSum.count} log)`}
                                            className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-brand-800 hover:bg-brand-100"
                                          >
                                            ⏱ {formatCompactMinutes(logSum.totalMinutes)}
                                          </button>
                                        )}

                                        {cl.total > 0 && (
                                          <button
                                            type="button"
                                            onClick={() => toggleExpand(t.id)}
                                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                                              cl.done === cl.total
                                                ? "bg-brand-50 text-brand-700"
                                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                            }`}
                                            title="Sub-tugas"
                                          >
                                            ☑ {cl.done}/{cl.total}
                                          </button>
                                        )}

                                        {noteCount > 0 && (
                                          <button
                                            type="button"
                                            onClick={() => onSelectTask(t.id)}
                                            className="rounded px-1 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                                            title={`${noteCount} komentar`}
                                          >
                                            💬 {noteCount}
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </th>

                              {/* PIC / Assignee inline */}
                              <td className="relative px-2 py-2">
                                <button
                                  type="button"
                                  disabled={!editable}
                                  onClick={() => setPicMenuTaskId((cur) => (cur === t.id ? null : t.id))}
                                  className="flex max-w-36 items-center gap-1 rounded-lg px-1.5 py-1 text-left hover:bg-slate-100 disabled:cursor-default disabled:hover:bg-transparent"
                                  title={pics.map((p) => nameOf(p.employee_id)).join(", ") || "Belum ada PIC"}
                                >
                                  {pics.length === 0 ? (
                                    <span className="text-slate-400">+ Pilih PIC</span>
                                  ) : (
                                    <>
                                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[10px] font-bold text-brand-800">
                                        {initialsOf(nameOf(pics[0].employee_id))}
                                      </span>
                                      <span className="truncate text-slate-700">
                                        {nameOf(pics[0].employee_id).split(" ")[0]}
                                        {pics.length > 1 ? ` +${pics.length - 1}` : ""}
                                      </span>
                                    </>
                                  )}
                                </button>

                                {picMenuTaskId === t.id && editable && (
                                  <div className="absolute left-2 top-10 z-20 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                                    <div className="mb-1 flex items-center justify-between px-1">
                                      <span className="text-[11px] font-semibold text-slate-600">Pilih PIC Tugas</span>
                                      <button
                                        type="button"
                                        onClick={() => setPicMenuTaskId(null)}
                                        className="text-xs text-slate-400 hover:text-slate-700"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                    <div className="max-h-48 overflow-y-auto">
                                      {activeEmployees.map((emp) => {
                                        const isPic = pics.some((p) => p.employee_id === emp.id);
                                        return (
                                          <label
                                            key={emp.id}
                                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-slate-50"
                                          >
                                            <input
                                              type="checkbox"
                                              checked={isPic}
                                              onChange={() => handleTogglePic(t, emp.id)}
                                              className="h-3.5 w-3.5 accent-brand-700"
                                            />
                                            <span className="truncate text-slate-800">{emp.full_name}</span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </td>

                              {/* Prioritas (klik bendera langsung) */}
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  disabled={!editable}
                                  onClick={() => handlePatch(t, { is_priority: !t.is_priority })}
                                  title={t.is_priority ? "Prioritas Tinggi (klik untuk ubah)" : "Normal (klik untuk jadikan Prioritas)"}
                                  className={`rounded-md px-2 py-1 text-sm transition ${
                                    t.is_priority
                                      ? "bg-amber-100 text-amber-700 hover:bg-amber-200"
                                      : "text-slate-300 hover:bg-slate-100 hover:text-slate-600"
                                  } disabled:cursor-default`}
                                >
                                  ⚑
                                </button>
                              </td>

                              {/* Start Date inline */}
                              <td className="px-2 py-2">
                                {editable ? (
                                  <input
                                    type="date"
                                    aria-label={`Tanggal mulai ${t.title}`}
                                    value={t.start_date ?? ""}
                                    onChange={(e) => handlePatch(t, { start_date: e.target.value || null })}
                                    className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-slate-600 hover:border-slate-200 focus:border-brand-600 focus:bg-white"
                                  />
                                ) : (
                                  <span className="text-slate-500">{t.start_date ? formatDate(t.start_date) : "—"}</span>
                                )}
                              </td>

                              {/* Due Date / Deadline inline */}
                              <td className="px-2 py-2">
                                {editable ? (
                                  <input
                                    type="date"
                                    aria-label={`Deadline ${t.title}`}
                                    value={t.deadline ?? ""}
                                    onChange={(e) => {
                                      const nextDeadline = e.target.value || null;
                                      const matchedSprint = findSprintForDate(sprints, nextDeadline);
                                      handlePatch(
                                        t,
                                        matchedSprint
                                          ? { deadline: nextDeadline, sprint_id: matchedSprint.id }
                                          : { deadline: nextDeadline },
                                      );
                                    }}
                                    className={`w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-slate-200 focus:border-brand-600 focus:bg-white ${
                                      overdue ? "font-semibold text-red-700" : "text-slate-700"
                                    }`}
                                  />
                                ) : (
                                  <span className={overdue ? "font-semibold text-red-700" : "text-slate-600"}>
                                    {t.deadline ? formatDate(t.deadline) : "—"}
                                  </span>
                                )}
                              </td>

                              {/* Status inline */}
                              <td className="pl-2 pr-4 py-2">
                                {editable ? (
                                  <SearchableSelect
                                    ariaLabel={`Status ${t.title}`}
                                    searchable={false}
                                    value={t.status}
                                    onChange={(v) => handlePatch(t, { status: v as TaskStatus })}
                                    options={STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
                                    className={`w-full cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[t.status]}`}
                                  />
                                ) : (
                                  <span
                                    className={`inline-block rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[t.status]}`}
                                  >
                                    {STATUS_LABEL[t.status]}
                                  </span>
                                )}
                              </td>

                              {/* Aksi Timer & Catat Log Kerja */}
                              <td className="pl-2 pr-4 py-2 whitespace-nowrap">
                                <div className="flex items-center gap-1">
                                  {onTimerClick && (
                                    <button
                                      type="button"
                                      onClick={() => onTimerClick(t)}
                                      title={
                                        timerState === "running"
                                          ? "Timer berjalan — klik untuk selesai & catat log"
                                          : timerState === "paused"
                                            ? "Timer dijeda — klik untuk lanjutkan atau selesai"
                                            : "Mulai timer kerja untuk tugas ini"
                                      }
                                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                                        timerState === "running"
                                          ? "border-brand-600 bg-brand-600 text-white hover:bg-brand-700"
                                          : timerState === "paused"
                                            ? "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                            : "border-slate-200 bg-white text-slate-600 hover:border-brand-400 hover:text-brand-800"
                                      }`}
                                    >
                                      {timerState === "running"
                                        ? "⏱ Aktif"
                                        : timerState === "paused"
                                          ? "⏸ Dijeda"
                                          : "▶ Timer"}
                                    </button>
                                  )}
                                  {onOpenQuickLog && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenQuickLog(t)}
                                      title="Catat log kerja cepat (ATS)"
                                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-brand-400 hover:text-brand-800"
                                    >
                                      + Log
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>

                            {/* Baris Sub-tugas (Expandable langsung di bawah baris utama) */}
                            {expanded && (
                              <tr className="bg-slate-50/70">
                                <td colSpan={7} className="py-2.5 pl-12 pr-4">
                                  <div className="flex flex-col gap-1.5">
                                    {checklist.length === 0 ? (
                                      <p className="text-xs text-slate-400">Belum ada sub-tugas.</p>
                                    ) : (
                                      <ul className="flex flex-col gap-1">
                                        {checklist.map((item) => (
                                          <li key={item.id} className="flex items-center gap-2 text-xs">
                                            <input
                                              type="checkbox"
                                              checked={item.done}
                                              disabled={!editable}
                                              onChange={() => {
                                                const next = checklist.map((it) =>
                                                  it.id === item.id
                                                    ? { ...it, done: !it.done, done_at: !it.done ? today : null }
                                                    : it,
                                                );
                                                handleChecklistSave(t, next);
                                              }}
                                              className="h-3.5 w-3.5 accent-brand-700"
                                            />
                                            <span className={item.done ? "text-slate-400 line-through" : "text-slate-700"}>
                                              {item.text}
                                            </span>
                                          </li>
                                        ))}
                                      </ul>
                                    )}

                                    {editable && (
                                      <form
                                        onSubmit={(e) => {
                                          e.preventDefault();
                                          const text = (subtaskDrafts[t.id] ?? "").trim();
                                          if (!text) return;
                                          const next: TaskChecklistItem[] = [
                                            ...checklist,
                                            { id: newChecklistItemId(), text, done: false, done_at: null },
                                          ];
                                          setSubtaskDrafts((cur) => ({ ...cur, [t.id]: "" }));
                                          handleChecklistSave(t, next);
                                        }}
                                        className="mt-1 flex max-w-md items-center gap-2"
                                      >
                                        <input
                                          type="text"
                                          value={subtaskDrafts[t.id] ?? ""}
                                          onChange={(e) =>
                                            setSubtaskDrafts((cur) => ({ ...cur, [t.id]: e.target.value }))
                                          }
                                          placeholder="+ Tambah sub-tugas, lalu Enter..."
                                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs outline-none focus:border-brand-600"
                                        />
                                        <button
                                          type="submit"
                                          disabled={!(subtaskDrafts[t.id] ?? "").trim()}
                                          className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-40"
                                        >
                                          Tambah
                                        </button>
                                      </form>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tampilan Mobile (HP Android): kartu klik-able dengan ubah status cepat */}
                <ul className="flex flex-col divide-y divide-slate-100 md:hidden">
                  {grp.tasks.map((t) => {
                    const editable = canEditTask(t, me, memberProjectIds);
                    const overdue = isOverdue(t, today);
                    const cl = checklistProgress(normalizeChecklist(t.checklist));
                    const pics = t.task_people.filter((p) => p.role === "pic");
                    const logSum = logsByTask?.get(t.id);
                    const recBadge = recurrenceBadgeOf?.(t) ?? null;
                    const timerState = timerStateOf?.(t.id) ?? "none";
                    const sprintLabel = t.sprint_id != null ? sprintMap.get(t.sprint_id)?.name ?? null : null;
                    const isChecked = selected.has(t.id);
                    return (
                      <li
                        key={t.id}
                        className={`flex flex-col gap-2 p-3 ${selectMode && isChecked ? "bg-brand-50/50" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            {selectMode && (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!editable}
                                onChange={() => toggleSelectTask(t.id)}
                                aria-label={`Pilih tugas ${t.title}`}
                                className="mt-1 h-4 w-4 shrink-0 accent-brand-700 disabled:opacity-30"
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => onSelectTask(t.id)}
                              className={`text-left text-sm font-semibold ${
                                t.status === "done" ? "text-slate-400 line-through" : "text-slate-900"
                              }`}
                            >
                              {t.is_priority && <span className="mr-1 text-amber-600">⚑</span>}
                              {t.title}
                            </button>
                          </div>
                          {editable ? (
                            <SearchableSelect
                              ariaLabel={`Status ${t.title}`}
                              searchable={false}
                              value={t.status}
                              onChange={(v) => handlePatch(t, { status: v as TaskStatus })}
                              options={STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[t.status]}`}
                            />
                          ) : (
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[t.status]}`}
                            >
                              {STATUS_LABEL[t.status]}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span>PIC: {pics.length ? pics.map((p) => nameOf(p.employee_id)).join(", ") : "—"}</span>
                          {t.deadline && (
                            <span className={overdue ? "font-semibold text-red-700" : ""}>
                              · {formatDate(t.deadline)}
                            </span>
                          )}
                          {cl.total > 0 && <span>· ☑ {cl.done}/{cl.total}</span>}
                          {sprintLabel && (
                            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700">
                              {sprintLabel}
                            </span>
                          )}
                          {recBadge && (
                            <button
                              type="button"
                              onClick={() => onOpenRecurrence?.(recBadge.id)}
                              className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
                            >
                              ↻ {recBadge.label}
                            </button>
                          )}
                          {logSum && (
                            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-brand-800">
                              ⏱ {formatCompactMinutes(logSum.totalMinutes)}
                            </span>
                          )}
                        </div>
                        {(onTimerClick || onOpenQuickLog) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {onTimerClick && (
                              <button
                                type="button"
                                onClick={() => onTimerClick(t)}
                                className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${
                                  timerState === "running"
                                    ? "border-brand-600 bg-brand-600 text-white"
                                    : timerState === "paused"
                                      ? "border-amber-400 bg-amber-50 text-amber-800"
                                      : "border-slate-200 bg-white text-slate-600"
                                }`}
                              >
                                {timerState === "running"
                                  ? "⏱ Aktif"
                                  : timerState === "paused"
                                    ? "⏸ Dijeda"
                                    : "▶ Timer"}
                              </button>
                            )}
                            {onOpenQuickLog && (
                              <button
                                type="button"
                                onClick={() => onOpenQuickLog(t)}
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600"
                              >
                                + Log
                              </button>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                </>) }
              </section>
              );
            })
          )}

          {/* Baris "+ Tambah Tugas" cepat ala ClickUp */}
          {canQuickAdd && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleQuickCreate(quickTitle, "not_started", () => setQuickTitle(""));
              }}
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-3.5 py-2.5 focus-within:border-brand-600 focus-within:border-solid"
            >
              <span className="text-sm font-bold text-brand-700">+</span>
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder={
                  project
                    ? `Tambah tugas cepat di "${project.name}" lalu tekan Enter...`
                    : "Tambah tugas cepat lalu tekan Enter..."
                }
                className="min-w-48 flex-1 text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
              {!project && (
                <SearchableSelect
                  ariaLabel="Pilih ruang kerja tujuan"
                  searchPlaceholder="Cari proyek…"
                  value={quickProjectId}
                  onChange={setQuickProjectId}
                  options={[
                    { value: "", label: "Pilih proyek..." },
                    ...sortedActiveProjects.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 hover:border-slate-300"
                />
              )}
              <button
                type="submit"
                disabled={pending || !quickTitle.trim() || (!project && !quickProjectId)}
                className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
              >
                {pending ? "Menyimpan..." : "Tambah Tugas"}
              </button>
            </form>
          )}
        </div>
      )}

      {/* ==================== MODE BOARD (KANBAN 4 KOLOM) ==================== */}
      {mode === "board" && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STATUS_ORDER.map((status) => {
            const colTasks = filteredTasks.filter((t) => t.status === status);
            const isDropTarget = Boolean(
              draggingTaskId && dragOverStatus === status && draggingTask?.status !== status,
            );
            return (
              <div
                key={status}
                data-kanban-status={status}
                onDragOver={(e) => {
                  if (!draggingTaskId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOverStatus !== status) setDragOverStatus(status);
                }}
                onDragEnter={(e) => {
                  if (!draggingTaskId) return;
                  e.preventDefault();
                  if (dragOverStatus !== status) setDragOverStatus(status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDragOverStatus((cur) => (cur === status ? null : cur));
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const taskId = draggingTaskId || e.dataTransfer.getData("text/plain");
                  suppressClickUntilRef.current = Date.now() + 200;
                  setDraggingTaskId(null);
                  setDragOverStatus(null);
                  if (taskId) moveTaskStatusByDrop(taskId, status);
                }}
                className={`flex flex-col gap-2 rounded-2xl border p-2.5 transition-colors ${
                  isDropTarget
                    ? "border-brand-500 bg-brand-50/60 ring-2 ring-brand-200"
                    : "border-slate-200 bg-slate-50/80"
                }`}
              >
                <div className="flex items-center justify-between px-1">
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>
                    {STATUS_LABEL[status]}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">{colTasks.length}</span>
                </div>

                {isDropTarget && (
                  <div className="rounded-xl border border-dashed border-brand-400 bg-white/80 px-2.5 py-1.5 text-center text-[11px] font-semibold text-brand-700">
                    Lepas di sini → {STATUS_LABEL[status]}
                  </div>
                )}

                <div className="flex min-h-[88px] flex-col gap-2">
                  {colTasks.length === 0 && !isDropTarget && (
                    <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white/50 px-3 py-5 text-center text-xs text-slate-400">
                      {draggingTaskId ? "Lepas kartu di sini" : "Belum ada tugas"}
                    </div>
                  )}
                  {colTasks.map((t) => {
                    const editable = canEditTask(t, me, memberProjectIds);
                    const overdue = isOverdue(t, today);
                    const cl = checklistProgress(normalizeChecklist(t.checklist));
                    const pics = t.task_people.filter((p) => p.role === "pic");
                    const logSum = logsByTask?.get(t.id);
                    const recBadge = recurrenceBadgeOf?.(t) ?? null;
                    const timerState = timerStateOf?.(t.id) ?? "none";
                    const isDragging = draggingTaskId === t.id;
                    return (
                      <article
                        key={t.id}
                        draggable={editable}
                        onDragStart={(e) => {
                          if (!editable) return;
                          if ((e.target as HTMLElement).closest("select, button, input, a")) {
                            e.preventDefault();
                            return;
                          }
                          setDraggingTaskId(t.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", t.id);
                        }}
                        onDragEnd={() => {
                          suppressClickUntilRef.current = Date.now() + 200;
                          setDraggingTaskId(null);
                          setDragOverStatus(null);
                        }}
                        onClick={(e) => {
                          if (Date.now() < suppressClickUntilRef.current) return;
                          if ((e.target as HTMLElement).closest("select, button, [data-drag-handle]")) return;
                          onSelectTask(t.id);
                        }}
                        className={`rounded-xl border bg-white p-3 shadow-xs transition ${
                          editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                        } ${
                          isDragging
                            ? "scale-[0.99] border-brand-400 opacity-45 ring-2 ring-brand-300"
                            : overdue
                              ? "border-red-200 hover:border-brand-400"
                              : "border-slate-200 hover:border-brand-400"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <p className="text-sm font-medium text-slate-900">
                            {t.is_priority && <span className="mr-1 text-amber-600">⚑</span>}
                            {t.title}
                          </p>
                          {editable && (
                            <span
                              data-drag-handle="true"
                              role="button"
                              tabIndex={-1}
                              title="Tarik kartu untuk pindah status"
                              aria-label={`Geser tugas ${t.title} untuk pindah status`}
                              onTouchStart={(e) => {
                                const touch = e.touches[0];
                                if (!touch) return;
                                setDraggingTaskId(t.id);
                                setDragOverStatus(t.status);
                                setTouchDrag({
                                  taskId: t.id,
                                  title: t.title,
                                  fromStatus: t.status,
                                  x: touch.clientX,
                                  y: touch.clientY,
                                });
                              }}
                              className="-mr-1 -mt-1 shrink-0 touch-none rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 active:bg-brand-50 active:text-brand-700"
                            >
                              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                                <circle cx="5.5" cy="3.5" r="1.2" />
                                <circle cx="10.5" cy="3.5" r="1.2" />
                                <circle cx="5.5" cy="8" r="1.2" />
                                <circle cx="10.5" cy="8" r="1.2" />
                                <circle cx="5.5" cy="12.5" r="1.2" />
                                <circle cx="10.5" cy="12.5" r="1.2" />
                              </svg>
                            </span>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-500">
                          <span className="truncate">
                            {pics.length ? pics.map((p) => nameOf(p.employee_id).split(" ")[0]).join(", ") : "Tanpa PIC"}
                          </span>
                          {t.deadline && (
                            <span className={overdue ? "font-semibold text-red-700" : ""}>{formatDate(t.deadline)}</span>
                          )}
                        </div>
                        {(cl.total > 0 || recBadge || logSum) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            {cl.total > 0 && <span>☑ {cl.done}/{cl.total}</span>}
                            {recBadge && (
                              <button
                                type="button"
                                onClick={() => onOpenRecurrence?.(recBadge.id)}
                                title={recBadge.title}
                                className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                              >
                                ↻ {recBadge.label}
                              </button>
                            )}
                            {logSum && (
                              <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-brand-800">
                                ⏱ {formatCompactMinutes(logSum.totalMinutes)}
                              </span>
                            )}
                          </div>
                        )}
                        {(onTimerClick || onOpenQuickLog) && (
                          <div className="mt-2 flex items-center gap-1">
                            {onTimerClick && (
                              <button
                                type="button"
                                onClick={() => onTimerClick(t)}
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                                  timerState === "running"
                                    ? "border-brand-600 bg-brand-600 text-white hover:bg-brand-700"
                                    : timerState === "paused"
                                      ? "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                      : "border-slate-200 bg-white text-slate-600 hover:border-brand-400 hover:text-brand-800"
                                }`}
                              >
                                {timerState === "running"
                                  ? "⏱ Aktif"
                                  : timerState === "paused"
                                    ? "⏸ Dijeda"
                                    : "▶ Timer"}
                              </button>
                            )}
                            {onOpenQuickLog && (
                              <button
                                type="button"
                                onClick={() => onOpenQuickLog(t)}
                                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:border-brand-400 hover:text-brand-800"
                              >
                                + Log
                              </button>
                            )}
                          </div>
                        )}
                        {editable && (
                          <div className="mt-2 pt-2 border-t border-slate-100">
                            <SearchableSelect
                              ariaLabel={`Pindah status ${t.title}`}
                              searchable={false}
                              value={t.status}
                              onChange={(v) => handlePatch(t, { status: v as TaskStatus })}
                              options={STATUS_ORDER.map((s) => ({ value: s, label: `→ ${STATUS_LABEL[s]}` }))}
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-slate-300"
                            />
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>

                {canQuickAdd && project && (
                  quickBoardStatus === status ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleQuickCreate(quickBoardTitle, status, () => {
                          setQuickBoardTitle("");
                          setQuickBoardStatus(null);
                        });
                      }}
                      className="flex flex-col gap-1.5 rounded-xl border border-brand-300 bg-white p-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={quickBoardTitle}
                        onChange={(e) => setQuickBoardTitle(e.target.value)}
                        placeholder="Judul tugas baru..."
                        className="rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-brand-600"
                      />
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setQuickBoardStatus(null);
                            setQuickBoardTitle("");
                          }}
                          className="rounded px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={pending || !quickBoardTitle.trim()}
                          className="rounded bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                        >
                          Tambah
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickBoardStatus(status);
                        setQuickBoardTitle("");
                      }}
                      className="rounded-xl px-2 py-1.5 text-left text-xs font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                    >
                      + Tambah tugas
                    </button>
                  )
                )}
              </div>
            );
          })}
          {touchDrag && (
            <div
              aria-hidden="true"
              style={{
                left: touchDrag.x,
                top: touchDrag.y,
                transform: "translate(-50%, -115%) rotate(1.5deg)",
              }}
              className="pointer-events-none fixed z-50 w-56 rounded-xl border-2 border-brand-500 bg-white/95 px-3 py-2 shadow-xl backdrop-blur-xs"
            >
              <p className="line-clamp-2 text-xs font-semibold text-slate-900">{touchDrag.title}</p>
              <p className="mt-0.5 text-[10px] font-medium text-brand-700">
                {dragOverStatus && dragOverStatus !== touchDrag.fromStatus
                  ? `Lepas → ${STATUS_LABEL[dragOverStatus]}`
                  : "Geser ke kolom status tujuan"}
              </p>
            </div>
          )}
        </div>
      )}

      {/* ==================== MODE BEBAN KERJA (WORKLOAD VIEW) ==================== */}
      {mode === "workload" && (
        <ProjectWorkloadView
          tasks={filteredTasks}
          allScopeTasks={tasks}
          employees={employees}
          project={project}
          projectMap={projectMap}
          logsByTask={logsByTask}
          today={today}
          meId={me.id}
          picFilter={picFilter}
          onSelectTask={onSelectTask}
        />
      )}

      {selectMode && mode === "list" && onTasksBulkUpdated && onTasksBulkDeleted && (
        <BulkBar
          selectedIds={[...selected]}
          deletableIds={selectedTasks
            .filter((t) => canDeleteTask(t, me, leadProjectIds))
            .map((t) => t.id)}
          visibleCount={selectableVisible.length}
          onSelectAll={() => setSelected(new Set(selectableVisible.map((t) => t.id)))}
          onClear={() => setSelected(new Set())}
          onExit={() => {
            setSelectMode(false);
            setSelected(new Set());
          }}
          onUpdated={(updated) => {
            onTasksBulkUpdated(updated);
            setSelected(new Set());
          }}
          onDeleted={(ids) => {
            onTasksBulkDeleted(ids);
            setSelected(new Set());
          }}
          onMessage={(m) => onNotify?.(m.text)}
          me={me}
          employees={employees}
          departments={departments}
          sprints={sprints}
          programs={sortedActiveProjects.map((p) => ({
            id: p.id,
            name: p.name,
            dept_code: p.dept_code,
            color: p.color,
            sort_order: p.sort_order,
          }))}
          activeDept={project?.dept_code ?? me.dept_code ?? ""}
        />
      )}
    </div>
  );
}
