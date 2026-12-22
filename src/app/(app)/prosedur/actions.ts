"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import {
  canManageProcedures,
  isBannerTheme,
  sanitizeBannerHref,
  type BannerTheme,
} from "@/lib/procedures";
import { createClient } from "@/lib/supabase/server";

export type ProcedureInput = {
  title: string;
  sop_code: string;
  dept_code: string; // "" = umum
  sort_order: number;
  summary: string;
  is_pinned: boolean;
  is_mandatory: boolean;
  bump_revision?: boolean;
  body: string;
};

type Result = { ok: true; id: string } | { ok: false; message: string };

// Hanya Admin, CEO, dan Corporate Affairs (database juga menjaga lewat can_manage_procedures()).
// Perubahan tercatat otomatis di audit_log.
export async function saveProcedure(input: ProcedureInput, id: string | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me || !canManageProcedures(me)) {
    return { ok: false, message: "Hanya Admin, CEO, atau tim Corporate Affairs yang boleh mengubah prosedur." };
  }
  if (!input.title.trim()) return { ok: false, message: "Judul wajib diisi." };

  const supabase = await createClient();

  let nextRevision: number | undefined;
  if (id && input.bump_revision) {
    const { data: current } = await supabase.from("procedures").select("revision").eq("id", id).maybeSingle();
    nextRevision = Number(current?.revision ?? 1) + 1;
  }

  const row: Record<string, unknown> = {
    title: input.title.trim(),
    sop_code: input.sop_code.trim().toUpperCase() || null,
    dept_code: input.dept_code || null,
    sort_order: Number.isFinite(input.sort_order) ? input.sort_order : 0,
    summary: (input.summary ?? "").trim(),
    is_pinned: Boolean(input.is_pinned),
    is_mandatory: Boolean(input.is_mandatory),
    body: input.body,
  };
  if (nextRevision !== undefined) row.revision = nextRevision;

  const { data, error } = id
    ? await supabase.from("procedures").update(row).eq("id", id).select("id")
    : await supabase.from("procedures").insert(row).select("id");

  if (error) {
    if (error.code === "42703") {
      return {
        ok: false,
        message: "Kolom baru prosedur belum tersedia di database. Jalankan migrasi 109 di Supabase terlebih dahulu.",
      };
    }
    return {
      ok: false,
      message: error.code === "23505" ? `Kode SOP ${row.sop_code} sudah dipakai prosedur lain.` : `Gagal menyimpan: ${error.message}`,
    };
  }
  if (!data?.length) return { ok: false, message: "Prosedur tidak ditemukan." };

  revalidatePath("/prosedur");
  revalidatePath(`/prosedur/${data[0].id}`);
  revalidatePath("/");
  return { ok: true, id: data[0].id as string };
}

export async function deleteProcedure(id: string): Promise<{ ok: boolean; message?: string }> {
  const me = await getCurrentEmployee();
  if (!me || !canManageProcedures(me)) {
    return { ok: false, message: "Hanya Admin, CEO, atau tim Corporate Affairs yang boleh menghapus prosedur." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("procedures").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: `Gagal menghapus: ${error.message}` };
  if (!data?.length) return { ok: false, message: "Prosedur tidak ditemukan." };
  revalidatePath("/prosedur");
  revalidatePath("/");
  return { ok: true };
}

// Konfirmasi "Saya sudah baca & paham" oleh karyawan aktif (lewat RPC mark_procedure_read).
export async function markProcedureRead(
  procedureId: string,
): Promise<{ ok: true; revision: number; read_at: string } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi tidak valid. Silakan masuk ulang." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_procedure_read", { p_procedure_id: procedureId });
  if (error) {
    if (error.code === "42883") {
      return {
        ok: false,
        message: "Fitur konfirmasi baca belum aktif di database. Jalankan migrasi 109 terlebih dahulu.",
      };
    }
    return { ok: false, message: `Gagal menyimpan status baca: ${error.message}` };
  }
  const row = (Array.isArray(data) ? data[0] : data) as { revision?: number; read_at?: string } | null;
  revalidatePath("/prosedur");
  revalidatePath(`/prosedur/${procedureId}`);
  revalidatePath("/");
  return {
    ok: true,
    revision: Number(row?.revision ?? 1),
    read_at: String(row?.read_at ?? new Date().toISOString()),
  };
}

export type HomeBannerInput = {
  is_active: boolean;
  badge: string;
  title: string;
  message: string;
  cta_label: string;
  cta_href: string;
  theme: BannerTheme;
};

// Simpan pengaturan Banner Beranda (Admin, CEO, dan Corporate Affairs).
export async function saveHomeBanner(
  input: HomeBannerInput,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me || !canManageProcedures(me)) {
    return { ok: false, message: "Hanya Admin, CEO, atau tim Corporate Affairs yang boleh mengatur banner Beranda." };
  }
  const title = input.title.trim();
  if (!title) return { ok: false, message: "Judul banner wajib diisi." };

  const row = {
    id: true,
    is_active: Boolean(input.is_active),
    badge: input.badge.trim().slice(0, 40) || "Panduan Kerja",
    title: title.slice(0, 120),
    message: input.message.trim().slice(0, 280),
    cta_label: input.cta_label.trim().slice(0, 40) || "Buka Prosedur",
    cta_href: sanitizeBannerHref(input.cta_href),
    theme: isBannerTheme(input.theme) ? input.theme : "brand",
  };

  const supabase = await createClient();
  const { error } = await supabase.from("home_banner").upsert(row, { onConflict: "id" });
  if (error) {
    if (error.code === "42P01") {
      return {
        ok: false,
        message: "Tabel pengaturan banner belum tersedia. Jalankan migrasi 109 di Supabase terlebih dahulu.",
      };
    }
    return { ok: false, message: `Gagal menyimpan banner: ${error.message}` };
  }

  revalidatePath("/");
  revalidatePath("/prosedur");
  return { ok: true };
}
