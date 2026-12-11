// Pembantu murni untuk menghubungkan Tugas <-> Log Kerja (tanpa database; mudah diuji dengan Vitest).

export type TaskWorkLog = {
  id: string;
  task_id: string;
  employee_id: string;
  log_date: string;
  activity: string;
  minutes: number;
  proof: string | null;
  is_correction: boolean;
};

export type TaskLogSummary = {
  totalMinutes: number;
  myMinutes: number;
  count: number;
  logs: TaskWorkLog[];
};

export function groupLogsByTask(logs: TaskWorkLog[], myEmployeeId: string): Map<string, TaskLogSummary> {
  const map = new Map<string, TaskLogSummary>();
  for (const log of logs) {
    if (!log.task_id) continue;
    let cur = map.get(log.task_id);
    if (!cur) {
      cur = { totalMinutes: 0, myMinutes: 0, count: 0, logs: [] };
      map.set(log.task_id, cur);
    }
    cur.totalMinutes += log.minutes;
    if (log.employee_id === myEmployeeId) cur.myMinutes += log.minutes;
    cur.count += 1;
    cur.logs.push(log);
  }
  return map;
}

// Format ringkas untuk lencana jam di baris/kartu tugas: "30m", "1,5j", "2j".
export function formatCompactMinutes(minutes: number): string {
  if (minutes <= 0) return "";
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  const rounded = Math.round(hours * 10) / 10;
  return `${String(rounded).replace(".", ",")}j`;
}

// Pilihan durasi cepat 1-klik di modal Catat Log Kerja Cepat.
export const QUICK_DURATION_PRESETS: { label: string; minutes: number }[] = [
  { label: "15m", minutes: 15 },
  { label: "30m", minutes: 30 },
  { label: "1j", minutes: 60 },
  { label: "1,5j", minutes: 90 },
  { label: "2j", minutes: 120 },
  { label: "3j", minutes: 180 },
  { label: "4j", minutes: 240 },
];

// Saran awal teks aktivitas saat membuka Catat Log dari sebuah tugas.
export function defaultTaskLogActivity(task: { code: string | null; title: string }): string {
  return task.title.trim();
}
