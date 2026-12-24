import { defaultSprint, isOverdue, type Sprint, type Task } from "@/lib/tasks";

/**
 * Cari periode (sprint) yang rentang tanggalnya mencakup tanggal tertentu (YYYY-MM-DD).
 * Dipakai agar kolom Periode otomatis selaras dengan tanggal deadline tugas.
 */
export function findSprintForDate(
  sprints: Sprint[],
  isoDate: string | null | undefined,
): Sprint | null {
  if (!isoDate) return null;
  const sorted = [...sprints].sort((a, b) =>
    (a.start_date ?? "").localeCompare(b.start_date ?? ""),
  );
  return (
    sorted.find(
      (s) => Boolean(s.start_date && s.end_date && s.start_date <= isoDate && isoDate <= s.end_date),
    ) ?? null
  );
}

/**
 * Menentukan apakah sebuah tugas masuk dalam filter "Periode berjalan":
 * 1. Periode tugasnya sedang aktif / mendatang (end_date >= hari ini), ATAU
 * 2. Tanggal deadline-nya jatuh di rentang periode yang sedang berjalan, ATAU
 * 3. Tugas masih belum selesai dan deadline-nya hari ini / mendatang / terlambat (carry-over aktif).
 * Tugas yang sudah selesai di periode lama otomatis tersaring keluar.
 */
export function isTaskInCurrentPeriod(
  task: Task,
  sprints: Sprint[],
  activeSprintIds: Set<number>,
  today: string,
): boolean {
  if (task.sprint_id != null && activeSprintIds.has(task.sprint_id)) {
    return true;
  }
  const current = defaultSprint(sprints, today);
  if (
    current?.start_date &&
    current?.end_date &&
    task.deadline &&
    current.start_date <= task.deadline &&
    task.deadline <= current.end_date
  ) {
    return true;
  }
  if (task.status !== "done" && task.deadline) {
    if (task.deadline >= today) return true;
    if (isOverdue(task, today)) return true;
  }
  return false;
}
