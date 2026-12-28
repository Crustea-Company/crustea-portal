// Pemuat daftar pekerjaan terbuka satu karyawan untuk layar serah terima (audit I-10). Semua query bersamaan.
import type { createClient } from "@/lib/supabase/server";
import {
  OPEN_LEAD_EXCLUDE,
  OPEN_PROJECT_EXCLUDE,
  OPEN_TRAVEL_STATUSES,
  type HandoverData,
} from "@/lib/handover";
import { taskPath } from "@/lib/tasks";

type Supabase = Awaited<ReturnType<typeof createClient>>;
const notIn = (xs: readonly string[]) => `(${xs.join(",")})`;
type One<T> = T | T[] | null;
const one = <T,>(x: One<T>): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);

export async function loadHandover(supabase: Supabase, empId: string): Promise<{ data: HandoverData; error: string | null }> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [tasks, leads, projects, kpi, milestones, programs, events, travel] = await Promise.all([
    supabase
      .from("task_people")
      .select("role, task:tasks!inner(id, code, title, dept_code, project_id, status)")
      .eq("employee_id", empId)
      .neq("task.status", "done"),
    supabase
      .from("sales_leads")
      .select("id, number, customer")
      .eq("sales_id", empId)
      .not("stage", "in", notIn(OPEN_LEAD_EXCLUDE))
      .order("created_at"),
    supabase
      .from("aqua_projects")
      .select("id, number, name")
      .eq("pic_id", empId)
      .not("stage", "in", notIn(OPEN_PROJECT_EXCLUDE))
      .order("created_at"),
    supabase
      .from("kpi_items")
      .select("id, objective_code, item")
      .eq("pic_type", "person")
      .eq("pic_id", empId)
      .eq("is_done", false)
      .order("objective_code"),
    supabase
      .from("project_milestones")
      .select("id, title, project_id")
      .eq("pic_id", empId)
      .is("done_at", null)
      .order("due_date", { nullsFirst: false }),
    supabase
      .from("project_members")
      .select("role, is_lead, project_id, project:aqua_projects!inner(id, name, stage)")
      .eq("employee_id", empId)
      .not("project.stage", "in", notIn(OPEN_PROJECT_EXCLUDE)),
    supabase
      .from("calendar_event_people")
      .select("event:calendar_events!inner(id, title, starts_at, ends_at)")
      .eq("employee_id", empId)
      .or(`ends_at.gte.${since},and(ends_at.is.null,starts_at.gte.${since})`, { referencedTable: "event" }),
    supabase
      .from("requests")
      .select("id, number, title")
      .eq("kind", "travel")
      .eq("assigner_id", empId)
      .in("status", [...OPEN_TRAVEL_STATUSES])
      .order("created_at"),
  ]);
  const error = [tasks, leads, projects, kpi, milestones, programs, events, travel].find((r) => r.error)?.error;

  type TaskRow = { role: string; task: One<{ id: string; code: string | null; title: string; dept_code: string; project_id?: string | null }> };
  const taskMap = new Map<string, { label: string; href: string; roles: string[] }>();
  for (const r of (tasks.data ?? []) as TaskRow[]) {
    const t = one(r.task);
    if (!t) continue;
    const cur = taskMap.get(t.id) ?? {
      label: `${t.code ? `${t.code} · ` : ""}${t.title}`,
      href: taskPath(t.id, t.project_id),
      roles: [],
    };
    cur.roles.push(r.role === "pic" ? "PIC" : "support");
    taskMap.set(t.id, cur);
  }
  type ProgRow = { role: string | null; is_lead: boolean; project: One<{ id: string; name: string }> };
  type EventRow = { event: One<{ id: string; title: string }> };

  const data: HandoverData = {
    tasks: [...taskMap].map(([id, t]) => ({ id, label: `${t.label} (${t.roles.join(", ")})`, href: t.href })),
    leads: (leads.data ?? []).map((l) => ({ id: l.id, label: `${l.number ?? ""} · ${l.customer}`, href: `/penjualan/${l.id}` })),
    projects: (projects.data ?? []).map((p) => ({ id: p.id, label: `${p.number ?? ""} · ${p.name}`, href: `/projects?proyek=${p.id}` })),
    kpi: (kpi.data ?? []).map((k) => ({ id: String(k.id), label: `${k.objective_code} · ${k.item}`, href: "/kpi" })),
    milestones: (milestones.data ?? []).map((m) => ({ id: String(m.id), label: m.title, href: `/projects?proyek=${m.project_id}` })),
    programs: ((programs.data ?? []) as ProgRow[]).flatMap((r) => {
      const p = one(r.project);
      return p
        ? [{ id: p.id, label: `${p.name}${r.is_lead ? " (ketua)" : ""}${r.role ? ` · ${r.role}` : ""}`, href: `/projects?proyek=${p.id}` }]
        : [];
    }),
    events: ((events.data ?? []) as EventRow[]).flatMap((r) => {
      const e = one(r.event);
      return e ? [{ id: e.id, label: e.title, href: `/kalender?acara=${e.id}` }] : [];
    }),
    travel: (travel.data ?? []).map((r) => ({ id: r.id, label: `${r.number ?? "Draf"} · ${r.title}`, href: `/pengajuan/${r.id}` })),
  };
  return { data, error: error ? error.message : null };
}
