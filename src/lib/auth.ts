import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import {
  PREVIEW_ROLE_COOKIE,
  applyPreviewRole,
  parsePreviewRole,
  type PreviewRoleConfig,
} from "@/lib/role-preview";

export type Employee = {
  id: string;
  email: string;
  full_name: string;
  dept_code: string | null;
  job_title: string | null;
  emp_status: "PKWTT" | "PKWT" | "INTERN";
  app_role: "admin" | "ceo" | "head" | "staff";
  ats_required: boolean;
};

// Mengembalikan data karyawan ASLI yang sedang login (tanpa pratinjau peran),
// atau null kalau emailnya tidak terdaftar di tabel employees / tidak aktif.
export const getRealCurrentEmployee = cache(async (): Promise<Employee | null> => {
  const supabase = await createClient();

  const { data: auth } = await supabase.auth.getClaims();
  const email = typeof auth?.claims?.email === "string" ? auth.claims.email : "";
  if (!email) return null;

  // ilike tanpa wildcard: % _ \ di-escape supaya hanya cocok persis.
  const { data } = await supabase
    .from("employees")
    .select(
      "id, email, full_name, dept_code, job_title, emp_status, app_role, ats_required",
    )
    .ilike("email", email.replace(/[\\%_]/g, (ch) => `\\${ch}`))
    .eq("is_active", true)
    .maybeSingle();

  return (data as Employee | null) ?? null;
});

// Mengembalikan peran pratinjau yang sedang aktif (hanya berlaku bila akun asli adalah admin).
export const getActivePreviewRole = cache(async (): Promise<PreviewRoleConfig | null> => {
  const real = await getRealCurrentEmployee();
  if (!real || real.app_role !== "admin") return null;
  const cookieStore = await cookies();
  return parsePreviewRole(cookieStore.get(PREVIEW_ROLE_COOKIE)?.value);
});

// Mengembalikan data karyawan aktif. Khusus Admin yang sedang mengaktifkan mode "Lihat sebagai",
// dept_code dan app_role disesuaikan dengan peran pratinjau agar seluruh menu & halaman
// tampil persis seperti yang dilihat peran tersebut.
export const getCurrentEmployee = cache(async (): Promise<Employee | null> => {
  const real = await getRealCurrentEmployee();
  if (!real) return null;
  if (real.app_role !== "admin") return real;

  const cookieStore = await cookies();
  return applyPreviewRole(real, cookieStore.get(PREVIEW_ROLE_COOKIE)?.value);
});
