// Pemuat data Reminder. Memakai client pengguna, jadi aturan akses (RLS) tetap berlaku.
// Hak "semua"/"departemen" dicek di sini (server), bukan hanya di tampilan.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Employee } from "@/lib/auth";
import {
  KIND_LABEL,
  REQUEST_COLUMNS,
  faReviewStage,
  requestActionFor,
  statusLabel,
  type RequestRow,
} from "@/lib/requests";
import { addDays, SOON_WINDOW_DAYS, type FlashItem } from "@/lib/reminder-brief";
import { SHIPMENT_STAGE_LABEL, type ShipmentStage } from "@/lib/shipments";
import { taskPath } from "@/lib/tasks";

export type FlashScope = { mine: string } | { dept: string } | "all";
export type FlashScopeRequest = "saya" | "dept" | "semua";

const NO_DEPT = "PROGRAM";

/** Ubah permintaan tab (?flash=) menjadi cakupan yang benar-benar boleh dilihat orang ini. */
export function resolveScope(me: Employee, requested: FlashScopeRequest): FlashScope {
  const wide = me.app_role === "admin" || me.app_role === "ceo";
  if (requested === "semua" && wide) return "all";
  if (requested === "dept" && me.dept_code && (wide || me.app_role === "head")) {
    return { dept: me.dept_code };
  }
  return { mine: me.id };
}

/** Siapa/apa yang ditunggu pengajuan ini, diturunkan dari jenis dan statusnya. */
export function requestWaitingOn(r: Pick<RequestRow, "kind" | "status">): string {
  if (r.status === "ceo_review") return "Persetujuan CEO";
  if (r.status === "needs_revision") return "Perbaikan oleh pemohon";
  if (r.kind === "travel") {
    if (r.status === "submitted") return "Persetujuan penugas";
    if (r.status === "assigner_approved") return "Surat tugas (HR)";
  }
  if (r.kind === "procurement") {
    if (r.status === "submitted") return "Persetujuan head";
    if (r.status === "head_approved") return "Perbandingan vendor (TechOps)";
  }
  if (faReviewStage(r) === "now" || r.status === "in_review") return "Review F&A";
  return statusLabel(r.status, r.kind);
}

// Pengajuan yang menunggu tindakan orang ini. Aturannya satu: requestActionFor di src/lib/requests.ts (audit D-6).
export function waitingOnMe(me: Employee, r: RequestRow): boolean {
  return requestActionFor(me, r) !== null;
}

// sla_due berupa waktu (UTC); tenggatnya dihitung menurut tanggal Jakarta (UTC+7).
export function slaDate(sla: string): string {
  return new Date(Date.parse(sla) + 7 * 3_600_000).toISOString().slice(0, 10);
}

type EmpLite = { id: string; full_name: string; dept_code: string | null };

type TaskRow = {
  id: string;
  dept_code: string;
  project_id?: string | null;
  title: string;
  deadline: string | null;
  task_people: { employee_id: string; role: "pic" | "support" }[];
};

// Pengiriman yang belum berangkat tetapi sudah bertanggal kirim (audit I-8).
export type ShipRow = { id: string; number: string | null; stage: ShipmentStage; ship_date: string | null; requested_by: string | null };

type MilestoneRow = {
  id: number;
  program_id: string;
  title: string;
  due_date: string | null;
  pic_id: string | null;
  programs: { name: string; status: string } | null;
};

type ProgramRow = {
  id: string;
  name: string;
  end_date: string | null;
  program_people: { employee_id: string; is_lead: boolean }[];
};

export const OPEN_PROGRAM = ["planned", "active", "on_hold"];

/** Data mentah Reminder (5 query bersamaan; melempar error bila salah satu gagal). Dipisah dari penyaringan supaya email pagi cukup memuat sekali. */
export type FlashRows = {
  tasks: TaskRow[];
  milestones: MilestoneRow[];
  programs: ProgramRow[];
  requests: RequestRow[];
  shipments: ShipRow[];
  employees: EmpLite[];
};

export type FlashPrefetch = {
  requests?: Promise<{ data: RequestRow[] | null; error: { message: string } | null }>;
  tasks?: Promise<{ data: TaskRow[] | null; error: { message: string } | null }>;
};

export async function fetchFlashRows(
  supabase: SupabaseClient,
  today: string,
  prefetched?: FlashPrefetch,
): Promise<FlashRows> {
  const end = addDays(today, SOON_WINDOW_DAYS);
  const [tasksRes, msRes, projRes, membersRes, reqRes, shipRes, empRes] = await Promise.all([
    prefetched?.tasks ??
      supabase
        .from("tasks")
        .select("id, dept_code, project_id, title, deadline, task_people(employee_id, role)")
        .neq("status", "done")
        .not("deadline", "is", null)
        .lte("deadline", end),
    supabase
      .from("project_milestones")
      .select("id, project_id, title, due_date, pic_id")
      .is("done_at", null)
      .not("due_date", "is", null)
      .lte("due_date", end),
    supabase
      .from("aqua_projects")
      .select("id, name, stage, end_date, pic_id")
      .not("stage", "in", "(completed,cancelled)"),
    supabase.from("project_members").select("project_id, employee_id, is_lead"),
    prefetched?.requests ??
      supabase
        .from("requests")
        .select(REQUEST_COLUMNS)
        .not("status", "in", "(draft,completed,rejected)"),
    supabase
      .from("shipments")
      .select("id, number, stage, ship_date, requested_by")
      .in("stage", ["requested", "approved", "booked"])
      .not("ship_date", "is", null)
      .lte("ship_date", end),
    supabase.from("employees").select("id, full_name, dept_code"),
  ]);
  // Gagal memuat = lempar error (audit S-29): jangan tampil "tidak ada tenggat" padahal datanya tidak terbaca.
  const failed = [tasksRes, msRes, projRes, membersRes, reqRes, shipRes, empRes].find((r) => r.error);
  if (failed?.error) throw new Error(`Gagal memuat data Reminder: ${failed.error.message}`);

  const openProjects = (projRes.data ?? []) as { id: string; name: string; stage: string; end_date: string | null; pic_id: string | null }[];
  const projById = new Map(openProjects.map((p) => [p.id, p]));
  const membersByProj = new Map<string, { employee_id: string; is_lead: boolean }[]>();
  for (const pm of (membersRes.data ?? []) as { project_id: string; employee_id: string; is_lead: boolean }[]) {
    const list = membersByProj.get(pm.project_id);
    if (list) list.push({ employee_id: pm.employee_id, is_lead: pm.is_lead });
    else membersByProj.set(pm.project_id, [{ employee_id: pm.employee_id, is_lead: pm.is_lead }]);
  }

  const milestones: MilestoneRow[] = (
    (msRes.data ?? []) as { id: number; project_id: string; title: string; due_date: string | null; pic_id: string | null }[]
  ).map((m) => {
    const p = projById.get(m.project_id);
    return {
      id: m.id,
      program_id: m.project_id,
      title: m.title,
      due_date: m.due_date,
      pic_id: m.pic_id,
      programs: p ? { name: p.name, status: "active" } : null,
    };
  });

  const programs: ProgramRow[] = openProjects
    .filter((p) => p.end_date && p.end_date <= end)
    .map((p) => {
      const mems = [...(membersByProj.get(p.id) ?? [])];
      if (p.pic_id && !mems.some((x) => x.employee_id === p.pic_id && x.is_lead)) {
        mems.push({ employee_id: p.pic_id, is_lead: true });
      }
      return {
        id: p.id,
        name: p.name,
        end_date: p.end_date,
        program_people: mems,
      };
    });

  const rawTasks = (tasksRes.data ?? []) as unknown as TaskRow[];
  const tasks = prefetched?.tasks
    ? rawTasks.filter((t) => t.deadline !== null && t.deadline <= end)
    : rawTasks;

  return {
    tasks,
    milestones,
    programs,
    requests: (reqRes.data ?? []) as unknown as RequestRow[],
    shipments: (shipRes.data ?? []) as unknown as ShipRow[],
    employees: (empRes.data ?? []) as EmpLite[],
  };
}

/**
 * Pekerjaan bertenggat sampai 3 hari ke depan (termasuk yang sudah lewat; yang lewat > 7 hari
 * tetap ikut dimuat supaya bisa dihitung jumlahnya oleh groupFlash). Lead dan proyek tidak
 * didaftar (tidak punya tenggat): tampilan hanya menaruh tautan tetap.
 */
export async function loadFlash(
  supabase: SupabaseClient,
  {
    me,
    today,
    scope,
    prefetched,
  }: { me: Employee; today: string; scope: FlashScope; prefetched?: FlashPrefetch },
): Promise<FlashItem[]> {
  return buildFlash(await fetchFlashRows(supabase, today, prefetched), { me, today, scope });
}

/** Saring data mentah menjadi daftar Reminder untuk satu orang dan cakupannya (murni, tanpa database). */
export function buildFlash(
  rows: FlashRows,
  { me, today, scope }: { me: Employee; today: string; scope: FlashScope },
): FlashItem[] {
  // Hak dicek ulang di server: cakupan lebih luas dari hak dipaksa menjadi "saya".
  let eff: FlashScope = scope;
  if (scope === "all" && !(me.app_role === "admin" || me.app_role === "ceo")) {
    eff = { mine: me.id };
  } else if (typeof scope === "object" && "dept" in scope) {
    const wide = me.app_role === "admin" || me.app_role === "ceo";
    const ownHead = me.app_role === "head" && me.dept_code === scope.dept;
    if (!wide && !ownHead) eff = { mine: me.id };
  } else if (typeof scope === "object" && "mine" in scope && scope.mine !== me.id) {
    eff = { mine: me.id };
  }

  const end = addDays(today, SOON_WINDOW_DAYS);

  const emps = new Map<string, EmpLite>(rows.employees.map((e) => [e.id, e]));
  const nameOf = (id: string) => emps.get(id)?.full_name;
  const names = (ids: string[]) => ids.flatMap((id) => nameOf(id) ?? []);

  const mineId = typeof eff === "object" && "mine" in eff ? eff.mine : null;
  const deptOnly = typeof eff === "object" && "dept" in eff ? eff.dept : null;

  const items: FlashItem[] = [];

  // ----- Tugas -----
  for (const t of rows.tasks) {
    const pics = t.task_people.filter((p) => p.role === "pic").map((p) => p.employee_id);
    if (mineId && !pics.includes(mineId)) continue;
    if (deptOnly && t.dept_code !== deptOnly) continue;
    items.push({
      kind: "task",
      id: t.id,
      code: "",
      title: t.title,
      dept_code: t.dept_code,
      people: names(pics),
      due: t.deadline as string,
      href: taskPath(t.id, t.project_id),
    });
  }

  // ----- Milestone program -----
  for (const m of rows.milestones) {
    if (!m.programs || !OPEN_PROGRAM.includes(m.programs.status)) continue;
    const pic = m.pic_id ? emps.get(m.pic_id) : undefined;
    const dept = pic?.dept_code ?? NO_DEPT;
    if (mineId && m.pic_id !== mineId) continue;
    if (deptOnly && dept !== deptOnly) continue;
    items.push({
      kind: "milestone",
      id: `ms-${m.id}`,
      code: "",
      title: `${m.title} (${m.programs.name})`,
      dept_code: dept,
      people: pic ? [pic.full_name] : [],
      due: m.due_date as string,
      href: `/projects?proyek=${m.program_id}`,
    });
  }

  // ----- Program (tenggat = tanggal selesai) -----
  for (const p of rows.programs) {
    const leads = p.program_people.filter((x) => x.is_lead).map((x) => x.employee_id);
    if (mineId && !leads.includes(mineId)) continue;
    const dept = (leads.length ? emps.get(leads[0])?.dept_code : null) ?? NO_DEPT;
    if (deptOnly && dept !== deptOnly) continue;
    items.push({
      kind: "program",
      id: `pg-${p.id}`,
      code: "",
      title: p.name,
      dept_code: dept,
      people: names(leads),
      due: p.end_date as string,
      href: `/projects?proyek=${p.id}`,
    });
  }

  // ----- Pengajuan (tenggat = batas SLA) -----
  for (const r of rows.requests) {
    if (!r.sla_due) continue;
    const due = slaDate(r.sla_due);
    if (due > end) continue;
    const dept = r.dept_code ?? emps.get(r.requester_id)?.dept_code ?? NO_DEPT;
    if (mineId && r.requester_id !== mineId && !waitingOnMe(me, r)) continue;
    if (deptOnly && dept !== deptOnly) continue;
    items.push({
      kind: "request",
      id: r.id,
      code: r.number,
      title: KIND_LABEL[r.kind], // sengaja bukan judul bebas
      dept_code: dept,
      people: [],
      due,
      href: `/pengajuan/${r.id}`,
      waitingOn: requestWaitingOn(r),
    });
  }

  // ----- Pengiriman yang belum berangkat (tenggat = tanggal kirim; pemintanya yang diingatkan) -----
  for (const sh of rows.shipments) {
    if (!sh.ship_date || sh.ship_date > end) continue;
    const dept = (sh.requested_by ? emps.get(sh.requested_by)?.dept_code : null) ?? NO_DEPT;
    if (mineId && sh.requested_by !== mineId) continue;
    if (deptOnly && dept !== deptOnly) continue;
    items.push({
      kind: "shipment",
      id: `ship-${sh.id}`,
      code: "",
      title: [sh.number, SHIPMENT_STAGE_LABEL[sh.stage]].filter(Boolean).join(" · "),
      dept_code: dept,
      people: sh.requested_by ? names([sh.requested_by]) : [],
      due: sh.ship_date,
      href: `/pengiriman/${sh.id}`,
    });
  }

  return items;
}
