import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { TASK_SELECT, type EmployeeLite, type Sprint, type Task, type TaskNote } from "@/lib/tasks";
import type { TaskWorkstream } from "@/lib/task-workstreams";
import type { TaskRecurrence } from "@/lib/task-recurrence";
import type { KpiChoice } from "@/lib/kpi-choices";
import type { TaskWorkLog } from "@/lib/task-logs";
import { groupAttachmentsByRecord, loadModuleAttachments } from "@/lib/module-attachments-server";
import TaskBoard, { type Filters } from "./TaskBoard";

export const metadata: Metadata = { title: "Tugas - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function TugasPage({ searchParams }: { searchParams: SearchParams }) {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const params = await searchParams;
  const param = (key: string) => {
    const v = params[key];
    return typeof v === "string" ? v : undefined;
  };

  // Hanya muat tugas sprint yang dilihat (database jauh: 447 tugas ~0,8 detik, satu sprint ~0,3 detik).
  const sprintParam = param("sprint");
  const today = todayJakarta();
  const scope =
    sprintParam === "semua" || sprintParam === "tanpa" || /^\d+$/.test(sprintParam ?? "")
      ? sprintParam!
      : "berjalan";
  const tasksQuery = () => {
    if (scope === "semua") return supabase.from("tasks").select(TASK_SELECT).order("id");
    if (scope === "tanpa") return supabase.from("tasks").select(TASK_SELECT).is("sprint_id", null).order("id");
    if (scope === "berjalan") {
      return supabase
        .from("tasks")
        .select(`${TASK_SELECT}, sprints!inner(end_date)`)
        .gte("sprints.end_date", today)
        .order("id");
    }
    return supabase.from("tasks").select(TASK_SELECT).eq("sprint_id", Number(scope)).order("id");
  };

  // Semua query dijalankan bersamaan (Promise.all).
  // work_logs tunduk pada RLS: staf melihat log miliknya, head melihat departemennya, admin/CEO semua.
  const [
    tasksRes,
    employeesRes,
    departmentsRes,
    sprintsRes,
    notesRes,
    remindersRes,
    programsRes,
    kpisRes,
    workLogsRes,
    workstreamsRes,
    recurrencesRes,
    holidaysRes,
    myMembershipsRes,
    myLedProjectsRes,
  ] = await Promise.all([
    fetchAll<Task>(tasksQuery),
    supabase.from("employees").select("id, full_name, dept_code, is_active").order("full_name"),
    supabase.from("departments").select("code, name").order("code"),
    supabase.from("sprints").select("id, name, start_date, end_date").order("id"),
    fetchAll<TaskNote>(() =>
      supabase
        .from("task_notes")
        .select("id, task_id, author_id, body, created_at, updated_at")
        .order("created_at")
        .order("id"),
    ),
    supabase.from("task_reminders").select("task_id, remind_at"),
    supabase.from("aqua_projects").select("id, name").not("stage", "in", "(completed,cancelled)").order("name"),
    supabase.from("kpi_items").select("id, dept_code, objective_code, objective, item").order("dept_code").order("objective_code"),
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
      .from("task_workstreams")
      .select("id, dept_code, name, color, description, sort_order, is_active")
      .order("dept_code")
      .order("sort_order")
      .order("name"),
    supabase
      .from("task_recurrences")
      .select("*")
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("holidays").select("date").gte("date", today),
    supabase.from("project_members").select("project_id, is_lead").eq("employee_id", me.id),
    supabase.from("aqua_projects").select("id").eq("pic_id", me.id),
  ]);

  const error =
    tasksRes.error ??
    employeesRes.error ??
    departmentsRes.error ??
    sprintsRes.error ??
    notesRes.error ??
    remindersRes.error;
  if (error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat tugas: {error.message}
        </p>
      </main>
    );
  }

  const departments = (departmentsRes.data ?? []) as { code: string; name: string }[];
  const rawView = param("tampilan");
  const initialView: Filters["view"] =
    rawView === "kanban" || rawView === "pic" || rawView === "workstream" ? rawView : "list";

  // Buka /tugas tanpa filter di URL: otomatis tampilkan tugas berstatus Berjalan
  // di periode saat ini sesuai departemen karyawan.
  const isFreshVisit =
    !param("sprint") &&
    !param("dept") &&
    !param("status") &&
    !param("pic") &&
    !param("workstream") &&
    !param("program") &&
    !param("terlambat") &&
    !param("prioritas") &&
    !param("jenis") &&
    !param("cari");
  const defaultDept =
    isFreshVisit && me.dept_code && departments.some((d) => d.code === me.dept_code)
      ? me.dept_code
      : undefined;
  const defaultStatus: Filters["status"] | undefined = isFreshVisit ? "on_going" : undefined;

  const initial: Partial<Filters> = {
    dept: param("dept") ?? defaultDept,
    sprint: param("sprint"),
    pic: param("pic"),
    status: (param("status") as Filters["status"] | undefined) ?? defaultStatus,
    workstream: param("workstream"),
    program: param("program"),
    overdue: param("terlambat") === "1",
    priorityOnly: param("prioritas") === "1",
    kind: param("jenis") === "rutin" ? "recurring" : param("jenis") === "sekali" ? "one_off" : "",
    from: param("dari"),
    to: param("sampai"),
    sort:
      param("urut") === "diperbarui"
        ? "updated"
        : param("urut") === "prioritas"
          ? "priority"
          : param("urut") === "judul"
            ? "title"
            : param("urut") === "terbaru"
              ? "newest"
              : "deadline",
    dir: param("arah") === "turun" ? "desc" : "asc",
    view: initialView,
    q: param("cari"),
  };

  const workstreams = workstreamsRes.error ? [] : ((workstreamsRes.data ?? []) as TaskWorkstream[]);
  const workstreamMigrationReady = !workstreamsRes.error;
  const recurrences = recurrencesRes.error ? [] : ((recurrencesRes.data ?? []) as TaskRecurrence[]);
  const recurrenceMigrationReady = !recurrencesRes.error;
  const holidays = holidaysRes.error ? [] : ((holidaysRes.data ?? []) as { date: string }[]).map((h) => h.date);

  const workLogs = workLogsRes.error ? [] : workLogsRes.data;
  const workLogAttachments =
    workLogs.length > 0
      ? groupAttachmentsByRecord(
          await loadModuleAttachments(supabase, {
            module: "work_log",
            recordIds: workLogs.map((l) => l.id),
            purpose: "proof",
          }),
        )
      : {};

  const memberProjectIds = new Set<string>();
  const leadProjectIds = new Set<string>();
  if (!myMembershipsRes.error) {
    for (const m of (myMembershipsRes.data ?? []) as { project_id: string; is_lead: boolean }[]) {
      memberProjectIds.add(m.project_id);
      if (m.is_lead) leadProjectIds.add(m.project_id);
    }
  }
  if (!myLedProjectsRes.error) {
    for (const p of (myLedProjectsRes.data ?? []) as { id: string }[]) {
      memberProjectIds.add(p.id);
      leadProjectIds.add(p.id);
    }
  }

  return (
    <TaskBoard
      key={scope}
      guide={<GuideBox code="APP-02" />}
      tasks={tasksRes.data}
      workLogs={workLogs}
      workLogAttachments={workLogAttachments}
      employees={(employeesRes.data ?? []) as EmployeeLite[]}
      departments={departmentsRes.data ?? []}
      sprints={(sprintsRes.data ?? []) as Sprint[]}
      programs={programsRes.data ?? []}
      memberProjectIds={[...memberProjectIds]}
      leadProjectIds={[...leadProjectIds]}
      kpis={(kpisRes.data ?? []) as KpiChoice[]}
      workstreams={workstreams}
      workstreamMigrationReady={workstreamMigrationReady}
      recurrences={recurrences}
      recurrenceMigrationReady={recurrenceMigrationReady}
      holidays={holidays}
      scope={scope}
      notes={notesRes.data}
      reminders={remindersRes.data ?? []}
      me={{ id: me.id, app_role: me.app_role, dept_code: me.dept_code }}
      today={today}
      initial={initial}
    />
  );
}
