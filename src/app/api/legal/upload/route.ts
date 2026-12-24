import { NextResponse, type NextRequest } from "next/server";
import { getRealCurrentEmployee } from "@/lib/auth";
import { uploadToGoogleDriveFolder } from "@/lib/gdrive";
import { validateDriveFile } from "@/lib/gdrive-rules";
import { loadLegalGoogleConfig } from "@/lib/gsheets";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const me = await getRealCurrentEmployee();
  if (!me) {
    return NextResponse.json({ ok: false, message: "Sesi login tidak valid. Silakan login ulang." }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawScope = String(formData.get("scope") ?? "legal").trim().toLowerCase();
    const scope = rawScope === "hr" ? "hr" : "legal";

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, message: "Pilih file dokumen yang ingin diunggah." }, { status: 400 });
    }

    const valid = validateDriveFile({ name: file.name, size: file.size, type: file.type });
    if (!valid.ok) {
      return NextResponse.json({ ok: false, message: valid.message }, { status: 400 });
    }

    const cfg = await loadLegalGoogleConfig();
    const targetFolderId = scope === "hr" ? cfg.hrFolderId : cfg.legalFolderId;
    if (!targetFolderId) {
      return NextResponse.json(
        {
          ok: false,
          message:
            scope === "hr"
              ? "Folder Drive 'Kontrak Kerja & NDA Karyawan' belum diatur di menu Admin → Google Drive."
              : "Folder Drive 'PKS / MOU / NDA Mitra / BAST' belum diatur di menu Admin → Google Drive.",
        },
        { status: 400 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const uploaded = await uploadToGoogleDriveFolder({
      fileName: file.name,
      mimeType: valid.mimeType,
      sizeBytes: bytes.byteLength,
      body: bytes,
      targetFolderId,
    });

    return NextResponse.json({
      ok: true,
      driveFileId: uploaded.driveFileId,
      webViewLink: uploaded.webViewLink,
      fileName: file.name,
      scope,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, message: (e as Error).message || "Gagal mengunggah file ke Google Drive." },
      { status: 500 },
    );
  }
}
