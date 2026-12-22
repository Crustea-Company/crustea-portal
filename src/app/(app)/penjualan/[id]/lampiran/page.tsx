import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { STAGE_LABEL, type LeadStage } from "@/lib/sales";
import {
  SALES_DOC_GROUPS,
  SALES_DOC_GROUP_MAP,
  isSalesDocGroupKey,
  type SalesDocGroupKey,
} from "@/lib/sales-docs";
import { moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AttachmentGalleryView, { type GalleryItem, type GalleryTab } from "@/components/drive/AttachmentGalleryView";

export const metadata: Metadata = { title: "Galeri Dokumen Penjualan - Crustea Portal" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ tahap?: string }>;

export default async function PenjualanLampiranPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  await getCurrentEmployee();
  const { id } = await params;
  const { tahap } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [leadRes, attachments, peopleRes] = await Promise.all([
    supabase
      .from("sales_leads")
      .select("id, number, customer, stage, sales:employees!sales_leads_sales_id_fkey(full_name)")
      .eq("id", id)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "sales_lead", recordIds: [id] }),
    supabase.from("employees").select("id, full_name"),
  ]);

  const rawLead = leadRes.data as unknown as {
    id: string;
    number: string | null;
    customer: string;
    stage: LeadStage;
    sales: { full_name: string } | { full_name: string }[] | null;
  } | null;
  if (!rawLead) notFound();

  const salesName = Array.isArray(rawLead.sales)
    ? (rawLead.sales[0]?.full_name ?? "-")
    : (rawLead.sales?.full_name ?? "-");
  const nameById = new Map(((peopleRes.data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));

  const driveIds = attachments
    .map((a) => a.drive_upload_id)
    .filter((x): x is string => Boolean(x));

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

  const allItems: (GalleryItem & { group: SalesDocGroupKey })[] = attachments.map((a) => {
    const group: SalesDocGroupKey = isSalesDocGroupKey(a.purpose) ? a.purpose : "feedback";
    const groupDef = SALES_DOC_GROUP_MAP[group];
    const meta = a.drive_upload_id ? metaMap.get(a.drive_upload_id) : undefined;
    const uploader = a.uploaded_by ? nameById.get(a.uploaded_by) : null;
    const datePart = a.created_at ? formatDate(a.created_at.slice(0, 10)) : null;
    return {
      id: a.id,
      name: a.name,
      badge: groupDef.shortLabel,
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
      subtitle: [uploader ? `Diunggah oleh ${uploader}` : null, datePart].filter(Boolean).join(" · ") || null,
      group,
    };
  });

  const activeTab = tahap && isSalesDocGroupKey(tahap) ? tahap : "semua";
  const shown = activeTab === "semua" ? allItems : allItems.filter((it) => it.group === activeTab);

  const countByGroup = new Map<SalesDocGroupKey, number>();
  for (const it of allItems) {
    countByGroup.set(it.group, (countByGroup.get(it.group) ?? 0) + 1);
  }

  const tabs: GalleryTab[] = [
    {
      key: "semua",
      label: "Semua Dokumen",
      count: allItems.length,
      href: `/penjualan/${rawLead.id}/lampiran`,
    },
    ...SALES_DOC_GROUPS.filter((g) => (countByGroup.get(g.key) ?? 0) > 0 || activeTab === g.key).map((g) => ({
      key: g.key,
      label: g.shortLabel,
      count: countByGroup.get(g.key) ?? 0,
      href: `/penjualan/${rawLead.id}/lampiran?tahap=${g.key}`,
    })),
  ];

  return (
    <AttachmentGalleryView
      backHref={`/penjualan/${rawLead.id}`}
      backLabel="Detail penjualan"
      secondaryBackHref="/penjualan"
      secondaryBackLabel="Pipeline penjualan"
      eyebrow={`Dokumen Pipeline · ${STAGE_LABEL[rawLead.stage]}`}
      title={`${rawLead.number ?? "Lead"} — ${rawLead.customer}`}
      meta={
        <>
          Order Owner: <strong className="text-slate-800">{salesName}</strong> ·{" "}
          <strong>{shown.length} dokumen</strong>
        </>
      }
      items={shown}
      tabs={tabs.length > 1 ? tabs : undefined}
      activeTab={activeTab}
      emptyText="Belum ada dokumen yang diunggah pada bagian ini."
    />
  );
}
