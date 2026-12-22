import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { ASSET_CATEGORIES, ASSET_STATUS_LABEL, type AssetCategory, type AssetStatus } from "@/lib/sales";
import { isLegacyUrlCovered, moduleAttachmentHref } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AttachmentGalleryView, { type GalleryItem, type GalleryTab } from "@/components/drive/AttachmentGalleryView";

export const metadata: Metadata = { title: "Folder Lampiran Aset - Crustea Portal" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ bagian?: string }>;

const ACTION_BADGE: Record<string, string> = {
  maintenance: "Pemeliharaan",
  opname: "Stock Opname",
  note: "Catatan Aset",
};

export default async function AsetLampiranFolderPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  await getCurrentEmployee();
  const { id } = await params;
  const { bagian } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [assetRes, eventsRes, attachments] = await Promise.all([
    supabase
      .from("assets")
      .select("id, code, name, category, status, location, reference")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("asset_events")
      .select("id, action, done_on, note, created_at")
      .eq("asset_id", id)
      .order("created_at", { ascending: false }),
    loadModuleAttachments(supabase, { module: "asset", recordIds: [id] }),
  ]);

  const asset = assetRes.data as unknown as {
    id: string;
    code: string | null;
    name: string;
    category: AssetCategory;
    status: AssetStatus;
    location: string | null;
    reference: string | null;
  } | null;
  if (!asset) notFound();

  const events = (eventsRes.data ?? []) as {
    id: number;
    action: string;
    done_on: string | null;
    note: string | null;
    created_at: string;
  }[];
  const eventById = new Map(events.map((e) => [e.id, e]));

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

  type ScopedItem = GalleryItem & { group: "proof" | "riwayat"; purposeKey: string };
  const allItems: ScopedItem[] = attachments.map((a) => {
    const meta = a.drive_upload_id ? metaMap.get(a.drive_upload_id) : undefined;
    const isProof = a.purpose === "proof";
    const evMatch = a.purpose.match(/^event:(\d+)$/);
    const ev = evMatch ? eventById.get(Number(evMatch[1])) : undefined;
    return {
      id: a.id,
      name: a.name,
      badge: isProof ? "Dokumen Aset" : (ev ? (ACTION_BADGE[ev.action] ?? "Riwayat Aset") : "Riwayat Aset"),
      subtitle: ev
        ? [ev.done_on ? formatDate(ev.done_on) : formatDate(ev.created_at.slice(0, 10)), ev.note].filter(Boolean).join(" · ")
        : null,
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
      group: isProof ? "proof" : "riwayat",
      purposeKey: a.purpose,
    };
  });

  const legacyRef = (asset.reference ?? "").trim();
  const proofRows = attachments.filter((a) => a.purpose === "proof");
  if (legacyRef && /^https?:\/\//i.test(legacyRef) && !isLegacyUrlCovered(legacyRef, proofRows)) {
    allItems.push({
      id: "legacy-ref",
      name: legacyRef,
      badge: "Link Referensi",
      href: legacyRef,
      kind: "link",
      mimeType: null,
      sizeBytes: null,
      folderPath: null,
      group: "proof",
      purposeKey: "proof",
    });
  }

  const focusedEventMatch = bagian?.match(/^event:(\d+)$/);
  const focusedEvent = focusedEventMatch ? eventById.get(Number(focusedEventMatch[1])) ?? null : null;

  let activeTab = "semua";
  let shown: ScopedItem[] = allItems;
  if (focusedEvent) {
    activeTab = "riwayat";
    shown = allItems.filter((it) => it.purposeKey === `event:${focusedEvent.id}`);
  } else if (bagian === "proof") {
    activeTab = "proof";
    shown = allItems.filter((it) => it.group === "proof");
  } else if (bagian === "riwayat") {
    activeTab = "riwayat";
    shown = allItems.filter((it) => it.group === "riwayat");
  }

  const proofCount = allItems.filter((it) => it.group === "proof").length;
  const riwayatCount = allItems.filter((it) => it.group === "riwayat").length;

  const tabs: GalleryTab[] = [
    { key: "semua", label: "Semua Lampiran", count: allItems.length, href: `/aset/${asset.id}/lampiran` },
    { key: "proof", label: "Foto & Dokumen Aset", count: proofCount, href: `/aset/${asset.id}/lampiran?bagian=proof` },
    ...(riwayatCount > 0
      ? [{ key: "riwayat", label: "Pemeliharaan & Opname", count: riwayatCount, href: `/aset/${asset.id}/lampiran?bagian=riwayat` }]
      : []),
  ];

  return (
    <AttachmentGalleryView
      backHref={`/aset/${asset.id}`}
      backLabel="Detail aset"
      secondaryBackHref="/aset"
      secondaryBackLabel="Daftar aset"
      eyebrow={`Folder Lampiran · ${ASSET_CATEGORIES[asset.category]} · ${ASSET_STATUS_LABEL[asset.status]}`}
      title={`${asset.code ?? "Aset"} — ${asset.name}`}
      meta={
        <>
          Lokasi: <strong className="text-slate-800">{asset.location ?? "-"}</strong> ·{" "}
          <strong>{shown.length} lampiran</strong>
        </>
      }
      items={shown}
      tabs={focusedEvent ? undefined : tabs}
      activeTab={activeTab}
    />
  );
}
