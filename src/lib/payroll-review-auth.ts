// Autentikasi halaman /review-gaji: mendukung akun login CEO/Admin DAN kode akses khusus tanpa login.
import { cookies, headers } from "next/headers";
import { getCurrentEmployee } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { clientIp } from "@/lib/client-ip";
import { COOKIE_SECURE } from "@/lib/session";

export const PAYROLL_REVIEW_COOKIE = "crustea_review_gaji";
export const PAYROLL_REVIEW_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: COOKIE_SECURE,
  sameSite: "lax" as const,
  path: "/review-gaji",
  maxAge: 60 * 60 * 24 * 30, // 30 hari; kode tetap dicek ke database setiap halaman dibuka
};

export type ReviewActor =
  | { kind: "employee"; employeeId: string; role: "ceo" | "admin"; label: string }
  | { kind: "code"; codeId: string; label: string };

export type VerifyCodeResult =
  | { ok: true; codeId: string; label: string }
  | { ok: false; reason: "invalid" | "limited" | "unavailable"; message: string };

export async function verifyPayrollCode(
  code: string,
  recordUse: boolean,
): Promise<VerifyCodeResult> {
  const sb = createServiceClient();
  if (!sb) {
    return {
      ok: false,
      reason: "unavailable",
      message: "Akses kode review gaji belum diaktifkan di server. Hubungi admin.",
    };
  }
  const ip = clientIp(await headers());
  const { data, error } = await sb.rpc("verify_payroll_access_code", {
    p_code: code.slice(0, 64),
    p_client: ip,
    p_record_use: recordUse,
  });
  if (error) {
    if (error.message.includes("Terlalu banyak")) {
      return { ok: false, reason: "limited", message: error.message };
    }
    console.error("verify_payroll_access_code:", error.message);
    return {
      ok: false,
      reason: "unavailable",
      message: "Halaman review gaji sedang tidak bisa dimuat. Coba lagi beberapa saat.",
    };
  }
  if (!data) {
    return {
      ok: false,
      reason: "invalid",
      message: "Kode tidak dikenal, sudah dicabut, atau sudah kedaluwarsa.",
    };
  }
  const row = data as { id: string; label: string };
  return { ok: true, codeId: row.id, label: row.label };
}

// Periksa apakah pengunjung /review-gaji boleh mengakses halaman:
// 1. Sudah login di portal sebagai CEO atau Admin, ATAU
// 2. Membawa cookie kode akses yang masih valid di database.
export async function resolvePayrollReviewActor(
  recordCodeUse = false,
): Promise<{ actor: ReviewActor | null; notice: string | null }> {
  const me = await getCurrentEmployee().catch(() => null);
  if (me && (me.app_role === "ceo" || me.app_role === "admin")) {
    return {
      actor: {
        kind: "employee",
        employeeId: me.id,
        role: me.app_role,
        label: me.full_name,
      },
      notice: null,
    };
  }

  const code = (await cookies()).get(PAYROLL_REVIEW_COOKIE)?.value ?? "";
  if (!code) return { actor: null, notice: null };

  const verified = await verifyPayrollCode(code, recordCodeUse);
  if (!verified.ok) return { actor: null, notice: verified.message };

  return {
    actor: { kind: "code", codeId: verified.codeId, label: verified.label },
    notice: null,
  };
}
