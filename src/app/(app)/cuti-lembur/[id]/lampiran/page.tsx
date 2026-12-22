import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { LEAVE_TYPE_LABEL, type LeaveType } from "@/lib/leave";
import { moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AttachmentGalleryView, { type GalleryItem } from "@/components/drive/AttachmentGalleryView";

export const metadata: Metadata = { title: "Lampiran Cuti & Izin - Crustea Portal" };

type Params = Promise<{ id: string }>;

export default async function LeaveLampiranFolderPage({ params }: { params: Params }) {
  await getCurrentEmployee();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  // Memakai client sesi pengguna: RLS leave_requests memastikan hanya pemohon, atasan peninjau, HR/CA, CEO, atau Admin yang boleh membuka.
  const [leaveRes, attachments] = await Promise.all([
    supabase
      .from("leave_requests")
      .select("id, number, leave_type, start_date, end_date, work_days, employee:employees!leave_requests_employee_id_fkey(full_name)")
      .eq("id", id)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "leave", recordIds: [id], purpose: "proof" }),
  ]);

  const leave = leaveRes.data as unknown as {
    id: string;
    number: string;
    leave_type: LeaveType;
    start_date: string;
    end_date: string;
    work_days: number;
    employee: { full_name: string } | null;
  } | null;
  if (!leave) notFound();

  const driveIds = attachments.map((a) => a.drive_upload_id).filter((x): x is string => Boolean(x));
  const driveMetaRes = driveIds.length
    ? await supabase.from("drive_uploads").select("id, mime_type, folder_path").in("id", driveIds)
    : null;
  const metaMap = new Map<string, { mime_type: string | null; folder_path: string | null }>();
  for (const m of driveMetaRes?.data ?? []) {
    metaMap.set(m.id as string, {
      mime_type: (m.mime_type as string | null) ?? null,
      folder_path: (m.folder_path as string | null) ?? null,
    });
  }

  const items: GalleryItem[] = attachments.map((a) => {
    const meta = a.drive_upload_id ? metaMap.get(a.drive_upload_id) : undefined;
    return {
      id: a.id,
      name: a.name,
      badge: "Dokumen Cuti / Izin",
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
    };
  });

  const dateRange =
    leave.end_date > leave.start_date
      ? `${formatDate(leave.start_date)} – ${formatDate(leave.end_date)}`
      : formatDate(leave.start_date);

  return (
    <AttachmentGalleryView
      backHref={`/cuti-lembur?id=${leave.id}`}
      backLabel="Kembali ke Cuti & Izin"
      eyebrow="Folder Lampiran Privat · Cuti & Izin"
      title={`${leave.number} · ${LEAVE_TYPE_LABEL[leave.leave_type]}`}
      meta={
        <>
          <strong className="text-slate-800">{leave.employee?.full_name ?? "-"}</strong> · {dateRange} (
          {leave.work_days} hari kerja) · <strong>{items.length} lampiran</strong>
        </>
      }
      items={items}
    />
  );
}
