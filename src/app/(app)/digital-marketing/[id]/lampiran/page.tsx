import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AttachmentGalleryView, { type GalleryItem } from "@/components/drive/AttachmentGalleryView";
import { getCurrentEmployee } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { DM_PILLAR_LABEL, DM_STATUS_INFO, type DmContentStatus, type DmPillar } from "@/lib/digital-marketing";
import { moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Galeri Bahan Konten - Crustea Portal" };

type Params = Promise<{ id: string }>;

export default async function DmContentLampiranPage({ params }: { params: Params }) {
  await getCurrentEmployee();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [itemRes, attachments] = await Promise.all([
    supabase
      .from("dm_content_items")
      .select("id, title, pillar, status, publish_date, design_url")
      .eq("id", id)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "dm_content", recordIds: [id] }),
  ]);

  const item = itemRes.data as {
    id: string;
    title: string;
    pillar: DmPillar;
    status: DmContentStatus;
    publish_date: string | null;
    design_url: string | null;
  } | null;
  if (!item) notFound();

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

  const items: GalleryItem[] = [];
  if (item.design_url) {
    items.push({
      id: `design-${item.id}`,
      name: `Link Desain / Draft (${item.title})`,
      badge: "Desain",
      href: item.design_url,
      kind: "link",
      mimeType: null,
      sizeBytes: null,
      folderPath: null,
      subtitle: "Tautan utama Canva / Docs",
    });
  }
  for (const a of attachments) {
    const meta = a.drive_upload_id ? metaMap.get(a.drive_upload_id) : undefined;
    items.push({
      id: a.id,
      name: a.name,
      badge: a.kind === "link" ? "Link" : (a.name.split(".").pop()?.toUpperCase().slice(0, 6) ?? "File"),
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
      subtitle: a.created_at ? `Diunggah ${formatDate(a.created_at.slice(0, 10))}` : null,
    });
  }

  return (
    <AttachmentGalleryView
      backHref="/digital-marketing"
      backLabel="Content Planning"
      eyebrow={`${DM_PILLAR_LABEL[item.pillar]} · ${DM_STATUS_INFO[item.status].label}`}
      title={item.title}
      meta={
        <>
          {item.publish_date ? `Jadwal tayang ${formatDate(item.publish_date)} · ` : ""}
          <strong>{items.length} file/link</strong>
        </>
      }
      items={items}
      emptyText="Belum ada bahan atau file terlampir pada konten ini."
    />
  );
}
