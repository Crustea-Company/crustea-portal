import { NextResponse, type NextRequest } from "next/server";
import { getCurrentEmployee } from "@/lib/auth";
import { fetchDriveFileStream, trashGoogleDriveFile } from "@/lib/gdrive";
import { canDisplayInline } from "@/lib/gdrive-rules";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function contentDisposition(filename: string, inline: boolean): string {
  const safeAscii = filename.replace(/[^\x20-\x7E]+/g, "_").replace(/["\\]/g, "_") || "lampiran";
  const encoded = encodeURIComponent(filename);
  const type = inline ? "inline" : "attachment";
  return `${type}; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

// Buka atau unduh file Google Drive secara privat:
// Portal memeriksa sesi login, status karyawan aktif, dan RLS tabel drive_uploads terlebih dahulu.
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "ID lampiran tidak valid." }, { status: 400 });
  }

  const me = await getCurrentEmployee();
  if (!me) {
    return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
  }

  // Pakai client sesi pengguna agar kebijakan RLS drive_uploads otomatis menyaring izin baca.
  const supabase = await createClient();
  const { data: upload, error } = await supabase
    .from("drive_uploads")
    .select("id, drive_file_id, name, mime_type, size_bytes, status")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Gagal memeriksa izin lampiran." }, { status: 500 });
  }
  if (!upload || upload.status === "trashed") {
    return NextResponse.json({ error: "Lampiran tidak ditemukan atau Anda tidak memiliki izin melihatnya." }, { status: 404 });
  }

  try {
    const forceDownload = request.nextUrl.searchParams.get("unduh") === "1";
    const range = request.headers.get("range");
    const driveRes = await fetchDriveFileStream(upload.drive_file_id, range);

    if (driveRes.status === 404) {
      return NextResponse.json({ error: "File tidak lagi ditemukan di Google Drive." }, { status: 404 });
    }
    if (!driveRes.ok && driveRes.status !== 206) {
      return NextResponse.json({ error: "Gagal mengambil file dari Google Drive." }, { status: 502 });
    }

    const mimeType = upload.mime_type || driveRes.headers.get("content-type") || "application/octet-stream";
    const inline = !forceDownload && canDisplayInline(mimeType);
    const headers = new Headers();
    headers.set("Content-Type", mimeType);
    headers.set("Content-Disposition", contentDisposition(upload.name, inline));
    headers.set("Cache-Control", "private, max-age=300");
    headers.set("X-Content-Type-Options", "nosniff");

    const contentLength = driveRes.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);
    const contentRange = driveRes.headers.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);
    const acceptRanges = driveRes.headers.get("accept-ranges");
    if (acceptRanges) headers.set("Accept-Ranges", acceptRanges);

    return new NextResponse(driveRes.body, {
      status: driveRes.status,
      headers,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "Gagal mengambil file." }, { status: 502 });
  }
}

// Hapus file sementara (belum tersimpan ke transaksi / status = 'pending') ke Trash Google Drive.
export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, message: "ID lampiran tidak valid." }, { status: 400 });
  }

  const me = await getCurrentEmployee();
  if (!me) {
    return NextResponse.json({ ok: false, message: "Silakan login terlebih dahulu." }, { status: 401 });
  }

  const svc = createServiceClient();
  if (!svc) {
    return NextResponse.json({ ok: false, message: "Konfigurasi server tidak lengkap." }, { status: 500 });
  }

  const { data: upload, error } = await svc
    .from("drive_uploads")
    .select("id, drive_file_id, uploaded_by, status")
    .eq("id", id)
    .maybeSingle();

  if (error || !upload) {
    return NextResponse.json({ ok: false, message: "Lampiran tidak ditemukan." }, { status: 404 });
  }
  if (upload.status === "trashed") {
    return NextResponse.json({ ok: true });
  }

  const isOwnerPending = upload.status === "pending" && upload.uploaded_by === me.id;
  if (!isOwnerPending && me.app_role !== "admin") {
    return NextResponse.json(
      { ok: false, message: "File yang sudah tersimpan di transaksi hanya bisa dihapus lewat halaman ubah transaksi." },
      { status: 403 },
    );
  }

  const trashRes = await trashGoogleDriveFile(upload.drive_file_id);
  if (!trashRes.ok) {
    return NextResponse.json(
      { ok: false, message: `Gagal memindahkan file ke Sampah Google Drive: ${trashRes.message}` },
      { status: 502 },
    );
  }

  await svc
    .from("drive_uploads")
    .update({ status: "trashed", trashed_at: new Date().toISOString() })
    .eq("id", upload.id);

  return NextResponse.json({ ok: true });
}
