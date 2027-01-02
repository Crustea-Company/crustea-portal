"use client";

import { useMemo, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatNumber } from "@/lib/format";
import { formatCompactMinutes, type TaskLogSummary } from "@/lib/task-logs";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_STYLE,
  isOverdue,
  type EmployeeLite,
  type Task,
  type TaskStatus,
} from "@/lib/tasks";
import type { AquaProject } from "@/lib/aquaculture";

type LoadLevel = "heavy" | "normal" | "light";
type WorkloadSort = "busiest" | "lightest" | "overdue" | "hours" | "name";

interface MemberWorkload {
  id: string;
  name: string;
  deptCode: string | null;
  isUnassigned?: boolean;
  tasks: Task[];
  activeCount: number;
  overdueCount: number;
  byStatus: Record<TaskStatus, number>;
  loggedMinutes: number;
  level: LoadLevel;
}

const STATUS_BAR_COLOR: Record<TaskStatus, string> = {
  not_started: "bg-slate-400",
  on_going: "bg-sky-500",
  pending: "bg-violet-500",
  done: "bg-emerald-500",
};

const LEVEL_META: Record<LoadLevel, { label: string; badge: string }> = {
  heavy: {
    label: "Padat",
    badge: "border-red-200 bg-red-50 text-red-700",
  },
  normal: {
    label: "Normal",
    badge: "border-sky-200 bg-sky-50 text-sky-700",
  },
  light: {
    label: "Longgar",
    badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
};

function computeLoadLevel(activeCount: number, overdueCount: number): LoadLevel {
  if (activeCount >= 6 || overdueCount >= 2) return "heavy";
  if (activeCount >= 3 || overdueCount >= 1) return "normal";
  return "light";
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function ProjectWorkloadView({
  tasks,
  allScopeTasks,
  employees,
  project,
  projectMap,
  logsByTask,
  today,
  meId,
  picFilter,
  onSelectTask,
}: {
  tasks: Task[];
  allScopeTasks: Task[];
  employees: EmployeeLite[];
  project: AquaProject | null;
  projectMap: Map<string, AquaProject>;
  logsByTask?: Map<string, TaskLogSummary>;
  today: string;
  meId: string;
  picFilter: string;
  onSelectTask: (taskId: string) => void;
}) {
  const [sortBy, setSortBy] = useState<WorkloadSort>("busiest");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showZeroMembers, setShowZeroMembers] = useState(true);

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const rows = useMemo<MemberWorkload[]>(() => {
    const memberIds = new Set<string>();

    if (picFilter === "saya") {
      memberIds.add(meId);
    } else if (picFilter) {
      memberIds.add(picFilter);
    } else if (!project) {
      // Tampilan lintas proyek: tampilkan seluruh karyawan aktif agar terlihat siapa yang masih longgar
      for (const e of employees) {
        if (e.is_active) memberIds.add(e.id);
      }
    } else {
      // Di dalam satu proyek: tampilkan seluruh anggota yang terlibat di proyek tersebut
      for (const t of allScopeTasks) {
        for (const p of t.task_people) {
          if (p.role === "pic") memberIds.add(p.employee_id);
        }
      }
    }

    // Pastikan setiap PIC pada tugas yang sedang tampil selalu masuk daftar
    for (const t of tasks) {
      for (const p of t.task_people) {
        if (p.role === "pic") memberIds.add(p.employee_id);
      }
    }

    const tasksByEmp = new Map<string, Task[]>();
    const unassignedTasks: Task[] = [];
    for (const t of tasks) {
      const pics = t.task_people.filter((p) => p.role === "pic");
      if (pics.length === 0) {
        unassignedTasks.push(t);
      } else {
        for (const p of pics) {
          const cur = tasksByEmp.get(p.employee_id);
          if (cur) cur.push(t);
          else tasksByEmp.set(p.employee_id, [t]);
        }
      }
    }

    // Hitung total menit tercatat dari timer/log kerja per karyawan pada tugas yang sedang tampil
    const minutesByEmp = new Map<string, number>();
    let unassignedMinutes = 0;
    if (logsByTask) {
      for (const t of tasks) {
        const summary = logsByTask.get(t.id);
        if (!summary) continue;
        const hasPic = t.task_people.some((p) => p.role === "pic");
        if (!hasPic) {
          unassignedMinutes += summary.totalMinutes;
        }
        for (const log of summary.logs) {
          minutesByEmp.set(log.employee_id, (minutesByEmp.get(log.employee_id) ?? 0) + log.minutes);
        }
      }
    }

    const buildRow = (
      id: string,
      name: string,
      deptCode: string | null,
      memberTasks: Task[],
      loggedMinutes: number,
      isUnassigned = false,
    ): MemberWorkload => {
      const byStatus: Record<TaskStatus, number> = {
        not_started: 0,
        on_going: 0,
        pending: 0,
        done: 0,
      };
      let activeCount = 0;
      let overdueCount = 0;
      for (const t of memberTasks) {
        byStatus[t.status] += 1;
        if (t.status !== "done") activeCount += 1;
        if (isOverdue(t, today)) overdueCount += 1;
      }
      const sortedTasks = [...memberTasks].sort((a, b) => {
        const overDiff = Number(isOverdue(b, today)) - Number(isOverdue(a, today));
        if (overDiff !== 0) return overDiff;
        const doneDiff = Number(a.status === "done") - Number(b.status === "done");
        if (doneDiff !== 0) return doneDiff;
        const da = a.deadline ?? "9999-12-31";
        const db = b.deadline ?? "9999-12-31";
        return da.localeCompare(db) || a.title.localeCompare(b.title, "id");
      });
      return {
        id,
        name,
        deptCode,
        isUnassigned,
        tasks: sortedTasks,
        activeCount,
        overdueCount,
        byStatus,
        loggedMinutes,
        level: computeLoadLevel(activeCount, overdueCount),
      };
    };

    const list: MemberWorkload[] = [];
    for (const empId of memberIds) {
      const emp = employeeMap.get(empId);
      const memberTasks = tasksByEmp.get(empId) ?? [];
      const loggedMinutes = minutesByEmp.get(empId) ?? 0;
      list.push(
        buildRow(
          empId,
          emp?.full_name ?? "Karyawan",
          emp?.dept_code ?? null,
          memberTasks,
          loggedMinutes,
        ),
      );
    }

    const filtered = showZeroMembers
      ? list
      : list.filter((r) => r.tasks.length > 0 || r.loggedMinutes > 0);

    filtered.sort((a, b) => {
      if (sortBy === "busiest") {
        return (
          b.activeCount - a.activeCount ||
          b.overdueCount - a.overdueCount ||
          b.loggedMinutes - a.loggedMinutes ||
          a.name.localeCompare(b.name, "id")
        );
      }
      if (sortBy === "lightest") {
        return (
          a.activeCount - b.activeCount ||
          a.overdueCount - b.overdueCount ||
          a.loggedMinutes - b.loggedMinutes ||
          a.name.localeCompare(b.name, "id")
        );
      }
      if (sortBy === "overdue") {
        return (
          b.overdueCount - a.overdueCount ||
          b.activeCount - a.activeCount ||
          a.name.localeCompare(b.name, "id")
        );
      }
      if (sortBy === "hours") {
        return (
          b.loggedMinutes - a.loggedMinutes ||
          b.activeCount - a.activeCount ||
          a.name.localeCompare(b.name, "id")
        );
      }
      return a.name.localeCompare(b.name, "id");
    });

    if (unassignedTasks.length > 0 && !picFilter) {
      filtered.push(
        buildRow("__unassigned__", "Belum ada PIC", null, unassignedTasks, unassignedMinutes, true),
      );
    }

    return filtered;
  }, [tasks, allScopeTasks, employees, employeeMap, project, logsByTask, today, meId, picFilter, sortBy, showZeroMembers]);

  const summary = useMemo(() => {
    const people = rows.filter((r) => !r.isUnassigned);
    const heavy = people.filter((r) => r.level === "heavy").length;
    const light = people.filter((r) => r.level === "light").length;
    const totalOverdue = tasks.filter((t) => isOverdue(t, today)).length;
    let totalMinutes = 0;
    if (logsByTask) {
      for (const t of tasks) {
        totalMinutes += logsByTask.get(t.id)?.totalMinutes ?? 0;
      }
    }
    return {
      memberCount: people.length,
      heavy,
      light,
      totalOverdue,
      totalMinutes,
    };
  }, [rows, tasks, today, logsByTask]);

  const maxTasksInRow = useMemo(
    () => Math.max(1, ...rows.map((r) => r.tasks.length)),
    [rows],
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Ringkasan Kapasitas Tim */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">Anggota Tim</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
            {formatNumber(summary.memberCount)}
          </p>
        </div>
        <div className="rounded-xl border border-red-200/80 bg-red-50/40 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-red-700">Beban Padat</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-red-700">
            {formatNumber(summary.heavy)}
            <span className="ml-1 text-xs font-medium text-red-600/80">orang</span>
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-emerald-700">Masih Longgar</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-emerald-700">
            {formatNumber(summary.light)}
            <span className="ml-1 text-xs font-medium text-emerald-600/80">orang</span>
          </p>
        </div>
        <div className="rounded-xl border border-brand-200/80 bg-brand-50/40 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-brand-800">Total Jam Tercatat</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-brand-900">
            {summary.totalMinutes > 0 ? formatCompactMinutes(summary.totalMinutes) : "0j"}
          </p>
        </div>
      </div>

      {/* Kontrol Urutan & Legenda Ringkas */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="font-semibold text-slate-700">Patokan kapasitas:</span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Longgar (0–2 aktif)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-sky-500" />
            Normal (3–5 aktif)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-500" />
            Padat (≥6 aktif / ≥2 terlambat)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
            <input
              type="checkbox"
              checked={showZeroMembers}
              onChange={(e) => setShowZeroMembers(e.target.checked)}
              className="h-3.5 w-3.5 accent-brand-700"
            />
            Tampilkan yang belum ada tugas
          </label>
          <SearchableSelect
            ariaLabel="Urutkan beban kerja"
            searchable={false}
            value={sortBy}
            onChange={(v) => setSortBy(v as WorkloadSort)}
            options={[
              { value: "busiest", label: "Urut: Paling padat" },
              { value: "lightest", label: "Urut: Paling longgar" },
              { value: "overdue", label: "Urut: Terlambat terbanyak" },
              { value: "hours", label: "Urut: Jam tercatat terbanyak" },
              { value: "name", label: "Urut: Nama A–Z" },
            ]}
            className="h-7 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 hover:border-slate-300"
          />
        </div>
      </div>

      {/* Daftar Beban Kerja per Anggota Tim */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {rows.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            Tidak ada anggota tim yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rows.map((row) => {
              const expanded = expandedId === row.id;
              const meta = LEVEL_META[row.level];
              return (
                <div key={row.id} className="transition-colors">
                  <button
                    type="button"
                    onClick={() => setExpandedId((cur) => (cur === row.id ? null : row.id))}
                    aria-expanded={expanded}
                    className={`flex w-full flex-col gap-2.5 px-4 py-3 text-left transition hover:bg-slate-50/80 md:flex-row md:items-center md:gap-4 ${
                      expanded ? "bg-brand-50/30" : ""
                    }`}
                  >
                    {/* Identitas Anggota */}
                    <div className="flex min-w-0 items-center gap-2.5 md:w-56 md:shrink-0">
                      <span
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          row.isUnassigned
                            ? "bg-slate-200 text-slate-600"
                            : "bg-brand-100 text-brand-800"
                        }`}
                      >
                        {row.isUnassigned ? "?" : initialsOf(row.name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {row.name}
                          </span>
                          {row.deptCode && (
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                              {row.deptCode}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {row.tasks.length > 0
                            ? `Klik untuk lihat ${row.tasks.length} tugas`
                            : "Belum ada tugas pada filter ini"}
                        </p>
                      </div>
                    </div>

                    {/* Angka Kunci: Aktif, Terlambat, Jam Tercatat, Indikator Kapasitas */}
                    <div className="flex flex-wrap items-center gap-2 md:w-64 md:shrink-0">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}
                      >
                        {meta.label}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
                        {row.activeCount} aktif
                      </span>
                      {row.overdueCount > 0 && (
                        <span className="rounded-md bg-red-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-red-700">
                          {row.overdueCount} terlambat
                        </span>
                      )}
                      <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-brand-800">
                        ⏱ {row.loggedMinutes > 0 ? formatCompactMinutes(row.loggedMinutes) : "0j"}
                      </span>
                    </div>

                    {/* Batang Distribusi per Status */}
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        {row.tasks.length > 0 &&
                          STATUS_ORDER.map((status) => {
                            const count = row.byStatus[status];
                            if (count === 0) return null;
                            const pct = (count / maxTasksInRow) * 100;
                            return (
                              <span
                                key={status}
                                style={{ width: `${pct}%` }}
                                title={`${STATUS_LABEL[status]}: ${count}`}
                                className={`h-full transition-all ${STATUS_BAR_COLOR[status]}`}
                              />
                            );
                          })}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500 tabular-nums">
                        {STATUS_ORDER.map((status) => {
                          const count = row.byStatus[status];
                          if (count === 0) return null;
                          return (
                            <span key={status} className="inline-flex items-center gap-1">
                              <span className={`h-1.5 w-1.5 rounded-full ${STATUS_BAR_COLOR[status]}`} />
                              {STATUS_LABEL[status]}: <b className="text-slate-700">{count}</b>
                            </span>
                          );
                        })}
                        {row.tasks.length === 0 && <span className="text-slate-400">Tidak ada tugas</span>}
                      </div>
                    </div>

                    {/* Panah Expand */}
                    <span
                      aria-hidden="true"
                      className={`hidden shrink-0 text-xs text-slate-400 transition-transform md:inline-block ${
                        expanded ? "rotate-180 text-brand-700" : ""
                      }`}
                    >
                      ▾
                    </span>
                  </button>

                  {/* Daftar Tugas Orang Tersebut saat Baris Diklik */}
                  {expanded && (
                    <div className="anim-page-in border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                      {row.tasks.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Belum ada tugas untuk {row.name} pada periode/filter yang dipilih.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          {row.tasks.map((t) => {
                            const overdue = isOverdue(t, today);
                            const proj = t.project_id ? projectMap.get(t.project_id) : null;
                            const logSum = logsByTask?.get(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => onSelectTask(t.id)}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs transition hover:border-brand-400"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-medium text-slate-900">
                                    {t.is_priority && <span className="mr-1 text-amber-600">⚑</span>}
                                    {t.title}
                                  </p>
                                  {!project && proj && (
                                    <p className="truncate text-[11px] text-slate-500">{proj.name}</p>
                                  )}
                                </div>
                                <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:shrink-0">
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[t.status]}`}
                                  >
                                    {STATUS_LABEL[t.status]}
                                  </span>
                                  {t.deadline && (
                                    <span
                                      className={`text-[11px] tabular-nums ${
                                        overdue ? "font-semibold text-red-700" : "text-slate-500"
                                      }`}
                                    >
                                      {overdue ? "⚠ " : ""}
                                      {formatDate(t.deadline)}
                                    </span>
                                  )}
                                  {logSum && logSum.totalMinutes > 0 && (
                                    <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-brand-800">
                                      ⏱ {formatCompactMinutes(logSum.totalMinutes)}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
