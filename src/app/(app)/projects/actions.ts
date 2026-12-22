"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PROJECT_TYPES, isAquaEditor, type AquaStage, type Investor, type ProjectType, type RabData } from "@/lib/aquaculture";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import {
  precheckModuleAttachments,
  syncModuleAttachments,
  trashModuleAttachmentsForRecord,
} from "@/lib/module-attachments-server";

type Result = { ok: true; id: string } | { ok: false; message: string };
type SimpleResult = { ok: true } | { ok: false; message: string };

export type ProjectInput = {
  type: ProjectType;
  name: string;
  location: string;
  partner: string;
  contact: string;
  source: string;
  description: string;
  estimated_value: number;
  estimated_start: string;
  pic_id: string;
  category: string; // hanya dipakai Proyek lain
};

function revalidateProject(id?: string) {
  revalidatePath("/projects");
  if (id) {
    revalidatePath(`/projects/${id}`, "layout");
    revalidatePath(`/projects/${id}/lampiran`);
  }
}

// Simpan peluang baru (id = null) atau ubah data peluang. Tahap tidak diubah di sini.
export async function saveProject(input: ProjectInput, id: string | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const row = {
    type: input.type,
    name: input.name.trim(),
    location: input.location.trim() || null,
    partner: input.partner.trim() || null,
    contact: input.contact.trim() || null,
    source: input.source.trim() || null,
    description: input.description.trim() || null,
    estimated_value: input.estimated_value,
    estimated_start: input.estimated_start || null,
    pic_id: input.pic_id || me.id,
    category: input.type === "other" ? input.category.trim() || null : null,
  };
  if (!PROJECT_TYPES.includes(row.type)) return { ok: false, message: "Pilih jenis proyek." };
  if (!row.name) return { ok: false, message: "Nama proyek belum diisi." };
  if (!Number.isSafeInteger(row.estimated_value) || row.estimated_value < 0) {
    return { ok: false, message: "Perkiraan nilai tidak valid." };
  }

  const supabase = await createClient();
  if (id) {
    const { data, error } = await supabase.from("aqua_projects").update(row).eq("id", id).select("id");
    if (error?.message.includes("aqua_projects_stage_check")) {
      return { ok: false, message: "Jenis Grant/CSR/Proyek lain dan jenis lain hanya bisa saling diganti di tahap Identifikasi peluang." };
    }
    if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };
    if (!data?.length) return { ok: false, message: "Anda tidak boleh mengubah proyek ini." };
    revalidateProject(id);
    return { ok: true, id };
  }
  const { data, error } = await supabase.from("aqua_projects").insert(row).select("id").single();
  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };
  revalidateProject(data.id as string);
  return { ok: true, id: data.id as string };
}

export async function deleteProject(id: string): Promise<SimpleResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("aqua_projects").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: error.message };
  if (!data?.length) return { ok: false, message: "Peluang ini tidak bisa dihapus." };
  await trashModuleAttachmentsForRecord("project_report", id);
  revalidateProject();
  return { ok: true };
}

export async function changeAquaStage(
  id: string,
  to: AquaStage | "reopen",
  note: string,
  data: Record<string, unknown> | null,
): Promise<SimpleResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_aqua_stage", {
    p_id: id,
    p_to: to,
    p_note: note.trim() || null,
    p_data: data,
  });
  if (error) return { ok: false, message: error.message };
  revalidateProject(id);
  return { ok: true };
}

export async function saveContract(id: string, investors: Investor[], note: string): Promise<SimpleResult> {
  return changeAquaStage(id, "contract", note, { investors });
}

export async function addAquaNote(
  id: string,
  note: string,
  report: { month: string; link?: string; attachments?: ModuleAttachmentInput[] } | null,
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const attList: ModuleAttachmentInput[] = report
    ? (report.attachments ?? (report.link?.trim() ? [{ kind: "link", url: report.link.trim(), name: report.link.trim() }] : []))
    : [];

  let rpcLink: string | null = null;
  if (report !== null) {
    if (!report.month) return { ok: false, message: "Pilih bulan laporan." };
    if (attList.length === 0) return { ok: false, message: "Unggah minimal satu file laporan atau tempel link laporan." };
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return check;

    const firstLink = attList.find((a): a is Extract<ModuleAttachmentInput, { kind: "link" }> => a.kind === "link");
    const firstDrive = attList.find((a): a is Extract<ModuleAttachmentInput, { kind: "gdrive" }> => a.kind === "gdrive");
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://internal.crustea.id").replace(/\/+$/, "");
    rpcLink = firstLink ? firstLink.url.trim() : firstDrive ? `${siteUrl}/api/drive/file/${firstDrive.drive_upload_id}` : null;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_aqua_note", {
    p_id: id,
    p_note: note.trim() || null,
    p_report: report !== null,
    p_month: report ? `${report.month}-01` : null,
    p_link: rpcLink,
  });
  if (error) return { ok: false, message: error.message };

  if (report !== null && attList.length > 0) {
    const [projRes, evRes] = await Promise.all([
      supabase.from("aqua_projects").select("number, name").eq("id", id).maybeSingle(),
      supabase
        .from("aqua_project_events")
        .select("id")
        .eq("project_id", id)
        .eq("actor", me.id)
        .eq("action", "report")
        .eq("month", `${report.month}-01`)
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const eventId = evRes.data?.id as number | undefined;
    const purpose = eventId ? `report:${eventId}` : `report:${report.month}`;
    const folderTitle = [projRes.data?.number, `Laporan ${report.month}`].filter(Boolean).join(" - ") || `Laporan ${report.month}`;
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "project_report",
      recordId: id,
      purpose,
      list: attList,
      replace: true,
      sublabel: projRes.data?.name ?? null,
      folderTitle,
    });
    if (!syncRes.ok) {
      revalidateProject(id);
      return { ok: false, message: `Laporan tercatat, tetapi lampiran gagal disimpan: ${syncRes.message}` };
    }
  }

  if (note.includes("@")) {
    const [{ loadActiveMentionPeople, dispatchCommentMentions }, projInfo] = await Promise.all([
      import("@/lib/mentions-server"),
      supabase.from("aqua_projects").select("number, name").eq("id", id).maybeSingle(),
    ]);
    const people = await loadActiveMentionPeople(supabase);
    const pr = projInfo.data as { number: string | null; name: string } | null;
    await dispatchCommentMentions(supabase, {
      text: note.trim(),
      allowedPeople: people,
      actorId: me.id,
      module: "proyek",
      recordTitle: pr ? `${pr.number ? `${pr.number} · ` : ""}${pr.name}` : "Proyek",
      link: `/projects/${id}`,
      isPrivate: false,
    });
  }

  revalidateProject(id);
  return { ok: true };
}

// Simpan dokumen / laporan umum proyek (multi-file Google Drive atau link) pada halaman detail proyek.
export async function saveProjectDocuments(
  projectId: string,
  list: ModuleAttachmentInput[],
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const check = await precheckModuleAttachments(list, me.id);
  if (!check.ok) return check;

  const supabase = await createClient();
  const { data: proj } = await supabase
    .from("aqua_projects")
    .select("id, number, name, pic_id")
    .eq("id", projectId)
    .maybeSingle();
  if (!proj) return { ok: false, message: "Proyek tidak ditemukan." };

  const canEdit = isAquaEditor(me) || me.dept_code === "FA" || proj.pic_id === me.id;
  if (!canEdit) return { ok: false, message: "Anda tidak berhak mengelola dokumen proyek ini." };

  const folderTitle = [proj.number, "Dokumen Proyek", proj.name].filter(Boolean).join(" - ") || "Dokumen Proyek";
  const syncRes = await syncModuleAttachments(supabase, {
    employeeId: me.id,
    module: "project_report",
    recordId: projectId,
    purpose: "general",
    list,
    replace: true,
    sublabel: proj.name,
    folderTitle,
  });
  if (!syncRes.ok) return syncRes;

  revalidateProject(projectId);
  return { ok: true };
}

export async function recordAquaIncome(
  id: string,
  date: string,
  amount: number,
  allocation: string,
  note: string,
): Promise<SimpleResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_aqua_income", {
    p_id: id,
    p_date: date,
    p_amount: amount,
    p_allocation: allocation.trim() || null,
    p_note: note.trim() || null,
  });
  if (error) return { ok: false, message: error.message };
  revalidateProject(id);
  revalidatePath("/projects/dashboard"); // Aquagrowth: modal masuk ke jurnal proyek (migrasi 077)
  revalidatePath("/kpi/target");
  return { ok: true };
}

// Simpan paket kelayakan finansial + RAB (pengajuan kind 'aqua_plan'); submit = kirim ke F&A.
export async function saveAquaPlan(
  projectId: string,
  planId: string | null,
  title: string,
  data: RabData,
  submit: boolean,
): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!title.trim()) return { ok: false, message: "Judul paket belum diisi." };
  const clean: RabData = { ...data, project_id: projectId };
  if (submit) {
    if (clean.capex.length + clean.workcap.length + clean.opex.length === 0) {
      return { ok: false, message: "Isi minimal satu baris biaya (Capex, modal kerja, atau opex)." };
    }
    if (clean.revenue.length === 0) return { ok: false, message: "Isi minimal satu baris proyeksi pendapatan." };
    if ([...clean.capex, ...clean.workcap, ...clean.opex, ...clean.revenue].some((l) => !l.desc.trim())) {
      return { ok: false, message: "Setiap baris wajib punya uraian." };
    }
  }

  const supabase = await createClient();
  let id = planId;
  if (id) {
    const { data: rows, error } = await supabase
      .from("requests")
      .update({ title: title.trim(), data: clean })
      .eq("id", id)
      .select("id");
    if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };
    if (!rows?.length) return { ok: false, message: "Paket ini tidak bisa diubah (sudah dikirim atau Anda tidak berhak)." };
  } else {
    const { data: row, error } = await supabase
      .from("requests")
      .insert({ kind: "aqua_plan", title: title.trim(), data: clean, requester_id: me.id })
      .select("id")
      .single();
    if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };
    id = row.id as string;
  }
  if (submit) {
    const { error } = await supabase.rpc("change_request_status", { p_id: id, p_to: "submitted" });
    if (error) {
      revalidateProject(projectId);
      return { ok: false, message: `Tersimpan sebagai draf, tetapi gagal dikirim: ${error.message}` };
    }
  }
  revalidateProject(projectId);
  revalidatePath("/pengajuan");
  revalidatePath("/pengajuan/review");
  revalidatePath(`/pengajuan/${id}`);
  return { ok: true, id };
}
