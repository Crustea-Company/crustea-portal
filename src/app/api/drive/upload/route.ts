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
import { canUploadSalesDoc } from "@/lib/sales-docs";
import { canManageTicket } from "@/lib/after-sales";
import { canManageTemplates } from "@/lib/templates";
import { createServiceClient } from "@/lib/supabase/service";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const recordId = String(formData.get("recordId") ?? "").trim() || null;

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

  // Penjagaan khusus dokumen pipeline penjualan: Order Owner, BDS/CMO, FA, TO, CA, Admin, CEO.
  if (rawModule === "sales_lead") {
    if (!recordId || !UUID_RE.test(recordId)) {
      return NextResponse.json({ ok: false, message: "ID lead tidak valid untuk unggah dokumen." }, { status: 400 });
    }
    const { data: leadRow } = await svc.from("sales_leads").select("id, sales_id").eq("id", recordId).maybeSingle();
    if (!leadRow) {
      return NextResponse.json({ ok: false, message: "Lead penjualan tidak ditemukan." }, { status: 404 });
    }
    if (!canUploadSalesDoc(me, { sales_id: leadRow.sales_id as string })) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Hanya Order Owner, tim BDS/CMO, Finance, TechOps, Corporate Affairs, Admin, atau CEO yang boleh mengunggah dokumen penjualan ini.",
        },
        { status: 403 },
      );
    }
  }

  // Penjagaan khusus perpustakaan template: Admin, CEO, Kepala Departemen, tim CA, dan tim DM.
  if (rawModule === "template" && !canManageTemplates(me)) {
    return NextResponse.json(
      {
        ok: false,
        message: "Hanya Admin, CEO, Kepala Departemen, tim CA, atau tim DM yang boleh mengunggah file template.",
      },
      { status: 403 },
    );
  }

  // Penjagaan khusus lampiran tiket after sales: BDS/Sales, TechOps, AQ, Order Owner, pembuat tiket, Admin, CEO.
  if (rawModule === "after_sales_ticket" && recordId && UUID_RE.test(recordId)) {
    const { data: tkRow } = await svc
      .from("after_sales_tickets")
      .select("id, opened_by, lead:sales_leads(sales_id)")
      .eq("id", recordId)
      .maybeSingle();
    if (!tkRow) {
      return NextResponse.json({ ok: false, message: "Tiket after sales tidak ditemukan." }, { status: 404 });
    }
    const leadRel = Array.isArray(tkRow.lead) ? tkRow.lead[0] : tkRow.lead;
    const leadSalesId = (leadRel as { sales_id?: string | null } | null)?.sales_id ?? null;
    if (!canManageTicket(me, { opened_by: tkRow.opened_by as string }, leadSalesId)) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Hanya tim Sales/BDS, TechOps, Aquaculture, Order Owner, pembuat tiket, Admin, atau CEO yang boleh mengunggah lampiran tiket.",
        },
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
      let migrationHint = `File terunggah ke Drive tetapi gagal dicatat di database: ${error?.message ?? "error"}`;
      if (rawModule === "sales_lead" && error?.message.includes("drive_uploads_module_check")) {
        migrationHint =
          "Fitur dokumen pipeline penjualan memerlukan migrasi database 113. Jalankan migrasi 113 di Supabase terlebih dahulu.";
      } else if (rawModule === "template" && error?.message.includes("drive_uploads_module_check")) {
        migrationHint =
          "Fitur unggah file template memerlukan migrasi database 114. Jalankan migrasi 114 di Supabase terlebih dahulu.";
      } else if (rawModule === "dm_content" && error?.message.includes("drive_uploads_module_check")) {
        migrationHint =
          "Fitur unggah bahan konten memerlukan migrasi database 115. Jalankan migrasi 115 di Supabase terlebih dahulu.";
      } else if (rawModule === "field_survey" && error?.message.includes("drive_uploads_module_check")) {
        migrationHint =
          "Fitur unggah foto survei lapangan memerlukan migrasi database 117. Jalankan migrasi 117 di Supabase terlebih dahulu.";
      } else if (rawModule === "after_sales_ticket" && error?.message.includes("drive_uploads_module_check")) {
        migrationHint =
          "Fitur unggah lampiran tiket after sales memerlukan migrasi database 124. Jalankan migrasi 124 di Supabase terlebih dahulu.";
      }
      return NextResponse.json({ ok: false, message: migrationHint }, { status: 500 });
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
