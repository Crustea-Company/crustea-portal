"use server";

import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Sakelar "Email ringkasan pagi" di Profil. Karyawan biasa tidak boleh mengubah tabel employees lewat API
// (RLS hanya untuk admin), jadi lewat RPC set_my_daily_email (migrasi 076): hanya baris milik karyawan yang
// login dan hanya kolom daily_email. Dipanggil dengan sesi login, sehingga Riwayat karyawan mencatat
// pelakunya (dulu kunci server = tanpa nama pelaku; audit S-32).
export async function setDailyEmail(on: boolean): Promise<{ ok: true } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan login ulang." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_daily_email", { p_on: on === true });
  if (error?.message.includes("set_my_daily_email")) {
    return { ok: false, message: "Sakelar belum aktif: migrasi 076 belum dijalankan." };
  }
  return error ? { ok: false, message: error.message } : { ok: true };
}
