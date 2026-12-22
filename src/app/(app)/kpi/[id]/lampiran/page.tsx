import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { kpiItemRecordUuid, moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AttachmentGalleryView, { type GalleryItem } from "@/components/drive/AttachmentGalleryView";

export const metadata: Metadata = { title: "Folder Lampiran KPI - Crustea Portal" };

type Params = Promise<{ id: string }>;

export default async function KpiLampiranFolderPage({ params }: { params: Params }) {
  await getCurrentEmployee();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const kpiId = Number(id);
  if (!Number.isSafeInteger(kpiId) || kpiId <= 0) notFound();

  const supabase = await createClient();
  const recordUuid = kpiItemRecordUuid(kpiId);
  const [kpiRes, attachments] = await Promise.all([
    supabase
      .from("kpi_items")
      .select("id, dept_code, objective_code, objective, item, pic_type, pic:employees!kpi_items_pic_id_fkey(full_name)")
      .eq("id", kpiId)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "kpi", recordIds: [recordUuid], purpose: "proof" }),
  ]);

  const kpi = kpiRes.data as unknown as {
    id: number;
    dept_code: string;
    objective_code: string;
    objective: string;
    item: string;
    pic_type: "person" | "department";
    pic: { full_name: string } | null;
  } | null;
  if (!kpi) notFound();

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
      badge: "Bukti KPI",
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
    };
  });

  return (
    <AttachmentGalleryView
      backHref={`/kpi?dept=${kpi.dept_code}`}
      backLabel={`Kembali ke KPI ${kpi.dept_code}`}
      secondaryBackHref="/kpi"
      secondaryBackLabel="Semua KPI"
      eyebrow={`Folder Lampiran · KPI ${kpi.dept_code} · ${kpi.objective_code}`}
      title={kpi.item}
      meta={
        <>
          Objective: <strong className="text-slate-800">{kpi.objective}</strong> · PIC:{" "}
          <strong className="text-slate-800">
            {kpi.pic_type === "department" ? `Dept. ${kpi.dept_code}` : (kpi.pic?.full_name ?? "-")}
          </strong>{" "}
          · <strong>{items.length} lampiran</strong>
        </>
      }
      items={items}
    />
  );
}
