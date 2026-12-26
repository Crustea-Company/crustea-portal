import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildActivitySuggestions,
  type ActivityShortcutItem,
  type PinnedShortcutRow,
  type RecentLogRow,
  type WorkTimerSnapshot,
} from "./work-timer";

type RawTimerRow = {
  employee_id: string;
  activity: string;
  task_id: string | null;
  project_id: string | null;
  kpi_item_id: number | null;
  started_at: string;
  running_since: string | null;
  accumulated_seconds: number;
  updated_at: string;
  task?: { code: string | null; title: string } | null;
  project?: { number: string | null; name: string } | null;
  kpi?: { objective_code: string; item: string } | null;
};

export function mapRawTimer(row: RawTimerRow | null): WorkTimerSnapshot | null {
  if (!row) return null;
  return {
    employee_id: row.employee_id,
    activity: row.activity ?? "",
    task_id: row.task_id ?? null,
    project_id: row.project_id ?? null,
    kpi_item_id: row.kpi_item_id != null ? Number(row.kpi_item_id) : null,
    started_at: row.started_at,
    running_since: row.running_since ?? null,
    accumulated_seconds: Number(row.accumulated_seconds ?? 0),
    updated_at: row.updated_at,
    task_label: row.task ? (row.task.code ? `${row.task.code} · ${row.task.title}` : row.task.title) : null,
    project_label: row.project ? (row.project.number ? `${row.project.number} · ${row.project.name}` : row.project.name) : null,
    kpi_label: row.kpi ? `${row.kpi.objective_code} · ${row.kpi.item}` : null,
  };
}

/**
 * Muat timer kerja aktif milik karyawan (maksimal 1 baris).
 * Aman jika migrasi 105 belum dijalankan: mengembalikan null tanpa mematahkan halaman.
 * Jika `employeeId` tidak diberikan, RLS `work_log_timers_select_own` sudah membatasi
 * ke karyawan yang sedang login sehingga query bisa dijalankan paralel dengan cek karyawan.
 */
export async function loadActiveWorkTimer(
  supabase: SupabaseClient,
  employeeId?: string,
): Promise<WorkTimerSnapshot | null> {
  let query = supabase
    .from("work_log_timers")
    .select(
      "employee_id, activity, task_id, project_id, kpi_item_id, started_at, running_since, accumulated_seconds, updated_at, task:tasks(code, title), project:aqua_projects(number, name), kpi:kpi_items(objective_code, item)",
    );
  if (employeeId) query = query.eq("employee_id", employeeId);
  const { data, error } = await query.maybeSingle();

  if (error || !data) return null;
  return mapRawTimer(data as unknown as RawTimerRow);
}

/**
 * Muat daftar pintasan aktivitas rutin (Pin/Favorit + 6 aktivitas unik terbaru).
 * Dijalankan paralel dengan `Promise.all`. Jika tabel `work_log_shortcuts` belum ada,
 * tetap mengembalikan riwayat terakhir dari `work_logs`.
 */
export async function loadActivityShortcuts(
  supabase: SupabaseClient,
  employeeId: string,
): Promise<ActivityShortcutItem[]> {
  const [pinnedRes, recentRes] = await Promise.all([
    supabase
      .from("work_log_shortcuts")
      .select(
        "id, activity, default_minutes, task_id, project_id, kpi_item_id, task:tasks(code, title), project:aqua_projects(number, name), kpi:kpi_items(objective_code, item)",
      )
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("work_logs")
      .select(
        "activity, minutes, task_id, project_id, kpi_item_id, task:tasks(code, title), project:aqua_projects(number, name), kpi:kpi_items(objective_code, item)",
      )
      .eq("employee_id", employeeId)
      .order("log_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const pinned = pinnedRes.error ? [] : ((pinnedRes.data ?? []) as unknown as PinnedShortcutRow[]);
  const recent = recentRes.error ? [] : ((recentRes.data ?? []) as unknown as RecentLogRow[]);
  return buildActivitySuggestions(pinned, recent, 6);
}
