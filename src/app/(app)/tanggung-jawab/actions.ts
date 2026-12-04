"use server";

import { revalidatePath } from "next/cache";
import { jobdescPayload } from "@/lib/jobdesc";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; message: string };

// Ganti seluruh jobdesc satu karyawan (admin & CEO; dicek aturan database).
// Hapus + tulis dalam satu transaksi lewat RPC save_jobdesc (migrasi 065, audit S-4):
// bila gagal, jobdesc lama tetap utuh.
export async function saveJobdesc(employeeId: string, items: { item: string; keywords: string }[]): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_jobdesc", {
    p_employee: employeeId,
    p_items: jobdescPayload(items),
  });
  if (error) {
    return {
      ok: false,
      message: error.code === "42501" ? "Hanya admin dan CEO yang bisa mengubah jobdesc." : error.message,
    };
  }
  revalidatePath("/tanggung-jawab");
  return { ok: true };
}
