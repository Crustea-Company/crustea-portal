import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { formatDate, todayJakarta } from "@/lib/format";
import { uploadToGoogleDrive } from "@/lib/gdrive";
import { buildDriveFileName, buildFolderSegments, validateDriveFile } from "@/lib/gdrive-rules";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
export const maxDuration = 120;

const TOKEN_RE = /^[0-9a-f]{32,64}$/i;
const MAX_FILES = 5;
const MAX_VENDOR_FILE_BYTES = 15 * 1024 * 1024; // 15 MB per file untuk form publik vendor

// Pembatasan percobaan sederhana per IP (15 permintaan / 15 menit) agar form publik aman dari spam/brute-force.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQ_PER_WINDOW = 15;
const rateBuckets = new Map<string, number[]>();

function allowRequest(ip: string, now = Date.now()): boolean {
  const cutoff = now - WINDOW_MS;
  const list = (rateBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (list.length >= MAX_REQ_PER_WINDOW) {
    rateBuckets.set(ip, list);
    return false;
  }
  list.push(now);
  rateBuckets.set(ip, list);
  if (rateBuckets.size > 2000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (!v.some((ts) => ts > cutoff)) rateBuckets.delete(k);
    }
  }
  return true;
}

type VendorSwapInput = {
  component_name: string;
  old_serial: string;
  new_serial: string;
};

const WARRANTY_FINDING_LABEL: Record<string, string> = {
  in_warranty: "Sesuai cakupan garansi (kerusakan normal)",
  out_of_warranty_suspect: "Indikasi DI LUAR GARANSI (bekas dibongkar / petir / kesalahan pemakaian)",
  factory_defect: "Indikasi CACAT PABRIK (perlu klaim pabrikan)",
};

function appendEntry(existing: string | null | undefined, stamp: string, incoming: string): string | null {
  const cleanNew = incoming.trim();
  const cleanOld = (existing ?? "").trim();
  if (!cleanNew) return cleanOld || null;
  if (!cleanOld) return `[${stamp}] ${cleanNew}`;
  if (cleanOld.includes(cleanNew)) return cleanOld;
  return `${cleanOld}\n\n[${stamp}] ${cleanNew}`;
}

export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const ip = clientIp(request.headers);
  if (!allowRequest(ip)) {
    return NextResponse.json(
      { ok: false, message: "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi." },
      { status: 429 },
    );
  }

  const { token } = await context.params;
  if (!TOKEN_RE.test(token)) {
    return NextResponse.json({ ok: false, message: "Tautan form vendor tidak valid." }, { status: 404 });
  }

  const svc = createServiceClient();
  if (!svc) {
    return NextResponse.json({ ok: false, message: "Server belum siap menerima laporan vendor." }, { status: 500 });
  }

  const { data: ticket, error: tkErr } = await svc
    .from("after_sales_tickets")
    .select(
      "id, number, status, title, opened_by, asset_id, lead_id, customer_name, vendor_name, root_cause, resolution, vendor_token_expires_at",
    )
    .eq("vendor_share_token", token)
    .maybeSingle();

  if (tkErr || !ticket) {
    return NextResponse.json(
      { ok: false, message: "Tautan tidak ditemukan atau sudah dicabut oleh tim Crustea." },
      { status: 404 },
    );
  }

  if (ticket.vendor_token_expires_at && Date.parse(ticket.vendor_token_expires_at as string) < Date.now()) {
    return NextResponse.json(
      { ok: false, message: "Tautan form vendor sudah kedaluwarsa. Minta tim Crustea menerbitkan link baru." },
      { status: 410 },
    );
  }

  if (ticket.status === "closed") {
    return NextResponse.json(
      { ok: false, message: "Tiket ini sudah ditutup sehingga tidak lagi menerima update baru." },
      { status: 409 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Gagal membaca data kiriman. Pastikan total ukuran file tidak terlalu besar." },
      { status: 400 },
    );
  }

  const technicianName = String(formData.get("technician_name") ?? "").trim().slice(0, 120);
  const diagnosis = String(formData.get("diagnosis") ?? "").trim().slice(0, 2000);
  const actionTaken = String(formData.get("action_taken") ?? "").trim().slice(0, 2000);
  const workStatus = String(formData.get("work_status") ?? "in_progress").trim();
  const warrantyFinding = String(formData.get("warranty_finding") ?? "none").trim();

  // Dukung multi-komponen (swaps_json) sekaligus fallback 1 komponen (swap_component).
  const swaps: VendorSwapInput[] = [];
  const rawSwapsJson = String(formData.get("swaps_json") ?? "").trim();
  if (rawSwapsJson) {
    try {
      const parsed = JSON.parse(rawSwapsJson) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(0, 10)) {
          if (!item || typeof item !== "object") continue;
          const o = item as Record<string, unknown>;
          const comp = String(o.component_name ?? "").trim().slice(0, 160);
          if (!comp) continue;
          swaps.push({
            component_name: comp,
            old_serial: String(o.old_serial ?? "").trim().slice(0, 120),
            new_serial: String(o.new_serial ?? "").trim().slice(0, 120),
          });
        }
      }
    } catch {
      // Abaikan JSON tidak valid
    }
  }
  if (swaps.length === 0) {
    const singleComp = String(formData.get("swap_component") ?? "").trim().slice(0, 160);
    if (singleComp) {
      swaps.push({
        component_name: singleComp,
        old_serial: String(formData.get("swap_old_serial") ?? "").trim().slice(0, 120),
        new_serial: String(formData.get("swap_new_serial") ?? "").trim().slice(0, 120),
      });
    }
  }

  if (!technicianName) {
    return NextResponse.json({ ok: false, message: "Nama teknisi / PIC vendor wajib diisi." }, { status: 400 });
  }
  if (!diagnosis) {
    return NextResponse.json({ ok: false, message: "Hasil diagnosa / temuan di lapangan wajib diisi." }, { status: 400 });
  }

  const rawFiles = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (rawFiles.length > MAX_FILES) {
    return NextResponse.json(
      { ok: false, message: `Maksimal ${MAX_FILES} file dalam sekali kirim.` },
      { status: 400 },
    );
  }

  for (const f of rawFiles) {
    if (f.size > MAX_VENDOR_FILE_BYTES) {
      return NextResponse.json(
        { ok: false, message: `Ukuran "${f.name}" melebihi batas 15 MB. Perkecil file lalu kirim ulang.` },
        { status: 400 },
      );
    }
    const check = validateDriveFile({ name: f.name, size: f.size, type: f.type });
    if (!check.ok) {
      return NextResponse.json({ ok: false, message: check.message }, { status: 400 });
    }
  }

  const today = todayJakarta();
  const ticketId = ticket.id as string;
  const ticketNumber = ticket.number as string;
  const openedBy = ticket.opened_by as string;
  const uploadedNames: string[] = [];

  // Unggah lampiran foto/BA dari vendor langsung ke Google Drive perusahaan (privat),
  // menggunakan kolom & kind yang sah di tabel module_attachments ('gdrive', 'name', 'mime_type', 'size_bytes').
  if (rawFiles.length > 0) {
    const folderSegments = buildFolderSegments({
      module: "after_sales_ticket",
      dateYmd: today,
      sublabel: ticketNumber,
      purpose: "vendor",
    });

    for (const f of rawFiles) {
      const check = validateDriveFile({ name: f.name, size: f.size, type: f.type });
      if (!check.ok) continue;
      const driveName = buildDriveFileName(`vendor-${f.name}`, today);
      try {
        const uploaded = await uploadToGoogleDrive({
          fileName: driveName,
          mimeType: check.mimeType,
          sizeBytes: f.size,
          body: f.stream(),
          folderSegments,
        });
        const { data: du, error: duErr } = await svc
          .from("drive_uploads")
          .insert({
            drive_file_id: uploaded.driveFileId,
            folder_path: uploaded.folderPath,
            name: f.name.trim(),
            mime_type: check.mimeType,
            size_bytes: f.size,
            module: "after_sales_ticket",
            record_id: ticketId,
            purpose: "vendor",
            uploaded_by: openedBy,
            status: "attached",
          })
          .select("id")
          .single();

        if (duErr || !du?.id) {
          return NextResponse.json(
            { ok: false, message: `Gagal mencatat unggahan "${f.name}" di database: ${duErr?.message ?? "error"}` },
            { status: 500 },
          );
        }

        const displayName = `[Vendor: ${technicianName}] ${f.name.trim()}`.slice(0, 160);
        const { error: maErr } = await svc.from("module_attachments").insert({
          module: "after_sales_ticket",
          record_id: ticketId,
          purpose: "vendor",
          kind: "gdrive",
          drive_upload_id: du.id,
          name: displayName,
          mime_type: check.mimeType,
          size_bytes: f.size,
          uploaded_by: openedBy,
        });

        if (maErr) {
          return NextResponse.json(
            { ok: false, message: `File "${f.name}" gagal ditautkan ke tiket: ${maErr.message}` },
            { status: 500 },
          );
        }
        uploadedNames.push(f.name.trim());
      } catch (e) {
        return NextResponse.json(
          { ok: false, message: `Gagal mengunggah file "${f.name}": ${(e as Error).message}` },
          { status: 502 },
        );
      }
    }
  }

  // Catat seluruh pergantian komponen ke tabel asset_component_swaps jika diisi & tiket punya aset.
  if (swaps.length > 0 && ticket.asset_id) {
    await svc.from("asset_component_swaps").insert(
      swaps.map((sw) => ({
        asset_id: ticket.asset_id,
        swapped_on: today,
        component_name: sw.component_name,
        old_serial: sw.old_serial || null,
        new_serial: sw.new_serial || null,
        vendor_name: (ticket.vendor_name as string | null) || technicianName,
        ticket_id: ticketId,
        note: `Dilaporkan teknisi vendor (${technicianName}) lewat form publik tiket ${ticketNumber}.`,
        created_by: openedBy,
      })),
    );
  }

  const statusText =
    workStatus === "done"
      ? "Selesai diperbaiki (menunggu verifikasi Crustea)"
      : workStatus === "waiting_parts"
        ? "Menunggu suku cadang / persetujuan"
        : "Sedang dicek / dikerjakan";

  const findingText = WARRANTY_FINDING_LABEL[warrantyFinding] ?? null;

  const eventLines = [
    `Update dari Vendor (${technicianName}) — ${statusText}`,
    findingText ? `Indikasi Garansi / Pabrikan: ${findingText}` : null,
    `Diagnosa: ${diagnosis}`,
    actionTaken ? `Tindakan: ${actionTaken}` : null,
    swaps.length > 0
      ? `Tukar komponen (${swaps.length}): ${swaps
          .map((sw) => `${sw.component_name} (${sw.old_serial || "-"} → ${sw.new_serial || "-"})`)
          .join("; ")}`
      : null,
    uploadedNames.length > 0 ? `Lampiran diunggah (${uploadedNames.length}): ${uploadedNames.join(", ")}` : null,
  ].filter(Boolean);

  await svc.from("after_sales_ticket_events").insert({
    ticket_id: ticketId,
    actor: null,
    action: "vendor_update",
    note: eventLines.join("\n"),
  });

  // Perbarui root_cause & resolution dengan metode APPEND agar update ke-2 (kunjungan) tidak menimpa diagnosa remote ke-1.
  const stamp = `${formatDate(today)} · ${technicianName}`;
  const diagWithFinding = findingText ? `${diagnosis} (${findingText})` : diagnosis;
  const nextRootCause = appendEntry(ticket.root_cause as string | null, stamp, diagWithFinding);
  const nextResolution = appendEntry(ticket.resolution as string | null, stamp, actionTaken);

  const nextStatus =
    workStatus === "waiting_parts" && (ticket.status === "new" || ticket.status === "in_progress")
      ? "waiting_customer"
      : ticket.status === "new"
        ? "in_progress"
        : (ticket.status as string);

  await svc
    .from("after_sales_tickets")
    .update({
      status: nextStatus,
      root_cause: nextRootCause,
      resolution: nextResolution,
      updated_at: new Date().toISOString(),
    })
    .eq("id", ticketId);

  // Kirim notifikasi ke pembuka tiket & tim TechOps.
  const { data: toPeople } = await svc
    .from("employees")
    .select("id")
    .eq("is_active", true)
    .eq("dept_code", "TO");
  const recipients = [...new Set([openedBy, ...((toPeople ?? []).map((p) => p.id as string))])];
  if (recipients.length > 0) {
    const flagTag =
      warrantyFinding === "out_of_warranty_suspect"
        ? "[Indikasi Luar Garansi] "
        : warrantyFinding === "factory_defect"
          ? "[Indikasi Cacat Pabrik] "
          : "";
    await svc.from("notifications").insert(
      recipients.map((empId) => ({
        employee_id: empId,
        kind: "sales",
        title: `[Update Vendor] ${flagTag}${ticketNumber} · ${technicianName}: ${diagnosis.slice(0, 80)}`,
        link: `/penjualan/tiket/${ticketId}`,
      })),
    );
  }

  return NextResponse.json({
    ok: true,
    uploadedCount: uploadedNames.length,
    swapsCount: swaps.length,
    message: "Laporan diagnosa & lampiran berhasil dikirim ke tim Crustea.",
  });
}
