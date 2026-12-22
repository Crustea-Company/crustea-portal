import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatNumber } from "@/lib/format";
import { STAGE_LABEL, TYPE_LABEL, type AquaStage, type ProjectType } from "@/lib/aquaculture";
import { isLegacyUrlCovered, moduleAttachmentHref, type ModuleAttachmentRow } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AttachmentGalleryView, { type GalleryItem, type GalleryTab } from "@/components/drive/AttachmentGalleryView";

export const metadata: Metadata = { title: "Folder Lampiran Proyek - Crustea Portal" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ bagian?: string; tx?: string }>;

const monthLabel = (d: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${d.slice(0, 10)}T00:00:00Z`),
  );

export default async function ProjectLampiranFolderPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  await getCurrentEmployee();
  const { id } = await params;
  const { bagian, tx } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [projRes, reportEventsRes, txRes, reportAttachments] = await Promise.all([
    supabase
      .from("aqua_projects")
      .select("id, number, name, type, stage, pic:employees!aqua_projects_pic_id_fkey(full_name)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("aqua_project_events")
      .select("id, month, link, note, created_at")
      .eq("project_id", id)
      .eq("action", "report")
      .order("created_at", { ascending: false }),
    supabase
      .from("project_transactions")
      .select("id, tx_date, description, amount, proof")
      .eq("project_id", id)
      .order("tx_date", { ascending: false }),
    loadModuleAttachments(supabase, { module: "project_report", recordIds: [id] }),
  ]);

  const proj = projRes.data as unknown as {
    id: string;
    number: string;
    name: string;
    type: ProjectType;
    stage: AquaStage;
    pic: { full_name: string } | null;
  } | null;
  if (!proj) notFound();

  const reportEvents = (reportEventsRes.data ?? []) as {
    id: number;
    month: string | null;
    link: string | null;
    note: string | null;
    created_at: string;
  }[];
  const transactions = (txRes.data ?? []) as {
    id: string;
    tx_date: string;
    description: string;
    amount: number;
    proof: string | null;
  }[];

  const txIds = transactions.map((t) => t.id);
  const journalAttachments = txIds.length
    ? await loadModuleAttachments(supabase, { module: "project_journal", recordIds: txIds, purpose: "proof" })
    : [];

  const allDriveIds = [
    ...reportAttachments.map((a) => a.drive_upload_id),
    ...journalAttachments.map((a) => a.drive_upload_id),
  ].filter((x): x is string => Boolean(x));

  const driveMetaRes = allDriveIds.length
    ? await supabase.from("drive_uploads").select("id, mime_type, folder_path").in("id", allDriveIds)
    : null;
  const metaMap = new Map<string, { mime_type: string | null; folder_path: string | null }>();
  for (const m of driveMetaRes?.data ?? []) {
    metaMap.set(m.id as string, {
      mime_type: (m.mime_type as string | null) ?? null,
      folder_path: (m.folder_path as string | null) ?? null,
    });
  }

  const eventById = new Map(reportEvents.map((e) => [e.id, e]));
  const txById = new Map(transactions.map((t) => [t.id, t]));

  type ScopedItem = GalleryItem & {
    group: "general" | "report" | "jurnal";
    purposeKey: string;
    txId?: string;
  };
  const allItems: ScopedItem[] = [];

  // 1. Dokumen & laporan proyek (general + report:<eventId>)
  const reportByPurpose = new Map<string, ModuleAttachmentRow[]>();
  for (const a of reportAttachments) {
    const bucket = reportByPurpose.get(a.purpose);
    if (bucket) bucket.push(a);
    else reportByPurpose.set(a.purpose, [a]);

    const meta = a.drive_upload_id ? metaMap.get(a.drive_upload_id) : undefined;
    const isGeneral = a.purpose === "general";
    let badge = "Dokumen Proyek";
    if (!isGeneral) {
      const mId = a.purpose.match(/^report:(\d+)$/);
      const ev = mId ? eventById.get(Number(mId[1])) : undefined;
      badge = ev?.month ? `Laporan ${monthLabel(ev.month)}` : "Laporan Bulanan";
    }
    allItems.push({
      id: a.id,
      name: a.name,
      badge,
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
      group: isGeneral ? "general" : "report",
      purposeKey: a.purpose,
    });
  }

  // Link lama laporan bulanan di aqua_project_events
  for (const ev of reportEvents) {
    const clean = (ev.link ?? "").trim();
    if (!clean || !/^https?:\/\//i.test(clean)) continue;
    const rowsForEvent = [
      ...(reportByPurpose.get(`report:${ev.id}`) ?? []),
      ...(ev.month ? (reportByPurpose.get(`report:${ev.month.slice(0, 7)}`) ?? []) : []),
    ];
    if (isLegacyUrlCovered(clean, rowsForEvent)) continue;
    allItems.push({
      id: `legacy-report-${ev.id}`,
      name: clean,
      badge: ev.month ? `Laporan ${monthLabel(ev.month)}` : "Laporan Bulanan",
      href: clean,
      kind: "link",
      mimeType: null,
      sizeBytes: null,
      folderPath: null,
      group: "report",
      purposeKey: `report:${ev.id}`,
    });
  }

  // 2. Bukti jurnal realisasi (privat · tidak tampil di /investor)
  const journalByTx = new Map<string, ModuleAttachmentRow[]>();
  for (const a of journalAttachments) {
    const bucket = journalByTx.get(a.record_id);
    if (bucket) bucket.push(a);
    else journalByTx.set(a.record_id, [a]);

    const meta = a.drive_upload_id ? metaMap.get(a.drive_upload_id) : undefined;
    const t = txById.get(a.record_id);
    allItems.push({
      id: a.id,
      name: a.name,
      badge: "Bukti Jurnal",
      subtitle: t ? `${formatDate(t.tx_date)} · ${t.description} (Rp${formatNumber(t.amount)})` : null,
      href: moduleAttachmentHref(a),
      kind: a.kind,
      mimeType: meta?.mime_type ?? a.mime_type,
      sizeBytes: a.size_bytes,
      folderPath: meta?.folder_path ?? null,
      group: "jurnal",
      purposeKey: "jurnal",
      txId: a.record_id,
    });
  }

  // Link lama bukti transaksi di project_transactions.proof
  for (const t of transactions) {
    const clean = (t.proof ?? "").trim();
    if (!clean || !/^https?:\/\//i.test(clean)) continue;
    if (isLegacyUrlCovered(clean, journalByTx.get(t.id) ?? [])) continue;
    allItems.push({
      id: `legacy-tx-${t.id}`,
      name: clean,
      badge: "Bukti Jurnal",
      subtitle: `${formatDate(t.tx_date)} · ${t.description} (Rp${formatNumber(t.amount)})`,
      href: clean,
      kind: "link",
      mimeType: null,
      sizeBytes: null,
      folderPath: null,
      group: "jurnal",
      purposeKey: "jurnal",
      txId: t.id,
    });
  }

  const focusedTx = tx && /^[0-9a-f-]{36}$/i.test(tx) ? txById.get(tx) ?? null : null;
  const focusedEventMatch = bagian?.match(/^report:(\d+)$/);
  const focusedEvent = focusedEventMatch ? eventById.get(Number(focusedEventMatch[1])) ?? null : null;

  let activeTab = "semua";
  let shown: ScopedItem[] = allItems;
  if (focusedTx) {
    activeTab = "jurnal";
    shown = allItems.filter((it) => it.group === "jurnal" && it.txId === focusedTx.id);
  } else if (focusedEvent) {
    activeTab = "laporan";
    const key = `report:${focusedEvent.id}`;
    const altKey = focusedEvent.month ? `report:${focusedEvent.month.slice(0, 7)}` : null;
    shown = allItems.filter((it) => it.purposeKey === key || (altKey !== null && it.purposeKey === altKey));
  } else if (bagian === "general") {
    activeTab = "general";
    shown = allItems.filter((it) => it.group === "general");
  } else if (bagian === "laporan") {
    activeTab = "laporan";
    shown = allItems.filter((it) => it.group === "general" || it.group === "report");
  } else if (bagian === "jurnal") {
    activeTab = "jurnal";
    shown = allItems.filter((it) => it.group === "jurnal");
  }

  const laporanCount = allItems.filter((it) => it.group === "general" || it.group === "report").length;
  const generalCount = allItems.filter((it) => it.group === "general").length;
  const jurnalCount = allItems.filter((it) => it.group === "jurnal").length;

  const tabs: GalleryTab[] = [
    { key: "semua", label: "Semua Lampiran", count: allItems.length, href: `/projects/${proj.id}/lampiran` },
    { key: "laporan", label: "Laporan & Dokumen", count: laporanCount, href: `/projects/${proj.id}/lampiran?bagian=laporan` },
    ...(generalCount > 0
      ? [{ key: "general", label: "Dokumen Umum", count: generalCount, href: `/projects/${proj.id}/lampiran?bagian=general` }]
      : []),
    { key: "jurnal", label: "Bukti Jurnal", count: jurnalCount, href: `/projects/${proj.id}/lampiran?bagian=jurnal` },
  ];

  const isJurnalFocus = Boolean(focusedTx);
  const titleText = focusedTx
    ? `${proj.number} — Bukti Transaksi: ${focusedTx.description}`
    : focusedEvent
      ? `${proj.number} — Laporan ${focusedEvent.month ? monthLabel(focusedEvent.month) : "Bulanan"}`
      : `${proj.number} — ${proj.name}`;

  return (
    <AttachmentGalleryView
      backHref={isJurnalFocus ? `/projects/dashboard?proyek=${proj.id}&bagian=jurnal` : `/projects/${proj.id}`}
      backLabel={isJurnalFocus ? "Kembali ke Jurnal Transaksi" : "Detail proyek"}
      secondaryBackHref={isJurnalFocus ? `/projects/${proj.id}/lampiran?bagian=jurnal` : `/projects/dashboard?proyek=${proj.id}&bagian=jurnal`}
      secondaryBackLabel={isJurnalFocus ? "Semua bukti jurnal proyek" : "Dashboard realisasi"}
      eyebrow={`Folder Lampiran · ${TYPE_LABEL[proj.type]} · ${STAGE_LABEL[proj.stage]}`}
      title={titleText}
      meta={
        focusedTx ? (
          <>
            Tanggal <strong className="text-slate-800">{formatDate(focusedTx.tx_date)}</strong> · Nominal{" "}
            <strong className="text-slate-800">Rp{formatNumber(focusedTx.amount)}</strong> ·{" "}
            <strong>{shown.length} lampiran</strong> (tidak tampil di halaman investor)
          </>
        ) : (
          <>
            PIC: <strong className="text-slate-800">{proj.pic?.full_name ?? "-"}</strong> ·{" "}
            <strong>{shown.length} lampiran</strong> (privat karyawan · tertutup dari /investor)
          </>
        )
      }
      items={shown}
      tabs={focusedTx || focusedEvent ? undefined : tabs}
      activeTab={activeTab}
    />
  );
}
