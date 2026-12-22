"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import {
  precheckModuleAttachments,
  syncModuleAttachments,
  trashModuleAttachmentsForRecord,
} from "@/lib/module-attachments-server";
import { createClient } from "@/lib/supabase/server";
import {
  canManageTemplates,
  detectPlatformFromUrl,
  isTemplateCategory,
  isTemplateStatus,
  type TemplateInput,
  type TemplateStatus,
} from "@/lib/templates";

type SimpleResult = { ok: true } | { ok: false; message: string };
type SaveResult = { ok: true; id: string } | { ok: false; message: string };

function revalidateTemplate(id?: string) {
  revalidatePath("/template");
  if (id) revalidatePath(`/template/${id}/lampiran`);
}

function friendlyTemplateError(msg: string): string {
  if (
    msg.includes("company_templates") &&
    (msg.includes("does not exist") || msg.includes("schema cache") || msg.includes("42P01"))
  ) {
    return "Tabel Perpustakaan Template belum tersedia di database. Jalankan migrasi 114 di Supabase terlebih dahulu.";
  }
  if (msg.includes("module_attachments_module_check") || msg.includes("drive_uploads_module_check")) {
    return "Fitur file Google Drive untuk Template memerlukan migrasi 114. Jalankan migrasi 114 di Supabase terlebih dahulu.";
  }
  if (msg.includes("row-level")) {
    return "Anda tidak memiliki izin mengelola template & materi perusahaan.";
  }
  return msg;
}

export async function saveCompanyTemplate(
  input: TemplateInput,
  id: string | null,
  attachments: ModuleAttachmentInput[] = [],
): Promise<SaveResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageTemplates(me)) {
    return {
      ok: false,
      message: "Hanya Admin, CEO, Kepala Departemen, tim Corporate Affairs (CA), atau tim Digital Marketing (DM) yang boleh mengelola template.",
    };
  }

  const title = input.title.trim();
  if (!title) return { ok: false, message: "Judul template / materi wajib diisi." };
  if (title.length > 200) return { ok: false, message: "Judul maksimal 200 karakter." };
  if (!isTemplateCategory(input.category)) return { ok: false, message: "Pilih kategori yang valid." };
  if (!isTemplateStatus(input.status)) return { ok: false, message: "Pilih status yang valid." };

  const externalUrl = input.external_url.trim();
  if (externalUrl && !/^https?:\/\/\S+$/i.test(externalUrl)) {
    return { ok: false, message: "Link eksternal harus diawali http:// atau https://" };
  }
  if (!externalUrl && attachments.length === 0) {
    return { ok: false, message: "Isi minimal satu Link eksternal (mis. Canva/Google Docs) atau unggah minimal satu file." };
  }

  const lastUpdatedOn = input.last_updated_on.trim() || todayJakarta();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastUpdatedOn)) {
    return { ok: false, message: "Tanggal pembaruan tidak valid." };
  }

  if (attachments.length > 0) {
    const pre = await precheckModuleAttachments(attachments, me.id);
    if (!pre.ok) return pre;
  }

  const autoPlatform =
    input.platform.trim() ||
    (externalUrl ? detectPlatformFromUrl(externalUrl) : attachments.length > 0 ? "Google Drive" : "");

  const payload = {
    title,
    category: input.category,
    sub_label: input.sub_label.trim().slice(0, 100) || null,
    dept_code: input.dept_code.trim() || null,
    status: input.status,
    platform: autoPlatform.slice(0, 60) || null,
    external_url: externalUrl || null,
    description: input.description.trim().slice(0, 2000) || null,
    review_note: input.review_note.trim().slice(0, 2000) || null,
    is_pinned: Boolean(input.is_pinned),
    last_updated_on: lastUpdatedOn,
    updated_by_label: me.full_name,
    updated_by: me.id,
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("company_templates").update(payload).eq("id", id).select("id")
    : await supabase.from("company_templates").insert(payload).select("id");

  if (error) return { ok: false, message: friendlyTemplateError(error.message) };
  if (!data?.length) return { ok: false, message: id ? "Template tidak ditemukan atau Anda tidak berhak mengubahnya." : "Gagal menyimpan template." };

  const savedId = (id ?? data[0].id) as string;

  // Sinkronkan file/link tambahan di module_attachments (hanya jika ada file masuk atau sedang edit).
  if (id || attachments.length > 0) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "template",
      recordId: savedId,
      purpose: "file",
      list: attachments,
      replace: true,
      sublabel: input.category,
      folderTitle: title,
    });
    if (!syncRes.ok) {
      revalidateTemplate(savedId);
      return { ok: false, message: `Data utama tersimpan, namun lampiran gagal disimpan: ${friendlyTemplateError(syncRes.message)}` };
    }
  }

  revalidateTemplate(savedId);
  return { ok: true, id: savedId };
}

export async function toggleTemplatePin(id: string, isPinned: boolean): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageTemplates(me)) return { ok: false, message: "Anda tidak berhak menyematkan template." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("company_templates")
    .update({ is_pinned: isPinned, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, message: friendlyTemplateError(error.message) };

  revalidateTemplate(id);
  return { ok: true };
}

export async function quickUpdateTemplateStatus(id: string, status: TemplateStatus): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageTemplates(me)) return { ok: false, message: "Anda tidak berhak mengubah status template." };
  if (!isTemplateStatus(status)) return { ok: false, message: "Status tidak valid." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("company_templates")
    .update({
      status,
      last_updated_on: todayJakarta(),
      updated_by: me.id,
      updated_by_label: me.full_name,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return { ok: false, message: friendlyTemplateError(error.message) };

  revalidateTemplate(id);
  return { ok: true };
}

export async function deleteCompanyTemplate(id: string): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageTemplates(me)) return { ok: false, message: "Anda tidak berhak menghapus template." };

  const supabase = await createClient();
  const { error } = await supabase.from("company_templates").delete().eq("id", id);
  if (error) return { ok: false, message: friendlyTemplateError(error.message) };

  // Pindahkan semua file Google Drive yang tertaut ke Sampah (Trash).
  await trashModuleAttachmentsForRecord("template", id);

  revalidateTemplate(id);
  return { ok: true };
}
