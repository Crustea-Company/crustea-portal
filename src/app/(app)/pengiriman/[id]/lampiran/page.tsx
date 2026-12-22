import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { SHIPMENT_STAGE_LABEL, canManageShipments, type ShipmentStage } from "@/lib/shipments";
import { isLegacyUrlCovered, moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AttachmentGalleryView, { type GalleryItem, type GalleryTab } from "@/components/drive/AttachmentGalleryView";

export const metadata: Metadata = { title: "Folder Lampiran Pengiriman - Crustea Portal" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ bagian?: string }>;

export default async function PengirimanLampiranFolderPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const me = (await getCurrentEmployee())!;
  const { id } = await params;
  const { bagian } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [shipRes, attachments] = await Promise.all([
    supabase
      .from("shipments")
      .select("id, number, purpose, stage, ship_date, handover_url, nota_url, requester:employees!shipments_requested_by_fkey(full_name)")
      .eq("id", id)
      .maybeSingle(),
    loadModuleAttachments(supabase, { module: "shipment", recordIds: [id] }),
  ]);

  const ship = shipRes.data as unknown as {
    id: string;
    number: string | null;
    purpose: string;
    stage: ShipmentStage;
    ship_date: string | null;
    handover_url: string | null;
    nota_url: string | null;
    requester: { full_name: string } | null;
  } | null;
  if (!ship) notFound();

  const canManage = canManageShipments(me);
  const visibleAttachments = attachments.filter((a) => a.purpose !== "nota" || canManage);
  const driveIds = visibleAttachments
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

  const handoverRows = visibleAttachments.filter((a) => a.purpose === "handover");
  const notaRows = visibleAttachments.filter((a) => a.purpose === "nota");

  const allItems: (GalleryItem & { section: "handover" | "nota" })[] = [];

  for (const a of visibleAttachments) {
    const section = a.purpose === "nota" ? "nota" : "handover";
    const meta = a.drive_upload_id ? metaMap.get(a.drive_upload_id) : undefined;
    allItems.push({
      id: a.id,
      name: a.name,
      badge: section === "nota" ? "Nota Ongkir" : "Serah Terima",
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
      section,
    });
  }

  // Sertakan link lama (sebelum migrasi multi-file Drive) bila belum tercakup di module_attachments.
  const legacyHandover = (ship.handover_url ?? "").trim();
  if (legacyHandover && /^https?:\/\//i.test(legacyHandover) && !isLegacyUrlCovered(legacyHandover, handoverRows)) {
    allItems.push({
      id: "legacy-handover",
      name: legacyHandover,
      badge: "Serah Terima",
      href: legacyHandover,
      kind: "link",
      mimeType: null,
      sizeBytes: null,
      folderPath: null,
      section: "handover",
    });
  }

  if (canManage) {
    const legacyNota = (ship.nota_url ?? "").trim();
    if (legacyNota && /^https?:\/\//i.test(legacyNota) && !isLegacyUrlCovered(legacyNota, notaRows)) {
      allItems.push({
        id: "legacy-nota",
        name: legacyNota,
        badge: "Nota Ongkir",
        href: legacyNota,
        kind: "link",
        mimeType: null,
        sizeBytes: null,
        folderPath: null,
        section: "nota",
      });
    }
  }

  const allowedSections = canManage ? ["semua", "handover", "nota"] : ["semua", "handover"];
  const activeTab = bagian && allowedSections.includes(bagian) ? bagian : "semua";
  const shown = activeTab === "semua" ? allItems : allItems.filter((it) => it.section === activeTab);

  const handoverCount = allItems.filter((it) => it.section === "handover").length;
  const notaCount = allItems.filter((it) => it.section === "nota").length;

  const tabs: GalleryTab[] = [
    { key: "semua", label: "Semua Lampiran", count: allItems.length, href: `/pengiriman/${ship.id}/lampiran` },
    {
      key: "handover",
      label: "Serah Terima",
      count: handoverCount,
      href: `/pengiriman/${ship.id}/lampiran?bagian=handover`,
    },
    ...(canManage
      ? [
          {
            key: "nota",
            label: "Nota Ongkir",
            count: notaCount,
            href: `/pengiriman/${ship.id}/lampiran?bagian=nota`,
          },
        ]
      : []),
  ];

  return (
    <AttachmentGalleryView
      backHref={`/pengiriman/${ship.id}`}
      backLabel="Detail pengiriman"
      secondaryBackHref="/pengiriman"
      secondaryBackLabel="Daftar pengiriman"
      eyebrow={`Folder Lampiran · ${SHIPMENT_STAGE_LABEL[ship.stage]}`}
      title={`${ship.number ?? "Pengiriman"} — ${ship.purpose}`}
      meta={
        <>
          Peminta: <strong className="text-slate-800">{ship.requester?.full_name ?? "-"}</strong>
          {ship.ship_date ? ` · Kirim ${formatDate(ship.ship_date)}` : ""} ·{" "}
          <strong>{shown.length} lampiran</strong>
        </>
      }
      items={shown}
      tabs={canManage ? tabs : undefined}
      activeTab={activeTab}
    />
  );
}
