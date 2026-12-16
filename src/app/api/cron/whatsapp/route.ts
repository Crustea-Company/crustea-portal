import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { flushWhatsAppOutbox } from "@/lib/wa-flush";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Penjadwal khusus pengiriman antrean Bot WhatsApp (publik di middleware lewat /api/cron,
// wajib header "Authorization: Bearer <CRON_SECRET>"). Juga dipanggil otomatis dari /api/cron/notifikasi.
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
  if (secret.length < 32) return json({ error: "CRON_SECRET belum diatur di server (minimal 32 karakter)." }, 503);
  if (!authorized(req, secret)) return json({ error: "Tidak berhak." }, 401);

  const sb = createServiceClient();
  if (!sb) return json({ error: "SUPABASE_SECRET_KEY belum diatur di server." }, 503);

  const result = await flushWhatsAppOutbox(sb, new Date(), { budgetMs: 40_000 });
  if (result.error) return json(result, 503);
  return json(result);
}

export async function GET(req: NextRequest) {
  return run(req);
}

export async function POST(req: NextRequest) {
  return run(req);
}
