import type { SupabaseClient } from "@supabase/supabase-js";
import { extractMentionedIds, type MentionPerson } from "./mentions";

export type MentionModule = "tugas" | "pengajuan" | "proyek" | "penjualan" | "komunitas";

/** Muat daftar karyawan aktif untuk autocomplete & pencocokan @Mention. */
export async function loadActiveMentionPeople(supabase: SupabaseClient): Promise<MentionPerson[]> {
  const { data, error } = await supabase
    .from("employees")
    .select("id, full_name, dept_code, app_role")
    .eq("is_active", true)
    .order("full_name");

  if (error || !data) return [];
  return data as unknown as MentionPerson[];
}

/**
 * Ekstrak karyawan yang disebut di teks komentar (tervalidasi terhadap daftar `allowedPeople`)
 * lalu panggil RPC `notify_comment_mentions` untuk mengirim Lonceng + Push HP (+ WA divisi bila non-privat).
 * Aman bila migrasi 107 belum dijalankan: tidak menggagalkan pengiriman komentar utama.
 */
export async function dispatchCommentMentions(
  supabase: SupabaseClient,
  params: {
    text: string;
    allowedPeople: MentionPerson[];
    actorId: string;
    module: MentionModule;
    recordTitle: string;
    link: string;
    isPrivate: boolean;
    taskId?: string | null;
  },
): Promise<number> {
  const recipientIds = extractMentionedIds(params.text, params.allowedPeople, params.actorId);
  if (recipientIds.length === 0) return 0;

  const { data, error } = await supabase.rpc("notify_comment_mentions", {
    p_recipient_ids: recipientIds,
    p_module: params.module,
    p_record_title: params.recordTitle,
    p_link: params.link,
    p_snippet: params.isPrivate ? null : params.text.trim().slice(0, 160),
    p_is_private: params.isPrivate,
    p_task_id: params.taskId ?? null,
  });

  if (error) {
    console.error(`[mentions] gagal mengirim notifikasi (${params.module}): ${error.message}`);
    return 0;
  }
  return Number(data ?? 0);
}
