import { NextResponse, type NextRequest } from "next/server";
import { getCurrentEmployee } from "@/lib/auth";
import { completeGoogleDriveOAuth } from "@/lib/gdrive";
import { verifyOAuthState } from "@/lib/gdrive-crypto";

export const runtime = "nodejs";
const STATE_COOKIE = "crustea_gdrive_state";

function resolveOrigin(request: NextRequest): string {
  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const fwdProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (fwdHost) return `${fwdProto || "https"}://${fwdHost}`;

  const host = request.headers.get("host")?.trim();
  if (host) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
    return `${isLocal ? "http" : "https"}://${host}`;
  }
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://internal.crustea.id").replace(/\/+$/, "");
}

export async function GET(request: NextRequest) {
  const origin = resolveOrigin(request);
  const redirectAdmin = (params: Record<string, string>) => {
    const url = new URL("/admin", origin);
    url.searchParams.set("bagian", "drive");
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = NextResponse.redirect(url);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/admin/drive" });
    return res;
  };

  const me = await getCurrentEmployee();
  if (!me || me.app_role !== "admin") {
    return redirectAdmin({ drive_error: "Hanya admin yang boleh menyelesaikan penyambungan Google Drive." });
  }

  const googleErr = request.nextUrl.searchParams.get("error");
  if (googleErr) {
    const msg =
      googleErr === "access_denied"
        ? "Penyambungan dibatalkan di halaman izin Google."
        : `Google menolak penyambungan (${googleErr}).`;
    return redirectAdmin({ drive_error: msg });
  }

  const code = request.nextUrl.searchParams.get("code")?.trim();
  const state = request.nextUrl.searchParams.get("state")?.trim();
  const cookieState = request.cookies.get(STATE_COOKIE)?.value;

  if (!code || !state || !cookieState || state !== cookieState || !verifyOAuthState(state, me.id)) {
    return redirectAdmin({ drive_error: "Sesi penyambungan tidak valid atau sudah kedaluwarsa. Silakan coba klik Hubungkan lagi." });
  }

  const redirectUri = `${origin}/api/admin/drive/callback`;
  const result = await completeGoogleDriveOAuth({
    code,
    redirectUri,
    adminEmployeeId: me.id,
  });

  if (!result.ok) {
    return redirectAdmin({ drive_error: result.message });
  }

  return redirectAdmin({ drive: "terhubung", akun: result.accountEmail });
}
