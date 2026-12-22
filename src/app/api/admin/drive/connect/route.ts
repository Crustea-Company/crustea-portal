import { NextResponse, type NextRequest } from "next/server";
import { getCurrentEmployee } from "@/lib/auth";
import { buildGoogleOAuthUrl, gdriveEnvCheck } from "@/lib/gdrive";
import { signOAuthState } from "@/lib/gdrive-crypto";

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
  const backToAdmin = (errorMsg: string) =>
    NextResponse.redirect(new URL(`/admin?bagian=drive&drive_error=${encodeURIComponent(errorMsg)}`, origin));

  const me = await getCurrentEmployee();
  if (!me || me.app_role !== "admin") {
    return backToAdmin("Hanya admin yang boleh menghubungkan Google Drive.");
  }

  const env = gdriveEnvCheck();
  if (!env.configured) {
    return backToAdmin(`Pengaturan server belum lengkap: ${env.missing.join(", ")}.`);
  }

  try {
    const state = signOAuthState(me.id);
    const redirectUri = `${origin}/api/admin/drive/callback`;
    const authUrl = buildGoogleOAuthUrl(redirectUri, state);

    const res = NextResponse.redirect(authUrl);
    res.cookies.set(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      path: "/api/admin/drive",
      maxAge: 600,
    });
    return res;
  } catch (e) {
    return backToAdmin((e as Error).message);
  }
}
