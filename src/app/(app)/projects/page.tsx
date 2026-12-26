import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import {
  PROJECT_COLUMNS,
  PROJECT_TYPES,
  type AquaProject,
  type ProjectMember,
  type ProjectMilestone,
  type ProjectType,
} from "@/lib/aquaculture";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import type { KpiChoice } from "@/lib/kpi-choices";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { MODULE_ATTACHMENT_COLUMNS, groupAttachmentsByRecord } from "@/lib/module-attachments-server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { TaskWorkLog } from "@/lib/task-logs";
import type { TaskRecurrence } from "@/lib/task-recurrence";
import { STATUS_ORDER, TASK_SELECT, type EmployeeLite, type Sprint, type Task, type TaskNote, type TaskStatus } from "@/lib/tasks";
import ProjectWorkspace from "./ProjectWorkspace";

export const metadata: Metadata = { title: "Proyek & Program - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

// Pusat Proyek & Program terpadu bergaya ClickUp (peleburan /program + /projects, migrasi 119).
export default async function ProjectsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawType = one(sp.jenis);
  const typeFilter: ProjectType | "" = (PROJECT_TYPES as readonly string[]).includes(rawType)
    ? (rawType as ProjectType)
    : "";
  const rawProyek = one(sp.proyek);
  const initialProjectId =
    rawProyek === "saya" || rawProyek === "semua" || /^[0-9a-f-]{36}$/i.test(rawProyek) ? rawProyek : null;
  const initialTab = one(sp.tab) || null;
  const rawTugas = one(sp.tugas);
  const initialTaskId = /^[0-9a-f-]{36}$/i.test(rawTugas) ? rawTugas : null;
  const rawPic = one(sp.pic);
  const initialPic = rawPic === "saya" || /^[0-9a-f-]{36}$/i.test(rawPic) ? rawPic : "";
  const rawStatus = one(sp.status);
  const initialStatus: "" | TaskStatus = (STATUS_ORDER as readonly string[]).includes(rawStatus)
    ? (rawStatus as TaskStatus)
    : "";
  const rawSprint = one(sp.sprint);
  const initialSprint =
    rawSprint === "berjalan" || rawSprint === "tanpa" || /^\d+$/.test(rawSprint) ? rawSprint : "";

  const supabase = await createClient();
  const today = todayJakarta();
  // Semua query dijalankan bersamaan (Promise.all) — memuat project_members & project_milestones
  // secara paralel (bukan nested embed) agar cepat dan tidak bergantung pada cache relasi PostgREST.
  const [
    me,
    projectRes,
    membersRes,
    milestonesRes,
    tasksRes,
    notesRes,
    deptsRes,
    empsRes,
    sprintsRes,
    incomeRes,
    capitalRes,
    workLogsRes,
    recurrencesRes,
    holidaysRes,
    kpisRes,
    attachmentsRes,
  ] = await Promise.all([
    getCurrentEmployee(),
    fetchAll(() =>
      supabase
        .from("aqua_projects")
        .select(PROJECT_COLUMNS)
        .order("created_at", { ascending: false }),
    ),
    fetchAll(() =>
      supabase
        .from("project_members")
        .select("project_id, employee_id, role, is_lead"),
    ),
    fetchAll(() =>
      supabase
        .from("project_milestones")
        .select("id, project_id, title, due_date, pic_id, done_at"),
    ),
    fetchAll<Task>(() =>
      supabase
        .from("tasks")
        .select(TASK_SELECT)
        .order("id"),
    ),
    fetchAll<TaskNote>(() =>
      supabase
        .from("task_notes")
        .select("id, task_id, author_id, body, created_at, updated_at")
        .order("created_at")
        .order("id"),
    ),
    supabase.from("departments").select("code, name").order("name"),
    supabase.from("employees").select("id, full_name, dept_code, is_active").order("full_name"),
    supabase.from("sprints").select("id, name, start_date, end_date").order("id"),
    fetchAll(() =>
      supabase
        .from("revenues")
        .select("aqua_project_id, amount")
        .not("aqua_project_id", "is", null)
        .eq("status", "paid"),
    ),
    // Aquagrowth: dana masuk = modal investor Lunas di jurnal proyek (audit D-1, migrasi 077).
    fetchAll(() =>
      supabase
        .from("project_transactions")
        .select("project_id, amount")
        .eq("kind", "capital_in")
        .eq("status", "paid"),
    ),
    fetchAll<TaskWorkLog>(() =>
      supabase
        .from("work_logs")
        .select("id, task_id, employee_id, log_date, activity, minutes, proof, is_correction")
        .not("task_id", "is", null)
        .order("log_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id"),
    ),
    supabase
      .from("task_recurrences")
      .select("*")
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("holidays").select("date").gte("date", today),
    supabase.from("kpi_items").select("id, dept_code, objective_code, objective, item").order("dept_code").order("objective_code"),
    // Lampiran tugas dimuat paralel di ronde pertama agar tidak antre ronde ke-2 (+200 ms) setelah daftar tugas selesai.
    fetchAll<ModuleAttachmentRow>(() =>
      supabase
        .from("module_attachments")
        .select(MODULE_ATTACHMENT_COLUMNS)
        .eq("module", "project_report")
        .order("created_at")
        .order("id"),
    ),
  ]);

  const loadError = projectRes.error ?? tasksRes.error ?? deptsRes.error ?? empsRes.error;
  if (loadError) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat Proyek &amp; Program: {loadError.message}. Muat ulang halaman.
        </p>
      </main>
    );
  }

  const employees = (empsRes.data ?? []) as EmployeeLite[];
  const empMap = new Map(employees.map((e) => [e.id, e]));

  const membersByProject = new Map<string, ProjectMember[]>();
  if (!membersRes.error) {
    for (const m of membersRes.data as { project_id: string; employee_id: string; role: string | null; is_lead: boolean }[]) {
      const emp = empMap.get(m.employee_id);
      const entry: ProjectMember = {
        employee_id: m.employee_id,
        role: m.role,
        is_lead: m.is_lead,
        employee: emp ? { full_name: emp.full_name, dept_code: emp.dept_code } : null,
      };
      const list = membersByProject.get(m.project_id);
      if (list) list.push(entry);
      else membersByProject.set(m.project_id, [entry]);
    }
  }

  const milestonesByProject = new Map<string, ProjectMilestone[]>();
  if (!milestonesRes.error) {
    for (const ms of milestonesRes.data as {
      id: number;
      project_id: string;
      title: string;
      due_date: string | null;
      pic_id: string | null;
      done_at: string | null;
    }[]) {
      const pic = ms.pic_id ? empMap.get(ms.pic_id) : null;
      const entry: ProjectMilestone = {
        id: ms.id,
        title: ms.title,
        due_date: ms.due_date,
        pic_id: ms.pic_id,
        done_at: ms.done_at,
        pic: pic ? { full_name: pic.full_name } : null,
      };
      const list = milestonesByProject.get(ms.project_id);
      if (list) list.push(entry);
      else milestonesByProject.set(ms.project_id, [entry]);
    }
  }

  const allProjects = (projectRes.data as unknown as AquaProject[]).map((p) => ({
    ...p,
    project_members: membersByProject.get(p.id) ?? [],
    project_milestones: milestonesByProject.get(p.id) ?? [],
  }));

  const aquagrowth = new Set(allProjects.filter((p) => p.type === "aquagrowth").map((p) => p.id));
  const incomeByProject: Record<string, number> = {};
  const addIncome = (id: string, amount: number) => {
    incomeByProject[id] = (incomeByProject[id] ?? 0) + amount;
  };
  for (const r of incomeRes.data as { aqua_project_id: string; amount: number }[]) {
    if (!aquagrowth.has(r.aqua_project_id)) addIncome(r.aqua_project_id, r.amount);
  }
  for (const t of capitalRes.data as { project_id: string; amount: number }[]) {
    if (aquagrowth.has(t.project_id)) addIncome(t.project_id, t.amount);
  }

  // Saring catatan, log kerja, dan lampiran tugas + sub-tugas
  const taskIdSet = new Set(tasksRes.data.map((t) => t.id));
  const projectNotes = notesRes.error ? [] : notesRes.data.filter((n) => taskIdSet.has(n.task_id));
  const projectWorkLogs = workLogsRes.error
    ? []
    : workLogsRes.data.filter((l) => l.task_id != null && taskIdSet.has(l.task_id));
  const taskAttachmentRows = attachmentsRes.error
    ? []
    : attachmentsRes.data.filter((a) => taskIdSet.has(a.record_id));
  const initialAttachmentsByTask = groupAttachmentsByRecord(taskAttachmentRows);

  return (
    <ProjectWorkspace
      initialProjects={allProjects}
      initialTasks={tasksRes.data}
      initialNotes={projectNotes}
      initialAttachmentsByTask={initialAttachmentsByTask}
      initialWorkLogs={projectWorkLogs}
      initialRecurrences={(recurrencesRes.data ?? []) as TaskRecurrence[]}
      recurrencesReady={!recurrencesRes.error}
      holidays={(holidaysRes.data ?? []).map((h) => h.date)}
      kpis={(kpisRes.data ?? []) as KpiChoice[]}
      incomeByProject={incomeByProject}
      departments={(deptsRes.data ?? []) as { code: string; name: string }[]}
      employees={employees}
      sprints={(sprintsRes.data ?? []) as Sprint[]}
      me={me!}
      today={today}
      initialProjectId={initialProjectId}
      initialTab={initialTab}
      initialTaskId={initialTaskId}
      initialPic={initialPic}
      initialStatus={initialStatus}
      initialSprint={initialSprint}
      initialTypeFilter={typeFilter}
      guide={<GuideBox code="APP-11" title="Cara memakai Proyek & Program" />}
    />
  );
}
