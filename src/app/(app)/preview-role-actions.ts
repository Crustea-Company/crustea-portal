"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getRealCurrentEmployee } from "@/lib/auth";
import { PREVIEW_ROLE_COOKIE, parsePreviewRole } from "@/lib/role-preview";
import { COOKIE_SECURE } from "@/lib/session";

export type PreviewRoleResult = {
  ok: boolean;
  message?: string;
};

// Mengaktifkan atau mematikan mode "Lihat sebagai" khusus untuk Admin.
// Selalu mengecek akun asli (getRealCurrentEmployee), bukan akun hasil pratinjau,
// sehingga Admin tetap bisa mengganti peran atau kembali ke Admin kapan saja.
export async function setPreviewRole(roleKey: string | null): Promise<PreviewRoleResult> {
  const real = await getRealCurrentEmployee();
  if (!real || real.app_role !== "admin") {
    return { ok: false, message: "Fitur pratinjau peran hanya tersedia untuk Admin." };
  }

  const cookieStore = await cookies();

  if (!roleKey || roleKey === "admin") {
    cookieStore.delete(PREVIEW_ROLE_COOKIE);
    revalidatePath("/", "layout");
    return { ok: true };
  }

  const preset = parsePreviewRole(roleKey);
  if (!preset) {
    return { ok: false, message: "Pilihan peran pratinjau tidak dikenal." };
  }

  cookieStore.set(PREVIEW_ROLE_COOKIE, preset.key, {
    httpOnly: true,
    sameSite: "lax",
    secure: COOKIE_SECURE,
    path: "/",
    maxAge: 60 * 60 * 12, // 12 jam
  });

  revalidatePath("/", "layout");
  return { ok: true };
}
