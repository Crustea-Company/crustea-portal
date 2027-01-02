"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import SearchableSelect from "@/components/SearchableSelect";
import type { Employee } from "@/lib/auth";
import { formatDate, formatNumber } from "@/lib/format";
import {
  PROJECT_COLOR_DOT,
  PROJECT_HEALTH_LABEL,
  PROJECT_HEALTH_STYLE,
  PROJECT_PRIORITY_LABEL,
  PROJECT_PRIORITY_STYLE,
  PROJECT_TYPES,
  STAGE_LABEL,
  STAGE_STYLE,
  TYPE_LABEL,
  TYPE_SHORT,
  canCreateProjectInDept,
  canManageProject,
  isProjectLead,
  isProjectMember,
  isWorkspaceType,
  sortProjectsByPriority,
  stageLabelFor,
  stageRank,
  stagesOf,
  type AquaProject,
  type ProjectColor,
  type ProjectType,
} from "@/lib/aquaculture";
import { useWorkTimer } from "@/components/WorkTimerProvider";
import type { KpiChoice } from "@/lib/kpi-choices";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { defaultTaskLogActivity, groupLogsByTask, type TaskWorkLog } from "@/lib/task-logs";
import { FREQUENCY_SHORT_LABEL, type TaskRecurrence } from "@/lib/task-recurrence";
import type { EmployeeLite, Sprint, Task, TaskNote, TaskStatus } from "@/lib/tasks";
import ProjectTaskViews from "./ProjectTaskViews";

// Muat modal dan tab sekunder secara on-demand (hanya diunduh ketika benar-benar dibuka),
// sehingga tab "Tugas" di HP tidak perlu mengunduh ~150+ KB kode modal di kunjungan pertama.
const PeriodManagerModal = dynamic(() => import("@/app/(app)/tugas/PeriodManagerModal"), { ssr: false });
const QuickTaskLogModal = dynamic(() => import("@/app/(app)/tugas/QuickTaskLogModal"), { ssr: false });
const RecurrenceManagerModal = dynamic(() => import("@/app/(app)/tugas/RecurrenceManagerModal"), { ssr: false });
const BulkProjectMilestoneSheet = dynamic(() => import("./BulkProjectMilestoneSheet"), { ssr: false });
const ProjectOverviewTab = dynamic(() => import("./ProjectOverviewTab"), { ssr: false });
const ProjectTaskModal = dynamic(() => import("./ProjectTaskModal"), { ssr: false });
const ProjectWorkspaceModal = dynamic(() => import("./ProjectWorkspaceModal"), { ssr: false });

type ScopeView = "all" | "mine" | string; // "all", "mine", atau UUID proyek
type ProjectTab = "list" | "board" | "workload" | "overview" | "pipeline";
type AllTab = "projects" | "tasks" | "workload" | "milestones";

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const isClosedProject = (p: AquaProject) => p.stage === "completed" || p.stage === "cancelled";

export default function ProjectWorkspace({
  initialProjects,
  initialTasks,
  initialNotes,
  initialAttachmentsByTask = {},
  initialWorkLogs = [],
  initialRecurrences = [],
  recurrencesReady = true,
  holidays = [],
  kpis = [],
  incomeByProject,
  departments,
  employees,
  sprints,
  me,
  today,
  initialProjectId,
  initialTab,
  initialTaskId,
  initialPic = "",
  initialStatus = "",
  initialSprint = "",
  initialTypeFilter,
  guide,
}: {
  initialProjects: AquaProject[];
  initialTasks: Task[];
  initialNotes: TaskNote[];
  initialAttachmentsByTask?: Record<string, ModuleAttachmentRow[]>;
  initialWorkLogs?: TaskWorkLog[];
  initialRecurrences?: TaskRecurrence[];
  recurrencesReady?: boolean;
  holidays?: string[];
  kpis?: KpiChoice[];
  incomeByProject: Record<string, number>;
  departments: { code: string; name: string }[];
  employees: EmployeeLite[];
  sprints: Sprint[];
  me: Pick<Employee, "id" | "app_role" | "dept_code" | "full_name">;
  today: string;
  initialProjectId: string | null;
  initialTab: string | null;
  initialTaskId: string | null;
  initialPic?: string;
  initialStatus?: "" | TaskStatus;
  initialSprint?: string;
  initialTypeFilter: ProjectType | "";
  guide?: React.ReactNode;
}) {
  const [projects, setProjects] = useState<AquaProject[]>(initialProjects);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [notes, setNotes] = useState<TaskNote[]>(initialNotes);
  const [attachmentsByTask, setAttachmentsByTask] = useState<Record<string, ModuleAttachmentRow[]>>(initialAttachmentsByTask);
  const [sprintsState, setSprintsState] = useState<Sprint[]>(sprints);
  const [workLogs, setWorkLogs] = useState<TaskWorkLog[]>(initialWorkLogs);
  const [recurrences, setRecurrences] = useState<TaskRecurrence[]>(initialRecurrences);
  const [quickLogTask, setQuickLogTask] = useState<Task | null>(null);
  const [donePromptTask, setDonePromptTask] = useState<Task | null>(null);
  const [showRecurrenceModal, setShowRecurrenceModal] = useState(false);
  const [focusRecurrenceId, setFocusRecurrenceId] = useState<string | null>(null);
  const [showPeriodModal, setShowPeriodModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const { timer: activeTimer, start: startWorkTimer, openFinish: openFinishTimer } = useWorkTimer();

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(id);
  }, [toast]);

  // Tampilkan pemberitahuan singkat saat pengguna tanpa izin dialihkan dari /projects/baru atau /ubah.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("akses") === "ditolak") {
      setToast("Anda tidak memiliki izin untuk membuat atau mengubah proyek tersebut.");
      url.searchParams.delete("akses");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);

  const logsByTask = useMemo(() => groupLogsByTask(workLogs, me.id), [workLogs, me.id]);
  const recurrenceMap = useMemo(() => new Map(recurrences.map((r) => [r.id, r])), [recurrences]);
  const activeRecurrenceCount = useMemo(() => recurrences.filter((r) => r.is_active).length, [recurrences]);

  const timerStateOf = useCallback(
    (taskId: string): "none" | "running" | "paused" => {
      if (activeTimer?.task_id !== taskId) return "none";
      return activeTimer.running_since ? "running" : "paused";
    },
    [activeTimer],
  );

  const handleTaskTimer = useCallback(
    (t: Task) => {
      if (activeTimer?.task_id === t.id) {
        openFinishTimer();
        return;
      }
      void startWorkTimer({
        activity: defaultTaskLogActivity(t),
        taskId: t.id,
        kpiItemId: t.kpi_item_id ?? null,
      });
    },
    [activeTimer, openFinishTimer, startWorkTimer],
  );

  const recurrenceBadgeOf = useCallback(
    (t: Task): { id: string; label: string; title: string } | null => {
      if (!t.recurrence_id) return null;
      const rec = recurrenceMap.get(t.recurrence_id);
      const freqLabel = rec ? FREQUENCY_SHORT_LABEL[rec.frequency] : "Rutin";
      return {
        id: t.recurrence_id,
        label: freqLabel,
        title: rec ? `Tugas rutin (${freqLabel}): ${rec.title}` : "Tugas rutin otomatis",
      };
    },
    [recurrenceMap],
  );

  const recurrencePrograms = useMemo(
    () =>
      projects
        .filter((p) => p.stage !== "completed" && p.stage !== "cancelled")
        .map((p) => ({ id: p.id, name: p.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "id")),
    [projects],
  );

  const [selectedScope, setSelectedScope] = useState<ScopeView>(() => {
    if (initialProjectId === "semua") return "all";
    if (initialProjectId && initialProjects.some((p) => p.id === initialProjectId)) return initialProjectId;
    if (initialProjectId === "saya") return "mine";
    return "mine";
  });

  const [projectTab, setProjectTab] = useState<ProjectTab>(() => {
    if (initialTab === "board" || initialTab === "workload" || initialTab === "overview" || initialTab === "pipeline") {
      return initialTab;
    }
    return "list";
  });
  const [allTab, setAllTab] = useState<AllTab>(() => {
    if (initialTab === "tasks" || initialTab === "workload" || initialTab === "milestones") return initialTab;
    return "projects";
  });

  const [sidebarSearch, setSidebarSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [mobileGuideOpen, setMobileGuideOpen] = useState(false);
  const [mobileProjectFiltersOpen, setMobileProjectFiltersOpen] = useState(false);

  // Filter di tampilan "Daftar Proyek" (mode Semua / Proyek Saya)
  const [typeFilter, setTypeFilter] = useState<ProjectType | "">(initialTypeFilter);
  const [deptFilter, setDeptFilter] = useState("");
  const [allSearch, setAllSearch] = useState("");
  const [allViewStatus, setAllViewStatus] = useState<"active" | "closed" | "all">("active");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<AquaProject | null>(null);
  const [modalDefaultDept, setModalDefaultDept] = useState<string | null | undefined>(undefined);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(initialTaskId);

  // Sidebar kiri: otomatis hanya membuka folder departemen milik pengguna (dan folder proyek yang sedang dibuka).
  // Folder departemen lainnya otomatis ditutup agar fokus dan tidak terasa ramai.
  const [collapsedDepts, setCollapsedDepts] = useState<Set<string>>(() => {
    const openKeys = new Set<string>();
    if (me.dept_code) openKeys.add(me.dept_code);
    if (initialProjectId && initialProjectId !== "saya") {
      const initProj = initialProjects.find((p) => p.id === initialProjectId);
      if (initProj) openKeys.add(initProj.dept_code ?? "__cross__");
    }
    const collapsed = new Set<string>();
    for (const d of departments) {
      if (!openKeys.has(d.code)) collapsed.add(d.code);
    }
    if (!openKeys.has("__cross__")) collapsed.add("__cross__");
    return collapsed;
  });

  const sortedDepts = useMemo(
    () => [...departments].sort((a, b) => a.name.localeCompare(b.name, "id")),
    [departments],
  );
  const deptNameOf = useCallback(
    (code: string | null | undefined) => {
      if (!code) return "Lintas Divisi";
      return departments.find((d) => d.code === code)?.name ?? code;
    },
    [departments],
  );

  // Himpunan proyek tempat user adalah anggota / ketua (untuk canEditTask & canDeleteTask)
  const memberProjectIds = useMemo(
    () => new Set(projects.filter((p) => isProjectMember(p, me)).map((p) => p.id)),
    [projects, me],
  );
  const leadProjectIds = useMemo(
    () => new Set(projects.filter((p) => isProjectLead(p, me)).map((p) => p.id)),
    [projects, me],
  );

  // Statistik tugas per proyek
  const taskStatsByProject = useMemo(() => {
    const map = new Map<string, { open: number; done: number; total: number }>();
    for (const t of tasks) {
      if (!t.project_id) continue;
      const s = map.get(t.project_id) ?? { open: 0, done: 0, total: 0 };
      s.total++;
      if (t.status === "done") s.done++;
      else s.open++;
      map.set(t.project_id, s);
    }
    return map;
  }, [tasks]);

  const notesByTask = useMemo(() => {
    const m = new Map<string, TaskNote[]>();
    for (const n of notes) {
      const list = m.get(n.task_id);
      if (list) list.push(n);
      else m.set(n.task_id, [n]);
    }
    return m;
  }, [notes]);

  const selectedProject = useMemo(
    () => (selectedScope !== "all" && selectedScope !== "mine" ? projects.find((p) => p.id === selectedScope) ?? null : null),
    [selectedScope, projects],
  );

  // Sinkronisasi URL & riwayat browser agar tombol Back / swipe back di HP kembali ke tampilan sebelumnya
  const hasSyncedUrlRef = useRef(false);
  const isPopStateRef = useRef(false);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  useEffect(() => {
    const url = new URL(window.location.href);
    if (selectedScope === "all") {
      url.searchParams.set("proyek", "semua");
      if (allTab !== "projects") url.searchParams.set("tab", allTab);
      else url.searchParams.delete("tab");
    } else if (selectedScope === "mine") {
      url.searchParams.set("proyek", "saya");
      if (allTab !== "projects") url.searchParams.set("tab", allTab);
      else url.searchParams.delete("tab");
    } else {
      url.searchParams.set("proyek", selectedScope);
      if (projectTab !== "list") url.searchParams.set("tab", projectTab);
      else url.searchParams.delete("tab");
    }
    if (activeTaskId) url.searchParams.set("tugas", activeTaskId);
    else url.searchParams.delete("tugas");

    const nextUrl = url.pathname + url.search;
    const currentUrl = window.location.pathname + window.location.search;

    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    if (!hasSyncedUrlRef.current) {
      hasSyncedUrlRef.current = true;
      if (nextUrl !== currentUrl) {
        window.history.replaceState(null, "", nextUrl);
      }
      return;
    }
    if (nextUrl !== currentUrl) {
      window.history.pushState(null, "", nextUrl);
    }
  }, [selectedScope, projectTab, allTab, activeTaskId]);

  useEffect(() => {
    const handlePopState = () => {
      isPopStateRef.current = true;
      const params = new URLSearchParams(window.location.search);
      const proyekParam = params.get("proyek");
      const tabParam = params.get("tab");
      const tugasParam = params.get("tugas");

      let nextScope: ScopeView = "all";
      if (proyekParam === "saya") {
        nextScope = "mine";
      } else if (proyekParam && projectsRef.current.some((p) => p.id === proyekParam)) {
        nextScope = proyekParam;
      } else if (!proyekParam) {
        nextScope = "all";
      }

      setSelectedScope(nextScope);
      if (nextScope === "all" || nextScope === "mine") {
        if (tabParam === "tasks" || tabParam === "workload" || tabParam === "milestones") {
          setAllTab(tabParam);
        } else {
          setAllTab("projects");
        }
      } else {
        if (tabParam === "board" || tabParam === "workload" || tabParam === "overview" || tabParam === "pipeline") {
          setProjectTab(tabParam);
        } else {
          setProjectTab("list");
        }
      }
      setActiveTaskId(tugasParam || null);
      setMobileNavOpen(false);
      setMobileMoreOpen(false);
      setMobileGuideOpen(false);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const selectProject = (id: ScopeView) => {
    setSelectedScope(id);
    setMobileNavOpen(false);
    if (id !== "all" && id !== "mine") {
      const p = projects.find((x) => x.id === id);
      if (p) {
        // Pastikan folder departemen dari proyek yang dipilih terbuka di sidebar.
        const folderKey = p.dept_code ?? "__cross__";
        setCollapsedDepts((cur) => {
          if (!cur.has(folderKey)) return cur;
          const next = new Set(cur);
          next.delete(folderKey);
          return next;
        });
        if (isWorkspaceType(p.type) && projectTab === "pipeline") {
          setProjectTab("list");
        }
      }
    }
  };

  // Kelompokkan proyek untuk Sidebar Kiri (per Departemen A-Z + Lintas Divisi)
  const sidebarGroups = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    const visible = projects.filter((p) => {
      if (!showArchived && isClosedProject(p)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.number ?? "").toLowerCase().includes(q)) return false;
      return true;
    });

    const groups: { code: string | null; key: string; label: string; items: AquaProject[] }[] = [];
    for (const d of sortedDepts) {
      const items = sortProjectsByPriority(visible.filter((p) => p.dept_code === d.code));
      if (items.length > 0 || d.code === me.dept_code || !q) {
        groups.push({ code: d.code, key: d.code, label: d.name, items });
      }
    }
    const crossItems = sortProjectsByPriority(visible.filter((p) => !p.dept_code));
    groups.push({ code: null, key: "__cross__", label: "Lintas Divisi", items: crossItems });

    // Jika sedang mencari, sembunyikan folder yang kosong
    return q ? groups.filter((g) => g.items.length > 0) : groups;
  }, [projects, sortedDepts, sidebarSearch, showArchived, me.dept_code]);

  const archivedCount = useMemo(() => projects.filter(isClosedProject).length, [projects]);
  const myProjects = useMemo(() => projects.filter((p) => memberProjectIds.has(p.id)), [projects, memberProjectIds]);

  const totalOpenTasksAll = useMemo(() => tasks.filter((t) => t.status !== "done").length, [tasks]);
  const totalOpenTasksMine = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.status !== "done" &&
          ((t.project_id != null && memberProjectIds.has(t.project_id)) ||
            t.task_people.some((p) => p.employee_id === me.id)),
      ).length,
    [tasks, memberProjectIds, me.id],
  );

  // Tugas yang ditampilkan untuk scope aktif
  const scopedTasks = useMemo(() => {
    if (selectedProject) return tasks.filter((t) => t.project_id === selectedProject.id);
    if (selectedScope === "mine") {
      return tasks.filter(
        (t) =>
          (t.project_id != null && memberProjectIds.has(t.project_id)) ||
          t.task_people.some((p) => p.employee_id === me.id),
      );
    }
    return tasks;
  }, [tasks, selectedProject, selectedScope, memberProjectIds, me.id]);

  // Proyek yang ditampilkan di tab "Daftar Proyek" (mode Semua / Proyek Saya)
  const overviewProjects = useMemo(() => {
    const base = selectedScope === "mine" ? myProjects : projects;
    const q = allSearch.trim().toLowerCase();
    return sortProjectsByPriority(
      base.filter((p) => {
        if (allViewStatus === "active" && isClosedProject(p)) return false;
        if (allViewStatus === "closed" && !isClosedProject(p)) return false;
        if (typeFilter && p.type !== typeFilter) return false;
        if (deptFilter === "__cross__" && p.dept_code !== null) return false;
        if (deptFilter && deptFilter !== "__cross__" && p.dept_code !== deptFilter) return false;
        if (q) {
          const hay = `${p.name} ${p.number} ${p.partner ?? ""} ${p.location ?? ""} ${p.category ?? ""} ${p.pic?.full_name ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    );
  }, [projects, myProjects, selectedScope, allViewStatus, typeFilter, deptFilter, allSearch]);

  // Kalender Milestone 90 Hari (dari semua proyek aktif di scope ini)
  const upcomingMilestonesByMonth = useMemo(() => {
    const base = (selectedScope === "mine" ? myProjects : projects).filter((p) => !isClosedProject(p));
    const list = base
      .flatMap((p) =>
        (p.project_milestones ?? [])
          .filter((m) => !m.done_at && m.due_date && daysBetween(today, m.due_date) <= 90)
          .map((m) => ({ ...m, project: p })),
      )
      .sort((a, b) => a.due_date!.localeCompare(b.due_date!));

    const byMonth = new Map<string, typeof list>();
    for (const m of list) {
      const key =
        m.due_date! < today
          ? "Terlambat"
          : new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(
              new Date(`${m.due_date}T00:00:00Z`),
            );
      byMonth.set(key, [...(byMonth.get(key) ?? []), m]);
    }
    return byMonth;
  }, [projects, myProjects, selectedScope, today]);

  const activeTask = useMemo(
    () => (activeTaskId ? tasks.find((t) => t.id === activeTaskId) ?? null : null),
    [activeTaskId, tasks],
  );

  const openNewModal = (dept?: string | null) => {
    setEditingProject(null);
    setModalDefaultDept(dept);
    setModalOpen(true);
  };

  const openEditModal = (p: AquaProject) => {
    setEditingProject(p);
    setModalDefaultDept(undefined);
    setModalOpen(true);
  };

  const canCreateAnyProject = useMemo(
    () => canCreateProjectInDept(null, me) || departments.some((d) => canCreateProjectInDept(d.code, me)),
    [departments, me],
  );

  const canQuickAddInCurrentScope = selectedProject
    ? isProjectMember(selectedProject, me) ||
      canManageProject(selectedProject, me) ||
      (selectedProject.dept_code !== null && selectedProject.dept_code === me.dept_code)
    : true;

  // Konten Sidebar (dipakai baik di desktop kiri maupun drawer mobile)
  const sidebarContent = (
    <div className="flex h-full flex-col gap-3">
      {canCreateAnyProject && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openNewModal(undefined)}
            className="flex-1 rounded-xl bg-brand-700 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-800"
          >
            + Buat Ruang Kerja / Proyek
          </button>
        </div>
      )}

      <input
        type="search"
        value={sidebarSearch}
        onChange={(e) => setSidebarSearch(e.target.value)}
        placeholder="Cari ruang kerja..."
        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-brand-600 focus:bg-white"
      />

      {/* Pintasan Atas ala ClickUp */}
      <nav aria-label="Ringkasan ruang kerja" className="flex flex-col gap-0.5">
        <button
          type="button"
          onClick={() => selectProject("all")}
          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
            selectedScope === "all"
              ? "bg-brand-50 font-semibold text-brand-900"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span className="truncate">Semua Proyek &amp; Tugas</span>
          <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-700">
            {totalOpenTasksAll}
          </span>
        </button>
        <button
          type="button"
          onClick={() => selectProject("mine")}
          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
            selectedScope === "mine"
              ? "bg-brand-50 font-semibold text-brand-900"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span className="truncate">Proyek Saya ({myProjects.filter((p) => !isClosedProject(p)).length})</span>
          <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-700">
            {totalOpenTasksMine}
          </span>
        </button>
      </nav>

      <div className="h-px bg-slate-200" />

      {sidebarGroups.length > 1 && !sidebarSearch.trim() && (() => {
        const allOpen = sidebarGroups.every((g) => !collapsedDepts.has(g.key));
        return (
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Departemen
            </span>
            <button
              type="button"
              onClick={() =>
                setCollapsedDepts(allOpen ? new Set(sidebarGroups.map((g) => g.key)) : new Set())
              }
              className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition-colors hover:bg-slate-100 hover:text-brand-800"
            >
              {allOpen ? "Lipat semua" : "Buka semua"}
            </button>
          </div>
        );
      })()}

      {/* Daftar Space Departemen -> Proyek/Program */}
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
        {sidebarGroups.map((g) => {
          const searching = sidebarSearch.trim().length > 0;
          const isCollapsed = !searching && collapsedDepts.has(g.key);
          const canAddHere = canCreateProjectInDept(g.code, me);
          return (
            <div key={g.key} className="flex flex-col gap-0.5">
              <div className="group flex items-center justify-between gap-1 px-1 py-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedDepts((cur) => {
                      const next = new Set(cur);
                      if (next.has(g.key)) next.delete(g.key);
                      else next.add(g.key);
                      return next;
                    })
                  }
                  aria-expanded={!isCollapsed}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-800"
                >
                  <span className={`inline-block text-[10px] transition-transform ${isCollapsed ? "" : "rotate-90"}`}>
                    ▸
                  </span>
                  <span className="truncate">{g.label}</span>
                  <span className="font-normal text-slate-400">({g.items.length})</span>
                </button>
                {canAddHere && (
                  <button
                    type="button"
                    onClick={() => openNewModal(g.code)}
                    title={`Buat ruang kerja baru di ${g.label}`}
                    className="rounded px-1.5 py-0.5 text-xs font-bold text-slate-400 opacity-70 hover:bg-slate-200/70 hover:text-slate-900 group-hover:opacity-100"
                  >
                    +
                  </button>
                )}
              </div>

              {!isCollapsed && (
                <ul className="flex flex-col gap-0.5 pl-1.5">
                  {g.items.length === 0 ? (
                    <li className="px-2 py-1 text-[11px] italic text-slate-400">Belum ada proyek aktif</li>
                  ) : (
                    g.items.map((p) => {
                      const stat = taskStatsByProject.get(p.id);
                      const openCount = stat?.open ?? 0;
                      const active = selectedScope === p.id;
                      const closed = isClosedProject(p);
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            onClick={() => selectProject(p.id)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                              active
                                ? "bg-brand-100/80 font-semibold text-brand-900"
                                : closed
                                  ? "text-slate-400 hover:bg-slate-100"
                                  : "text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  PROJECT_COLOR_DOT[(p.color as ProjectColor) ?? "brand"]
                                }`}
                              />
                              <span className="truncate">{p.name}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              {!isWorkspaceType(p.type) && (
                                <span className="rounded bg-slate-100 px-1 py-0.5 text-[9px] font-semibold uppercase text-slate-500">
                                  {TYPE_SHORT[p.type]}
                                </span>
                              )}
                              {openCount > 0 && (
                                <span
                                  className={`min-w-4 text-right text-[11px] font-semibold tabular-nums ${
                                    active ? "text-brand-800" : "text-slate-500"
                                  }`}
                                >
                                  {openCount}
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {archivedCount > 0 && (
        <div className="border-t border-slate-200 pt-2">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="w-full rounded-lg px-2 py-1 text-left text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            {showArchived ? "Sembunyikan selesai & batal" : `Tampilkan selesai & batal (${archivedCount})`}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 px-4 py-5 lg:flex-row lg:items-start lg:gap-5">
      {/* Pemilih Ruang Kerja khusus Mobile (HP Android) — ringkas, tanpa duplikasi header */}
      <div className="flex items-center justify-between gap-1.5 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs lg:hidden">
        <button
          type="button"
          aria-expanded={mobileNavOpen}
          onClick={() => {
            setMobileNavOpen((v) => !v);
            setMobileMoreOpen(false);
            setMobileGuideOpen(false);
          }}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-1 py-0.5 text-left transition-colors hover:bg-slate-50"
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-brand-200 bg-brand-50 text-brand-800"
            aria-hidden
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.1}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m7 15 5 5 5-5" />
              <path d="m7 9 5-5 5 5" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium text-slate-500">
              {selectedProject ? deptNameOf(selectedProject.dept_code) : "Pilih ruang kerja"}
            </p>
            <p className="truncate text-sm font-bold text-slate-900">
              {selectedProject
                ? selectedProject.name
                : selectedScope === "mine"
                  ? "Proyek Saya"
                  : "Semua Proyek & Tugas"}
            </p>
          </div>
          <svg
            viewBox="0 0 24 24"
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
              mobileNavOpen ? "rotate-180 text-brand-700" : ""
            }`}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          {!selectedProject && guide && (
            <button
              type="button"
              aria-label="Panduan Proyek & Program"
              aria-expanded={mobileGuideOpen}
              onClick={() => {
                setMobileGuideOpen((v) => !v);
                setMobileMoreOpen(false);
                setMobileNavOpen(false);
              }}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold transition ${
                mobileGuideOpen
                  ? "border-brand-400 bg-brand-50 text-brand-800"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              ?
            </button>
          )}
          <button
            type="button"
            aria-label="Menu tambahan"
            aria-expanded={mobileMoreOpen}
            onClick={() => {
              setMobileMoreOpen((v) => !v);
              setMobileGuideOpen(false);
              setMobileNavOpen(false);
            }}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-sm font-bold transition ${
              mobileMoreOpen
                ? "border-brand-400 bg-brand-50 text-brand-800"
                : "border-slate-200 bg-white text-slate-600"
            }`}
          >
            ⋯
          </button>
          {canCreateAnyProject && (
            <button
              type="button"
              onClick={() => openNewModal(undefined)}
              className="h-8 rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white"
            >
              + Baru
            </button>
          )}
        </div>
      </div>

      {mobileMoreOpen && (
        <div className="anim-pop-in flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-sm lg:hidden">
          <button
            type="button"
            onClick={() => {
              setMobileMoreOpen(false);
              setFocusRecurrenceId(null);
              setShowRecurrenceModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700"
          >
            <span>↻ Tugas Rutin</span>
            {activeRecurrenceCount > 0 && (
              <span className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold text-brand-800">
                {activeRecurrenceCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMoreOpen(false);
              setShowPeriodModal(true);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700"
          >
            Periode
          </button>
          <Link
            href="/projects/dashboard"
            onClick={() => setMobileMoreOpen(false)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700"
          >
            Dashboard Realisasi
          </Link>
        </div>
      )}

      {mobileGuideOpen && !selectedProject && guide && (
        <div className="anim-pop-in lg:hidden">{guide}</div>
      )}

      {mobileNavOpen && (
        <div className="anim-pop-in rounded-2xl border border-slate-200 bg-white p-3 shadow-md lg:hidden">
          {sidebarContent}
        </div>
      )}

      {/* Sidebar Kiri Desktop (sticky & scrollable ala ClickUp) */}
      <aside className="hidden lg:sticky lg:top-20 lg:flex lg:h-[calc(100dvh-6.5rem)] lg:w-68 lg:shrink-0 lg:flex-col lg:rounded-2xl lg:border lg:border-slate-200 lg:bg-white lg:p-3.5 lg:shadow-xs">
        {sidebarContent}
      </aside>

      {/* ==================== PANEL KANAN (AREA KERJA UTAMA) ==================== */}
      <main
        key={selectedProject ? `proj-${selectedProject.id}` : `scope-${selectedScope}`}
        className="anim-page-in flex min-w-0 flex-1 flex-col gap-4"
      >
        {toast && (
          <div className="anim-pop-in flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-medium text-brand-900">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="rounded px-1.5 py-0.5 text-brand-700 hover:bg-brand-100"
              aria-label="Tutup notifikasi"
            >
              ✕
            </button>
          </div>
        )}
        {selectedProject ? (
          /* -------------------- MODE PROYEK / RUANG KERJA TERPILIH -------------------- */
          <>
            {/* Header Proyek + Breadcrumb ala ClickUp */}
            <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <button
                      type="button"
                      onClick={() => {
                        setDeptFilter(selectedProject.dept_code ?? "__cross__");
                        selectProject("all");
                      }}
                      className="font-semibold text-slate-600 hover:text-brand-700 hover:underline"
                    >
                      {deptNameOf(selectedProject.dept_code)}
                    </button>
                    <span>/</span>
                    <span className="font-mono text-slate-500">{selectedProject.number}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {TYPE_LABEL[selectedProject.type]}
                      {selectedProject.category ? ` · ${selectedProject.category}` : ""}
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span
                      className={`h-3 w-3 shrink-0 rounded-full ${
                        PROJECT_COLOR_DOT[(selectedProject.color as ProjectColor) ?? "brand"]
                      }`}
                    />
                    <h1 className="text-xl font-bold text-slate-900">{selectedProject.name}</h1>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STAGE_STYLE[selectedProject.stage]}`}
                    >
                      {stageLabelFor(selectedProject.type, selectedProject.stage)}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        PROJECT_HEALTH_STYLE[selectedProject.health ?? "on_track"]
                      }`}
                    >
                      {PROJECT_HEALTH_LABEL[selectedProject.health ?? "on_track"]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        PROJECT_PRIORITY_STYLE[selectedProject.priority ?? 2]
                      }`}
                    >
                      Prioritas {PROJECT_PRIORITY_LABEL[selectedProject.priority ?? 2]}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-slate-500">
                    PIC {selectedProject.pic?.full_name ?? "-"} ·{" "}
                    {(selectedProject.project_members ?? []).length} anggota tim ·{" "}
                    {taskStatsByProject.get(selectedProject.id)?.done ?? 0}/
                    {taskStatsByProject.get(selectedProject.id)?.total ?? 0} tugas selesai
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFocusRecurrenceId(null);
                      setShowRecurrenceModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="Kelola jadwal tugas rutin otomatis"
                  >
                    <span>↻ Tugas Rutin</span>
                    {activeRecurrenceCount > 0 && (
                      <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-800">
                        {activeRecurrenceCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPeriodModal(true)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="Kelola periode bi-weekly"
                  >
                    Periode
                  </button>
                  {canManageProject(selectedProject, me) && (
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedProject)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      ⚙ Pengaturan &amp; Tim
                    </button>
                  )}
                  {!isWorkspaceType(selectedProject.type) && (
                    <>
                      <Link
                        href={`/projects/${selectedProject.id}`}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Detail Pipeline &amp; RAB ↗
                      </Link>
                      {selectedProject.stage !== "cancelled" && (
                        <Link
                          href={`/projects/dashboard?proyek=${selectedProject.id}`}
                          className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                        >
                          Dashboard Realisasi →
                        </Link>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Tab Bar 1 Baris (ARIA tablist, garis bawah border-b-2 sesuai WCAG & Modern Web Guidance) */}
              <div
                role="tablist"
                aria-label="Tampilan ruang kerja"
                className="-mb-4 flex gap-1 overflow-x-auto border-t border-slate-100 pt-1"
              >
                {(
                  [
                    {
                      key: "list",
                      label: `Daftar Tugas (${scopedTasks.length})`,
                    },
                    {
                      key: "board",
                      label: "Board",
                    },
                    {
                      key: "workload",
                      label: "Beban Kerja",
                    },
                    {
                      key: "overview",
                      label: `Ringkasan & Milestone (${(selectedProject.project_milestones ?? []).length})`,
                    },
                    ...(!isWorkspaceType(selectedProject.type)
                      ? [{ key: "pipeline", label: "Pipeline & Keuangan" }]
                      : []),
                  ] as { key: ProjectTab; label: string }[]
                ).map((t) => {
                  const selected = projectTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setProjectTab(t.key)}
                      className={`shrink-0 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                        selected
                          ? "border-brand-700 text-brand-800"
                          : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </header>

            {/* Isi Tab Proyek */}
            {(projectTab === "list" || projectTab === "board" || projectTab === "workload") && (
              <ProjectTaskViews
                mode={projectTab}
                project={selectedProject}
                projects={projects}
                tasks={scopedTasks}
                notesByTask={notesByTask}
                logsByTask={logsByTask}
                recurrenceBadgeOf={recurrenceBadgeOf}
                timerStateOf={timerStateOf}
                sprints={sprintsState}
                departments={departments}
                kpis={kpis}
                employees={employees}
                me={me}
                today={today}
                memberProjectIds={memberProjectIds}
                leadProjectIds={leadProjectIds}
                initialPicFilter={initialPic}
                initialStatusFilter={initialStatus}
                initialSprintFilter={initialSprint}
                canQuickAdd={canQuickAddInCurrentScope}
                onSelectTask={(id) => setActiveTaskId(id)}
                onTaskCreated={(t) => setTasks((cur) => [t, ...cur])}
                onTaskUpdated={(t) => setTasks((cur) => cur.map((x) => (x.id === t.id ? t : x)))}
                onTasksBulkUpdated={(updated) => {
                  const byId = new Map(updated.map((x) => [x.id, x]));
                  setTasks((cur) => cur.map((x) => byId.get(x.id) ?? x));
                }}
                onTasksBulkDeleted={(ids) => {
                  const drop = new Set(ids);
                  setTasks((cur) => cur.filter((x) => !drop.has(x.id)));
                }}
                onNotify={(msg) => setToast(msg)}
                onTimerClick={handleTaskTimer}
                onOpenQuickLog={(t) => {
                  setQuickLogTask(t);
                  setDonePromptTask(null);
                }}
                onOpenRecurrence={(recId) => {
                  setFocusRecurrenceId(recId);
                  setShowRecurrenceModal(true);
                }}
                onTaskMarkedDone={(t) => setDonePromptTask(t)}
              />
            )}

            {projectTab === "overview" && (
              <ProjectOverviewTab
                project={selectedProject}
                employees={employees}
                me={me}
                today={today}
                onProjectUpdated={(updated) =>
                  setProjects((cur) => cur.map((x) => (x.id === updated.id ? updated : x)))
                }
                onOpenSettings={() => openEditModal(selectedProject)}
              />
            )}

            {projectTab === "pipeline" && !isWorkspaceType(selectedProject.type) && (
              <CollapsibleCard
                title="Ringkasan Pipeline & Keuangan"
                titleClassName="text-base font-bold text-slate-900"
                subtitle={
                  <>
                    Tahap saat ini: <b>{STAGE_LABEL[selectedProject.stage]}</b> · sejak{" "}
                    {formatDate(selectedProject.stage_since.slice(0, 10))}
                  </>
                }
                actions={
                  <>
                    <Link
                      href={`/projects/${selectedProject.id}`}
                      className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
                    >
                      Kelola Tahap, RAB, Kontrak &amp; Lampiran →
                    </Link>
                    {selectedProject.stage !== "cancelled" && (
                      <Link
                        href={`/projects/dashboard?proyek=${selectedProject.id}`}
                        className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Buka Dashboard Realisasi
                      </Link>
                    )}
                  </>
                }
                bodyClassName="flex flex-col gap-4"
              >
                <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Tahap proyek">
                  {stagesOf(selectedProject.type).map((s) => {
                    const reached =
                      selectedProject.stage !== "cancelled" && stageRank(s) <= stageRank(selectedProject.stage);
                    return (
                      <li
                        key={s}
                        title={STAGE_LABEL[s]}
                        className={`h-2.5 min-w-8 flex-1 rounded-full ${reached ? "bg-brand-600" : "bg-slate-200"}`}
                      />
                    );
                  })}
                </ol>

                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">
                      {selectedProject.contract_value !== null ? "Nilai Kontrak" : "Perkiraan Nilai"}
                    </dt>
                    <dd className="mt-0.5 text-lg font-bold tabular-nums text-brand-800">
                      {rp(selectedProject.contract_value ?? selectedProject.estimated_value)}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">
                      {selectedProject.type === "aquagrowth" ? "Modal Investor Masuk" : "Dana Masuk (Lunas)"}
                    </dt>
                    <dd className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                      {rp(incomeByProject[selectedProject.id] ?? 0)}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">Mitra &amp; Lokasi</dt>
                    <dd className="mt-0.5 text-sm font-medium text-slate-800">
                      {selectedProject.partner || "-"}
                      {selectedProject.location ? ` · ${selectedProject.location}` : ""}
                    </dd>
                  </div>
                </dl>
              </CollapsibleCard>
            )}
          </>
        ) : (
          /* -------------------- MODE SEMUA PROYEK / PROYEK SAYA -------------------- */
          <>
            <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-1.5 shadow-xs lg:p-4">
              <div className="hidden flex-wrap items-end justify-between gap-3 lg:flex">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">
                    Proyek &amp; Program
                  </p>
                  <h1 className="text-2xl font-bold text-slate-900">
                    {selectedScope === "mine" ? "Proyek Saya" : "Semua Proyek & Ruang Kerja"}
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Pilih ruang kerja di sebelah kiri untuk mengelola tugas tim secara langsung, atau buat ruang kerja baru per lini bisnis.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFocusRecurrenceId(null);
                      setShowRecurrenceModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="Kelola jadwal tugas rutin otomatis"
                  >
                    <span>↻ Tugas Rutin</span>
                    {activeRecurrenceCount > 0 && (
                      <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-800">
                        {activeRecurrenceCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPeriodModal(true)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    title="Kelola periode bi-weekly"
                  >
                    Periode
                  </button>
                  <Link
                    href="/projects/dashboard"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Dashboard Realisasi
                  </Link>
                  <button
                    type="button"
                    onClick={() => openNewModal(undefined)}
                    className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
                  >
                    + Buat Ruang Kerja / Proyek
                  </button>
                </div>
              </div>

              <div
                role="tablist"
                aria-label="Tampilan semua proyek"
                className="-mb-1.5 flex gap-1 overflow-x-auto lg:-mb-4 lg:border-t lg:border-slate-100 lg:pt-1"
              >
                {(
                  [
                    { key: "projects", label: `Daftar Proyek (${overviewProjects.length})` },
                    { key: "tasks", label: `Semua Tugas (${scopedTasks.length})` },
                    { key: "workload", label: "Beban Kerja" },
                    { key: "milestones", label: "Kalender Milestone (90 Hari)" },
                  ] as { key: AllTab; label: string }[]
                ).map((t) => {
                  const selected = allTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setAllTab(t.key)}
                      className={`shrink-0 border-b-2 px-3 py-2 text-xs font-semibold transition lg:px-3.5 lg:py-2.5 ${
                        selected
                          ? "border-brand-700 text-brand-800"
                          : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </header>

            <div className="hidden lg:block">{guide}</div>

            {/* Tab 1: Daftar Proyek (kartu klik-able) */}
            {allTab === "projects" && (
              <div className="anim-page-in flex flex-col gap-3">
                {(() => {
                  const activeProjectFilterCount =
                    (deptFilter ? 1 : 0) + (typeFilter ? 1 : 0) + (allViewStatus !== "active" ? 1 : 0);
                  return (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                      <input
                        type="search"
                        value={allSearch}
                        onChange={(e) => setAllSearch(e.target.value)}
                        placeholder="Cari nama proyek, kode, mitra, PIC..."
                        className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs outline-none focus:border-brand-600 focus:bg-white md:min-w-44"
                      />
                      <button
                        type="button"
                        aria-expanded={mobileProjectFiltersOpen}
                        onClick={() => setMobileProjectFiltersOpen((v) => !v)}
                        className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 font-medium transition md:hidden ${
                          mobileProjectFiltersOpen || activeProjectFilterCount > 0
                            ? "border-brand-400 bg-brand-50 text-brand-800"
                            : "border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        Filter{activeProjectFilterCount > 0 ? ` (${activeProjectFilterCount})` : ""}
                      </button>
                      <div
                        className={`${
                          mobileProjectFiltersOpen
                            ? "anim-pop-in flex w-full flex-wrap items-center gap-2 border-t border-slate-100 pt-2"
                            : "hidden"
                        } md:contents`}
                      >
                        <SearchableSelect
                          ariaLabel="Filter departemen"
                          searchPlaceholder="Cari departemen…"
                          value={deptFilter}
                          onChange={setDeptFilter}
                          options={[
                            { value: "", label: "Semua Departemen" },
                            { value: "__cross__", label: "Lintas Divisi" },
                            ...sortedDepts.map((d) => ({ value: d.code, label: d.name })),
                          ]}
                          className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:border-slate-300 md:flex-none"
                        />
                        <SearchableSelect
                          ariaLabel="Filter jenis proyek"
                          searchable={false}
                          value={typeFilter}
                          onChange={(v) => setTypeFilter(v as ProjectType | "")}
                          options={[
                            { value: "", label: "Semua Jenis" },
                            ...[...PROJECT_TYPES]
                              .sort((a, b) => TYPE_LABEL[a].localeCompare(TYPE_LABEL[b], "id"))
                              .map((t) => ({ value: t, label: TYPE_LABEL[t] })),
                          ]}
                          className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:border-slate-300 md:flex-none"
                        />
                        <SearchableSelect
                          ariaLabel="Filter status proyek"
                          searchable={false}
                          value={allViewStatus}
                          onChange={(v) => setAllViewStatus(v as "active" | "closed" | "all")}
                          options={[
                            { value: "active", label: "Aktif" },
                            { value: "closed", label: "Selesai & Batal" },
                            { value: "all", label: "Semua" },
                          ]}
                          className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 hover:border-slate-300"
                        />
                      </div>
                    </div>
                  );
                })()}

                {overviewProjects.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
                    Tidak ada proyek atau ruang kerja yang sesuai filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {overviewProjects.map((p) => {
                      const ts = taskStatsByProject.get(p.id);
                      const ms = p.project_milestones ?? [];
                      const msDone = ms.filter((m) => m.done_at).length;
                      const income = incomeByProject[p.id] ?? 0;
                      return (
                        <article
                          key={p.id}
                          onClick={() => selectProject(p.id)}
                          className="group flex cursor-pointer flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-brand-400 hover:shadow-md"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                <span
                                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                    PROJECT_COLOR_DOT[(p.color as ProjectColor) ?? "brand"]
                                  }`}
                                />
                                <span className="font-semibold text-slate-600">{deptNameOf(p.dept_code)}</span>
                                <span>·</span>
                                <span className="font-mono">{p.number}</span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                                  {TYPE_SHORT[p.type]}
                                </span>
                              </div>
                              <h2 className="mt-1 truncate text-base font-bold text-slate-900 group-hover:text-brand-800">
                                {p.name}
                              </h2>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STAGE_STYLE[p.stage]}`}
                            >
                              {stageLabelFor(p.type, p.stage)}
                            </span>
                          </div>

                          {p.description && (
                            <p className="line-clamp-2 text-xs text-slate-600">{p.description}</p>
                          )}

                          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  PROJECT_PRIORITY_STYLE[p.priority ?? 2]
                                }`}
                              >
                                {PROJECT_PRIORITY_LABEL[p.priority ?? 2]}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  PROJECT_HEALTH_STYLE[p.health ?? "on_track"]
                                }`}
                              >
                                {PROJECT_HEALTH_LABEL[p.health ?? "on_track"]}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 tabular-nums text-[11px] text-slate-500">
                              <span>
                                Tugas: <b className="text-slate-800">{ts?.done ?? 0}/{ts?.total ?? 0}</b>
                              </span>
                              {ms.length > 0 && (
                                <span>
                                  Milestone: <b className="text-slate-800">{msDone}/{ms.length}</b>
                                </span>
                              )}
                              {!isWorkspaceType(p.type) && income > 0 && (
                                <span className="font-semibold text-brand-700">{rp(income)}</span>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2 & 3: Semua Tugas / Beban Kerja Lintas Proyek */}
            {(allTab === "tasks" || allTab === "workload") && (
              <ProjectTaskViews
                mode={allTab === "workload" ? "workload" : "list"}
                project={null}
                projects={projects}
                tasks={scopedTasks}
                notesByTask={notesByTask}
                logsByTask={logsByTask}
                recurrenceBadgeOf={recurrenceBadgeOf}
                timerStateOf={timerStateOf}
                sprints={sprintsState}
                departments={departments}
                kpis={kpis}
                employees={employees}
                me={me}
                today={today}
                memberProjectIds={memberProjectIds}
                leadProjectIds={leadProjectIds}
                initialPicFilter={initialPic}
                initialStatusFilter={initialStatus}
                initialSprintFilter={initialSprint}
                canQuickAdd={true}
                onSelectTask={(id) => setActiveTaskId(id)}
                onTaskCreated={(t) => setTasks((cur) => [t, ...cur])}
                onTaskUpdated={(t) => setTasks((cur) => cur.map((x) => (x.id === t.id ? t : x)))}
                onTasksBulkUpdated={(updated) => {
                  const byId = new Map(updated.map((x) => [x.id, x]));
                  setTasks((cur) => cur.map((x) => byId.get(x.id) ?? x));
                }}
                onTasksBulkDeleted={(ids) => {
                  const drop = new Set(ids);
                  setTasks((cur) => cur.filter((x) => !drop.has(x.id)));
                }}
                onNotify={(msg) => setToast(msg)}
                onTimerClick={handleTaskTimer}
                onOpenQuickLog={(t) => {
                  setQuickLogTask(t);
                  setDonePromptTask(null);
                }}
                onOpenRecurrence={(recId) => {
                  setFocusRecurrenceId(recId);
                  setShowRecurrenceModal(true);
                }}
                onTaskMarkedDone={(t) => setDonePromptTask(t)}
              />
            )}

            {/* Tab 3: Kalender Milestone 90 Hari + Excel Massal */}
            {allTab === "milestones" && (
              <CollapsibleCard
                title="Kalender Milestone (90 Hari ke Depan)"
                titleClassName="text-base font-bold text-slate-900"
                subtitle="Milestone yang terlambat dan jatuh tempo dalam 90 hari dari seluruh proyek aktif."
                bodyClassName="flex flex-col gap-4"
              >
                <details className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-medium text-slate-700">
                    Ubah milestone banyak proyek lewat Excel
                  </summary>
                  <div className="mt-2">
                    <BulkProjectMilestoneSheet
                      rows={projects.flatMap((p) =>
                        (p.project_milestones ?? []).map((m) => ({
                          m,
                          programId: p.id,
                          programName: p.name,
                        })),
                      )}
                      ctx={{
                        programs: projects.map((p) => ({ id: p.id, name: p.name })),
                        employees: employees.filter((e) => e.is_active),
                      }}
                      exportedBy={me.full_name}
                      fileName="milestone-proyek.xlsx"
                    />
                  </div>
                </details>

                {upcomingMilestonesByMonth.size === 0 ? (
                  <p className="text-sm text-slate-500">Belum ada milestone bertanggal dalam 90 hari ke depan.</p>
                ) : (
                  [...upcomingMilestonesByMonth.entries()].map(([month, ms]) => (
                    <div key={month}>
                      <p
                        className={`text-xs font-bold uppercase tracking-wide ${
                          month === "Terlambat" ? "text-red-700" : "text-slate-500"
                        }`}
                      >
                        {month}
                      </p>
                      <ul className="mt-1 flex flex-col divide-y divide-slate-100">
                        {ms.map((m) => (
                          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                            <span>
                              <b>{formatDate(m.due_date)}</b> · {m.title}
                              {m.pic?.full_name && <span className="text-slate-500"> · {m.pic.full_name}</span>}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                selectProject(m.project.id);
                                setProjectTab("overview");
                              }}
                              className="text-xs font-semibold text-brand-700 hover:underline"
                            >
                              {m.project.name} →
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                )}
              </CollapsibleCard>
            )}
          </>
        )}
      </main>

      {/* Modal Buat / Pengaturan Ruang Kerja & Tim */}
      {modalOpen && (
        <ProjectWorkspaceModal
          open={modalOpen}
          project={editingProject}
          defaultDeptCode={modalDefaultDept}
          me={me}
          departments={departments}
          employees={employees}
          onClose={() => setModalOpen(false)}
          onSaved={(saved, isNew) => {
            setProjects((cur) => (isNew ? [saved, ...cur] : cur.map((x) => (x.id === saved.id ? saved : x))));
            selectProject(saved.id);
          }}
          onDeleted={(deletedId) => {
            setProjects((cur) => cur.filter((x) => x.id !== deletedId));
            setTasks((cur) => cur.map((t) => (t.project_id === deletedId ? { ...t, project_id: null } : t)));
            if (selectedScope === deletedId) selectProject("all");
          }}
        />
      )}

      {/* Modal Detail Tugas Bergaya ClickUp (2 Kolom: Isi + Sub-tugas | Komentar) */}
      {activeTask && (
        <ProjectTaskModal
          task={activeTask}
          notes={notesByTask.get(activeTask.id) ?? []}
          attachments={attachmentsByTask[activeTask.id] ?? []}
          logSummary={logsByTask.get(activeTask.id)}
          timerState={timerStateOf(activeTask.id)}
          projects={projects}
          sprints={sprintsState}
          employees={employees}
          me={me}
          today={today}
          memberProjectIds={memberProjectIds}
          leadProjectIds={leadProjectIds}
          onClose={() => setActiveTaskId(null)}
          onTimerClick={handleTaskTimer}
          onOpenQuickLog={(t) => setQuickLogTask(t)}
          onTaskUpdated={(updated) => {
            setTasks((cur) => {
              const prev = cur.find((x) => x.id === updated.id);
              if (prev && prev.status !== "done" && updated.status === "done") {
                setDonePromptTask(updated);
              }
              return cur.map((x) => (x.id === updated.id ? updated : x));
            });
          }}
          onTaskDeleted={(deletedId) => setTasks((cur) => cur.filter((x) => x.id !== deletedId))}
          onNotesUpdated={(taskId, nextNotes) =>
            setNotes((cur) => [...cur.filter((n) => n.task_id !== taskId), ...nextNotes])
          }
          onAttachmentsUpdated={(taskId, nextAttachments) =>
            setAttachmentsByTask((cur) => ({ ...cur, [taskId]: nextAttachments }))
          }
        />
      )}

      {/* Modal Catat Log Kerja (ATS) Cepat */}
      {quickLogTask && (
        <QuickTaskLogModal
          task={quickLogTask}
          today={today}
          employeeId={me.id}
          onClose={() => setQuickLogTask(null)}
          onSaved={(log, msg) => {
            setWorkLogs((cur) => [log, ...cur]);
            setQuickLogTask(null);
            setToast(msg);
          }}
        />
      )}

      {/* Modal Kelola Tugas Rutin Otomatis */}
      {showRecurrenceModal && (
        <RecurrenceManagerModal
          recurrences={recurrences}
          employees={employees}
          departments={departments}
          programs={recurrencePrograms}
          kpis={kpis}
          holidays={holidays}
          defaultDept={selectedProject?.dept_code ?? me.dept_code ?? departments[0]?.code ?? ""}
          focusId={focusRecurrenceId}
          today={today}
          me={me}
          migrationReady={recurrencesReady}
          onClose={() => {
            setShowRecurrenceModal(false);
            setFocusRecurrenceId(null);
          }}
          onChanged={(next, msg) => {
            setRecurrences(next);
            if (msg) setToast(msg);
          }}
          onSpawned={(task, updatedRec, msg) => {
            setTasks((cur) => (cur.some((x) => x.id === task.id) ? cur : [task, ...cur]));
            setRecurrences((cur) => cur.map((r) => (r.id === updatedRec.id ? updatedRec : r)));
            setToast(msg);
          }}
        />
      )}

      {/* Modal Kelola Periode Bi-weekly */}
      {showPeriodModal && (
        <PeriodManagerModal
          periods={sprintsState}
          today={today}
          me={me}
          onClose={() => setShowPeriodModal(false)}
          onChanged={(next, msg) => {
            setSprintsState(next);
            if (msg) setToast(msg);
          }}
        />
      )}

      {/* Tawaran Catat Log Kerja saat tugas ditandai Selesai */}
      {donePromptTask && !quickLogTask && (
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
    </div>
  );
}
