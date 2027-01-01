import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { formatDuration } from "@/lib/ats";
import { isLegacyUrlCovered, moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AttachmentGalleryView, { type GalleryItem } from "@/components/drive/AttachmentGalleryView";

export const metadata: Metadata = { title: "Folder Lampiran Log Kerja - Crustea Portal" };

type Params = Promise<{ id: string }>;

export default async function LogKerjaLampiranFolderPage({ params }: { params: Params }) {
  await getCurrentEmployee();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  // Memakai client sesi pengguna: RLS work_logs memastikan hanya pemilik / head departemennya / admin / CEO yang boleh membaca.
  const [logRes, attachments] = await Promise.all([
    supabase
      .from("work_logs")
      .select("id, log_date, activity, minutes, proof, employee:employees!work_logs_employee_id_fkey(full_name)")
      .eq("id", id)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "work_log", recordIds: [id], purpose: "proof" }),
  ]);

  const log = logRes.data as unknown as {
    id: string;
    log_date: string;
    activity: string;
    minutes: number;
    proof: string | null;
    employee: { full_name: string } | null;
  } | null;
  if (!log) notFound();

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
      badge: "Bukti Log Kerja",
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
    };
  });

  const legacyProof = (log.proof ?? "").trim();
  if (legacyProof && /^https?:\/\//i.test(legacyProof) && !isLegacyUrlCovered(legacyProof, attachments)) {
    items.push({
      id: "legacy-proof",
      name: legacyProof,
      badge: "Link Bukti",
      href: legacyProof,
      kind: "link",
      mimeType: null,
      sizeBytes: null,
      folderPath: null,
    });
  }

  return (
    <AttachmentGalleryView
      backHref={`/log-kerja#log-${log.id}`}
      backLabel="Kembali ke Log Kerja"
      secondaryBackHref="/projects?tab=tasks"
      secondaryBackLabel="Halaman Tugas"
      eyebrow="Folder Lampiran · Log Kerja (ATS)"
      title={log.activity}
      meta={
        <>
          <strong className="text-slate-800">{log.employee?.full_name ?? "-"}</strong> ·{" "}
          {formatDate(log.log_date)} · {formatDuration(log.minutes)} · <strong>{items.length} lampiran</strong>
        </>
      }
      items={items}
    />
  );
}
