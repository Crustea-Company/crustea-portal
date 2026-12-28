"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { rowValues, sameValue, type ApplyResult, type RowValues } from "@/lib/bulk-sheet";
import { H as TASK_H, taskInputFromValues, taskSheetDef, type TaskSheetCtx, type TaskSheetOp } from "@/lib/bulk-tasks";
import type { TaskChecklistItem } from "@/lib/task-checklist";
import {
  STATUS_ORDER,
  TASK_SELECT,
  canCreateInDept,
  type Task,
  type TaskNote,
  type TaskStatus,
} from "@/lib/tasks";
import {
  WORKSTREAM_COLOR_KEYS,
  canManageWorkstreams,
  type TaskWorkstream,
  type WorkstreamColor,
} from "@/lib/task-workstreams";
import { canManagePeriods } from "@/lib/task-periods";
import type { Sprint } from "@/lib/tasks";
import { todayJakarta } from "@/lib/format";
import { normalizeChecklist } from "@/lib/task-checklist";
import {
  RECURRENCE_FREQUENCIES,
  canDeleteRecurrence,
  canManageRecurrence,
  computeFirstOccurrence,
  computeNextOccurrence,
  computeTaskDates,
  isIsoDate,
  matchSprintForDate,
  resetChecklistForSpawn,
  type HolidayShift,
  type RecurrenceFrequency,
  type TaskRecurrence,
} from "@/lib/task-recurrence";

type Fail = { ok: false; message: string; denied?: true };
// denied = ditolak karena hak akses (dipakai impor Excel untuk menandai "Dilewati", bukan "Gagal").
const fail = (message: string, denied = false): Fail => (denied ? { ok: false, message, denied: true } : { ok: false, message });
const SESSION_ENDED = "Sesi login berakhir. Silakan masuk lagi.";

// ---------- Status ----------

export async function updateTaskStatus(
  taskId: string,
  status: TaskStatus,
): Promise<{ ok: true; spawnedTask?: Task; spawnedRecurrence?: TaskRecurrence } | Fail> {
  if (!STATUS_ORDER.includes(status)) return fail("Status tidak dikenal.");
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const supabase = await createClient();
  // Hak ubah diperiksa oleh database (RLS). Kalau tidak berhak, tidak ada baris yang berubah.
  const { data, error } = await supabase.from("tasks").update({ status }).eq("id", taskId).select("*");
  if (error) return fail(`Gagal menyimpan: ${error.message}`);
  if (!data || data.length === 0) return fail("Anda tidak berhak mengubah tugas ini.");

  const updatedRow = data[0] as { recurrence_id?: string | null };
  let spawnedTask: Task | undefined;
  let spawnedRecurrence: TaskRecurrence | undefined;

  // Jika tugas ini berpola "after_completion" dan baru ditandai Selesai, lahirkan siklus berikutnya otomatis.
  if (status === "done" && updatedRow.recurrence_id) {
    const recRes = await supabase
      .from("task_recurrences")
      .select("*")
      .eq("id", updatedRow.recurrence_id)
      .maybeSingle();
    const rec = !recRes.error ? (recRes.data as TaskRecurrence | null) : null;
    if (rec && rec.is_active && rec.frequency === "after_completion") {
      const today = todayJakarta();
      const [holRes, sprintsRes] = await Promise.all([
        supabase.from("holidays").select("date").gte("date", today),
        supabase.from("sprints").select("id, name, start_date, end_date").order("id"),
      ]);
      const holidays = new Set(((holRes.data ?? []) as { date: string }[]).map((h) => h.date));
      const sprints = (sprintsRes.data ?? []) as Sprint[];
      const nextOcc = computeNextOccurrence(rec, today, holidays);
      if (nextOcc) {
        const dates = computeTaskDates(nextOcc, rec.duration_days, rec.shift_holiday, holidays);
        const sprintId = matchSprintForDate(sprints, dates.deadline);
        const spawnRes = await supabase.rpc("spawn_task_from_recurrence", {
          p_recurrence: rec.id,
          p_occurrence_date: nextOcc,
          p_start_date: dates.start_date,
          p_deadline: dates.deadline,
          p_sprint_id: sprintId,
          p_next_run_on: null,
          p_deactivate: false,
        });
        if (!spawnRes.error && spawnRes.data) {
          const [loadedTask, loadedRec] = await Promise.all([
            reloadTask(spawnRes.data as string),
            supabase.from("task_recurrences").select("*").eq("id", rec.id).maybeSingle(),
          ]);
          if (loadedTask) spawnedTask = loadedTask;
          if (!loadedRec.error && loadedRec.data) spawnedRecurrence = loadedRec.data as TaskRecurrence;
        }
      }
    }
  }

  revalidatePath("/tugas");
  revalidatePath("/projects");
  return { ok: true, spawnedTask, spawnedRecurrence };
}

// ---------- Sub-tugas (Checklist, migrasi 097) ----------

export async function saveTaskChecklist(
  taskId: string,
  items: { id: string; text: string; done: boolean; done_at: string | null }[],
): Promise<{ ok: true; checklist: { id: string; text: string; done: boolean; done_at: string | null }[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const { normalizeChecklist } = await import("@/lib/task-checklist");
  const clean = normalizeChecklist(items);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_task_checklist", {
    p_task: taskId,
    p_items: clean,
  });
  if (error) {
    if (/Could not find the function.*save_task_checklist/i.test(error.message)) {
      return fail("Fitur sub-tugas belum aktif di database. Jalankan migrasi 097 di Supabase terlebih dahulu.");
    }
    return rpcFail("Gagal menyimpan sub-tugas", error);
  }
  revalidatePath("/tugas");
  return { ok: true, checklist: normalizeChecklist(data) };
}

export async function updateTaskKpi(
  taskId: string,
  kpiItemId: number | null,
): Promise<{ ok: true; kpi_item_id: number | null } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ kpi_item_id: kpiItemId })
    .eq("id", taskId)
    .select("id, kpi_item_id");
  if (error) return fail(`Gagal menyimpan KPI tugas: ${error.message}`);
  if (!data?.length) return fail("Anda tidak berhak mengubah KPI tugas ini.", true);

  revalidatePath("/tugas");
  revalidatePath("/kpi");
  return { ok: true, kpi_item_id: (data[0].kpi_item_id as number | null) ?? null };
}

export async function updateTaskWorkstream(
  taskId: string,
  workstream: string | null,
): Promise<{ ok: true; workstream: string | null } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const clean = (workstream ?? "").trim() || null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ workstream: clean })
    .eq("id", taskId)
    .select("id, workstream");
  if (error) return fail(`Gagal menyimpan workstream tugas: ${error.message}`);
  if (!data?.length) return fail("Anda tidak berhak mengubah workstream tugas ini.", true);

  revalidatePath("/tugas");
  return { ok: true, workstream: (data[0].workstream as string | null) ?? null };
}

export async function updateTaskProject(
  taskId: string,
  projectId: string | null,
): Promise<{ ok: true; project_id: string | null } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const clean = (projectId ?? "").trim() || null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ project_id: clean, program_id: null })
    .eq("id", taskId)
    .select("id, project_id");
  if (error) return fail(`Gagal menyimpan proyek tugas: ${error.message}`);
  if (!data?.length) return fail("Anda tidak berhak mengubah proyek tugas ini.", true);

  revalidatePath("/tugas");
  revalidatePath("/projects");
  return { ok: true, project_id: (data[0].project_id as string | null) ?? null };
}

// Tambah tugas cepat 1-baris (ala "+ Add a card" di Trello): cukup judul, PIC otomatis pembuat tugas.
export async function quickCreateTask(input: {
  dept_code: string;
  title: string;
  status?: TaskStatus;
  workstream?: string | null;
  sprint_id?: number | null;
  program_id?: string | null;
  is_priority?: boolean;
}): Promise<{ ok: true; task: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const dept = input.dept_code || me.dept_code || "";
  const full: TaskInput = {
    dept_code: dept,
    title: input.title,
    workstream: (input.workstream ?? "").trim(),
    output: "",
    status: input.status ?? "not_started",
    start_date: "",
    deadline: "",
    is_priority: Boolean(input.is_priority),
    sprint_id: input.sprint_id ?? null,
    program_id: input.program_id ?? null,
    kpi_item_id: null,
    notes: "",
    pics: [me.id],
    supports: [],
  };

  const res = await createTaskCore(me, full);
  if (!res.ok) return res;
  const task = await reloadTask(res.id);
  revalidatePath("/tugas");
  if (!task) return fail("Tugas tersimpan, tetapi gagal dimuat ulang. Muat ulang halaman.");
  return { ok: true, task };
}

// ---------- Kelola Workstream resmi per departemen (migrasi 116) ----------

export async function saveTaskWorkstream(input: {
  id?: string | null;
  dept_code: string;
  name: string;
  color: WorkstreamColor;
  description?: string | null;
  sort_order?: number;
  is_active?: boolean;
  sync_tasks?: boolean;
}): Promise<{ ok: true; workstream: TaskWorkstream } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const name = input.name.trim();
  if (!name) return fail("Nama workstream wajib diisi.");
  if (name.length > 100) return fail("Nama workstream maksimal 100 karakter.");
  if (!input.dept_code) return fail("Departemen wajib dipilih.");
  if (!WORKSTREAM_COLOR_KEYS.includes(input.color)) return fail("Warna workstream tidak dikenal.");
  if (!canManageWorkstreams(me, input.dept_code)) {
    return fail("Hanya Admin, CEO, atau Head departemen yang boleh mengelola workstream ini.", true);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_task_workstream", {
    p_id: input.id ?? null,
    p_dept_code: input.dept_code,
    p_name: name,
    p_color: input.color,
    p_description: input.description?.trim() || null,
    p_sort_order: Number.isFinite(input.sort_order) ? input.sort_order : 0,
    p_is_active: input.is_active ?? true,
    p_sync_tasks: input.sync_tasks ?? true,
  });

  if (error) {
    if (/Could not find the function.*save_task_workstream/i.test(error.message)) {
      return fail("Fitur kelola workstream belum aktif di database. Jalankan migrasi 116 di Supabase terlebih dahulu.");
    }
    if (error.code === "23505") {
      return fail(`Workstream "${name}" sudah ada di departemen ${input.dept_code}.`);
    }
    return rpcFail("Gagal menyimpan workstream", error);
  }

  revalidatePath("/tugas");
  return { ok: true, workstream: data as TaskWorkstream };
}

export async function deleteTaskWorkstream(id: string): Promise<{ ok: true } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const supabase = await createClient();
  const { data, error } = await supabase.from("task_workstreams").delete().eq("id", id).select("id");
  if (error) {
    if (/relation .*task_workstreams.* does not exist/i.test(error.message)) {
      return fail("Tabel workstream belum tersedia. Jalankan migrasi 116 di Supabase terlebih dahulu.");
    }
    return fail(`Gagal menghapus workstream: ${error.message}`);
  }
  if (!data?.length) {
    return fail("Anda tidak berhak menghapus workstream ini.", true);
  }

  revalidatePath("/tugas");
  return { ok: true };
}

// ---------- Kelola Periode Bi-weekly (tabel sprints) ----------

export async function saveTaskPeriod(input: {
  id?: number | null;
  name: string;
  start_date: string;
  end_date: string;
}): Promise<{ ok: true; period: Sprint } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (!canManagePeriods(me)) {
    return fail("Hanya Admin atau CEO yang boleh mengelola daftar periode.", true);
  }

  const name = input.name.trim();
  const start_date = input.start_date.trim() || null;
  const end_date = input.end_date.trim() || null;
  if (!name) return fail("Nama periode wajib diisi.");
  if (name.length > 80) return fail("Nama periode maksimal 80 karakter.");
  if (start_date && end_date && start_date > end_date) {
    return fail("Tanggal mulai tidak boleh setelah tanggal selesai.");
  }

  const supabase = await createClient();
  if (input.id != null) {
    const { data, error } = await supabase
      .from("sprints")
      .update({ name, start_date, end_date })
      .eq("id", input.id)
      .select("id, name, start_date, end_date");
    if (error) return fail(`Gagal menyimpan periode: ${error.message}`);
    if (!data?.length) return fail("Periode tidak ditemukan atau Anda tidak berhak mengubahnya.", true);
    revalidatePath("/tugas");
    return { ok: true, period: data[0] as Sprint };
  }

  // Tabel sprints memakai int primary key tanpa sequence otomatis -> ambil id tertinggi + 1.
  const maxRes = await supabase.from("sprints").select("id").order("id", { ascending: false }).limit(1);
  if (maxRes.error) return fail(`Gagal menyiapkan ID periode baru: ${maxRes.error.message}`);
  const nextId = ((maxRes.data?.[0]?.id as number | undefined) ?? 0) + 1;

  const { data, error } = await supabase
    .from("sprints")
    .insert({ id: nextId, name, start_date, end_date })
    .select("id, name, start_date, end_date")
    .single();
  if (error) return fail(`Gagal menambah periode: ${error.message}`);

  revalidatePath("/tugas");
  return { ok: true, period: data as Sprint };
}

export async function renameTaskPeriodsBulk(
  updates: { id: number; name: string }[],
): Promise<{ ok: true; updated: Sprint[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (!canManagePeriods(me)) {
    return fail("Hanya Admin atau CEO yang boleh mengubah nama periode.", true);
  }
  const clean = updates
    .map((u) => ({ id: u.id, name: u.name.trim() }))
    .filter((u) => Number.isInteger(u.id) && u.name.length > 0 && u.name.length <= 80);
  if (clean.length === 0) return fail("Tidak ada perubahan nama periode.");

  const supabase = await createClient();
  const results = await Promise.all(
    clean.map((u) =>
      supabase
        .from("sprints")
        .update({ name: u.name })
        .eq("id", u.id)
        .select("id, name, start_date, end_date")
        .maybeSingle(),
    ),
  );
  const firstErr = results.find((r) => r.error)?.error;
  if (firstErr) return fail(`Gagal mengubah nama periode: ${firstErr.message}`);

  const updated = results.map((r) => r.data as Sprint | null).filter((x): x is Sprint => Boolean(x));
  if (updated.length === 0) {
    return fail("Anda tidak berhak mengubah daftar periode (jika CEO, jalankan migrasi 117 dulu).", true);
  }
  revalidatePath("/tugas");
  return { ok: true, updated };
}

export async function deleteTaskPeriod(id: number): Promise<{ ok: true } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (!canManagePeriods(me)) {
    return fail("Hanya Admin atau CEO yang boleh menghapus periode.", true);
  }

  const supabase = await createClient();
  const usage = await supabase.from("tasks").select("id", { count: "exact", head: true }).eq("sprint_id", id);
  if (usage.error) return fail(`Gagal memeriksa pemakaian periode: ${usage.error.message}`);
  if ((usage.count ?? 0) > 0) {
    return fail(
      `Periode ini masih dipakai oleh ${usage.count} tugas. Pindahkan tugasnya dulu sebelum menghapus periode.`,
    );
  }

  const { data, error } = await supabase.from("sprints").delete().eq("id", id).select("id");
  if (error) return fail(`Gagal menghapus periode: ${error.message}`);
  if (!data?.length) return fail("Periode tidak ditemukan atau Anda tidak berhak menghapusnya.", true);

  revalidatePath("/tugas");
  return { ok: true };
}

// ---------- Pengingat pribadi ----------

// remindAt: "YYYY-MM-DDTHH:mm" (waktu WIB dari input tanggal & jam).
export async function setReminder(taskId: string, remindAt: string): Promise<{ ok: true; remind_at: string } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(remindAt)) return fail("Pilih tanggal dan jam pengingat.");
  const when = new Date(`${remindAt}:00+07:00`);
  if (when.getTime() <= Date.now()) return fail("Waktu pengingat harus di masa depan.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("task_reminders")
    .upsert(
      { task_id: taskId, employee_id: me.id, remind_at: when.toISOString() },
      { onConflict: "task_id,employee_id" },
    )
    .select("remind_at")
    .single();
  if (error) return fail(`Gagal menyimpan pengingat: ${error.message}`);
  return { ok: true, remind_at: data.remind_at };
}

export async function clearReminder(taskId: string): Promise<{ ok: true } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  const supabase = await createClient();
  const { error } = await supabase
    .from("task_reminders")
    .delete()
    .eq("task_id", taskId)
    .eq("employee_id", me.id);
  if (error) return fail(`Gagal menghapus pengingat: ${error.message}`);
  return { ok: true };
}

// ---------- Catatan ----------

const NOTE_SELECT = "id, task_id, author_id, body, created_at, updated_at";

export async function addNote(taskId: string, body: string): Promise<{ ok: true; note: TaskNote } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (!body.trim()) return fail("Catatan masih kosong.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("task_notes")
    .insert({ task_id: taskId, author_id: me.id, body: body.trim() })
    .select(NOTE_SELECT)
    .single();
  if (error) return fail(`Gagal menyimpan catatan: ${error.message}`);

  if (body.includes("@")) {
    const [{ loadActiveMentionPeople, dispatchCommentMentions }, taskRes] = await Promise.all([
      import("@/lib/mentions-server"),
      supabase.from("tasks").select("code, title, dept_code, project_id").eq("id", taskId).maybeSingle(),
    ]);
    const people = await loadActiveMentionPeople(supabase);
    const t = taskRes.data as { code: string | null; title: string; dept_code: string; project_id: string | null } | null;
    await dispatchCommentMentions(supabase, {
      text: body.trim(),
      allowedPeople: people,
      actorId: me.id,
      module: "tugas",
      recordTitle: t ? `${t.code ? `${t.code} ` : ""}${t.title}` : "Tugas",
      link: t?.project_id
        ? `/projects?proyek=${t.project_id}&tab=list&tugas=${taskId}#task-${taskId}`
        : `/projects?proyek=semua&tab=tasks&tugas=${taskId}#task-${taskId}`,
      isPrivate: false,
      taskId,
    });
  }

  return { ok: true, note: data as TaskNote };
}

export async function updateNote(noteId: string, body: string): Promise<{ ok: true; note: TaskNote } | Fail> {
  if (!body.trim()) return fail("Catatan masih kosong.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("task_notes")
    .update({ body: body.trim(), updated_at: new Date().toISOString() })
    .eq("id", noteId)
    .select(NOTE_SELECT);
  if (error) return fail(`Gagal menyimpan catatan: ${error.message}`);
  if (!data?.length) return fail("Anda hanya bisa mengubah catatan milik sendiri.");
  return { ok: true, note: data[0] as TaskNote };
}

export async function deleteNote(noteId: string): Promise<{ ok: true } | Fail> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("task_notes").delete().eq("id", noteId).select("id");
  if (error) return fail(`Gagal menghapus catatan: ${error.message}`);
  if (!data?.length) return fail("Anda tidak berhak menghapus catatan ini.");
  return { ok: true };
}

// ---------- Delegasi ----------

export async function delegateTask(taskId: string, employeeId: string): Promise<{ ok: true } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  const supabase = await createClient();
  // Hak akses dan notifikasi diatur oleh fungsi delegate_task di database.
  const { error } = await supabase.rpc("delegate_task", { p_task: taskId, p_employee: employeeId });
  if (error) return fail(error.message);
  revalidatePath("/tugas");
  return { ok: true };
}

// ---------- Tambah / ubah / hapus tugas ----------

export type TaskInput = {
  dept_code: string;
  title: string;
  workstream: string;
  output: string;
  status: TaskStatus;
  start_date: string;
  deadline: string;
  is_priority: boolean;
  sprint_id: number | null;
  program_id: string | null;
  kpi_item_id?: number | null;
  notes: string;
  pics: string[];
  supports: string[];
  checklist?: TaskChecklistItem[];
};

function validate(input: TaskInput): string | null {
  if (!input.title.trim()) return "Judul tugas wajib diisi.";
  if (!input.dept_code) return "Departemen wajib dipilih.";
  if (!STATUS_ORDER.includes(input.status)) return "Status tidak dikenal.";
  if (input.pics.length === 0) return "Pilih minimal satu PIC.";
  if (input.start_date && input.deadline && input.start_date > input.deadline) {
    return "Tanggal mulai tidak boleh setelah deadline.";
  }
  return null;
}

const toRow = (input: TaskInput) => ({
  dept_code: input.dept_code,
  title: input.title.trim(),
  workstream: input.workstream.trim() || null,
  output: input.output.trim() || null,
  status: input.status,
  start_date: input.start_date || null,
  deadline: input.deadline || null,
  is_priority: input.is_priority,
  sprint_id: input.sprint_id,
  program_id: null,
  project_id: input.program_id || null,
  kpi_item_id: input.kpi_item_id ?? null,
  notes: input.notes.trim() || null,
});

// Kesalahan dari save_task / bulk_update_tasks. Kode 42501 = ditolak karena hak akses
// (pesan dari fungsi, atau aturan akses PIC/support yang menolak baris baru).
function rpcFail(prefix: string, error: { code?: string; message: string }): Fail {
  if (error.code === "42501") {
    const message = /row-level security/i.test(error.message)
      ? "Anda tidak berhak mengubah PIC/support tugas ini."
      : error.message;
    return fail(message, true);
  }
  return fail(`${prefix}: ${error.message}`);
}

async function reloadTask(taskId: string): Promise<Task | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("tasks").select(TASK_SELECT).eq("id", taskId).single();
  return (data as Task | null) ?? null;
}

type Me = NonNullable<Awaited<ReturnType<typeof getCurrentEmployee>>>;

// Inti tambah tugas: dipakai tombol Tambah dan impor Excel (aturan sama, tanpa menggandakan).
async function createTaskCore(me: Me, input: TaskInput): Promise<{ ok: true; id: string } | Fail> {
  const problem = validate(input);
  if (problem) return fail(problem);
  if (!canCreateInDept(input.dept_code, me)) {
    return fail("Anda hanya bisa menambah tugas untuk departemen sendiri.", true);
  }

  const supabase = await createClient();
  // Tugas + PIC/support disimpan sekaligus oleh fungsi save_task: berhasil semua atau batal semua.
  // Kode tugas (mis. CA-102) dibuat otomatis oleh database.
  const { data, error } = await supabase.rpc("save_task", {
    p_task: null,
    p_row: toRow(input),
    p_pics: input.pics,
    p_supports: input.supports,
  });
  if (error) return rpcFail("Gagal menambah tugas", error);
  const newId = data as string;
  if (input.checklist && input.checklist.length > 0) {
    const clRes = await supabase.rpc("save_task_checklist", { p_task: newId, p_items: input.checklist });
    if (clRes.error) return rpcFail("Tugas ditambahkan, tetapi gagal menyimpan sub-tugas", clRes.error);
  }
  return { ok: true, id: newId };
}

export async function createTask(input: TaskInput): Promise<{ ok: true; task: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  const res = await createTaskCore(me, input);
  if (!res.ok) return res;
  const task = await reloadTask(res.id);
  revalidatePath("/tugas");
  if (!task) return fail("Tugas tersimpan, tetapi gagal dimuat ulang. Muat ulang halaman.");
  return { ok: true, task };
}

// Inti ubah tugas: dipakai form Ubah dan impor Excel.
async function updateTaskCore(taskId: string, input: TaskInput): Promise<{ ok: true } | Fail> {
  const problem = validate(input);
  if (problem) return fail(problem);

  const supabase = await createClient();
  // Data tugas + PIC/support disimpan sekaligus oleh fungsi save_task: berhasil semua atau batal semua.
  // Fungsi itu juga menolak pindah departemen selain oleh admin/CEO; hak ubah tetap dari aturan database (RLS).
  const { error } = await supabase.rpc("save_task", {
    p_task: taskId,
    p_row: toRow(input),
    p_pics: input.pics,
    p_supports: input.supports,
  });
  if (error) return rpcFail("Gagal menyimpan", error);
  if (input.checklist !== undefined) {
    const clRes = await supabase.rpc("save_task_checklist", { p_task: taskId, p_items: input.checklist });
    if (clRes.error) return rpcFail("Gagal menyimpan sub-tugas", clRes.error);
  }
  return { ok: true };
}

export async function updateTask(
  taskId: string,
  input: TaskInput,
): Promise<{ ok: true; task: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  const res = await updateTaskCore(taskId, input);
  if (!res.ok) return res;
  const task = await reloadTask(taskId);
  revalidatePath("/tugas");
  if (!task) return fail("Tugas tersimpan, tetapi gagal dimuat ulang. Muat ulang halaman.");
  return { ok: true, task };
}

export async function deleteTask(taskId: string): Promise<{ ok: true } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").delete().eq("id", taskId).select("id");
  if (error) return fail(`Gagal menghapus: ${error.message}`);
  if (!data?.length) return fail("Hanya admin atau head departemen yang boleh menghapus tugas ini.");
  revalidatePath("/tugas");
  return { ok: true };
}

// ---------- Duplikat tugas (1 klik salin isi + checklist bersih) ----------

export async function duplicateTask(taskId: string): Promise<{ ok: true; task: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const supabase = await createClient();
  const [taskRes, activeEmpRes] = await Promise.all([
    supabase.from("tasks").select(TASK_SELECT).eq("id", taskId).maybeSingle(),
    supabase.from("employees").select("id").eq("is_active", true),
  ]);
  if (taskRes.error) return fail(`Gagal membaca tugas sumber: ${taskRes.error.message}`);
  const src = taskRes.data as Task | null;
  if (!src) return fail("Tugas tidak ditemukan.");
  if (!canCreateInDept(src.dept_code, me)) {
    return fail("Anda hanya bisa menduplikat tugas di departemen Anda sendiri.", true);
  }

  const activeSet = new Set(((activeEmpRes.data ?? []) as { id: string }[]).map((e) => e.id));
  const rawPics = src.task_people
    .filter((p) => p.role === "pic" && activeSet.has(p.employee_id))
    .map((p) => p.employee_id);
  const pics = rawPics.length > 0 ? rawPics : [me.id];
  const supports = src.task_people
    .filter((p) => p.role === "support" && activeSet.has(p.employee_id) && !pics.includes(p.employee_id))
    .map((p) => p.employee_id);

  const cleanChecklist = resetChecklistForSpawn(src.checklist);
  const suffix = " (Salinan)";
  const baseTitle = src.title.trim();
  const nextTitle =
    baseTitle.length + suffix.length <= 300
      ? `${baseTitle}${suffix}`
      : `${baseTitle.slice(0, 300 - suffix.length)}${suffix}`;

  const created = await createTaskCore(me, {
    dept_code: src.dept_code,
    title: nextTitle,
    workstream: src.workstream ?? "",
    output: src.output ?? "",
    status: "not_started",
    start_date: src.start_date ?? "",
    deadline: src.deadline ?? "",
    is_priority: src.is_priority,
    sprint_id: src.sprint_id,
    program_id: src.project_id ?? src.program_id ?? null,
    kpi_item_id: src.kpi_item_id ?? null,
    notes: src.notes ?? "",
    pics,
    supports,
    checklist: cleanChecklist,
  });
  if (!created.ok) return created;

  const loaded = await reloadTask(created.id);
  revalidatePath("/tugas");
  if (!loaded) return fail("Salinan tugas dibuat, tetapi gagal dimuat ulang. Muat ulang halaman.");
  return { ok: true, task: loaded };
}

// ---------- Jadwal Tugas Berulang / Rutin (migrasi 118) ----------

export type RecurrenceInput = {
  dept_code: string;
  title: string;
  workstream: string;
  output: string;
  is_priority: boolean;
  program_id: string | null;
  kpi_item_id: number | null;
  notes: string;
  checklist: TaskChecklistItem[];
  pic_ids: string[];
  support_ids: string[];
  frequency: RecurrenceFrequency;
  interval_value: number;
  weekdays: number[];
  day_of_month: number | null;
  is_month_end: boolean;
  duration_days: number;
  shift_holiday: HolidayShift;
  skip_if_open: boolean;
  start_on: string;
  end_on: string;
  is_active?: boolean;
};

function validateRecurrenceInput(input: RecurrenceInput): string | null {
  if (!input.title.trim()) return "Judul tugas rutin wajib diisi.";
  if (input.title.trim().length > 300) return "Judul tugas rutin maksimal 300 karakter.";
  if (!input.dept_code) return "Departemen wajib dipilih.";
  if (input.pic_ids.length === 0) return "Pilih minimal satu PIC.";
  if (!RECURRENCE_FREQUENCIES.includes(input.frequency)) return "Frekuensi pengulangan tidak dikenal.";
  if (!isIsoDate(input.start_on)) return "Tanggal mulai berlaku wajib diisi.";
  if (input.end_on && !isIsoDate(input.end_on)) return "Tanggal berhenti tidak valid.";
  if (input.end_on && input.end_on < input.start_on) {
    return "Tanggal berhenti tidak boleh sebelum tanggal mulai berlaku.";
  }
  if ((input.frequency === "weekly" || input.frequency === "biweekly") && input.weekdays.length === 0) {
    return "Pilih minimal satu hari dalam seminggu.";
  }
  if (input.frequency === "after_completion" && (!Number.isInteger(input.interval_value) || input.interval_value < 1 || input.interval_value > 365)) {
    return "Jarak pengulangan setelah selesai harus antara 1 sampai 365 hari.";
  }
  if ((input.frequency === "monthly" || input.frequency === "quarterly") && !input.is_month_end) {
    if (!input.day_of_month || input.day_of_month < 1 || input.day_of_month > 31) {
      return "Pilih tanggal (1–31) atau centang Akhir bulan.";
    }
  }
  if (!Number.isInteger(input.duration_days) || input.duration_days < 0 || input.duration_days > 90) {
    return "Lama pengerjaan harus antara 0 sampai 90 hari.";
  }
  return null;
}

export async function saveTaskRecurrence(
  id: string | null,
  input: RecurrenceInput,
  options?: { spawnNow?: boolean },
): Promise<{ ok: true; recurrence: TaskRecurrence; spawnedTask?: Task } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const problem = validateRecurrenceInput(input);
  if (problem) return fail(problem);
  if (!id && !canCreateInDept(input.dept_code, me)) {
    return fail("Anda hanya bisa membuat jadwal rutin untuk departemen sendiri.", true);
  }

  const supabase = await createClient();
  const today = todayJakarta();
  const [holRes, sprintsRes] = await Promise.all([
    supabase.from("holidays").select("date").gte("date", input.start_on < today ? input.start_on : today),
    supabase.from("sprints").select("id, name, start_date, end_date").order("id"),
  ]);
  const holidays = new Set(((holRes.data ?? []) as { date: string }[]).map((h) => h.date));
  const sprints = (sprintsRes.data ?? []) as Sprint[];

  const rule = {
    frequency: input.frequency,
    interval_value: input.interval_value,
    weekdays: input.weekdays,
    day_of_month: input.is_month_end ? null : input.day_of_month,
    is_month_end: input.is_month_end,
    duration_days: input.duration_days,
    shift_holiday: input.shift_holiday,
    start_on: input.start_on,
    end_on: input.end_on || null,
  };

  const firstRun =
    input.frequency === "after_completion"
      ? null
      : computeFirstOccurrence(rule, today > input.start_on ? today : input.start_on, holidays);

  const cleanChecklist = normalizeChecklist(input.checklist).map((c) => ({
    id: c.id,
    text: c.text,
    done: false,
    done_at: null,
  }));

  const payload = {
    dept_code: input.dept_code,
    title: input.title.trim(),
    workstream: input.workstream.trim() || null,
    output: input.output.trim() || null,
    is_priority: input.is_priority,
    program_id: input.program_id,
    project_id: input.program_id,
    kpi_item_id: input.kpi_item_id,
    notes: input.notes.trim() || null,
    checklist: cleanChecklist,
    pic_ids: input.pic_ids,
    support_ids: input.support_ids,
    frequency: input.frequency,
    interval_value: input.interval_value,
    weekdays: input.weekdays,
    day_of_month: input.is_month_end ? null : input.day_of_month,
    is_month_end: input.is_month_end,
    duration_days: input.duration_days,
    shift_holiday: input.shift_holiday,
    skip_if_open: input.skip_if_open,
    start_on: input.start_on,
    end_on: input.end_on || null,
    next_run_on: firstRun,
    is_active: input.is_active ?? true,
  };

  const { data, error } = await supabase.rpc("save_task_recurrence", {
    p_id: id,
    p_row: payload,
  });

  if (error) {
    if (/Could not find the function.*save_task_recurrence/i.test(error.message)) {
      return fail("Fitur tugas berulang belum aktif di database. Jalankan migrasi 118 di Supabase terlebih dahulu.");
    }
    return rpcFail("Gagal menyimpan jadwal tugas rutin", error);
  }

  let saved = data as TaskRecurrence;
  let spawnedTask: Task | undefined;

  if (!id && options?.spawnNow) {
    const occDate =
      input.frequency === "after_completion"
        ? computeFirstOccurrence(rule, today > input.start_on ? today : input.start_on, holidays) ?? input.start_on
        : firstRun;
    if (occDate) {
      const dates = computeTaskDates(occDate, saved.duration_days, saved.shift_holiday, holidays);
      const sprintId = matchSprintForDate(sprints, dates.deadline);
      const nextAfter =
        saved.frequency === "after_completion" ? null : computeNextOccurrence(rule, occDate, holidays);
      const deactivate = saved.frequency !== "after_completion" && nextAfter === null && Boolean(saved.end_on);

      const spawnRes = await supabase.rpc("spawn_task_from_recurrence", {
        p_recurrence: saved.id,
        p_occurrence_date: occDate,
        p_start_date: dates.start_date,
        p_deadline: dates.deadline,
        p_sprint_id: sprintId,
        p_next_run_on: nextAfter,
        p_deactivate: deactivate,
      });
      if (!spawnRes.error && spawnRes.data) {
        const [loadedTask, loadedRec] = await Promise.all([
          reloadTask(spawnRes.data as string),
          supabase.from("task_recurrences").select("*").eq("id", saved.id).maybeSingle(),
        ]);
        if (loadedTask) spawnedTask = loadedTask;
        if (!loadedRec.error && loadedRec.data) saved = loadedRec.data as TaskRecurrence;
      }
    }
  }

  revalidatePath("/tugas");
  return { ok: true, recurrence: saved, spawnedTask };
}

export async function toggleTaskRecurrenceActive(
  id: string,
  isActive: boolean,
): Promise<{ ok: true; recurrence: TaskRecurrence } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const supabase = await createClient();
  const curRes = await supabase.from("task_recurrences").select("*").eq("id", id).maybeSingle();
  if (curRes.error) return fail(`Gagal membaca jadwal rutin: ${curRes.error.message}`);
  const rec = curRes.data as TaskRecurrence | null;
  if (!rec) return fail("Jadwal tugas rutin tidak ditemukan.");
  if (!canManageRecurrence(rec, me)) {
    return fail("Anda tidak berhak mengubah status jadwal rutin ini.", true);
  }

  let nextRun = rec.next_run_on;
  if (isActive && rec.frequency !== "after_completion") {
    const today = todayJakarta();
    if (!nextRun || nextRun < today) {
      const holRes = await supabase.from("holidays").select("date").gte("date", today);
      const holidays = new Set(((holRes.data ?? []) as { date: string }[]).map((h) => h.date));
      nextRun = computeFirstOccurrence(rec, today > rec.start_on ? today : rec.start_on, holidays);
    }
  }

  const { data, error } = await supabase
    .from("task_recurrences")
    .update({ is_active: isActive, next_run_on: nextRun, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) return fail(`Gagal memperbarui jadwal rutin: ${error.message}`);

  revalidatePath("/tugas");
  return { ok: true, recurrence: data as TaskRecurrence };
}

export async function deleteTaskRecurrence(id: string): Promise<{ ok: true } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const supabase = await createClient();
  const curRes = await supabase.from("task_recurrences").select("id, dept_code").eq("id", id).maybeSingle();
  if (curRes.error) return fail(`Gagal membaca jadwal rutin: ${curRes.error.message}`);
  if (!curRes.data) return fail("Jadwal tugas rutin tidak ditemukan.");
  if (!canDeleteRecurrence(curRes.data as { dept_code: string }, me)) {
    return fail("Hanya Admin atau Head departemen yang boleh menghapus jadwal rutin ini.", true);
  }

  const { data, error } = await supabase.from("task_recurrences").delete().eq("id", id).select("id");
  if (error) return fail(`Gagal menghapus jadwal rutin: ${error.message}`);
  if (!data?.length) return fail("Anda tidak berhak menghapus jadwal rutin ini.", true);

  revalidatePath("/tugas");
  return { ok: true };
}

export async function spawnRecurrenceNow(
  recurrenceId: string,
): Promise<{ ok: true; task: Task; recurrence: TaskRecurrence } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);

  const supabase = await createClient();
  const today = todayJakarta();
  const [recRes, holRes, sprintsRes, existingRes] = await Promise.all([
    supabase.from("task_recurrences").select("*").eq("id", recurrenceId).maybeSingle(),
    supabase.from("holidays").select("date").gte("date", today),
    supabase.from("sprints").select("id, name, start_date, end_date").order("id"),
    supabase
      .from("tasks")
      .select("recurrence_occurrence_date")
      .eq("recurrence_id", recurrenceId)
      .not("recurrence_occurrence_date", "is", null),
  ]);

  if (recRes.error) return fail(`Gagal membaca jadwal rutin: ${recRes.error.message}`);
  const rec = recRes.data as TaskRecurrence | null;
  if (!rec) return fail("Jadwal tugas rutin tidak ditemukan.");
  if (!canManageRecurrence(rec, me)) {
    return fail("Anda tidak berhak membuat kartu dari jadwal rutin ini.", true);
  }

  const holidays = new Set(((holRes.data ?? []) as { date: string }[]).map((h) => h.date));
  const sprints = (sprintsRes.data ?? []) as Sprint[];
  const existingDates = new Set(
    ((existingRes.data ?? []) as { recurrence_occurrence_date: string | null }[])
      .map((r) => r.recurrence_occurrence_date)
      .filter((x): x is string => Boolean(x)),
  );

  // Cari tanggal siklus target yang belum pernah dibuatkan kartunya.
  let occDate: string | null =
    rec.frequency === "after_completion"
      ? today
      : rec.next_run_on && rec.next_run_on >= rec.start_on
        ? rec.next_run_on
        : computeFirstOccurrence(rec, today > rec.start_on ? today : rec.start_on, holidays);

  let guard = 0;
  while (occDate && existingDates.has(occDate) && guard < 12) {
    occDate = computeNextOccurrence(rec, occDate, holidays);
    guard += 1;
  }

  if (!occDate) {
    return fail("Jadwal ini sudah mencapai tanggal berhenti atau tidak memiliki siklus berikutnya.");
  }

  const dates = computeTaskDates(occDate, rec.duration_days, rec.shift_holiday, holidays);
  const sprintId = matchSprintForDate(sprints, dates.deadline);
  const nextAfter =
    rec.frequency === "after_completion" ? null : computeNextOccurrence(rec, occDate, holidays);
  const deactivate = rec.frequency !== "after_completion" && nextAfter === null && Boolean(rec.end_on);

  const spawnRes = await supabase.rpc("spawn_task_from_recurrence", {
    p_recurrence: rec.id,
    p_occurrence_date: occDate,
    p_start_date: dates.start_date,
    p_deadline: dates.deadline,
    p_sprint_id: sprintId,
    p_next_run_on: nextAfter,
    p_deactivate: deactivate,
  });
  if (spawnRes.error) {
    if (/Could not find the function.*spawn_task_from_recurrence/i.test(spawnRes.error.message)) {
      return fail("Fitur tugas berulang belum aktif di database. Jalankan migrasi 118 di Supabase terlebih dahulu.");
    }
    return rpcFail("Gagal membuat kartu tugas rutin", spawnRes.error);
  }

  const [loadedTask, loadedRec] = await Promise.all([
    reloadTask(spawnRes.data as string),
    supabase.from("task_recurrences").select("*").eq("id", rec.id).single(),
  ]);
  revalidatePath("/tugas");
  if (!loadedTask) return fail("Kartu tugas rutin dibuat, tetapi gagal dimuat ulang. Muat ulang halaman.");
  return {
    ok: true,
    task: loadedTask,
    recurrence: (loadedRec.data as TaskRecurrence | null) ?? rec,
  };
}

// ---------- Ubah / hapus banyak tugas sekaligus ----------
// Hak akses tetap diperiksa database per tugas: tugas yang tidak boleh diubah dilewati.

export type BulkPatch = {
  status?: TaskStatus;
  sprint_id?: number | null; // null = tanpa sprint
  deadline?: string;
  is_priority?: boolean;
  workstream?: string | null; // null = kosongkan workstream (arsip)
  project_id?: string | null; // null = lepaskan dari proyek / ruang kerja
  addPic?: string; // id karyawan yang ditambahkan sebagai PIC
};

const CHUNK = 100;
const BULK_MAX = 500; // sama dengan batas fungsi bulk_update_tasks / delegate_tasks
const chunks = <T,>(list: T[]) =>
  Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

export async function bulkUpdateTasks(
  ids: string[],
  patch: BulkPatch,
): Promise<{ ok: true; tasks: Task[]; changed: number; skipped: number } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (ids.length === 0) return fail("Belum ada tugas yang dipilih.");
  if (patch.status && !STATUS_ORDER.includes(patch.status)) return fail("Status tidak dikenal.");
  if (patch.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(patch.deadline)) return fail("Deadline tidak valid.");

  const fields: Record<string, unknown> = {};
  if (patch.status) fields.status = patch.status;
  if (patch.sprint_id !== undefined) fields.sprint_id = patch.sprint_id;
  if (patch.deadline) fields.deadline = patch.deadline;
  if (patch.is_priority !== undefined) fields.is_priority = patch.is_priority;
  if (patch.workstream !== undefined) fields.workstream = patch.workstream ?? "";
  if (patch.project_id !== undefined) fields.project_id = patch.project_id ?? "";
  if (Object.keys(fields).length === 0 && !patch.addPic) return fail("Pilih minimal satu perubahan.");

  const unique = [...new Set(ids)];
  if (unique.length > BULK_MAX) return fail(`Terlalu banyak tugas sekaligus (maks. ${BULK_MAX}). Persempit pilihan dengan filter.`);

  const supabase = await createClient();
  // Semua perubahan (kolom + Tambah PIC) dalam satu langkah di database: berhasil semua atau batal semua.
  // Hak per tugas tetap dari aturan database; Tambah PIC lewat delegate_tasks (cek hak, karyawan aktif, notifikasi).
  const { data, error } = await supabase.rpc("bulk_update_tasks", {
    p_ids: unique,
    p_fields: fields,
    p_add_pic: patch.addPic ?? null,
  });
  if (error) return rpcFail("Gagal menyimpan", error);
  const changed = new Set((data ?? []) as string[]);

  // Muat ulang tugas terpilih (bersamaan, bukan berurutan).
  const loaded = await Promise.all(chunks(unique).map((part) => supabase.from("tasks").select(TASK_SELECT).in("id", part)));
  const tasks = loaded.flatMap((r) => (r.data ?? []) as Task[]);

  revalidatePath("/tugas");
  revalidatePath("/projects");
  return { ok: true, tasks, changed: changed.size, skipped: unique.length - changed.size };
}

export async function bulkDeleteTasks(ids: string[]): Promise<{ ok: true; deleted: string[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (ids.length === 0) return fail("Belum ada tugas yang dipilih.");

  const supabase = await createClient();
  const deleted: string[] = [];
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("tasks").delete().in("id", part).select("id");
    if (error) return fail(`Gagal menghapus: ${error.message}`);
    deleted.push(...(data ?? []).map((r) => r.id as string));
  }
  revalidatePath("/tugas");
  return { ok: true, deleted };
}

// ---------- Impor Excel (ekspor-ubah-impor massal) ----------
// Memakai inti yang sama dengan form Tambah/Ubah dan hapus banyak; hak akses tetap dijaga database (RLS).
// File Excel dibaca di browser; server hanya menerima daftar perubahan yang sudah disetujui di pratinjau.

// Nilai terkini tugas-tugas di file (untuk mendeteksi bentrok). Hanya yang terlihat oleh pengguna (RLS).
export async function fetchTasksForSheet(ids: string[]): Promise<{ ok: true; tasks: Task[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  const supabase = await createClient();
  const tasks: Task[] = [];
  for (const part of chunks([...new Set(ids)])) {
    const { data, error } = await supabase.from("tasks").select(TASK_SELECT).in("id", part);
    if (error) return fail(`Gagal memuat tugas: ${error.message}`);
    tasks.push(...((data ?? []) as Task[]));
  }
  return { ok: true, tasks };
}

export async function applyTaskSheet(ops: TaskSheetOp[]): Promise<{ ok: true; results: ApplyResult[] } | Fail> {
  const me = await getCurrentEmployee();
  if (!me) return fail(SESSION_ENDED);
  if (ops.length === 0) return { ok: true, results: [] };
  if (ops.length > 25) return fail("Terlalu banyak sekaligus (maks. 25 per kiriman).");

  const supabase = await createClient();
  const [emps, depts, sprints, programs, kpisRes] = await Promise.all([
    supabase.from("employees").select("id, full_name"),
    supabase.from("departments").select("code, name"),
    supabase.from("sprints").select("id, name"),
    supabase.from("aqua_projects").select("id, name").order("name"),
    supabase.from("kpi_items").select("id, objective_code, item").order("dept_code").order("objective_code"),
  ]);
  const ctxError = emps.error ?? depts.error ?? sprints.error ?? programs.error;
  if (ctxError) return fail(`Gagal memuat data pendukung: ${ctxError.message}`);
  const kpis = (kpisRes.data ?? []).map((k) => ({ id: k.id as number, name: `${k.objective_code} · ${k.item}` }));
  const ctx: TaskSheetCtx = { employees: emps.data ?? [], departments: depts.data ?? [], sprints: sprints.data ?? [], programs: programs.data ?? [], kpis };
  const def = taskSheetDef(ctx);
  const kindOf = (col: string) => def.columns.find((c) => c.header === col)?.kind ?? "text";

  const existing = await fetchTasksForSheet(ops.filter((o) => o.id).map((o) => o.id));
  if (!existing.ok) return existing;
  const byId = new Map(existing.tasks.map((t) => [t.id, t]));

  const result = (op: TaskSheetOp, status: ApplyResult["status"], message: string): ApplyResult => ({ id: op.id, line: op.line, label: op.label, status, message });
  const rowOf = (t: Task) => rowValues(def, t);

  const runOne = async (op: TaskSheetOp): Promise<ApplyResult> => {
    try {
      let values: RowValues;
      if (op.op === "add") {
        values = {};
        for (const c of def.columns) values[c.header] = c.kind === "bool" ? "Tidak" : "";
      } else {
        const task = byId.get(op.id);
        if (!task) return result(op, "skipped", "Tugas sudah tidak ada atau tidak bisa Anda lihat.");
        values = rowOf(task);
        for (const ch of op.changes) {
          if (!sameValue(kindOf(ch.col), values[ch.col] ?? "", ch.from)) {
            return result(op, "skipped", `Bentrok: kolom ${ch.col} sudah berubah di aplikasi sejak pratinjau.`);
          }
        }
      }
      for (const ch of op.changes) values[ch.col] = ch.to;
      const checklistTouched = op.changes.some((ch) => ch.col === TASK_H.checklist);
      if (!checklistTouched) delete values[TASK_H.checklist];
      const parsed = taskInputFromValues(values, ctx);
      if (!("input" in parsed)) return result(op, "failed", parsed.problems.join(" "));
      const res = op.op === "add" ? await createTaskCore(me, parsed.input) : await updateTaskCore(op.id, parsed.input);
      if (!res.ok) return result(op, res.denied ? "skipped" : "failed", res.message);
      return result(op, "ok", op.op === "add" ? "Ditambahkan." : "Diubah.");
    } catch (e) {
      return result(op, "failed", e instanceof Error ? e.message : "Kesalahan tak terduga.");
    }
  };

  // Ubah berjalan bersamaan (cepat); Tambah berjalan berurutan agar kode tugas otomatis (mis. TO-96, TO-97) tidak bentrok.
  const results: (ApplyResult | null)[] = new Array(ops.length).fill(null);
  await Promise.all(
    ops.map(async (op, i) => {
      if (op.op === "update") results[i] = await runOne(op);
    }),
  );
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].op === "add") results[i] = await runOne(ops[i]);
  }

  // Hapus: periksa nilai terkini sama dengan saat ekspor (bila ada), lalu hapus sekaligus.
  const deletes = ops.map((op, i) => ({ op, i })).filter((x) => x.op.op === "delete");
  const deletable: { op: TaskSheetOp; i: number }[] = [];
  for (const d of deletes) {
    const task = byId.get(d.op.id);
    if (!task) {
      results[d.i] = result(d.op, "skipped", "Tugas sudah tidak ada atau tidak bisa Anda lihat.");
      continue;
    }
    const cur = rowOf(task);
    const changed = d.op.baseline ? def.columns.filter((c) => !c.readOnly && !sameValue(c.kind, cur[c.header] ?? "", d.op.baseline![c.header] ?? "")) : [];
    if (changed.length) {
      results[d.i] = result(d.op, "skipped", `Bentrok: tugas diubah di aplikasi sejak ekspor (${changed.map((c) => c.header).join(", ")}).`);
      continue;
    }
    deletable.push(d);
  }
  if (deletable.length) {
    const del = await bulkDeleteTasks(deletable.map((d) => d.op.id));
    for (const d of deletable) {
      results[d.i] = !del.ok
        ? result(d.op, "failed", del.message)
        : del.deleted.includes(d.op.id)
          ? result(d.op, "ok", "Dihapus.")
          : result(d.op, "skipped", "Hanya admin atau head departemen yang boleh menghapus tugas ini.");
    }
  }

  revalidatePath("/tugas");
  return { ok: true, results: results.map((r, i) => r ?? result(ops[i], "failed", "Tidak diproses.")) };
}
