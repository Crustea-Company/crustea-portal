"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee, type Employee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { DEPT_DEFAULT_COLOR, type ProjectColor } from "@/lib/aquaculture";
import { defaultSprint, type Sprint } from "@/lib/tasks";
import { matchSprintForDate } from "@/lib/task-recurrence";
import { parseLogForm, parseLogTaskCreate, type LogValues } from "@/lib/work-log-form";
import type { TaskWorkLog } from "@/lib/task-logs";
import type { ModuleAttachmentInput, ModuleAttachmentRow } from "@/lib/module-attachments";
import {
  loadModuleAttachments,
  precheckModuleAttachments,
  syncModuleAttachments,
  trashModuleAttachmentsForRecord,
} from "@/lib/module-attachments-server";

export type FormState = { ok: boolean; message: string } | null;

export type QuickTaskLogResult =
  | { ok: true; message: string; log: TaskWorkLog; attachments?: ModuleAttachmentRow[] }
  | { ok: false; message: string };

function parseAttachmentsJson(raw: FormDataEntryValue | null): ModuleAttachmentInput[] | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const out: ModuleAttachmentInput[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      if (item.kind === "gdrive" && typeof item.drive_upload_id === "string" && item.drive_upload_id.trim()) {
        out.push({
          kind: "gdrive",
          id: typeof item.id === "string" ? item.id : undefined,
          drive_upload_id: item.drive_upload_id.trim(),
          name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "lampiran",
          size_bytes: typeof item.size_bytes === "number" ? item.size_bytes : null,
        });
      } else if (item.kind === "link" && typeof item.url === "string" && item.url.trim()) {
        out.push({
          kind: "link",
          id: typeof item.id === "string" ? item.id : undefined,
          url: item.url.trim(),
          name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : item.url.trim(),
        });
      }
    }
    return out;
  } catch {
    return null;
  }
}

// Catat log kerja cepat langsung dari halaman Tugas (terhubung otomatis ke task_id).
export async function quickAddTaskWorkLog(input: {
  taskId: string;
  kpiItemId?: number | null;
  logDate: string;
  hours: number;
  minutes: number;
  activity: string;
  proof: string;
  attachments?: ModuleAttachmentInput[];
}): Promise<QuickTaskLogResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const attList = input.attachments ?? [];
  if (attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const fd = new FormData();
  fd.set("log_date", input.logDate);
  fd.set("hours", String(input.hours));
  fd.set("minutes", String(input.minutes));
  fd.set("activity", input.activity);
  fd.set("proof", input.proof);
  fd.set("task_id", input.taskId);
  if (input.kpiItemId != null) fd.set("kpi_item_id", String(input.kpiItemId));

  const parsed = parseLogForm(fd, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_logs")
    .insert({ employee_id: me.id, ...parsed.values })
    .select("id, task_id, employee_id, log_date, activity, minutes, proof, is_correction")
    .single();

  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };

  const log = data as unknown as TaskWorkLog;
  let savedAttachments: ModuleAttachmentRow[] = [];
  if (attList.length > 0) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "work_log",
      recordId: log.id,
      purpose: "proof",
      list: attList,
      replace: true,
      folderTitle: `${parsed.values.log_date} - ${parsed.values.activity}`,
    });
    if (!syncRes.ok) {
      revalidatePath("/log-kerja");
      revalidatePath("/tugas");
      return { ok: false, message: `Log tersimpan, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
    savedAttachments = await loadModuleAttachments(supabase, {
      module: "work_log",
      recordIds: [log.id],
      purpose: "proof",
    });
  }

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  revalidatePath("/kpi");
  revalidatePath("/");

  return {
    ok: true,
    log,
    attachments: savedAttachments,
    message: log.is_correction
      ? "Log tersimpan sebagai koreksi (periode sudah dikunci)."
      : "Log kerja tersimpan dan terhubung ke tugas.",
  };
}

// Membuat tugas baru (dan opsional proyek baru) bila karyawan memilih "Tambahkan sebagai tugas"
// atau "Tambahkan ke dalam proyek baru" di dropdown Tugas pada form Log Kerja.
async function resolveTaskAndProjectForLog(
  supabase: Awaited<ReturnType<typeof createClient>>,
  me: Pick<Employee, "id" | "dept_code" | "app_role">,
  values: LogValues,
  formData: FormData,
): Promise<
  | {
      ok: true;
      taskId: string | null;
      projectId: string | null;
      createdTaskTitle?: string;
      createdProjectName?: string;
    }
  | { ok: false; message: string }
> {
  const createParsed = parseLogTaskCreate(formData, values.activity);
  if ("error" in createParsed) return { ok: false, message: createParsed.error };

  const action = createParsed.action;
  if (action.mode === "none") {
    return { ok: true, taskId: values.task_id, projectId: values.project_id };
  }

  let resolvedProjectId: string | null = values.project_id;
  let createdProjectName: string | undefined;
  const deptCode = me.dept_code ?? "MGT";

  if (action.mode === "new_project_task") {
    const color: ProjectColor = DEPT_DEFAULT_COLOR[deptCode] ?? "brand";
    const { data: newProjId, error: projErr } = await supabase.rpc("save_project_workspace", {
      p_id: null,
      p_row: {
        type: "workspace",
        name: action.projectName,
        dept_code: deptCode,
        description: "",
        category: "",
        location: "",
        partner: "",
        estimated_value: 0,
        start_date: values.log_date,
        end_date: "",
        pic_id: me.id,
        priority: 2,
        color,
      },
      p_members: [{ employee_id: me.id, role: null, is_lead: true }],
    });
    if (projErr) {
      return { ok: false, message: `Gagal membuat proyek baru: ${projErr.message}` };
    }
    resolvedProjectId = newProjId as string;
    createdProjectName = action.projectName;
  }

  const sprintsRes = await supabase
    .from("sprints")
    .select("id, name, start_date, end_date")
    .order("id");
  const sprints = (sprintsRes.data ?? []) as Sprint[];
  const sprintId =
    matchSprintForDate(sprints, values.log_date) ?? defaultSprint(sprints, values.log_date)?.id ?? null;

  const { data: newTaskId, error: taskErr } = await supabase.rpc("save_task", {
    p_task: null,
    p_row: {
      dept_code: deptCode,
      title: action.title,
      workstream: "",
      output: "",
      status: action.status,
      start_date: values.log_date,
      deadline: action.status === "done" ? values.log_date : "",
      is_priority: false,
      sprint_id: sprintId,
      program_id: resolvedProjectId,
      project_id: resolvedProjectId,
      kpi_item_id: values.kpi_item_id,
      notes: "",
    },
    p_pics: [me.id],
    p_supports: [],
  });
  if (taskErr) {
    return {
      ok: false,
      message: createdProjectName
        ? `Proyek "${createdProjectName}" sudah dibuat, tetapi tugas gagal dibuat: ${taskErr.message}`
        : `Gagal membuat tugas baru: ${taskErr.message}`,
    };
  }

  return {
    ok: true,
    taskId: newTaskId as string,
    projectId: resolvedProjectId,
    createdTaskTitle: action.title,
    createdProjectName,
  };
}

export async function addWorkLog(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const parsed = parseLogForm(formData, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const attList = parseAttachmentsJson(formData.get("attachments_json")) ?? [];
  if (attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const supabase = await createClient();
  const resolved = await resolveTaskAndProjectForLog(supabase, me, parsed.values, formData);
  if (!resolved.ok) return { ok: false, message: resolved.message };

  const insertValues: LogValues = {
    ...parsed.values,
    task_id: resolved.taskId,
    project_id: resolved.projectId,
  };

  // period_month dan is_correction diisi otomatis oleh trigger di database.
  const { data, error } = await supabase
    .from("work_logs")
    .insert({ employee_id: me.id, ...insertValues })
    .select("id, is_correction")
    .single();

  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };

  if (attList.length > 0 && data?.id) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "work_log",
      recordId: String(data.id),
      purpose: "proof",
      list: attList,
      replace: true,
      folderTitle: `${parsed.values.log_date} - ${parsed.values.activity}`,
    });
    if (!syncRes.ok) {
      revalidatePath("/log-kerja");
      return { ok: false, message: `Log tersimpan, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
  }

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  revalidatePath("/projects");
  revalidatePath("/kpi");
  revalidatePath("/kalender");
  revalidatePath("/");

  if (data.is_correction) {
    return {
      ok: true,
      message:
        "Tersimpan sebagai koreksi, karena ketercapaian periode ini sudah dikunci. Nilai yang sudah dikunci tidak berubah.",
    };
  }
  if (resolved.createdProjectName && resolved.createdTaskTitle) {
    return {
      ok: true,
      message: `Log kerja tersimpan, proyek baru "${resolved.createdProjectName}" dan tugas "${resolved.createdTaskTitle}" berhasil ditambahkan.`,
    };
  }
  if (resolved.createdTaskTitle) {
    return {
      ok: true,
      message: `Log kerja tersimpan dan ditambahkan sebagai tugas "${resolved.createdTaskTitle}".`,
    };
  }
  return { ok: true, message: "Log kerja tersimpan." };
}

export async function updateWorkLog(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const id = String(formData.get("id") ?? "");
  const parsed = parseLogForm(formData, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const attList = parseAttachmentsJson(formData.get("attachments_json"));
  if (attList && attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const supabase = await createClient();
  const resolved = await resolveTaskAndProjectForLog(supabase, me, parsed.values, formData);
  if (!resolved.ok) return { ok: false, message: resolved.message };

  const updateValues: LogValues = {
    ...parsed.values,
    task_id: resolved.taskId,
    project_id: resolved.projectId,
  };

  // Database hanya mengizinkan mengubah log milik sendiri di periode yang belum ditutup,
  // dan menolak kalau tanggal baru dipindah ke periode yang sudah ditutup.
  const { data, error } = await supabase
    .from("work_logs")
    .update(updateValues)
    .eq("id", id)
    .eq("employee_id", me.id)
    .select("id");

  if (error) {
    return {
      ok: false,
      message:
        error.code === "42501"
          ? "Tanggal baru masuk ke periode yang sudah ditutup. Catat sebagai log baru (koreksi) bila perlu."
          : `Gagal menyimpan: ${error.message}`,
    };
  }
  if (!data || data.length === 0) {
    return { ok: false, message: "Log ini tidak bisa diubah (periodenya sudah ditutup)." };
  }

  if (attList !== null) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "work_log",
      recordId: id,
      purpose: "proof",
      list: attList,
      replace: true,
      folderTitle: `${parsed.values.log_date} - ${parsed.values.activity}`,
    });
    if (!syncRes.ok) {
      revalidatePath("/log-kerja");
      revalidatePath(`/log-kerja/${id}/lampiran`);
      return { ok: false, message: `Perubahan log tersimpan, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
  }

  revalidatePath("/log-kerja");
  revalidatePath(`/log-kerja/${id}/lampiran`);
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  revalidatePath("/projects");
  revalidatePath("/kpi");
  revalidatePath("/kalender");
  return { ok: true, message: "Perubahan tersimpan." };
}

// ---------- Koreksi oleh admin (wajib alasan, tercatat di audit_log) ----------
// Dipakai untuk log milik orang lain dan untuk log di periode yang sudah ditutup.
// Snapshot periode tidak berubah.

export async function adminUpdateWorkLog(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };

  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!reason) return { ok: false, message: "Alasan wajib diisi." };
  const parsed = parseLogForm(formData, todayJakarta());
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const attList = parseAttachmentsJson(formData.get("attachments_json"));
  if (attList && attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_work_log", {
    p_id: id,
    p_log_date: parsed.values.log_date,
    p_activity: parsed.values.activity,
    p_minutes: parsed.values.minutes,
    p_proof: parsed.values.proof,
    p_reason: reason,
  });
  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };

  if (attList !== null) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "work_log",
      recordId: id,
      purpose: "proof",
      list: attList,
      replace: true,
      folderTitle: `${parsed.values.log_date} - ${parsed.values.activity}`,
    });
    if (!syncRes.ok) {
      revalidatePath("/log-kerja");
      revalidatePath(`/log-kerja/${id}/lampiran`);
      return { ok: false, message: `Koreksi tersimpan, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
  }

  revalidatePath("/log-kerja");
  revalidatePath(`/log-kerja/${id}/lampiran`);
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  revalidatePath("/admin");
  return { ok: true, message: "Koreksi tersimpan dan tercatat di riwayat perubahan." };
}

export async function adminDeleteWorkLog(
  id: string,
  reason: string,
): Promise<{ ok: boolean; message?: string }> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!reason.trim()) return { ok: false, message: "Alasan wajib diisi." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_work_log", { p_id: id, p_reason: reason.trim() });
  if (error) return { ok: false, message: `Gagal menghapus: ${error.message}` };
  await trashModuleAttachmentsForRecord("work_log", id);

  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  revalidatePath("/admin");
  return { ok: true };
}

// Hapus log MILIK SENDIRI di periode yang belum ditutup. Log orang lain (juga oleh admin) hanya
// lewat adminDeleteWorkLog yang wajib alasan (audit S-1; database ikut menolak sejak migrasi 062).
export async function deleteWorkLog(id: string): Promise<{ ok: boolean; message?: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_logs")
    .delete()
    .eq("id", id)
    .eq("employee_id", me.id)
    .select("id");
  if (error) return { ok: false, message: `Gagal menghapus: ${error.message}` };
  if (!data || data.length === 0) {
    return { ok: false, message: "Log ini tidak bisa dihapus (periodenya sudah ditutup)." };
  }
  await trashModuleAttachmentsForRecord("work_log", id);
  revalidatePath("/log-kerja");
  revalidatePath("/dashboard");
  revalidatePath("/tugas");
  return { ok: true };
}
