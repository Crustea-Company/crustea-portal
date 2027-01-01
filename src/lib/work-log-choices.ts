import type { SupabaseClient } from "@supabase/supabase-js";
import type { KpiChoice } from "@/lib/kpi-choices";
import { deptShort } from "@/lib/reminder-brief";

// Pilihan tugas/KPI/proyek untuk form Log Kerja (opsional, audit I-4 & migrasi 098).
export type LogTaskChoice = { id: string; label: string; status?: string; kpi_item_id?: number | null };
export type LogChoices = {
  tasks: LogTaskChoice[];
  projects: { id: string; label: string }[];
  kpis: KpiChoice[];
  myDept?: string | null;
};

export const EMPTY_CHOICES: LogChoices = { tasks: [], projects: [], kpis: [], myDept: null };

const STATUS_RANK: Record<string, number> = { on_going: 0, not_started: 1, pending: 2 };

type ProjectRowLite = { id: string; number: string | null; name: string; dept_code?: string | null };

/** Format & urutkan daftar proyek A-Z dengan pembeda departemen bila ada nama proyek duplikat. */
export function formatProjectChoices(rows: ProjectRowLite[]): { id: string; label: string }[] {
  const nameCount = new Map<string, number>();
  for (const p of rows) {
    const key = p.name.trim().toLowerCase();
    nameCount.set(key, (nameCount.get(key) ?? 0) + 1);
  }
  return rows
    .map((p) => {
      const key = p.name.trim().toLowerCase();
      const isDup = (nameCount.get(key) ?? 0) > 1;
      const deptTag = isDup ? ` (${p.dept_code ? deptShort(p.dept_code) : "Lintas Divisi"})` : "";
      const numTag = p.number ? ` · ${p.number}` : "";
      return {
        id: p.id,
        label: `${p.name}${deptTag}${numTag}`,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "id"));
}

/** Tugas yang belum selesai milik saya (PIC/support), daftar KPI, dan proyek aktif. Tiga query bersamaan. */
export async function loadLogChoices(
  supabase: SupabaseClient,
  meId: string,
  myDept?: string | null,
): Promise<LogChoices> {
  const [taskRes, projectRes, kpiRes] = await Promise.all([
    supabase
      .from("task_people")
      .select("task:tasks!inner(id, code, title, status, deadline, kpi_item_id)")
      .eq("employee_id", meId)
      .neq("task.status", "done")
      .limit(200),
    supabase
      .from("aqua_projects")
      .select("id, number, name, dept_code")
      .not("stage", "in", "(completed,cancelled)")
      .order("name", { ascending: true })
      .limit(200),
    supabase
      .from("kpi_items")
      .select("id, dept_code, objective_code, objective, item")
      .order("dept_code")
      .order("objective_code"),
  ]);

  const seen = new Set<string>();
  const tasks: LogTaskChoice[] = [];
  type T = { id: string; code: string | null; title: string; status: string; kpi_item_id?: number | null };
  for (const r of taskRes.data ?? []) {
    const raw = (r as unknown as { task: T | T[] | null }).task;
    const t = Array.isArray(raw) ? raw[0] : raw;
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    tasks.push({
      id: t.id,
      label: `${t.code ? `${t.code} · ` : ""}${t.title}`,
      status: t.status,
      kpi_item_id: t.kpi_item_id ?? null,
    });
  }
  // Tugas "Berjalan" selalu di urutan paling atas agar cepat dipilih saat mencatat log kerja.
  tasks.sort(
    (a, b) =>
      (STATUS_RANK[a.status ?? ""] ?? 9) - (STATUS_RANK[b.status ?? ""] ?? 9) ||
      a.label.localeCompare(b.label, "id"),
  );

  const projects = formatProjectChoices((projectRes.data ?? []) as ProjectRowLite[]);
  const kpis = (kpiRes.data ?? []) as KpiChoice[];
  return { tasks, projects, kpis, myDept: myDept ?? null };
}
