import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { fetchDriveFileStream } from "@/lib/gdrive";
import { canDisplayInline } from "@/lib/gdrive-rules";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";

const TOKEN_RE = /^[0-9a-f]{32,64}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Pembatasan ringan per IP (60 file / 15 menit) agar link foto keluhan awal aman dari scraping.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_READS = 60;
const readBuckets = new Map<string, number[]>();

function allowRead(ip: string, now = Date.now()): boolean {
  const cutoff = now - WINDOW_MS;
  const list = (readBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (list.length >= MAX_READS) {
    readBuckets.set(ip, list);
    return false;
  }
  list.push(now);
  readBuckets.set(ip, list);
  return true;
}

function contentDisposition(filename: string, inline: boolean): string {
  const safeAscii = filename.replace(/[^\x20-\x7E]+/g, "_").replace(/["\\]/g, "_") || "lampiran";
  const encoded = encodeURIComponent(filename);
  const type = inline ? "inline" : "attachment";
  return `${type}; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

// Proxy baca-saja bertoken khusus untuk foto/dokumen keluhan awal (purpose = 'ticket') pada 1 tiket tertentu.
// Vendor hanya bisa melihat lampiran keluhan awal dari tiket yang token-nya cocok & belum kedaluwarsa.
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string; attachmentId: string }> },
) {
  const ip = clientIp(request.headers);
  if (!allowRead(ip)) {
    return NextResponse.json({ error: "Terlalu banyak permintaan. Coba lagi nanti." }, { status: 429 });
  }

  const { token, attachmentId } = await context.params;
  if (!TOKEN_RE.test(token) || !UUID_RE.test(attachmentId)) {
    return NextResponse.json({ error: "Tautan lampiran tidak valid." }, { status: 404 });
  }

  const svc = createServiceClient();
  if (!svc) {
    return NextResponse.json({ error: "Layanan belum tersedia." }, { status: 500 });
  }

  const { data: ticket } = await svc
    .from("after_sales_tickets")
    .select("id, vendor_token_expires_at")
    .eq("vendor_share_token", token)
    .maybeSingle();

  if (!ticket) {
    return NextResponse.json({ error: "Tautan tidak ditemukan atau sudah dicabut." }, { status: 404 });
  }
  if (ticket.vendor_token_expires_at && Date.parse(ticket.vendor_token_expires_at as string) < Date.now()) {
    return NextResponse.json({ error: "Tautan sudah kedaluwarsa." }, { status: 410 });
  }

  // Pastikan lampiran benar milik tiket ini dan berstatus keluhan awal (purpose = 'ticket').
  const { data: att } = await svc
    .from("module_attachments")
    .select("id, kind, drive_upload_id, name, mime_type")
    .eq("id", attachmentId)
    .eq("module", "after_sales_ticket")
    .eq("record_id", ticket.id)
    .eq("purpose", "ticket")
    .maybeSingle();

  if (!att || att.kind !== "gdrive" || !att.drive_upload_id) {
    return NextResponse.json({ error: "Lampiran tidak ditemukan." }, { status: 404 });
  }

  const { data: upload } = await svc
    .from("drive_uploads")
    .select("id, drive_file_id, name, mime_type, status")
    .eq("id", att.drive_upload_id)
    .maybeSingle();

  if (!upload || upload.status === "trashed") {
    return NextResponse.json({ error: "File tidak tersedia." }, { status: 404 });
  }

  try {
    const forceDownload = request.nextUrl.searchParams.get("unduh") === "1";
    const range = request.headers.get("range");
    const driveRes = await fetchDriveFileStream(upload.drive_file_id as string, range);
    if (!driveRes.ok && driveRes.status !== 206) {
      return NextResponse.json({ error: "Gagal mengambil file dari Google Drive." }, { status: 502 });
    }

    const mimeType = (upload.mime_type as string | null) || driveRes.headers.get("content-type") || "application/octet-stream";
    const inline = !forceDownload && canDisplayInline(mimeType);
    const headers = new Headers();
    headers.set("Content-Type", mimeType);
    headers.set("Content-Disposition", contentDisposition((att.name as string) || (upload.name as string) || "lampiran", inline));
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");

    const contentLength = driveRes.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);
    const contentRange = driveRes.headers.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);
    const acceptRanges = driveRes.headers.get("accept-ranges");
    if (acceptRanges) headers.set("Accept-Ranges", acceptRanges);

    return new NextResponse(driveRes.body, { status: driveRes.status, headers });
  } catch {
    return NextResponse.json({ error: "Gagal mengambil file." }, { status: 502 });
  }
}
