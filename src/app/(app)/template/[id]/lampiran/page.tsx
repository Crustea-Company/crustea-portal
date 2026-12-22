import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AttachmentGalleryView, { type GalleryItem } from "@/components/drive/AttachmentGalleryView";
import { getCurrentEmployee } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import { createClient } from "@/lib/supabase/server";
import {
  TEMPLATE_CATEGORY_MAP,
  TEMPLATE_STATUS_INFO,
  type TemplateCategory,
  type TemplateStatus,
} from "@/lib/templates";

export const metadata: Metadata = { title: "Galeri File Template - Crustea Portal" };

type Params = Promise<{ id: string }>;

export default async function TemplateLampiranPage({ params }: { params: Params }) {
  await getCurrentEmployee();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [tplRes, attachments] = await Promise.all([
    supabase
      .from("company_templates")
      .select("id, title, category, status, external_url, platform, last_updated_on, updated_by_label")
      .eq("id", id)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "template", recordIds: [id] }),
  ]);

  const tpl = tplRes.data as {
    id: string;
    title: string;
    category: TemplateCategory;
    status: TemplateStatus;
    external_url: string | null;
    platform: string | null;
    last_updated_on: string | null;
    updated_by_label: string | null;
  } | null;
  if (!tpl) notFound();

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
  if (tpl.external_url) {
    items.push({
      id: `ext-${tpl.id}`,
      name: `${tpl.title} (${tpl.platform || "Link Eksternal"})`,
      badge: tpl.platform || "Link",
      href: tpl.external_url,
      kind: "link",
      mimeType: null,
      sizeBytes: null,
      folderPath: null,
      subtitle: "Tautan utama",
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
      backHref="/template"
      backLabel="Template & Materi"
      eyebrow={`${TEMPLATE_CATEGORY_MAP[tpl.category].label} · ${TEMPLATE_STATUS_INFO[tpl.status].label}`}
      title={tpl.title}
      meta={
        <>
          {tpl.last_updated_on ? `Pembaruan ${formatDate(tpl.last_updated_on)}` : "Perpustakaan Template"}
          {tpl.updated_by_label ? ` · ${tpl.updated_by_label}` : ""} · <strong>{items.length} file/link</strong>
        </>
      }
      items={items}
      emptyText="Belum ada file terlampir pada template ini."
    />
  );
}
