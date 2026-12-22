import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AttachmentGalleryView, { type GalleryItem } from "@/components/drive/AttachmentGalleryView";
import { getCurrentEmployee } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { SURVEY_PURPOSES, type SurveyPurpose } from "@/lib/field-survey";
import { moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Galeri Foto Survei - Crustea Portal" };

type Params = Promise<{ id: string }>;

export default async function SurveiLampiranPage({ params }: { params: Params }) {
  await getCurrentEmployee();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [surveyRes, attachments] = await Promise.all([
    supabase
      .from("field_surveys")
      .select("id, survey_date, purpose, location_id, location:field_survey_locations(name, province, regency)")
      .eq("id", id)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "field_survey", recordIds: [id] }),
  ]);

  const raw = surveyRes.data as Record<string, unknown> | null;
  if (!raw) notFound();

  const locRaw = Array.isArray(raw.location) ? raw.location[0] : raw.location;
  const loc = locRaw && typeof locRaw === "object"
    ? (locRaw as { name: string; province: string; regency: string | null })
    : null;
  const purpose = (raw.purpose as SurveyPurpose) ?? "initial_survey";
  const surveyDate = raw.survey_date as string;
  const locationId = raw.location_id as string;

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
      badge: "Foto / Dokumen Survei",
      href: moduleAttachmentHref(a) ?? "#",
      kind: a.kind,
      mimeType: a.mime_type ?? meta?.mime_type ?? null,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
      subtitle: a.kind === "gdrive" ? "Tersimpan di Google Drive Crustea" : "Tautan eksternal",
    };
  });

  const eyebrow = [SURVEY_PURPOSES[purpose] ?? purpose, formatDate(surveyDate)].filter(Boolean).join(" · ");
  const region = loc ? [loc.regency, loc.province].filter(Boolean).join(", ") : "";

  return (
    <AttachmentGalleryView
      backHref={`/survei?lokasi=${locationId}`}
      backLabel="Survei & Lapangan"
      eyebrow={eyebrow}
      title={loc ? `Foto Survei: ${loc.name}` : "Galeri Foto Survei"}
      meta={
        <>
          {region ? `${region} · ` : ""}
          <strong>{items.length} file/link</strong>
        </>
      }
      items={items}
      emptyText="Belum ada foto atau dokumen terlampir pada kunjungan ini."
    />
  );
}
