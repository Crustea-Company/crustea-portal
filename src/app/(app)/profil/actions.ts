"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { parseBankAccountInput } from "@/lib/bank-account";

type Result = { ok: true; message: string } | { ok: false; message: string };

function revalidateBankPaths() {
  revalidatePath("/profil");
  revalidatePath("/pengajuan/reimburse/baru");
  revalidatePath("/pengajuan/review");
  revalidatePath("/admin");
}

export async function saveMyBankAccount(input: {
  bank_name: string;
  account_number: string;
  account_holder: string;
}): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir." };

  const parsed = parseBankAccountInput(input);
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const supabase = await createClient();
  const { error } = await supabase.from("employee_bank_accounts").upsert(
    {
      employee_id: me.id,
      bank_name: parsed.bank_name,
      account_number: parsed.account_number,
      account_holder: parsed.account_holder,
      updated_by: me.id,
    },
    { onConflict: "employee_id" },
  );

  if (error) {
    if (error.message.includes("employee_bank_accounts")) {
      return {
        ok: false,
        message: "Penyimpanan rekening belum aktif di database. Minta admin menjalankan migrasi 092 di Supabase.",
      };
    }
    return { ok: false, message: error.message };
  }

  revalidateBankPaths();
  return { ok: true, message: "Rekening bank tersimpan." };
}

export async function deleteMyBankAccount(): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir." };

  const supabase = await createClient();
  const { error } = await supabase.from("employee_bank_accounts").delete().eq("employee_id", me.id);
  if (error) return { ok: false, message: error.message };

  revalidateBankPaths();
  return { ok: true, message: "Data rekening dihapus." };
}
