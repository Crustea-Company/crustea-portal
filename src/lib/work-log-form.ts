// Pemeriksaan isian form Log Kerja (catat baru, ubah, dan koreksi admin).
// Database ikut menjaga batas yang sama (migrasi 064): tanggal masa depan dan total per tanggal.

/** Total semua log satu karyawan di satu tanggal paling banyak 24 jam (keputusan Athar 4 Des 2026, audit S-3). */
export const MAX_DAY_MINUTES = 24 * 60;

export const LOG_TASK_MODE_NEW_TASK = "__new_task__";
export const LOG_TASK_MODE_NEW_PROJECT_TASK = "__new_project_task__";
export type LogTaskMode = "" | typeof LOG_TASK_MODE_NEW_TASK | typeof LOG_TASK_MODE_NEW_PROJECT_TASK;

export type LogTaskCreateAction =
  | { mode: "none" }
  | { mode: "new_task"; title: string; status: "done" | "on_going" }
  | { mode: "new_project_task"; projectName: string; title: string; status: "done" | "on_going" };

export function parseLogTaskCreate(
  formData: FormData,
  activity: string,
): { error: string } | { action: LogTaskCreateAction } {
  const rawMode = String(formData.get("task_mode") ?? "").trim();
  if (!rawMode) return { action: { mode: "none" } };

  if (rawMode !== LOG_TASK_MODE_NEW_TASK && rawMode !== LOG_TASK_MODE_NEW_PROJECT_TASK) {
    return { error: "Pilihan mode tugas tidak dikenali." };
  }

  const rawTitle = String(formData.get("new_task_title") ?? "").trim();
  const title = (rawTitle || activity.trim()).slice(0, 200);
  if (!title) return { error: "Judul tugas baru belum diisi." };

  const rawStatus = String(formData.get("new_task_status") ?? "done").trim();
  const status: "done" | "on_going" = rawStatus === "on_going" ? "on_going" : "done";

  if (rawMode === LOG_TASK_MODE_NEW_PROJECT_TASK) {
    const projectName = String(formData.get("new_project_name") ?? "").trim();
    if (!projectName) return { error: "Nama proyek baru wajib diisi." };
    if (projectName.length > 150) return { error: "Nama proyek baru maksimal 150 karakter." };
    return { action: { mode: "new_project_task", projectName, title, status } };
  }

  return { action: { mode: "new_task", title, status } };
}

export type LogValues = {
  log_date: string;
  activity: string;
  minutes: number;
  proof: string | null;
  task_id: string | null; // opsional: tugas yang dikerjakan (migrasi 086)
  project_id: string | null; // opsional: proyek yang dikerjakan
  kpi_item_id: number | null; // opsional: item KPI yang didukung (migrasi 098)
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalId(v: FormDataEntryValue | null): string | null | "bad" {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return UUID.test(s) ? s.toLowerCase() : "bad";
}

function optionalInt(v: FormDataEntryValue | null): number | null | "bad" {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^\d+$/.test(s)) return "bad";
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : "bad";
}

export type LinkedLog = {
  minutes: number;
  task?: { code: string | null; title: string } | null;
  project?: { number: string | null; name: string } | null;
  kpi?: { objective_code: string; item: string } | null;
};

/** Jumlah menit per tugas/KPI/proyek (log tanpa tautan tidak dihitung); terbanyak dulu. */
export function minutesByLink(logs: LinkedLog[]): { key: string; label: string; minutes: number }[] {
  const map = new Map<string, { label: string; minutes: number }>();
  const add = (key: string, label: string, minutes: number) => {
    const cur = map.get(key);
    if (cur) cur.minutes += minutes;
    else map.set(key, { label, minutes });
  };
  for (const l of logs) {
    if (l.task) add(`t:${l.task.code ?? l.task.title}`, `Tugas: ${l.task.code ? `${l.task.code} ` : ""}${l.task.title}`, l.minutes);
    if (l.kpi) add(`k:${l.kpi.objective_code}:${l.kpi.item}`, `KPI: ${l.kpi.objective_code} · ${l.kpi.item}`, l.minutes);
    if (l.project) add(`p:${l.project.number ?? l.project.name}`, `Proyek: ${l.project.number ? `${l.project.number} ` : ""}${l.project.name}`, l.minutes);
  }
  return [...map].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.minutes - a.minutes);
}

export function parseLogForm(
  formData: FormData,
  today: string,
): { error: string } | { values: LogValues } {
  const logDate = String(formData.get("log_date") ?? "");
  const activity = String(formData.get("activity") ?? "").trim();
  const proof = String(formData.get("proof") ?? "").trim();
  const hours = Number(formData.get("hours") || 0);
  const mins = Number(formData.get("minutes") || 0);
  const taskId = optionalId(formData.get("task_id"));
  const projectId = optionalId(formData.get("project_id"));
  const kpiItemId = optionalInt(formData.get("kpi_item_id"));

  if (!/^\d{4}-\d{2}-\d{2}$/.test(logDate)) return { error: "Tanggal belum diisi." };
  if (logDate > today) return { error: "Tanggal tidak boleh di masa depan." };
  if (!activity) return { error: "Aktivitas belum diisi." };
  if (!Number.isInteger(hours) || hours < 0) {
    return { error: "Jam harus bilangan bulat 0 atau lebih." };
  }
  if (!Number.isInteger(mins) || mins < 0 || mins > 59) {
    return { error: "Menit harus bilangan bulat 0-59." };
  }
  const minutes = hours * 60 + mins;
  if (minutes <= 0) return { error: "Durasi harus lebih dari 0." };
  if (minutes > MAX_DAY_MINUTES) {
    return { error: "Durasi tidak boleh lebih dari 24 jam. Catat per tanggal pekerjaan." };
  }

  if (taskId === "bad" || projectId === "bad") return { error: "Pilihan tugas/proyek tidak dikenali." };
  if (kpiItemId === "bad") return { error: "Pilihan KPI tidak dikenali." };

  return {
    values: {
      log_date: logDate,
      activity,
      minutes,
      proof: proof || null,
      task_id: taskId,
      project_id: projectId,
      kpi_item_id: kpiItemId,
    },
  };
}
