"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlySupabaseError } from "@/lib/supabase-error";
import { todayJakarta } from "@/lib/format";
import { isIsoDate } from "@/lib/travel";
import {
  DEPT_DEFAULT_COLOR,
  PROJECT_COLORS,
  PROJECT_COLUMNS,
  PROJECT_HEALTH_LABEL,
  PROJECT_TYPES,
  isAquaEditor,
  projectMembersPayload,
  sortProjectsByPriority,
  type AquaProject,
  type AquaStage,
  type ProjectColor,
  type ProjectHealth,
  type ProjectType,
  type ProjectUpdate,
} from "@/lib/aquaculture";
import {
  STATUS_ORDER,
  TASK_SELECT,
  defaultSprint,
  type Sprint,
  type Task,
  type TaskNote,
  type TaskStatus,
} from "@/lib/tasks";
import { findSprintForDate } from "./sprint-utils";
import { rowValues, sameValue, type ApplyResult, type RowValues } from "@/lib/bulk-sheet";
import {
  MH,
  milestoneFromValues,
  milestoneSheetDef,
  type MilestoneSheetCtx,
  type MilestoneSheetOp,
  type MilestoneSheetRow,
} from "@/lib/bulk-milestones";
import type { Milestone } from "@/lib/programs";
import type { ModuleAttachmentInput, ModuleAttachmentRow } from "@/lib/module-attachments";
import {
  loadModuleAttachments,
  precheckModuleAttachments,
  syncModuleAttachments,
} from "@/lib/module-attachments-server";

type Fail = { ok: false; message: string };
type OkSimple = { ok: true };

const SESSION_ENDED = "Sesi login berakhir. Silakan masuk lagi.";

const friendlyErr = (err: { message?: string | null; code?: string | null } | string) =>
  friendlySupabaseError(err, "Gagal memproses perubahan proyek. Silakan coba lagi.");

function revalidateWorkspace(projectId?: string) {
  revalidatePath("/projects");
  revalidatePath("/tugas");
  revalidatePath("/log-kerja");
  revalidatePath("/kalender");
  revalidatePath("/tanggung-jawab");
  revalidatePath("/");
  if (projectId) revalidatePath(`/projects/${projectId}`, "layout");
}

export type QuickProjectCreated = {
  id: string;
  number: string | null;
  name: string;
  dept_code: string | null;
  color: ProjectColor | null;
  sort_order: number | null;
  stage: string | null;
};

// Buat proyek / ruang kerja cepat langsung dari dropdown Tugas atau Log Kerja.
export async function quickCreateProjectWorkspace(input: {
  name: string;
  dept_code?: string | null;
}): Promise<{ ok: true; project: QuickProjectCreated } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };

  const name = input.name.trim();
  if (!name) return { ok: false, message: "Nama proyek baru wajib diisi." };
  if (name.length > 150) return { ok: false, message: "Nama proyek maksimal 150 karakter." };

  // Sesuai RLS migrasi 119: admin/CEO/AQ editor bebas pilih dept atau Lintas Divisi;
  // head boleh dept sendiri atau Lintas Divisi; staff wajib dept sendiri.
  const canCrossDept = me.app_role === "admin" || me.app_role === "ceo" || isAquaEditor(me);
  const canNullDept = canCrossDept || me.app_role === "head";
  let deptCode: string | null = input.dept_code === undefined ? (me.dept_code ?? null) : (input.dept_code?.trim() || null);
  if (!canCrossDept) {
    if (deptCode && deptCode !== me.dept_code) deptCode = me.dept_code ?? null;
    if (!deptCode && !canNullDept) deptCode = me.dept_code ?? null;
  }

  const color: ProjectColor = (deptCode && DEPT_DEFAULT_COLOR[deptCode]) || "brand";

  const supabase = await createClient();
  const { data: savedId, error } = await supabase.rpc("save_project_workspace", {
    p_id: null,
    p_row: {
      type: "workspace",
      name,
      dept_code: deptCode ?? "",
      description: "",
      category: "",
      location: "",
      partner: "",
      estimated_value: 0,
      start_date: "",
      end_date: "",
      pic_id: me.id,
      priority: 2,
      color,
    },
    p_members: [{ employee_id: me.id, role: null, is_lead: true }],
  });

  if (error) return { ok: false, message: friendlyErr(error) };
  const projectId = savedId as string;

  const { data: row, error: loadErr } = await supabase
    .from("aqua_projects")
    .select("id, number, name, dept_code, color, sort_order, stage")
    .eq("id", projectId)
    .single();

  revalidateWorkspace(projectId);
  if (loadErr || !row) {
    return {
      ok: true,
      project: {
        id: projectId,
        number: null,
        name,
        dept_code: deptCode,
        color,
        sort_order: 0,
        stage: "planned",
      },
    };
  }

  return { ok: true, project: row as unknown as QuickProjectCreated };
}

// ---------- 1. Simpan Proyek / Ruang Kerja + Anggota (satu transaksi RPC save_project_workspace) ----------

export type WorkspaceInput = {
  type: ProjectType;
  name: string;
  dept_code: string | null; // null = Lintas Divisi
  description: string;
  category?: string;
  location?: string;
  partner?: string;
  estimated_value?: number;
  start_date: string;
  end_date: string;
  pic_id: string;
  priority: number;
  color: ProjectColor;
  stage?: AquaStage;
  stage_note?: string;
  members: { employee_id: string; role: string; is_lead: boolean }[];
};

export async function saveProjectWorkspace(
  input: WorkspaceInput,
  id: string | null,
): Promise<{ ok: true; project: AquaProject } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };

  const name = input.name.trim();
  if (!name) return { ok: false, message: "Nama proyek / ruang kerja wajib diisi." };
  if (!PROJECT_TYPES.includes(input.type)) return { ok: false, message: "Jenis proyek tidak valid." };
  if (![1, 2, 3].includes(input.priority)) return { ok: false, message: "Prioritas tidak valid." };
  if (!PROJECT_COLORS.includes(input.color)) return { ok: false, message: "Warna tidak valid." };
  for (const d of [input.start_date, input.end_date]) {
    if (d && !isIsoDate(d)) return { ok: false, message: "Format tanggal tidak valid." };
  }
  if (input.start_date && input.end_date && input.end_date < input.start_date) {
    return { ok: false, message: "Tanggal selesai tidak boleh sebelum tanggal mulai." };
  }

  const picId = input.pic_id || me.id;
  const membersList = input.members.length
    ? projectMembersPayload(input.members)
    : [{ employee_id: picId, role: null, is_lead: true }];

  const supabase = await createClient();
  const { data: savedId, error } = await supabase.rpc("save_project_workspace", {
    p_id: id,
    p_row: {
      type: input.type,
      name,
      dept_code: input.dept_code ?? "",
      description: input.description.trim(),
      category: input.type === "other" ? (input.category ?? "").trim() : "",
      location: (input.location ?? "").trim(),
      partner: (input.partner ?? "").trim(),
      estimated_value: input.estimated_value ?? 0,
      start_date: input.start_date,
      end_date: input.end_date,
      pic_id: picId,
      priority: input.priority,
      color: input.color,
      ...(input.stage ? { stage: input.stage } : {}),
      ...(input.stage_note ? { stage_note: input.stage_note } : {}),
    },
    p_members: membersList,
  });

  if (error) return { ok: false, message: friendlyErr(error) };
  const projectId = savedId as string;

  const [loadedRes, membersRes, milestonesRes] = await Promise.all([
    supabase.from("aqua_projects").select(PROJECT_COLUMNS).eq("id", projectId).single(),
    supabase
      .from("project_members")
      .select("employee_id, role, is_lead, employee:employees(full_name, dept_code)")
      .eq("project_id", projectId),
    supabase
      .from("project_milestones")
      .select("id, title, due_date, pic_id, done_at, pic:employees!project_milestones_pic_id_fkey(full_name)")
      .eq("project_id", projectId),
  ]);
  if (loadedRes.error || !loadedRes.data) {
    revalidateWorkspace(projectId);
    return {
      ok: false,
      message: loadedRes.error
        ? friendlySupabaseError(loadedRes.error, "Tersimpan, tetapi gagal memuat ulang data proyek.")
        : "Tersimpan, tetapi gagal memuat ulang data proyek.",
    };
  }

  const hydrated: AquaProject = {
    ...(loadedRes.data as unknown as AquaProject),
    project_members: (membersRes.data ?? []) as unknown as AquaProject["project_members"],
    project_milestones: (milestonesRes.data ?? []) as unknown as AquaProject["project_milestones"],
  };

  revalidateWorkspace(projectId);
  return { ok: true, project: hydrated };
}

export async function deleteProjectWorkspace(id: string): Promise<OkSimple | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const supabase = await createClient();
  const { data, error } = await supabase.from("aqua_projects").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyErr(error) };
  if (!data?.length) {
    return { ok: false, message: "Proyek ini tidak bisa dihapus (hanya ketua/head/admin, dan tanpa catatan keuangan)." };
  }
  revalidateWorkspace();
  return { ok: true };
}

// ---------- 2. Prioritas & Urutan Proyek ----------

export async function setProjectPriority(id: string, priority: number): Promise<OkSimple | Fail> {
  if (![1, 2, 3].includes(priority)) return { ok: false, message: "Prioritas tidak valid." };
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const supabase = await createClient();
  const { error } = await supabase.from("aqua_projects").update({ priority, sort_order: 999 }).eq("id", id);
  if (error) return { ok: false, message: friendlyErr(error) };
  revalidateWorkspace(id);
  return { ok: true };
}

export async function moveProjectOrder(id: string, dir: -1 | 1): Promise<OkSimple | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("aqua_projects")
    .select("id, name, priority, sort_order, stage")
    .not("stage", "in", "(completed,cancelled)");
  if (error) return { ok: false, message: friendlyErr(error) };
  const rows = (data ?? []) as { id: string; name: string; priority: number; sort_order: number }[];
  const target = rows.find((p) => p.id === id);
  if (!target) return { ok: false, message: "Proyek tidak ditemukan." };
  const group = sortProjectsByPriority(rows.filter((p) => p.priority === target.priority));
  const i = group.findIndex((p) => p.id === id);
  const j = i + dir;
  if (j < 0 || j >= group.length) return { ok: true };
  [group[i], group[j]] = [group[j], group[i]];
  for (const [k, p] of group.entries()) {
    if (p.sort_order === k + 1) continue;
    const { error: e } = await supabase.from("aqua_projects").update({ sort_order: k + 1 }).eq("id", p.id);
    if (e) return { ok: false, message: friendlyErr(e) };
  }
  revalidateWorkspace(id);
  return { ok: true };
}

// ---------- 3. Milestone & Laporan Status Proyek ----------

export async function addProjectMilestone(
  projectId: string,
  m: { title: string; due_date: string; pic_id: string },
): Promise<{ ok: true; milestone: { id: number; title: string; due_date: string | null; pic_id: string | null; done_at: string | null; pic: { full_name: string } | null } } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const title = m.title.trim();
  if (!title) return { ok: false, message: "Judul milestone belum diisi." };
  if (m.due_date && !isIsoDate(m.due_date)) return { ok: false, message: "Format tanggal tidak valid." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_milestones")
    .insert({ project_id: projectId, title, due_date: m.due_date || null, pic_id: m.pic_id || null })
    .select("id, title, due_date, pic_id, done_at, pic:employees!project_milestones_pic_id_fkey(full_name)")
    .single();
  if (error) {
    return {
      ok: false,
      message: /row-level/i.test(error.message)
        ? "Hanya anggota proyek yang bisa menambah milestone."
        : friendlyErr(error),
    };
  }
  revalidateWorkspace(projectId);
  return {
    ok: true,
    milestone: data as unknown as {
      id: number;
      title: string;
      due_date: string | null;
      pic_id: string | null;
      done_at: string | null;
      pic: { full_name: string } | null;
    },
  };
}

export async function toggleProjectMilestone(
  projectId: string,
  milestoneId: number,
  done: boolean,
): Promise<{ ok: true; done_at: string | null } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const doneAt = done ? new Date().toISOString() : null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_milestones")
    .update({ done_at: doneAt })
    .eq("id", milestoneId)
    .select("id");
  if (error) return { ok: false, message: friendlyErr(error) };
  if (!data?.length) return { ok: false, message: "Hanya anggota proyek yang bisa mengubah milestone." };
  revalidateWorkspace(projectId);
  return { ok: true, done_at: doneAt };
}

export async function deleteProjectMilestone(projectId: string, milestoneId: number): Promise<OkSimple | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_milestones").delete().eq("id", milestoneId).select("id");
  if (error) return { ok: false, message: friendlyErr(error) };
  if (!data?.length) return { ok: false, message: "Hanya anggota proyek yang bisa menghapus milestone." };
  revalidateWorkspace(projectId);
  return { ok: true };
}

export async function addProjectUpdate(
  projectId: string,
  health: ProjectHealth,
  body: string,
): Promise<{ ok: true; update: ProjectUpdate } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  if (!(health in PROJECT_HEALTH_LABEL)) return { ok: false, message: "Pilih kondisi proyek." };
  const clean = body.trim();
  if (!clean) return { ok: false, message: "Isi laporan status belum ditulis." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_updates")
    .insert({ project_id: projectId, health, body: clean })
    .select("id, project_id, health, body, created_at, author:employees!project_updates_author_id_fkey(full_name)")
    .single();
  if (error) {
    return {
      ok: false,
      message: /row-level/i.test(error.message)
        ? "Hanya anggota proyek yang bisa menulis laporan status."
        : friendlyErr(error),
    };
  }
  revalidateWorkspace(projectId);
  return { ok: true, update: data as unknown as ProjectUpdate };
}

export async function loadProjectUpdatesAndKpis(projectId: string): Promise<{
  ok: true;
  updates: ProjectUpdate[];
  kpis: { id: number; dept_code: string; item: string; is_done: boolean }[];
} | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const supabase = await createClient();
  const [updRes, kpiRes] = await Promise.all([
    supabase
      .from("project_updates")
      .select("id, project_id, health, body, created_at, author:employees!project_updates_author_id_fkey(full_name)")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
    supabase
      .from("kpi_items")
      .select("id, dept_code, item, is_done")
      .eq("project_id", projectId)
      .order("dept_code")
      .order("id"),
  ]);
  if (updRes.error) return { ok: false, message: friendlySupabaseError(updRes.error, "Gagal memuat laporan status proyek.") };
  return {
    ok: true,
    updates: (updRes.data ?? []) as unknown as ProjectUpdate[],
    kpis: (kpiRes.data ?? []) as { id: number; dept_code: string; item: string; is_done: boolean }[],
  };
}

// ---------- 4. Tugas Inline ala ClickUp (Sinkron Penuh dengan /tugas) ----------

async function reloadTask(taskId: string): Promise<Task | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("tasks").select(TASK_SELECT).eq("id", taskId).maybeSingle();
  return (data as unknown as Task | null) ?? null;
}

export async function quickCreateProjectTask(input: {
  project_id: string;
  dept_code: string;
  title: string;
  status?: TaskStatus;
  deadline?: string | null;
  start_date?: string | null;
  is_priority?: boolean;
  pic_ids?: string[];
  notes?: string;
  output?: string;
}): Promise<{ ok: true; task: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const title = input.title.trim();
  if (!title) return { ok: false, message: "Judul tugas wajib diisi." };

  const supabase = await createClient();
  const { data: sprintData } = await supabase.from("sprints").select("id, name, start_date, end_date").order("id");
  const allSprints = (sprintData ?? []) as Sprint[];
  const curSprint =
    findSprintForDate(allSprints, input.deadline) ?? defaultSprint(allSprints, todayJakarta());

  const dept = input.dept_code || me.dept_code || "MGT";
  const pics = input.pic_ids && input.pic_ids.length > 0 ? input.pic_ids : [me.id];

  const { data: taskId, error } = await supabase.rpc("save_task", {
    p_task: null,
    p_row: {
      dept_code: dept,
      title,
      workstream: null,
      output: (input.output ?? "").trim() || null,
      status: input.status ?? "not_started",
      start_date: input.start_date || null,
      deadline: input.deadline || null,
      is_priority: !!input.is_priority,
      sprint_id: curSprint?.id ?? null,
      program_id: null,
      project_id: input.project_id,
      kpi_item_id: null,
      notes: (input.notes ?? "").trim() || null,
    },
    p_pics: pics,
    p_supports: [],
  });

  if (error) return { ok: false, message: friendlyErr(error) };
  const loaded = await reloadTask(taskId as string);
  if (!loaded) return { ok: false, message: "Tugas tersimpan, tetapi gagal memuat ulang." };
  revalidateWorkspace(input.project_id);
  return { ok: true, task: loaded };
}

export async function inlineUpdateProjectTask(
  taskId: string,
  patch: Partial<{
    title: string;
    status: TaskStatus;
    start_date: string | null;
    deadline: string | null;
    is_priority: boolean;
    notes: string | null;
    output: string | null;
    project_id: string | null;
    sprint_id: number | null;
  }>,
): Promise<{ ok: true; task: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };

  const clean: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    const t = patch.title.trim();
    if (!t) return { ok: false, message: "Judul tugas tidak boleh kosong." };
    clean.title = t;
  }
  if (patch.status !== undefined) {
    if (!STATUS_ORDER.includes(patch.status)) return { ok: false, message: "Status tugas tidak valid." };
    clean.status = patch.status;
  }
  if (patch.start_date !== undefined) {
    if (patch.start_date && !isIsoDate(patch.start_date)) return { ok: false, message: "Tanggal mulai tidak valid." };
    clean.start_date = patch.start_date || null;
  }
  if (patch.deadline !== undefined) {
    if (patch.deadline && !isIsoDate(patch.deadline)) return { ok: false, message: "Tanggal deadline tidak valid." };
    clean.deadline = patch.deadline || null;
  }
  if (patch.is_priority !== undefined) clean.is_priority = patch.is_priority;
  if (patch.notes !== undefined) clean.notes = patch.notes?.trim() || null;
  if (patch.output !== undefined) clean.output = patch.output?.trim() || null;
  if (patch.project_id !== undefined) clean.project_id = patch.project_id || null;
  if (patch.sprint_id !== undefined) clean.sprint_id = patch.sprint_id;

  const supabase = await createClient();
  if (patch.deadline && patch.sprint_id === undefined) {
    const { data: sprintData } = await supabase.from("sprints").select("id, name, start_date, end_date").order("id");
    const matched = findSprintForDate((sprintData ?? []) as Sprint[], patch.deadline);
    if (matched) clean.sprint_id = matched.id;
  }
  const { data, error } = await supabase.from("tasks").update(clean).eq("id", taskId).select(TASK_SELECT);
  if (error) return { ok: false, message: friendlyErr(error) };
  if (!data || data.length === 0) {
    return { ok: false, message: "Anda tidak berhak mengubah tugas ini (daftar sebagai anggota proyek terlebih dahulu)." };
  }

  const updated = data[0] as unknown as Task;
  revalidateWorkspace(updated.project_id ?? undefined);
  return { ok: true, task: updated };
}

export async function inlineSetTaskPeople(
  taskId: string,
  picIds: string[],
  supportIds: string[],
): Promise<{ ok: true; task: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const cleanPics = [...new Set(picIds.filter(Boolean))];
  if (cleanPics.length === 0) return { ok: false, message: "Pilih minimal satu PIC untuk tugas ini." };
  const cleanSupports = [...new Set(supportIds.filter((id) => id && !cleanPics.includes(id)))];

  const supabase = await createClient();
  const { data: existing, error: loadErr } = await supabase.from("tasks").select(TASK_SELECT).eq("id", taskId).maybeSingle();
  if (loadErr || !existing) return { ok: false, message: "Tugas tidak ditemukan." };
  const t = existing as unknown as Task;

  const { error } = await supabase.rpc("save_task", {
    p_task: taskId,
    p_row: {
      dept_code: t.dept_code,
      title: t.title,
      workstream: t.workstream,
      output: t.output,
      status: t.status,
      start_date: t.start_date,
      deadline: t.deadline,
      is_priority: t.is_priority,
      sprint_id: t.sprint_id,
      program_id: t.program_id ?? null,
      project_id: t.project_id ?? null,
      kpi_item_id: t.kpi_item_id ?? null,
      notes: t.notes,
    },
    p_pics: cleanPics,
    p_supports: cleanSupports,
  });

  if (error) return { ok: false, message: friendlyErr(error) };
  const reloaded = await reloadTask(taskId);
  if (!reloaded) return { ok: false, message: "PIC diperbarui, tetapi gagal memuat ulang tugas." };
  revalidateWorkspace(reloaded.project_id ?? undefined);
  return { ok: true, task: reloaded };
}

export async function inlineDeleteProjectTask(taskId: string, projectId?: string | null): Promise<OkSimple | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").delete().eq("id", taskId).select("id");
  if (error) return { ok: false, message: friendlyErr(error) };
  if (!data?.length) return { ok: false, message: "Hapus tugas hanya untuk Admin, Head departemen, atau Ketua Proyek." };
  revalidateWorkspace(projectId ?? undefined);
  return { ok: true };
}

export async function addProjectTaskComment(
  taskId: string,
  body: string,
): Promise<{ ok: true; note: TaskNote } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const clean = body.trim();
  if (!clean) return { ok: false, message: "Komentar tidak boleh kosong." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("task_notes")
    .insert({ task_id: taskId, author_id: me.id, body: clean })
    .select("id, task_id, author_id, body, created_at, updated_at")
    .single();
  if (error) return { ok: false, message: friendlyErr(error) };

  if (clean.includes("@")) {
    const [{ loadActiveMentionPeople, dispatchCommentMentions }, taskRes] = await Promise.all([
      import("@/lib/mentions-server"),
      supabase.from("tasks").select("title, project_id, dept_code").eq("id", taskId).maybeSingle(),
    ]);
    const people = await loadActiveMentionPeople(supabase);
    const t = taskRes.data as { title: string; project_id: string | null; dept_code: string } | null;
    await dispatchCommentMentions(supabase, {
      text: clean,
      allowedPeople: people,
      actorId: me.id,
      module: "tugas",
      recordTitle: t?.title ?? "Tugas",
      link: t?.project_id
        ? `/projects?proyek=${t.project_id}&tab=list&tugas=${taskId}#task-${taskId}`
        : `/projects?proyek=semua&tab=tasks&tugas=${taskId}#task-${taskId}`,
      isPrivate: false,
      taskId,
    });
  }

  revalidatePath("/projects");
  revalidatePath("/tugas");
  return { ok: true, note: data as unknown as TaskNote };
}

export async function deleteProjectTaskComment(noteId: string): Promise<OkSimple | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const supabase = await createClient();
  const { data, error } = await supabase.from("task_notes").delete().eq("id", noteId).select("id");
  if (error) return { ok: false, message: friendlyErr(error) };
  if (!data?.length) return { ok: false, message: "Anda tidak berhak menghapus komentar ini." };
  revalidatePath("/projects");
  revalidatePath("/tugas");
  return { ok: true };
}

export async function saveProjectTaskAttachments(
  taskId: string,
  purpose: string,
  list: ModuleAttachmentInput[],
): Promise<{ ok: true; attachments: ModuleAttachmentRow[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const cleanPurpose = purpose.trim();
  const validPurpose =
    cleanPurpose === "task_attachment" ||
    (cleanPurpose.startsWith("task_subtask:") && cleanPurpose.length > "task_subtask:".length && cleanPurpose.length <= 80);
  if (!validPurpose) return { ok: false, message: "Tujuan lampiran tidak valid." };

  const pre = await precheckModuleAttachments(list, me.id);
  if (!pre.ok) return pre;

  const supabase = await createClient();
  const { data: taskRow, error: taskErr } = await supabase
    .from("tasks")
    .select("id, title")
    .eq("id", taskId)
    .maybeSingle();
  if (taskErr) return { ok: false, message: friendlyErr(taskErr) };
  if (!taskRow) return { ok: false, message: "Tugas tidak ditemukan." };

  const syncRes = await syncModuleAttachments(supabase, {
    employeeId: me.id,
    module: "project_report",
    recordId: taskId,
    purpose: cleanPurpose,
    list,
    replace: true,
    folderTitle: `Tugas - ${(taskRow as { title: string }).title}`.slice(0, 80),
  });
  if (!syncRes.ok) return syncRes;

  const attachments = await loadModuleAttachments(supabase, {
    module: "project_report",
    recordIds: [taskId],
  });
  revalidatePath("/projects");
  return { ok: true, attachments };
}

// ---------- 5. Impor/Ekspor Excel Milestone Proyek (menggunakan tabel project_milestones) ----------

const PROJECT_MS_SELECT =
  "id, title, due_date, pic_id, done_at, project_id, project:aqua_projects(name), pic:employees!project_milestones_pic_id_fkey(full_name)";
type ProjectMsRow = Milestone & { project_id: string; project: { name: string } | null };

export async function fetchProjectMilestonesForSheet(
  ids: number[],
): Promise<{ ok: true; rows: MilestoneSheetRow[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  const list = [...new Set(ids.filter((n) => Number.isInteger(n)))];
  const supabase = await createClient();
  const rows: MilestoneSheetRow[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const { data, error } = await supabase
      .from("project_milestones")
      .select(PROJECT_MS_SELECT)
      .in("id", list.slice(i, i + 100));
    if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal memuat milestone.") };
    for (const r of (data ?? []) as unknown as ProjectMsRow[]) {
      rows.push({ m: r, programId: r.project_id, programName: r.project?.name ?? "" });
    }
  }
  return { ok: true, rows };
}

export async function applyProjectMilestoneSheet(
  ops: MilestoneSheetOp[],
): Promise<{ ok: true; results: ApplyResult[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: SESSION_ENDED };
  if (ops.length > 25) return { ok: false, message: "Terlalu banyak sekaligus (maks. 25 per kiriman)." };
  const supabase = await createClient();
  const [projs, emps] = await Promise.all([
    supabase.from("aqua_projects").select("id, name"),
    supabase.from("employees").select("id, full_name").eq("is_active", true),
  ]);
  if (projs.error || emps.error) {
    return { ok: false, message: friendlySupabaseError(projs.error ?? emps.error, "Gagal memuat data pendukung.") };
  }
  const ctx: MilestoneSheetCtx = { programs: projs.data ?? [], employees: emps.data ?? [] };
  const def = milestoneSheetDef(ctx);
  const cur = await fetchProjectMilestonesForSheet(ops.filter((o) => o.id).map((o) => Number(o.id)));
  if (!cur.ok) return cur;
  const byId = new Map(cur.rows.map((r) => [String(r.m.id), r]));
  const kindOf = (col: string) => def.columns.find((c) => c.header === col)?.kind ?? "text";
  const rightsMsg = "Hanya anggota proyek yang bisa mengubah milestone.";

  const results = await Promise.all(
    ops.map(async (op): Promise<ApplyResult> => {
      const res = (status: ApplyResult["status"], message: string): ApplyResult => ({
        id: op.id,
        line: op.line,
        label: op.label,
        status,
        message,
      });
      try {
        let v: RowValues;
        if (op.op === "add") {
          v = {};
          for (const c of def.columns) v[c.header] = c.kind === "bool" ? "Tidak" : "";
        } else {
          const row = byId.get(op.id);
          if (!row) return res("skipped", "Milestone sudah tidak ada.");
          v = rowValues(def, row);
          if (op.op === "delete") {
            const changed = op.baseline
              ? def.columns.filter((c) => !c.readOnly && !c.addOnly && !sameValue(c.kind, v[c.header] ?? "", op.baseline![c.header] ?? ""))
              : [];
            if (changed.length) {
              return res("skipped", `Bentrok: diubah di aplikasi sejak ekspor (${changed.map((c) => c.header).join(", ")}).`);
            }
            const r = await supabase.from("project_milestones").delete().eq("id", Number(op.id)).select("id");
            if (r.error) return res("failed", friendlyErr(r.error));
            return r.data?.length ? res("ok", "Dihapus.") : res("skipped", rightsMsg);
          }
          for (const ch of op.changes) {
            if (!sameValue(kindOf(ch.col), v[ch.col] ?? "", ch.from)) {
              return res("skipped", `Bentrok: kolom ${ch.col} sudah berubah di aplikasi sejak pratinjau.`);
            }
          }
        }
        for (const ch of op.changes) v[ch.col] = ch.to;
        const parsed = milestoneFromValues(v, ctx, op.op === "add");
        if (!("input" in parsed)) return res("failed", parsed.problems.join(" "));
        const m = parsed.input;
        if (!m.title.trim()) return res("failed", "Judul milestone belum diisi.");
        if (m.due_date && !isIsoDate(m.due_date)) return res("failed", "Tanggal tidak valid.");
        const fields = { title: m.title.trim(), due_date: m.due_date || null, pic_id: m.pic_id || null };

        if (op.op === "add") {
          const r = await supabase
            .from("project_milestones")
            .insert({ project_id: m.programId, ...fields, done_at: m.done ? new Date().toISOString() : null })
            .select("id");
          if (r.error) {
            return r.error.message.includes("row-level")
              ? res("skipped", "Hanya anggota proyek yang bisa menambah milestone.")
              : res("failed", friendlyErr(r.error));
          }
          return res("ok", "Ditambahkan.");
        }
        const patch: Record<string, unknown> = { ...fields };
        if (op.changes.some((c) => c.col === MH.done)) patch.done_at = m.done ? new Date().toISOString() : null;
        const r = await supabase.from("project_milestones").update(patch).eq("id", Number(op.id)).select("id");
        if (r.error) return res("failed", friendlyErr(r.error));
        return r.data?.length ? res("ok", "Diubah.") : res("skipped", rightsMsg);
      } catch (e) {
        return res("failed", friendlySupabaseError(e instanceof Error ? e.message : null, "Kesalahan tak terduga."));
      }
    }),
  );
  revalidateWorkspace();
  return { ok: true, results };
}
