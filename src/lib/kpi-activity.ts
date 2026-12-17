import type { TaskStatus } from "@/lib/tasks";

export type KpiLinkedTask = {
  id: string;
  code: string | null;
  title: string;
  status: TaskStatus;
  deadline: string | null;
  dept_code: string;
  kpi_item_id: number;
};

export type KpiLinkedLog = {
  id: string;
  task_id: string | null;
  kpi_item_id: number | null;
  minutes: number;
};

export type KpiActivitySummary = {
  totalTasks: number;
  doneTasks: number;
  overdueTasks: number;
  totalMinutes: number;
  logCount: number;
  tasks: KpiLinkedTask[];
};

const STATUS_RANK: Record<TaskStatus, number> = {
  on_going: 0,
  not_started: 1,
  pending: 2,
  done: 3,
};

function isTaskOverdue(t: KpiLinkedTask, today: string): boolean {
  return t.status !== "done" && Boolean(t.deadline && t.deadline < today);
}

/**
 * Mengelompokkan tugas terkait dan total menit log kerja per item KPI.
 * Satu log kerja yang terhubung ke tugas sekaligus ke KPI yang sama hanya dihitung satu kali.
 */
export function buildKpiActivity(
  tasks: KpiLinkedTask[],
  logs: KpiLinkedLog[],
  today: string,
): Record<number, KpiActivitySummary> {
  const map = new Map<number, KpiActivitySummary>();
  const taskToKpi = new Map<string, number>();

  const ensure = (kpiId: number): KpiActivitySummary => {
    let entry = map.get(kpiId);
    if (!entry) {
      entry = { totalTasks: 0, doneTasks: 0, overdueTasks: 0, totalMinutes: 0, logCount: 0, tasks: [] };
      map.set(kpiId, entry);
    }
    return entry;
  };

  for (const t of tasks) {
    if (t.kpi_item_id == null) continue;
    taskToKpi.set(t.id, t.kpi_item_id);
    const entry = ensure(t.kpi_item_id);
    entry.totalTasks += 1;
    if (t.status === "done") entry.doneTasks += 1;
    if (isTaskOverdue(t, today)) entry.overdueTasks += 1;
    entry.tasks.push(t);
  }

  // Deduplikasi log per KPI berdasarkan log.id agar tidak terhitung ganda jika log terkait tugas & KPI yang sama.
  const seenLogsByKpi = new Map<number, Set<string>>();

  for (const l of logs) {
    const mins = Number(l.minutes) || 0;
    if (mins <= 0) continue;

    const kpiIds = new Set<number>();
    if (l.kpi_item_id != null) kpiIds.add(l.kpi_item_id);
    if (l.task_id) {
      const fromTask = taskToKpi.get(l.task_id);
      if (fromTask != null) kpiIds.add(fromTask);
    }

    for (const kpiId of kpiIds) {
      let seen = seenLogsByKpi.get(kpiId);
      if (!seen) {
        seen = new Set<string>();
        seenLogsByKpi.set(kpiId, seen);
      }
      if (seen.has(l.id)) continue;
      seen.add(l.id);

      const entry = ensure(kpiId);
      entry.totalMinutes += mins;
      entry.logCount += 1;
    }
  }

  // Urutkan daftar tugas: terlambat dulu, lalu belum selesai (berdasarkan status & deadline terdekat), terakhir selesai.
  const result: Record<number, KpiActivitySummary> = {};
  for (const [kpiId, entry] of map.entries()) {
    entry.tasks.sort((a, b) => {
      const ao = isTaskOverdue(a, today) ? 0 : 1;
      const bo = isTaskOverdue(b, today) ? 0 : 1;
      if (ao !== bo) return ao - bo;

      const sr = STATUS_RANK[a.status] - STATUS_RANK[b.status];
      if (sr !== 0) return sr;

      if (a.deadline && b.deadline) {
        const dc = a.deadline.localeCompare(b.deadline);
        if (dc !== 0) return dc;
      } else if (a.deadline || b.deadline) {
        return a.deadline ? -1 : 1;
      }

      return (a.code ?? "").localeCompare(b.code ?? "", "id", { numeric: true });
    });
    result[kpiId] = entry;
  }

  return result;
}
