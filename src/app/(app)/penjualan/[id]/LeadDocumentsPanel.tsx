"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { deletePendingDriveUpload } from "@/lib/drive-client";
import { formatDate } from "@/lib/format";
import { DRIVE_MAX_FILES_PER_SECTION, formatBytesId } from "@/lib/gdrive-rules";
import {
  formItemsToModuleAttachments,
  moduleAttachmentHref,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import type { LeadStage } from "@/lib/sales";
import {
  buildLeadDriveSublabel,
  canDeleteSalesDoc,
  computeSalesDocSummary,
  isSalesDocGroupKey,
  type SalesDocGroupKey,
  type SalesDocGroupStatus,
} from "@/lib/sales-docs";
import { addSalesLeadDocuments, deleteSalesLeadDocument } from "../actions";

const STATUS_BADGE: Record<SalesDocGroupStatus, { label: string; style: string }> = {
  filled: { label: "Terisi", style: "bg-brand-100 text-brand-900 border-brand-200" },
  recommended: { label: "Disarankan", style: "bg-amber-100 text-amber-900 border-amber-200" },
  optional: { label: "Opsional", style: "bg-slate-100 text-slate-700 border-slate-200" },
  upcoming: { label: "Tahap berikut", style: "bg-slate-50 text-slate-500 border-slate-200" },
};

export default function LeadDocumentsPanel({
  leadId,
  leadNumber,
  leadDate = null,
  customer,
  stage,
  closedOn,
  paidOn,
  today,
  me,
  canUpload,
  attachments,
  uploaderNames,
}: {
  leadId: string;
  leadNumber: string | null;
  leadDate?: string | null;
  customer: string;
  stage: LeadStage;
  closedOn: string | null;
  paidOn: string | null;
  today: string;
  me: { id: string; dept_code: string | null; app_role: string };
  canUpload: boolean;
  attachments: ModuleAttachmentRow[];
  uploaderNames: Record<string, string>;
}) {
  const router = useRouter();
  const [openGroup, setOpenGroup] = useState<SalesDocGroupKey | null>(null);
  const [draftItems, setDraftItems] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const sublabel = useMemo(() => buildLeadDriveSublabel(leadNumber, customer), [leadNumber, customer]);
  const driveYear = useMemo(
    () => leadNumber?.match(/\bLD-(20\d{2})\b/i)?.[1] ?? (leadDate?.slice(0, 4) || today.slice(0, 4)),
    [leadNumber, leadDate, today],
  );

  const byGroup = useMemo(() => {
    const map: Record<SalesDocGroupKey, ModuleAttachmentRow[]> = {
      site_visit: [],
      quotation: [],
      contract: [],
      won: [],
      paid: [],
      work_order: [],
      installed: [],
      feedback: [],
    };
    for (const row of attachments) {
      const key: SalesDocGroupKey = isSalesDocGroupKey(row.purpose) ? row.purpose : "feedback";
      map[key].push(row);
    }
    return map;
  }, [attachments]);

  const summary = useMemo(
    () => computeSalesDocSummary({ stage, closed_on: closedOn, paid_on: paidOn }, attachments),
    [stage, closedOn, paidOn, attachments],
  );

  function discardPendingDraft(items: AttachmentItem[]) {
    for (const item of items) {
      if (item.kind === "file" && !item.id && item.drive_upload_id) {
        void deletePendingDriveUpload(item.drive_upload_id);
      }
    }
  }

  function toggleGroup(groupKey: SalesDocGroupKey) {
    setError("");
    setNotice("");
    if (openGroup === groupKey) {
      discardPendingDraft(draftItems);
      setDraftItems([]);
      setOpenGroup(null);
      return;
    }
    if (draftItems.length > 0) {
      discardPendingDraft(draftItems);
      setDraftItems([]);
    }
    setOpenGroup(groupKey);
  }

  async function handleSave(groupKey: SalesDocGroupKey, groupLabel: string) {
    setError("");
    setNotice("");
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    const list = formItemsToModuleAttachments(draftItems);
    if (list.length === 0) return setError("Unggah minimal satu file atau tempel link terlebih dahulu.");

    setSaving(true);
    const res = await addSalesLeadDocuments(leadId, groupKey, list);
    setSaving(false);
    if (!res.ok) return setError(res.message);

    setDraftItems([]);
    setOpenGroup(null);
    setNotice(`Dokumen berhasil ditambahkan ke tahap "${groupLabel}".`);
    router.refresh();
  }

  async function handleDelete(row: ModuleAttachmentRow) {
    if (!window.confirm(`Hapus dokumen "${row.name}"? File Google Drive akan dipindahkan ke Sampah (Trash).`)) {
      return;
    }
    setError("");
    setNotice("");
    setDeletingId(row.id);
    const res = await deleteSalesLeadDocument(leadId, row.id);
    setDeletingId(null);
    if (!res.ok) return setError(res.message);
    setNotice(`Dokumen "${row.name}" berhasil dihapus.`);
    router.refresh();
  }

  return (
    <CollapsibleCard
      id="dokumen-pipeline"
      title="Dokumen Pipeline"
      subtitle={
        <>
          Semua dokumen bersifat <strong>opsional</strong> (tidak menghalangi pindah tahap) dan bisa diunggah kapan saja meski menyusul.
        </>
      }
      badge={
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
          {summary.totalFiles} file/link
        </span>
      }
      actions={
        summary.totalFiles > 0 ? (
          <Link
            href={`/penjualan/${leadId}/lampiran`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-600 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
          >
            <span aria-hidden>📁</span>
            <span>Buka Galeri ({summary.totalFiles})</span>
          </Link>
        ) : undefined
      }
      bodyClassName="flex flex-col gap-3"
    >
      {/* Indikator kelengkapan dokumen sampai tahap saat ini */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-800">
            {summary.totalExpected > 0
              ? `Kelengkapan tahap utama: ${summary.filledExpected} dari ${summary.totalExpected} tahap sudah ada dokumen (${summary.percent}%)`
              : summary.totalFiles > 0
                ? `${summary.totalFiles} dokumen pendukung sudah tersimpan`
                : "Tahap awal — belum ada dokumen yang disarankan (boleh unggah lebih awal)"}
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            Drive: Penjualan/{driveYear}/{sublabel}
          </span>
        </div>
        {summary.totalExpected > 0 && (
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-brand-600 transition-[width] duration-300"
              style={{ width: `${summary.percent}%` }}
            />
          </div>
        )}
      </div>

      {notice && (
        <p className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-medium text-brand-900">
          {notice}
        </p>
      )}
      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          {error}
        </p>
      )}

      {/* Daftar 8 kelompok dokumen per tahap */}
      <div className="flex flex-col divide-y divide-slate-100 rounded-xl border border-slate-200">
        {summary.groups.map(({ def, count, status }) => {
          const rows = byGroup[def.key];
          const isOpen = openGroup === def.key;
          const remainingSlots = Math.max(0, DRIVE_MAX_FILES_PER_SECTION - count);
          const badge = STATUS_BADGE[status];
          const isHighlight = status === "recommended";

          return (
            <div
              key={def.key}
              className={`flex flex-col gap-2 p-3 ${isHighlight ? "bg-amber-50/40" : "bg-white"} first:rounded-t-xl last:rounded-b-xl`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">{def.label}</h3>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.style}`}>
                      {status === "filled" ? `✓ ${count} file` : badge.label}
                    </span>
                    <span className="hidden text-[11px] text-slate-400 sm:inline">· {def.typicalOwners}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Disarankan: {def.recommendedDocs}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {count > 1 && (
                    <Link
                      href={`/penjualan/${leadId}/lampiran?tahap=${def.key}`}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Galeri
                    </Link>
                  )}
                  {canUpload && (remainingSlots > 0 || isOpen) && (
                    <button
                      type="button"
                      onClick={() => toggleGroup(def.key)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        isOpen
                          ? "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          : "border border-brand-600 bg-brand-50 text-brand-800 hover:bg-brand-100"
                      }`}
                    >
                      {isOpen ? "Tutup" : "+ Tambah"}
                    </button>
                  )}
                </div>
              </div>

              {/* Daftar dokumen tersimpan pada tahap ini */}
              {rows.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {rows.map((att) => {
                    const href = moduleAttachmentHref(att);
                    const isDrive = att.kind === "gdrive" && Boolean(att.drive_upload_id);
                    const extBadge =
                      att.kind === "link"
                        ? "Link"
                        : (att.name.split(".").pop()?.slice(0, 6) ?? "File");
                    const canDelete = canDeleteSalesDoc(me, att.uploaded_by);
                    const uploader = att.uploaded_by ? uploaderNames[att.uploaded_by] : null;
                    return (
                      <li
                        key={att.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs sm:text-sm"
                      >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                          <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 ring-1 ring-slate-200">
                            {extBadge}
                          </span>
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-w-0 truncate font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
                            >
                              {att.name}
                            </a>
                          ) : (
                            <span className="min-w-0 truncate text-slate-600">{att.name}</span>
                          )}
                          {isDrive && att.size_bytes ? (
                            <span className="text-[11px] text-slate-500">({formatBytesId(att.size_bytes)})</span>
                          ) : null}
                          {(uploader || att.created_at) && (
                            <span className="text-[11px] text-slate-500">
                              · {[uploader, att.created_at ? formatDate(att.created_at.slice(0, 10)) : null].filter(Boolean).join(" · ")}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {isDrive && href && (
                            <a
                              href={`${href}?unduh=1`}
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Unduh
                            </a>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              disabled={deletingId === att.id}
                              onClick={() => void handleDelete(att)}
                              className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              {deletingId === att.id ? "Menghapus…" : "Hapus"}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Form unggah cepat inline untuk tahap ini */}
              {isOpen && canUpload && (
                <div className="mt-1 flex flex-col gap-2.5 rounded-xl border border-brand-200 bg-brand-50/40 p-3">
                  <p className="text-xs font-semibold text-brand-900">
                    Tambah dokumen ke folder <span className="font-mono">{def.folderName}</span>
                  </p>
                  <FileOrLinkInput
                    compact
                    items={draftItems}
                    onChange={setDraftItems}
                    maxFiles={remainingSlots}
                    onUploadingChange={setUploading}
                    uploadContext={{
                      module: "sales_lead",
                      purpose: def.key,
                      sublabel,
                      recordId: leadId,
                      employeeId: me.id,
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving || uploading || draftItems.length === 0}
                      onClick={() => void handleSave(def.key, def.shortLabel)}
                      className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                    >
                      {saving ? "Menyimpan…" : `Simpan ke ${def.shortLabel}`}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => toggleGroup(def.key)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!canUpload && (
        <p className="text-xs text-slate-500">
          Mode baca saja. Dokumen penjualan dapat ditambahkan oleh Order Owner, tim BDS/CMO, Finance, TechOps, Corporate Affairs, Admin, atau CEO.
        </p>
      )}
    </CollapsibleCard>
  );
}
