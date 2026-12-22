import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { cleanupExpiredPendingDriveUploads } from "@/lib/drive-cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Cron harian pembersihan file sementara Google Drive (drive_uploads status = 'pending' > 24 jam).
// Dipanggil pg_cron Supabase tiap hari pukul 02.00 WIB (= 19.00 UTC, lihat scripts/sekali-jalan/2026-12-21-jadwal-bersih-drive.sql).
// Publik di middleware (/api/cron), wajib header "Authorization: Bearer <CRON_SECRET>".

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function sha(s: string) {
  return createHash("sha256").update(s).digest();
}

function authorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return given.length > 0 && timingSafeEqual(sha(given), sha(secret));
}

async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret.length < 32) {
    return json({ ok: false, error: "CRON_SECRET belum diatur di server (minimal 32 karakter)." }, 503);
  }
  if (!authorized(req, secret)) {
    return json({ ok: false, error: "Tidak berhak." }, 401);
  }

  const res = await cleanupExpiredPendingDriveUploads();
  if (!res.ok) {
    return json({ ok: false, error: res.message }, 500);
  }
  return json(res, 200);
}

export async function POST(req: NextRequest) {
  return run(req);
}

export async function GET(req: NextRequest) {
  return run(req);
}
