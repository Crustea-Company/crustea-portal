"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DatePreview from "@/components/DatePreview";
import MentionTextarea from "@/components/MentionTextarea";
import SearchableSelect from "@/components/SearchableSelect";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { deletePendingDriveUpload } from "@/lib/drive-client";
import type { MentionPerson } from "@/lib/mentions";
import { formatDate, formatNumber } from "@/lib/format";
import { formItemsToModuleAttachments } from "@/lib/module-attachments";
import { LEAD_STAGES, STAGE_LABEL, WON_RANK, leadSlaStatus, stageRank, type LeadStage } from "@/lib/sales";
import {
  SALES_DOC_GROUPS,
  SALES_DOC_GROUP_MAP,
  buildLeadDriveSublabel,
  salesDocGroupForStage,
  type SalesDocGroupKey,
} from "@/lib/sales-docs";
import { canSettleLead } from "@/lib/sales-payments";
import { addLeadNote, changeLeadStage, markLeadPaidWithSync } from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const compactInputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs md:text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const compactLabelClass = "flex flex-col gap-1 text-xs md:text-sm font-medium text-slate-700";
const PRIMARY = "bg-brand-700 text-white hover:bg-brand-800";
const NEUTRAL = "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50";
const DANGER = "border border-red-300 bg-white text-red-700 hover:bg-red-50";

// Tombol tahap mengikuti aturan change_lead_stage di database.
export function StagePanel({
  id,
  leadNumber = null,
  leadDate = null,
  customer = "",
  employeeId,
  canUploadDocs = false,
  stage,
  stageSince,
  today,
  own,
  manager,
  finance,
  techops,
  paidOn = null,
  paidAmount = 0,
  remainingAmount = 0,
  compact = false,
  onDone,
}: {
  id: string;
  leadNumber?: string | null;
  leadDate?: string | null;
  customer?: string;
  employeeId?: string;
  canUploadDocs?: boolean;
  stage: LeadStage;
  stageSince?: string;
  today: string;
  own: boolean; // PIC sales atau pengelola penjualan
  manager: boolean; // head BDS (CMO), CEO, admin
  finance: boolean;
  techops: boolean;
  paidOn?: string | null;
  paidAmount?: number;
  remainingAmount?: number;
  compact?: boolean;
  onDone?: (text: string) => void;
}) {
  const router = useRouter();
  const rank = stageRank(stage);
  const preWon = stage !== "lost" && rank < WON_RANK;
  // Pilihan tahap sebelum closing: maju (PIC) atau mundur/maju (pengelola). "Disetujui CMO" punya tombol sendiri.
  const moves = preWon
    ? LEAD_STAGES.filter((s, i) => i < WON_RANK && s !== "quotation_approved" && i !== rank && (manager || (own && i > rank)))
    : [];
  const defaultNext: LeadStage | "" = moves.find((s) => stageRank(s) > rank) ?? "";
  const [next, setNext] = useState<LeadStage | "">(defaultNext);
  const [needCmo, setNeedCmo] = useState(false);
  const [note, setNote] = useState("");
  const [soNumber, setSoNumber] = useState("");
  const [date, setDate] = useState(today);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [showQuickUpload, setShowQuickUpload] = useState(false);
  const [quickItems, setQuickItems] = useState<AttachmentItem[]>([]);
  const [quickUploading, setQuickUploading] = useState(false);
  const [quickGroupOverride, setQuickGroupOverride] = useState<SalesDocGroupKey | null>(null);

  // Tentukan folder tahap bawaan untuk area unggah cepat berdasarkan aksi utama di tahap ini.
  const suggestedGroup: SalesDocGroupKey = (() => {
    if (stage === "quotation" && (finance || manager)) return "quotation";
    if (moves.length > 0 && next) return salesDocGroupForStage(next);
    if (stage === "won") return finance && canSettleLead({ stage, paid_on: paidOn }) ? "paid" : "work_order";
    if (stage === "paid") return "work_order";
    if (stage === "work_order") return "installed";
    if (stage === "installed") return "feedback";
    return salesDocGroupForStage(stage);
  })();
  const quickGroup: SalesDocGroupKey = quickGroupOverride ?? suggestedGroup;
  const quickUploadEnabled = Boolean(canUploadDocs && employeeId && customer && stage !== "lost");
  const leadSublabel = buildLeadDriveSublabel(leadNumber, customer);

  function toggleQuickUpload() {
    if (showQuickUpload && quickItems.length > 0) {
      for (const item of quickItems) {
        if (item.kind === "file" && !item.id && item.drive_upload_id) {
          void deletePendingDriveUpload(item.drive_upload_id);
        }
      }
      setQuickItems([]);
    }
    setShowQuickUpload((v) => !v);
  }

  async function run(to: LeadStage, data: Record<string, unknown> | null = null, needsNote = false) {
    setError("");
    setWarning("");
    if (quickUploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    if (needsNote && !note.trim()) return setError("Tulis keterangan/alasan dulu di kolom catatan.");
    const attachments = quickUploadEnabled ? formItemsToModuleAttachments(quickItems) : [];
    setPending(true);
    const res = await changeLeadStage(id, to, note, data, attachments, quickGroup);
    setPending(false);
    if (!res.ok) return setError(res.message);
    setNote("");
    setQuickItems([]);
    setShowQuickUpload(false);
    setQuickGroupOverride(null);
    if (res.docWarning) setWarning(res.docWarning);
    onDone?.(
      res.docWarning
        ? `Tahap diubah ke ${STAGE_LABEL[to]}, tetapi lampiran belum tersimpan.`
        : attachments.length > 0
          ? `Tahap diubah ke ${STAGE_LABEL[to]} + ${attachments.length} dokumen tersimpan.`
          : `Tahap berhasil diubah ke ${STAGE_LABEL[to]}.`,
    );
    router.refresh();
  }

  async function runMarkPaid() {
    setError("");
    setWarning("");
    if (quickUploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    const attachments = quickUploadEnabled ? formItemsToModuleAttachments(quickItems) : [];
    setPending(true);
    const res = await markLeadPaidWithSync(id, date, note, attachments, quickGroup);
    setPending(false);
    if (!res.ok) return setError(res.message);
    setNote("");
    setQuickItems([]);
    setShowQuickUpload(false);
    setQuickGroupOverride(null);
    if (res.docWarning) setWarning(res.docWarning);
    onDone?.(
      res.autoSettledAmount > 0
        ? `Penjualan ditandai Lunas & sisa Rp${formatNumber(res.autoSettledAmount)} otomatis tercatat di KPI.`
        : attachments.length > 0
          ? `Penjualan ditandai Lunas + ${attachments.length} dokumen tersimpan.`
          : "Penjualan ditandai Lunas.",
    );
    router.refresh();
  }

  const canClose = preWon && own;
  const fieldCls = compact ? compactInputClass : inputClass;
  const lblCls = compact ? compactLabelClass : labelClass;
  const btnCls = compact ? "rounded-lg px-3.5 py-2 text-xs md:text-sm font-semibold disabled:opacity-60" : "rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60";
  const blocks: React.ReactNode[] = [];

  if (moves.length > 0) {
    const backward = next !== "" && stageRank(next) < rank;
    blocks.push(
      <div key="move" className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
        <div className={lblCls}>
          <span>Pindah ke tahap</span>
          <SearchableSelect
            value={next}
            onChange={(v) => setNext(v as LeadStage)}
            searchable={false}
            ariaLabel="Pindah ke tahap"
            className={fieldCls}
            options={moves.map((s) => ({
              value: s,
              label: `${stageRank(s) < rank ? "↩ " : ""}${STAGE_LABEL[s]}`,
            }))}
          />
        </div>
        {next === "quotation" && (
          <div className="anim-fade-in flex flex-col gap-1.5 text-xs md:text-sm text-slate-700">
            <p className="rounded-lg bg-brand-50 px-2.5 py-1.5 text-brand-900">
              Tim <strong>Finance</strong> akan otomatis diberi notifikasi untuk membuat quotation (target SLA <strong>3 jam</strong>).
            </p>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={needCmo} onChange={(e) => setNeedCmo(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-700" />
              <span>Juga perlu approval CMO (diskon, quotation custom, atau nilai besar) — head BDS ikut diberi notifikasi</span>
            </label>
          </div>
        )}
        {backward && <p className="anim-fade-in text-xs text-orange-800">Memundurkan tahap wajib diberi alasan di kolom catatan.</p>}
        <button
          type="button"
          disabled={pending || !next}
          onClick={() => next && run(next, next === "quotation" ? { need_cmo: needCmo } : null, backward)}
          className={`self-start ${btnCls} ${PRIMARY}`}
        >
          Simpan tahap
        </button>
      </div>,
    );
  }

  if (stage === "quotation" && (finance || manager)) {
    const sla = leadSlaStatus(stage, stageSince);
    blocks.push(
      <div key="quotation-ready" className="flex flex-col gap-2 rounded-xl border border-brand-200 bg-brand-50/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs md:text-sm font-semibold text-brand-900">
            {finance ? "Pembuatan Quotation (Finance)" : "Persetujuan Quotation (CMO)"}
          </p>
          {sla && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                sla.overdue ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"
              }`}
            >
              {sla.label}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600">
          {finance
            ? "Setelah quotation selesai dibuat, klik tombol di bawah (boleh tempel link/nomor quotation di kolom Catatan) agar Sales otomatis diberi notifikasi."
            : "Klik tombol di bawah setelah menyetujui quotation agar Sales bisa langsung mengirim ke customer."}
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() => run("quotation_approved")}
          className={`self-start ${btnCls} ${PRIMARY}`}
        >
          {finance ? "Quotation siap (kirim ke Sales)" : "Setujui quotation (CMO)"}
        </button>
      </div>,
    );
  }

  if (canClose) {
    blocks.push(
      <div key="won" className="flex flex-col gap-2 rounded-xl border border-brand-200 bg-brand-50 p-3">
        <p className="text-xs md:text-sm font-semibold text-brand-900">Closing: buat Sales Order</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className={lblCls}>
            No. Sales Order / invoice / kontrak
            <input type="text" value={soNumber} onChange={(e) => setSoNumber(e.target.value)} className={fieldCls} />
          </label>
          <label className={lblCls}>
            Tanggal closing
            <input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} className={fieldCls} />
            <DatePreview value={date} compact />
          </label>
        </div>
        {leadDate && date && date < leadDate && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            ⚠ Tanggal closing ({formatDate(date)}) lebih awal daripada tanggal lead masuk ({formatDate(leadDate)}). Pastikan sudah benar.
          </p>
        )}
        <p className="text-xs text-slate-600">Pastikan produk, unit, dan nilai di data lead sudah final: setelah closing terkunci.</p>
        <button
          type="button"
          disabled={pending || !soNumber.trim() || !date}
          onClick={() => run("won", { so_number: soNumber, closed_on: date })}
          className={`self-start ${btnCls} ${PRIMARY}`}
        >
          Tandai closing
        </button>
      </div>,
    );
  }

  if (finance && canSettleLead({ stage, paid_on: paidOn })) {
    const hasDpWithRest = paidAmount > 0 && remainingAmount > 0;
    const afterInstall = stage === "work_order" || stage === "installed" || stage === "feedback";
    blocks.push(
      <DateAction
        key="paid"
        label="Tanggal pelunasan"
        hint={
          hasDpWithRest
            ? `Sudah masuk DP Rp${formatNumber(paidAmount)}. Menandai lunas akan otomatis mencatat sisa Rp${formatNumber(remainingAmount)} ke KPI Target Kuartal${afterInstall ? " (tanpa memundurkan tahap instalasi)." : "."}`
            : afterInstall
              ? "Alat sudah diproses/terpasang sementara pembayaran belum lunas. Menandai lunas tidak memundurkan tahap instalasi."
              : undefined
        }
        button={hasDpWithRest ? `Catat sisa Rp${formatNumber(remainingAmount)} & Tandai Lunas` : "Tandai lunas"}
        today={today}
        leadDate={leadDate}
        date={date}
        setDate={setDate}
        pending={pending}
        fieldCls={fieldCls}
        lblCls={lblCls}
        btnCls={btnCls}
        onClick={runMarkPaid}
      />,
    );
  }
  if ((stage === "won" || stage === "paid") && (own || techops)) {
    blocks.push(
      <div key="wo" className="flex flex-col gap-1.5">
        {stage === "won" && (
          <p className="text-xs text-slate-600">
            Sesuai SOP, work order &amp; instalasi boleh dimulai sejak <strong>DP 50%</strong> (tidak harus menunggu Lunas). Finance tetap dapat menandai Lunas setelahnya.
          </p>
        )}
        <button type="button" disabled={pending} onClick={() => run("work_order")}
          className={`self-start ${btnCls} ${PRIMARY}`}>
          Terbitkan work order instalasi (stok keluar otomatis)
        </button>
      </div>,
    );
  }
  if (stage === "work_order" && (own || techops)) {
    blocks.push(
      <DateAction key="inst" label="Tanggal instalasi & BAST" button="Tandai terpasang" today={today} leadDate={leadDate} date={date}
        setDate={setDate} pending={pending} fieldCls={fieldCls} lblCls={lblCls} btnCls={btnCls} onClick={() => run("installed", { installed_on: date })} />,
    );
  }
  if (stage === "installed" && own) {
    blocks.push(
      <button key="fb" type="button" disabled={pending} onClick={() => run("feedback", null, true)}
        className={`self-start ${btnCls} ${PRIMARY}`}>
        Simpan feedback customer (tulis di catatan)
      </button>,
    );
  }
  if (stage === "lost" && manager) {
    blocks.push(
      <button key="reopen" type="button" disabled={pending} onClick={() => run("lead", null, true)}
        className={`self-start ${btnCls} ${NEUTRAL}`}>
        Buka lagi lead ini (tulis alasan)
      </button>,
    );
  }
  const canLose = own && stage !== "lost" && !paidOn && stage !== "paid" && rank < stageRank("work_order");

  if (blocks.length === 0 && !canLose) return null;

  return (
    <CollapsibleCard
      title="Ubah tahap"
      tone={compact ? "default" : "brand-outline"}
      size={compact ? "sm" : "md"}
      titleClassName={compact ? "text-sm font-bold text-slate-900 md:text-base" : "text-sm font-semibold text-slate-900 sm:text-base"}
      bodyClassName={compact ? "flex flex-col gap-2.5 text-xs md:text-sm" : "flex flex-col gap-3"}
    >
      <label className={lblCls}>
        <span>
          Catatan <span className="font-normal text-slate-500">(wajib untuk gagal, mundur tahap, buka lagi, dan feedback)</span>
        </span>
        <textarea rows={compact ? 1 : 2} value={note} onChange={(e) => setNote(e.target.value)} className={fieldCls} />
      </label>

      {/* Area unggah cepat opsional saat memindahkan tahap */}
      {quickUploadEnabled && employeeId && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={toggleQuickUpload}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-800 hover:underline"
            >
              <span aria-hidden>📎</span>
              <span>
                {showQuickUpload
                  ? "Sembunyikan unggah dokumen cepat"
                  : quickItems.length > 0
                    ? `Lampiran siap disimpan (${quickItems.length} file/link)`
                    : "Lampirkan dokumen tahap ini (opsional)"}
              </span>
            </button>
            {!showQuickUpload && (
              <span className="text-[11px] text-slate-500">
                Folder: {SALES_DOC_GROUP_MAP[quickGroup].shortLabel}
              </span>
            )}
          </div>
          {showQuickUpload && (
            <div className="mt-2.5 flex flex-col gap-2 border-t border-slate-200/80 pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-700">
                  <span>Simpan ke kelompok:</span>
                  <SearchableSelect
                    value={quickGroup}
                    disabled={quickItems.length > 0}
                    onChange={(v) => setQuickGroupOverride(v as SalesDocGroupKey)}
                    searchable={false}
                    ariaLabel="Simpan ke kelompok"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-brand-600 disabled:bg-slate-100 disabled:text-slate-500"
                    options={SALES_DOC_GROUPS.map((g) => ({ value: g.key, label: g.shortLabel }))}
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-600">
                Disarankan: {SALES_DOC_GROUP_MAP[quickGroup].recommendedDocs}
              </p>
              <FileOrLinkInput
                compact
                items={quickItems}
                onChange={setQuickItems}
                onUploadingChange={setQuickUploading}
                uploadContext={{
                  module: "sales_lead",
                  purpose: quickGroup,
                  sublabel: leadSublabel,
                  recordId: id,
                  employeeId,
                }}
              />
            </div>
          )}
        </div>
      )}

      {blocks}
      {warning && <p className="anim-pop-in rounded-lg bg-amber-50 px-3 py-2 text-xs md:text-sm text-amber-900">{warning}</p>}
      {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-xs md:text-sm text-red-700">{error}</p>}
      {canLose && (
        <button type="button" disabled={pending} onClick={() => run("lost", null, true)}
          className={`self-start rounded-lg px-3.5 py-2 text-xs md:text-sm font-medium disabled:opacity-60 ${DANGER}`}>
          Tandai gagal (tulis alasan)
        </button>
      )}
    </CollapsibleCard>
  );
}

function DateAction(props: {
  label: string;
  hint?: string;
  button: string;
  today: string;
  leadDate?: string | null;
  date: string;
  setDate: (d: string) => void;
  pending: boolean;
  fieldCls: string;
  lblCls: string;
  btnCls: string;
  onClick: () => void;
}) {
  const earlierThanLead = Boolean(props.leadDate && props.date && props.date < props.leadDate);
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
      {props.hint && <p className="text-xs md:text-sm text-amber-900">{props.hint}</p>}
      <label className={props.lblCls}>
        {props.label}
        <input type="date" max={props.today} value={props.date} onChange={(e) => props.setDate(e.target.value)} className={props.fieldCls} />
        <DatePreview value={props.date} compact />
      </label>
      {earlierThanLead && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
          ⚠ {props.label} ({formatDate(props.date)}) lebih awal daripada tanggal lead masuk ({formatDate(props.leadDate)}). Pastikan sudah benar.
        </p>
      )}
      <button type="button" disabled={props.pending || !props.date} onClick={props.onClick}
        className={`self-start ${props.btnCls} ${PRIMARY}`}>
        {props.button}
      </button>
    </div>
  );
}

// Catatan internal di timeline lead (siapa saja). Keluhan customer dicatat satu pintu lewat Tiket After Sales.
export function LeadNoteForm({
  id,
  employeeId,
  mentionPeople = [],
}: {
  id: string;
  employeeId?: string;
  mentionPeople?: MentionPerson[];
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    setError("");
    setPending(true);
    const res = await addLeadNote(id, note, false);
    setPending(false);
    if (!res.ok) return setError(res.message);
    setNote("");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <MentionTextarea
        rows={2}
        value={note}
        onChange={setNote}
        people={mentionPeople}
        excludeEmployeeId={employeeId}
        placeholder="Tulis catatan (ketik @ untuk sebut rekan kerja)"
        ariaLabel="Catatan"
        className={inputClass}
      />
      <p className="text-xs text-slate-500">
        Untuk kendala atau keluhan customer, gunakan tombol{" "}
        <a href="#after-sales" className="font-semibold text-brand-700 hover:underline">
          + Buka tiket
        </a>{" "}
        di bagian Tiket After Sales agar tertangani sesuai SLA.
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button type="button" disabled={pending || !note.trim()} onClick={send}
        className={`self-start rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60 ${NEUTRAL}`}>
        {pending ? "Mengirim..." : "Kirim catatan"}
      </button>
    </div>
  );
}
