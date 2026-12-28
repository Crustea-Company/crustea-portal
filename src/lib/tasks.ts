import type { Employee } from "@/lib/auth";

export type TaskStatus = "not_started" | "on_going" | "pending" | "done";

export const STATUS_ORDER: TaskStatus[] = ["not_started", "on_going", "pending", "done"];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  not_started: "Belum Mulai",
  on_going: "Berjalan",
  pending: "Pending",
  done: "Selesai",
};

// Warna label status (dipakai di semua halaman).
export const STATUS_STYLE: Record<TaskStatus, string> = {
  not_started: "bg-slate-100 text-slate-700 border-slate-300",
  on_going: "bg-sky-50 text-sky-800 border-sky-300",
  pending: "bg-violet-50 text-violet-800 border-violet-300",
  done: "bg-brand-50 text-brand-800 border-brand-300",
};

export type EmployeeLite = {
  id: string;
  full_name: string;
  dept_code: string | null;
  is_active: boolean;
};

export type TaskNote = {
  id: string;
  task_id: string;
  author_id: string;
  body: string;
  created_at: string;
  updated_at: string | null;
};

import type { TaskChecklistItem } from "@/lib/task-checklist";

// Kolom yang diambil untuk setiap tugas (dipakai halaman dan server action).
// Memakai "*" agar kolom baru seperti checklist (migrasi 097) otomatis terbaca tanpa error sebelum migrasi dijalankan.
export const TASK_SELECT = "*, task_people(employee_id, role)";

export type TaskPerson = { employee_id: string; role: "pic" | "support" };

export type Task = {
  id: string;
  code: string | null;
  dept_code: string;
  title: string;
  workstream: string | null;
  output: string | null;
  status: TaskStatus;
  start_date: string | null;
  deadline: string | null;
  is_priority: boolean;
  sprint_id: number | null;
  program_id?: string | null; // Program lama (migrasi 029)
  project_id?: string | null; // Proyek & Ruang Kerja terpadu (migrasi 119)
  kpi_item_id?: number | null; // Tautan ke item KPI (migrasi 098)
  notes: string | null;
  sop_codes?: string[] | null;
  checklist?: TaskChecklistItem[] | null; // Sub-tugas / checklist (migrasi 097)
  recurrence_id?: string | null; // Tautan ke jadwal tugas berulang (migrasi 118)
  recurrence_occurrence_date?: string | null; // Tanggal siklus tugas berulang (migrasi 118)
  created_at: string;
  updated_at?: string;
  task_people: TaskPerson[];
};

export type Sprint = {
  id: number;
  name: string;
  start_date: string | null;
  end_date: string | null;
};

export type TaskSort = "deadline" | "updated" | "priority" | "title" | "newest";
export type SortDir = "asc" | "desc";

export const SORT_DIR_LABEL: Record<TaskSort, [string, string]> = {
  deadline: ["Terdekat dulu", "Terjauh dulu"],
  updated: ["Terbaru dulu", "Terlama dulu"],
  priority: ["Prioritas di atas", "Prioritas di bawah"],
  title: ["A-Z", "Z-A"],
  newest: ["Terbaru dulu", "Terlama dulu"],
};

const byDeadline = (a: Task, b: Task, dir: 1 | -1) => {
  // Tugas tanpa deadline selalu di paling bawah.
  if (!a.deadline || !b.deadline) return (a.deadline ? 0 : 1) - (b.deadline ? 0 : 1);
  return dir * a.deadline.localeCompare(b.deadline);
};

export function compareTasks(a: Task, b: Task, sort: TaskSort, dir: SortDir): number {
  const d = dir === "asc" ? 1 : -1;
  const byCode = (a.code ?? "").localeCompare(b.code ?? "", "id", { numeric: true });
  if (sort === "updated") {
    const ua = a.updated_at ?? a.created_at;
    const ub = b.updated_at ?? b.created_at;
    return d * ub.localeCompare(ua) || -d * byCode;
  }
  if (sort === "newest") return d * b.created_at.localeCompare(a.created_at) || -d * byCode;
  if (sort === "title") return d * a.title.localeCompare(b.title, "id", { sensitivity: "base" }) || byCode;
  if (sort === "priority") {
    return d * (Number(b.is_priority) - Number(a.is_priority)) || byDeadline(a, b, 1) || byCode;
  }
  return byDeadline(a, b, d) || byCode;
}

// Terlambat = deadline sudah lewat dan belum selesai.
export function isOverdue(
  task: Pick<Task, "deadline" | "status">,
  today: string,
): boolean {
  return !!task.deadline && task.deadline < today && task.status !== "done";
}

// Aturan hak ubah tugas (migrasi 119): admin/CEO, head departemen tugas, PIC tugas,
// ATAU anggota proyek tempat tugas berada (kolaborasi tim dalam satu ruang kerja).
export function canEditTask(
  task: Pick<Task, "dept_code" | "task_people" | "project_id">,
  me: Pick<Employee, "id" | "app_role" | "dept_code">,
  memberProjectIds?: Set<string>,
): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (me.app_role === "head" && task.dept_code === me.dept_code) return true;
  if (task.project_id && memberProjectIds?.has(task.project_id)) return true;
  return task.task_people.some(
    (p) => p.role === "pic" && p.employee_id === me.id,
  );
}

// Hapus tugas: admin, head untuk departemennya, atau ketua proyek untuk tugas di proyeknya (migrasi 119).
export function canDeleteTask(
  task: Pick<Task, "dept_code" | "project_id">,
  me: Pick<Employee, "app_role" | "dept_code">,
  leadProjectIds?: Set<string>,
): boolean {
  if (me.app_role === "admin") return true;
  if (me.app_role === "head" && task.dept_code === me.dept_code) return true;
  if (task.project_id && leadProjectIds?.has(task.project_id)) return true;
  return false;
}

// Tambah tugas: admin dan CEO untuk semua departemen, lainnya untuk departemennya sendiri.
export function canCreateInDept(dept: string, me: Pick<Employee, "app_role" | "dept_code">): boolean {
  return me.app_role === "admin" || me.app_role === "ceo" || dept === me.dept_code;
}

// Sprint yang sedang berjalan; kalau sedang jeda antar-sprint, sprint berikutnya.
export function defaultSprint(sprints: Sprint[], today: string): Sprint | null {
  const sorted = [...sprints].sort((a, b) =>
    (a.start_date ?? "").localeCompare(b.start_date ?? ""),
  );
  return (
    sorted.find(
      (s) => s.start_date && s.end_date && s.start_date <= today && today <= s.end_date,
    ) ??
    sorted.find((s) => s.start_date && s.start_date > today) ??
    null
  );
}

// Alamat halaman /projects yang langsung membuka pop-up detail tugas (tanpa lewat redirect /tugas).
export function taskPath(taskId: string, projectId?: string | null): string {
  if (projectId) {
    return `/projects?proyek=${encodeURIComponent(projectId)}&tab=list&tugas=${encodeURIComponent(taskId)}`;
  }
  return `/projects?proyek=semua&tab=tasks&tugas=${encodeURIComponent(taskId)}`;
}
