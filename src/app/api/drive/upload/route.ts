import { NextResponse, type NextRequest } from "next/server";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { uploadToGoogleDrive } from "@/lib/gdrive";
import {
  buildDriveFileName,
  buildFolderSegments,
  isDriveModule,
  validateDriveFile,
} from "@/lib/gdrive-rules";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const me = await getCurrentEmployee();
  if (!me) {
    return NextResponse.json({ ok: false, message: "Sesi login tidak valid. Silakan login ulang." }, { status: 401 });
  }

  const svc = createServiceClient();
  if (!svc) {
    return NextResponse.json({ ok: false, message: "Server belum siap menyimpan lampiran." }, { status: 500 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Gagal membaca file yang dikirim. Pastikan ukuran file tidak melebihi 25 MB." },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  const rawModule = String(formData.get("module") ?? "").trim();
  const purpose = String(formData.get("purpose") ?? "proof").trim() || "proof";
  const sublabel = String(formData.get("sublabel") ?? "").trim() || null;

  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, message: "Pilih file yang ingin diunggah terlebih dahulu." }, { status: 400 });
  }
  if (!isDriveModule(rawModule)) {
    return NextResponse.json({ ok: false, message: "Modul lampiran tidak dikenali." }, { status: 400 });
  }

  // Penjagaan khusus nota pengiriman: hanya pengelola pengiriman (TO, FA, admin, CEO).
  if (rawModule === "shipment" && purpose === "nota") {
    const canManage =
      me.app_role === "admin" || me.app_role === "ceo" || me.dept_code === "TO" || me.dept_code === "FA";
    if (!canManage) {
      return NextResponse.json(
        { ok: false, message: "Nota ongkir hanya boleh diunggah oleh pengelola pengiriman (TechOps, F&A, Admin, CEO)." },
        { status: 403 },
      );
    }
  }

  const check = validateDriveFile({ name: file.name, size: file.size, type: file.type });
  if (!check.ok) {
    return NextResponse.json({ ok: false, message: check.message }, { status: 400 });
  }

  const today = todayJakarta();
  const folderSegments = buildFolderSegments({
    module: rawModule,
    dateYmd: today,
    sublabel,
    purpose,
  });
  const driveName = buildDriveFileName(file.name, today);

  try {
    const uploaded = await uploadToGoogleDrive({
      fileName: driveName,
      mimeType: check.mimeType,
      sizeBytes: file.size,
      body: file.stream(),
      folderSegments,
    });

    const { data, error } = await svc
      .from("drive_uploads")
      .insert({
        drive_file_id: uploaded.driveFileId,
        folder_path: uploaded.folderPath,
        name: file.name.trim(),
        mime_type: check.mimeType,
        size_bytes: file.size,
        module: rawModule,
        purpose,
        uploaded_by: me.id,
        status: "pending",
      })
      .select("id, name, mime_type, size_bytes, folder_path")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { ok: false, message: `File terunggah ke Drive tetapi gagal dicatat di database: ${error?.message ?? "error"}` },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      upload: {
        id: data.id,
        name: data.name,
        mime_type: data.mime_type,
        size_bytes: Number(data.size_bytes),
        folder_path: data.folder_path,
        url: `/api/drive/file/${data.id}`,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, message: (e as Error).message || "Gagal mengunggah file ke Google Drive." },
      { status: 502 },
    );
  }
}
