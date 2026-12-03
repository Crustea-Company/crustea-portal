"use server";

import { getCurrentEmployee } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";

// Sakelar "Email ringkasan pagi" di Profil. Karyawan biasa tidak boleh mengubah tabel employees lewat API
// (RLS hanya untuk admin), jadi tulis lewat kunci server, tetapi HANYA baris milik karyawan yang sedang login
// (id diambil dari sesi, bukan dari kiriman browser) dan HANYA kolom daily_email.
export async function setDailyEmail(on: boolean): Promise<{ ok: true } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan login ulang." };
  const sb = createServiceClient();
  if (!sb) return { ok: false, message: "Kunci server (SUPABASE_SECRET_KEY) belum diatur." };
  const { error } = await sb.from("employees").update({ daily_email: on === true }).eq("id", me.id);
  return error ? { ok: false, message: error.message } : { ok: true };
}
