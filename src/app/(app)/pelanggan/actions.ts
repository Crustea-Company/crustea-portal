"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; message: string };

const fail = (message: string): Result => ({
  ok: false,
  message: /42501|permission|hanya/i.test(message) ? "Anda tidak berhak mengubah pelanggan." : message,
});

// Ganti nama / catatan pelanggan (RPC update_customer: CMO, CEO, admin, TechOps, F&A). Teks di lead/kiriman tidak berubah;
// nama lama tetap menunjuk ke pelanggan ini.
export async function updateCustomer(id: string, name: string, note: string): Promise<Result> {
  if (!name.trim()) return { ok: false, message: "Nama pelanggan wajib diisi." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_customer", { p_id: id, p_name: name.trim(), p_note: note.trim() });
  if (error) return fail(error.message);
  revalidatePath("/pelanggan");
  revalidatePath(`/pelanggan/${id}`);
  return { ok: true };
}

// Gabungkan pelanggan `fromId` ke `intoId` (nama ganda). Semua lead, proyek, kiriman, aset ikut pindah.
export async function mergeCustomers(fromId: string, intoId: string): Promise<Result> {
  if (!intoId || fromId === intoId) return { ok: false, message: "Pilih pelanggan tujuan yang berbeda." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_customers", { p_from: fromId, p_into: intoId });
  if (error) return fail(error.message);
  revalidatePath("/pelanggan");
  revalidatePath(`/pelanggan/${intoId}`);
  return { ok: true };
}
