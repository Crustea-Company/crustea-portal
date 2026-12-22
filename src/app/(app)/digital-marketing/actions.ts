"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import {
  precheckModuleAttachments,
  syncModuleAttachments,
  trashModuleAttachmentsForRecord,
} from "@/lib/module-attachments-server";
import { createClient } from "@/lib/supabase/server";
import {
  DM_LANGUAGES,
  canManageDm,
  isDmContentKind,
  isDmContentStatus,
  isDmPillar,
  normalizePublishedLinks,
  type DmCommunityStatus,
  type DmContentInput,
  type DmContentRequestInput,
  type DmContentStatus,
  type DmInfluencerStatus,
} from "@/lib/digital-marketing";

type SimpleResult = { ok: true } | { ok: false; message: string };
type SaveResult = { ok: true; id: string } | { ok: false; message: string };

function revalidateDm(id?: string) {
  revalidatePath("/digital-marketing");
  revalidatePath("/digital-marketing/direktori");
  if (id) revalidatePath(`/digital-marketing/${id}/lampiran`);
}

function friendlyDmError(msg: string): string {
  if (
    (msg.includes("dm_content_items") || msg.includes("dm_influencers") || msg.includes("dm_communities")) &&
    (msg.includes("does not exist") || msg.includes("schema cache") || msg.includes("42P01"))
  ) {
    return "Modul Digital Marketing belum aktif di database. Jalankan migrasi 115 di Supabase terlebih dahulu.";
  }
  if (msg.includes("submit_dm_content_request") && msg.includes("does not exist")) {
    return "Fungsi Request Konten belum aktif di database. Jalankan migrasi 115 di Supabase terlebih dahulu.";
  }
  if (msg.includes("module_attachments_module_check") || msg.includes("drive_uploads_module_check")) {
    return "Fitur lampiran file Digital Marketing memerlukan migrasi 115. Jalankan migrasi 115 di Supabase terlebih dahulu.";
  }
  if (msg.includes("row-level")) {
    return "Hanya tim Digital Marketing, CMO (Head BDS), CEO, atau Admin yang berhak mengelola data ini.";
  }
  return msg;
}

// ---------- 1. Content Planning (Tambah / Ubah / Ubah Status / Hapus oleh Pengelola DM) ----------

export async function saveDmContent(
  input: DmContentInput,
  id: string | null,
  attachments: ModuleAttachmentInput[] = [],
): Promise<SaveResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageDm(me)) {
    return {
      ok: false,
      message: "Hanya tim Digital Marketing, CMO (Head BDS), CEO, atau Admin yang boleh mengelola Content Planning. Gunakan tombol Request Konten untuk mengirim permintaan.",
    };
  }

  const title = input.title.trim();
  if (!title) return { ok: false, message: "Judul konten wajib diisi." };
  if (title.length > 240) return { ok: false, message: "Judul maksimal 240 karakter." };
  if (!isDmContentKind(input.content_kind)) return { ok: false, message: "Jenis konten tidak valid." };
  if (!isDmPillar(input.pillar)) return { ok: false, message: "Pilar konten tidak valid." };
  if (!isDmContentStatus(input.status)) return { ok: false, message: "Status konten tidak valid." };

  const pubDate = input.publish_date.trim() || null;
  if (pubDate && !/^\d{4}-\d{2}-\d{2}$/.test(pubDate)) {
    return { ok: false, message: "Tanggal tayang tidak valid." };
  }
  const designUrl = input.design_url.trim() || null;
  if (designUrl && !/^https?:\/\/\S+$/i.test(designUrl)) {
    return { ok: false, message: "Link desain/dokumen harus diawali http:// atau https://" };
  }

  const lang = input.language && (DM_LANGUAGES as readonly string[]).includes(input.language) ? input.language : null;
  const platforms = [...new Set(input.platforms.map((p) => p.trim()).filter(Boolean))];
  const publishedLinks = normalizePublishedLinks(input.published_links);

  if (attachments.length > 0) {
    const pre = await precheckModuleAttachments(attachments, me.id);
    if (!pre.ok) return pre;
  }

  const supabase = await createClient();

  // Selesaikan nama PIC jika memilih karyawan dari dropdown.
  const pickIds = [input.pic_content_id, input.pic_design_id].filter(Boolean);
  const empNameMap = new Map<string, string>();
  if (pickIds.length > 0) {
    const { data: emps } = await supabase.from("employees").select("id, full_name").in("id", pickIds);
    for (const e of emps ?? []) empNameMap.set(e.id as string, e.full_name as string);
  }

  const picContentId = input.pic_content_id.trim() || null;
  const picDesignId = input.pic_design_id.trim() || null;
  const picContentLabel = (picContentId ? empNameMap.get(picContentId) : null) || input.pic_content_label.trim() || null;
  const picDesignLabel = (picDesignId ? empNameMap.get(picDesignId) : null) || input.pic_design_label.trim() || null;

  const payload = {
    title,
    content_kind: input.content_kind,
    pillar: input.pillar,
    platforms,
    language: lang,
    status: input.status,
    publish_date: pubDate,
    pic_content_id: picContentId,
    pic_content_label: picContentLabel,
    pic_design_id: picDesignId,
    pic_design_label: picDesignLabel,
    hook: input.hook.trim().slice(0, 600) || null,
    key_points: input.key_points.trim().slice(0, 3000) || null,
    caption: input.caption.trim().slice(0, 5000) || null,
    cta: input.cta.trim().slice(0, 500) || null,
    design_url: designUrl,
    published_links: publishedLinks,
    notes: input.notes.trim().slice(0, 3000) || null,
    updated_by: me.id,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = id
    ? await supabase.from("dm_content_items").update(payload).eq("id", id).select("id")
    : await supabase.from("dm_content_items").insert(payload).select("id");

  if (error) return { ok: false, message: friendlyDmError(error.message) };
  if (!data?.length) return { ok: false, message: id ? "Konten tidak ditemukan atau akses ditolak." : "Gagal menyimpan konten." };

  const savedId = (id ?? data[0].id) as string;
  if (id || attachments.length > 0) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "dm_content",
      recordId: savedId,
      purpose: "asset",
      list: attachments,
      replace: true,
      folderTitle: title,
    });
    if (!syncRes.ok) {
      revalidateDm(savedId);
      return { ok: false, message: `Konten tersimpan, namun lampiran gagal disimpan: ${friendlyDmError(syncRes.message)}` };
    }
  }

  revalidateDm(savedId);
  return { ok: true, id: savedId };
}

export async function quickUpdateDmStatus(id: string, status: DmContentStatus): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageDm(me)) return { ok: false, message: "Anda tidak berhak mengubah status konten." };
  if (!isDmContentStatus(status)) return { ok: false, message: "Status konten tidak valid." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("dm_content_items")
    .update({ status, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) return { ok: false, message: friendlyDmError(error.message) };
  revalidateDm(id);
  return { ok: true };
}

export async function deleteDmContent(id: string): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageDm(me)) return { ok: false, message: "Anda tidak berhak menghapus konten." };

  const supabase = await createClient();
  const { error } = await supabase.from("dm_content_items").delete().eq("id", id);
  if (error) return { ok: false, message: friendlyDmError(error.message) };

  await trashModuleAttachmentsForRecord("dm_content", id);
  revalidateDm(id);
  return { ok: true };
}

// ---------- 2. Request Konten / Desain dari Divisi Mana Pun (Semua Karyawan Aktif) ----------

export async function submitDmContentRequest(
  input: DmContentRequestInput,
  attachments: ModuleAttachmentInput[] = [],
): Promise<SaveResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const title = input.title.trim();
  if (!title) return { ok: false, message: "Judul atau topik permintaan konten wajib diisi." };
  if (title.length > 240) return { ok: false, message: "Judul maksimal 240 karakter." };
  if (!isDmContentKind(input.content_kind)) return { ok: false, message: "Jenis konten tidak valid." };
  if (!isDmPillar(input.pillar)) return { ok: false, message: "Pilar konten tidak valid." };

  const pubDate = input.publish_date.trim() || null;
  if (pubDate && !/^\d{4}-\d{2}-\d{2}$/.test(pubDate)) {
    return { ok: false, message: "Target tanggal tayang tidak valid." };
  }
  const designUrl = input.design_url.trim() || null;
  if (designUrl && !/^https?:\/\/\S+$/i.test(designUrl)) {
    return { ok: false, message: "Link bahan/referensi harus diawali http:// atau https://" };
  }

  if (attachments.length > 0) {
    const pre = await precheckModuleAttachments(attachments, me.id);
    if (!pre.ok) return pre;
  }

  const supabase = await createClient();
  const platforms = [...new Set(input.platforms.map((p) => p.trim()).filter(Boolean))];

  const { data: newId, error } = await supabase.rpc("submit_dm_content_request", {
    p_title: title,
    p_content_kind: input.content_kind,
    p_pillar: input.pillar,
    p_platforms: platforms,
    p_publish_date: pubDate,
    p_key_points: input.key_points.trim() || null,
    p_design_url: designUrl,
    p_notes: input.notes.trim() || null,
  });

  if (error || !newId) {
    return { ok: false, message: friendlyDmError(error?.message ?? "Gagal mengirim request konten.") };
  }

  const savedId = String(newId);
  if (attachments.length > 0) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "dm_content",
      recordId: savedId,
      purpose: "asset",
      list: attachments,
      replace: false,
      folderTitle: title,
    });
    if (!syncRes.ok) {
      revalidateDm(savedId);
      return {
        ok: false,
        message: `Request konten terkirim ke tim DM, namun lampiran gagal disimpan: ${friendlyDmError(syncRes.message)}`,
      };
    }
  }

  revalidateDm(savedId);
  return { ok: true, id: savedId };
}

// ---------- 3. Direktori Influencer ----------

export type DmInfluencerInput = {
  name: string;
  platform: string;
  niche: string;
  followers: string;
  ratecard: string;
  profile_url: string;
  insight: string;
  status: DmInfluencerStatus;
  notes: string;
};

export async function saveDmInfluencer(input: DmInfluencerInput, id: string | null): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageDm(me)) return { ok: false, message: "Hanya tim DM, CMO, CEO, atau Admin yang boleh mengelola daftar influencer." };

  const name = input.name.trim();
  if (!name) return { ok: false, message: "Nama / akun influencer wajib diisi." };
  const profileUrl = input.profile_url.trim() || null;
  if (profileUrl && !/^https?:\/\/\S+$/i.test(profileUrl)) {
    return { ok: false, message: "Link profil harus diawali http:// atau https://" };
  }

  const payload = {
    name: name.slice(0, 160),
    platform: input.platform.trim().slice(0, 60) || "Instagram",
    niche: input.niche.trim().slice(0, 500) || null,
    followers: input.followers.trim().slice(0, 60) || null,
    ratecard: input.ratecard.trim().slice(0, 1500) || null,
    profile_url: profileUrl,
    insight: input.insight.trim().slice(0, 1500) || null,
    status: input.status,
    notes: input.notes.trim().slice(0, 1500) || null,
    updated_by: me.id,
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("dm_influencers").update(payload).eq("id", id)
    : await supabase.from("dm_influencers").insert(payload);

  if (error) return { ok: false, message: friendlyDmError(error.message) };
  revalidateDm();
  return { ok: true };
}

export async function deleteDmInfluencer(id: string): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageDm(me)) return { ok: false, message: "Anda tidak berhak menghapus data influencer." };

  const supabase = await createClient();
  const { error } = await supabase.from("dm_influencers").delete().eq("id", id);
  if (error) return { ok: false, message: friendlyDmError(error.message) };
  revalidateDm();
  return { ok: true };
}

// ---------- 4. Direktori Grup & Komunitas ----------

export type DmCommunityInput = {
  name: string;
  platform: string;
  focus: string;
  status: DmCommunityStatus;
  group_url: string;
  notes: string;
};

export async function saveDmCommunity(input: DmCommunityInput, id: string | null): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageDm(me)) return { ok: false, message: "Hanya tim DM, CMO, CEO, atau Admin yang boleh mengelola daftar grup komunitas." };

  const name = input.name.trim();
  if (!name) return { ok: false, message: "Nama grup / komunitas wajib diisi." };
  const groupUrl = input.group_url.trim() || null;
  if (groupUrl && !/^https?:\/\/\S+$/i.test(groupUrl)) {
    return { ok: false, message: "Link grup harus diawali http:// atau https://" };
  }

  const payload = {
    name: name.slice(0, 200),
    platform: input.platform.trim().slice(0, 60) || "Facebook",
    focus: input.focus.trim().slice(0, 1000) || null,
    status: input.status,
    group_url: groupUrl,
    notes: input.notes.trim().slice(0, 1500) || null,
    updated_by: me.id,
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("dm_communities").update(payload).eq("id", id)
    : await supabase.from("dm_communities").insert(payload);

  if (error) return { ok: false, message: friendlyDmError(error.message) };
  revalidateDm();
  return { ok: true };
}

export async function deleteDmCommunity(id: string): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canManageDm(me)) return { ok: false, message: "Anda tidak berhak menghapus grup komunitas." };

  const supabase = await createClient();
  const { error } = await supabase.from("dm_communities").delete().eq("id", id);
  if (error) return { ok: false, message: friendlyDmError(error.message) };
  revalidateDm();
  return { ok: true };
}
