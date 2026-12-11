import type { SupabaseClient } from "@supabase/supabase-js";

// Pilihan tugas/proyek untuk form Log Kerja (opsional, audit I-4).
export type LogTaskChoice = { id: string; label: string; status?: string };
export type LogChoices = {
  tasks: LogTaskChoice[];
  projects: { id: string; label: string }[];
};

export const EMPTY_CHOICES: LogChoices = { tasks: [], projects: [] };

const STATUS_RANK: Record<string, number> = { on_going: 0, not_started: 1, pending: 2 };

/** Tugas yang belum selesai milik saya (PIC/support) dan proyek yang belum selesai/batal. Dua query bersamaan. */
export async function loadLogChoices(supabase: SupabaseClient, meId: string): Promise<LogChoices> {
  const [taskRes, projectRes] = await Promise.all([
    supabase
      .from("task_people")
      .select("task:tasks!inner(id, code, title, status, deadline)")
      .eq("employee_id", meId)
      .neq("task.status", "done")
      .limit(200),
    supabase
      .from("aqua_projects")
      .select("id, number, name")
      .not("stage", "in", "(done,cancelled)")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const seen = new Set<string>();
  const tasks: LogTaskChoice[] = [];
  type T = { id: string; code: string | null; title: string; status: string };
  for (const r of taskRes.data ?? []) {
    const raw = (r as unknown as { task: T | T[] | null }).task;
    const t = Array.isArray(raw) ? raw[0] : raw;
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    tasks.push({ id: t.id, label: `${t.code ? `${t.code} · ` : ""}${t.title}`, status: t.status });
  }
  // Tugas "Berjalan" selalu di urutan paling atas agar cepat dipilih saat mencatat log kerja.
  tasks.sort(
    (a, b) =>
      (STATUS_RANK[a.status ?? ""] ?? 9) - (STATUS_RANK[b.status ?? ""] ?? 9) ||
      a.label.localeCompare(b.label, "id"),
  );

  const projects = (projectRes.data ?? []).map((p) => ({
    id: p.id as string,
    label: `${p.number ? `${p.number} · ` : ""}${p.name}`,
  }));
  return { tasks, projects };
}
