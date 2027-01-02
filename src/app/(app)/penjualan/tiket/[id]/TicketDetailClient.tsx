"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import RupiahInput from "@/components/requests/RupiahInput";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import {
  MANUFACTURER_CLAIM_STATUSES,
  PRECHECK_ITEMS,
  SERVICE_QUOTE_STATUSES,
  TICKET_LEVELS,
  TICKET_PRIORITIES,
  TICKET_SLA_CATEGORIES,
  TICKET_STATUSES,
  WARRANTY_DECISIONS,
  buildCustomerWhatsAppText,
  buildVendorWhatsAppText,
  computeTicketSlaDue,
  countPrecheckDone,
  sumServiceQuoteItems,
  ticketCustomerLabel,
  ticketSlaAlertOf,
  type AfterSalesTicket,
  type ManufacturerClaimStatus,
  type ServiceQuoteItem,
  type ServiceQuoteStatus,
  type TicketEventRow,
  type TicketLevel,
  type TicketSlaCategory,
  type TicketStatus,
  type WarrantyDecision,
} from "@/lib/after-sales";
import {
  downloadRepairBaPdf,
  downloadServiceQuotePdf,
  downloadWorkOrderPdf,
  type PdfOutputMode,
} from "@/lib/after-sales-pdf";
import type { AssetComponentSwap } from "@/lib/asset-iot";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import {
  manageTicketVendorToken,
  saveTicketAttachments,
  saveTicketSurvey,
  updateAfterSalesTicket,
} from "../../ticket-actions";

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;

export default function TicketDetailClient({
  ticket,
  events,
  swaps,
  attachments,
  people,
  me,
  today,
  siteUrl,
  canManage,
  migration124Ready,
}: {
  ticket: AfterSalesTicket;
  events: TicketEventRow[];
  swaps: AssetComponentSwap[];
  attachments: ModuleAttachmentRow[];
  people: { id: string; full_name: string }[];
  me: { id: string; full_name: string };
  today: string;
  siteUrl: string;
  canManage: boolean;
  migration124Ready: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<TicketStatus>(ticket.status);
  const [level, setLevel] = useState<TicketLevel>(ticket.level);
  const [assignedTo, setAssignedTo] = useState(ticket.assigned_to ?? "");
  const [slaCategory, setSlaCategory] = useState<TicketSlaCategory>(ticket.sla_category);
  const [warrantyDecision, setWarrantyDecision] = useState<WarrantyDecision>(ticket.warranty_decision);
  const [warrantyReason, setWarrantyReason] = useState(ticket.warranty_reason ?? "");
  const [vendorName, setVendorName] = useState(ticket.vendor_name ?? "");
  const [woNumber, setWoNumber] = useState(ticket.wo_number ?? "");
  const [serviceQuoteStatus, setServiceQuoteStatus] = useState<ServiceQuoteStatus>(ticket.service_quote_status);
  const [servicePaidAt, setServicePaidAt] = useState(ticket.service_paid_at ?? "");
  const [slaDueOn, setSlaDueOn] = useState(ticket.sla_due_on ?? "");
  const [manufacturerClaimStatus, setManufacturerClaimStatus] = useState<ManufacturerClaimStatus>(
    ticket.manufacturer_claim_status,
  );
  const [rootCause, setRootCause] = useState(ticket.root_cause ?? "");
  const [resolution, setResolution] = useState(ticket.resolution ?? "");
  const [note, setNote] = useState("");
  const [quoteItems, setQuoteItems] = useState<ServiceQuoteItem[]>(
    ticket.service_quote_items.length > 0
      ? ticket.service_quote_items
      : [{ description: `Jasa servis / perbaikan: ${ticket.title}`, qty: 1, unit: "paket", unit_price: ticket.service_quote_amount ?? 0 }],
  );
  const [quoteOpen, setQuoteOpen] = useState(false);

  // Pisahkan lampiran internal (purpose !== "vendor") dan lampiran kiriman vendor HSP (purpose === "vendor")
  // agar edit lampiran internal tidak pernah bentrok atau menggandakan file kiriman vendor.
  const internalAttachments = attachments.filter((a) => a.purpose !== "vendor");
  const vendorAttachments = attachments.filter((a) => a.purpose === "vendor");

  const [attItems, setAttItems] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(internalAttachments, me.id),
  );
  const [attOpen, setAttOpen] = useState(false);
  const [attCardOpen, setAttCardOpen] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Link form publik Vendor HSP
  const [vendorToken, setVendorToken] = useState(ticket.vendor_share_token ?? "");
  const [vendorExpiresAt, setVendorExpiresAt] = useState(ticket.vendor_token_expires_at ?? "");
  const [copiedMsg, setCopiedMsg] = useState("");

  // Survei
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [score, setScore] = useState<number>(ticket.survey_score ?? 5);
  const [benefit, setBenefit] = useState(ticket.survey_benefit ?? "");
  const [improve, setImprove] = useState(ticket.survey_improve ?? "");

  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [slaCalcMsg, setSlaCalcMsg] = useState("");
  const [pdfBusy, setPdfBusy] = useState<"" | "wo" | "quote" | "ba">("");
  const [pdfMode, setPdfMode] = useState<PdfOutputMode>("preview");

  const prio = TICKET_PRIORITIES[ticket.priority];
  const lvl = TICKET_LEVELS[ticket.level];
  const st = TICKET_STATUSES[ticket.status];
  const slaCat = TICKET_SLA_CATEGORIES[ticket.sla_category];
  const slaAlert = ticketSlaAlertOf(ticket, today);
  const warranty = WARRANTY_DECISIONS[ticket.warranty_decision];
  const quoteSt = SERVICE_QUOTE_STATUSES[ticket.service_quote_status];
  const mfrSt = MANUFACTURER_CLAIM_STATUSES[ticket.manufacturer_claim_status];
  const customerLabel = ticketCustomerLabel(ticket);
  const vendorUrl = vendorToken ? `${siteUrl}/vendor-tiket/${vendorToken}` : "";
  const quoteTotal = sumServiceQuoteItems(quoteItems);

  function recalcSlaPreview(
    nextCat: TicketSlaCategory,
    nextWar: WarrantyDecision,
    nextPaid: string,
    showFeedback = false,
  ) {
    const baseDate = ticket.opened_at.slice(0, 10);
    const due = computeTicketSlaDue({
      slaCategory: nextCat,
      warrantyDecision: nextWar,
      servicePaidAt: nextPaid || null,
      baseDate,
    });
    setSlaDueOn(due ?? "");
    if (showFeedback) {
      const days = nextCat === "plts" ? 14 : 7;
      const catText = nextCat === "plts" ? "PLTS" : "Non-PLTS";
      if (due) {
        const baseLabel =
          nextWar === "out_of_warranty" && nextPaid
            ? `tgl bayar servis ${formatDate(nextPaid)}`
            : `tgl buka tiket ${formatDate(baseDate)}`;
        setSlaCalcMsg(`✓ Dihitung otomatis: ${formatDate(due)} (+${days} hari ${catText} dari ${baseLabel}).`);
      } else {
        setSlaCalcMsg(
          `Status Di Luar Garansi: isi "Tgl bayar servis Crustea → HSP" dulu agar SLA (+${days} hari ${catText}) bisa dihitung otomatis.`,
        );
      }
    }
  }

  function flashCopied(msg: string) {
    setCopiedMsg(msg);
    window.setTimeout(() => setCopiedMsg(""), 3000);
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      flashCopied(label);
    } catch {
      window.prompt("Salin teks berikut:", text);
    }
  }

  function handleSaveUpdate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSavedMsg("");
    startTransition(async () => {
      const res = await updateAfterSalesTicket({
        ticketId: ticket.id,
        leadId: ticket.lead_id,
        assetId: ticket.asset_id,
        customerId: ticket.customer_id,
        status,
        level,
        assignedTo: assignedTo || undefined,
        rootCause,
        resolution,
        note,
        slaCategory,
        warrantyDecision,
        warrantyReason,
        vendorName,
        woNumber,
        serviceQuoteStatus,
        serviceQuoteAmount: quoteTotal > 0 ? quoteTotal : undefined,
        serviceQuoteItems: quoteItems,
        servicePaidAt: servicePaidAt || null,
        slaDueOn: slaDueOn || null,
        clearServicePaid: servicePaidAt === "" && Boolean(ticket.service_paid_at),
        clearSlaDue: slaDueOn === "" && Boolean(ticket.sla_due_on),
        manufacturerClaimStatus,
      });
      if (!res.ok) return setError(res.message);
      setNote("");
      setSavedMsg("Perubahan tiket berhasil disimpan.");
      router.refresh();
    });
  }

  function handleSaveAttachments() {
    if (uploading) return setError("Tunggu unggahan file selesai terlebih dahulu.");
    setError("");
    setSavedMsg("");
    startTransition(async () => {
      const res = await saveTicketAttachments(ticket.id, formItemsToModuleAttachments(attItems), {
        leadId: ticket.lead_id,
        assetId: ticket.asset_id,
        customerId: ticket.customer_id,
      });
      if (!res.ok) return setError(res.message);
      setSavedMsg("Lampiran tiket diperbarui.");
      setAttOpen(false);
      router.refresh();
    });
  }

  function handleVendorToken(action: "generate" | "revoke") {
    if (action === "revoke" && !window.confirm("Cabut link form vendor ini? Vendor tidak akan bisa membukanya lagi.")) {
      return;
    }
    setError("");
    startTransition(async () => {
      const res = await manageTicketVendorToken({ ticketId: ticket.id, action, days: 30 });
      if (!res.ok) return setError(res.message);
      setVendorToken(res.token ?? "");
      setVendorExpiresAt(res.expiresAt ?? "");
      setSavedMsg(action === "generate" ? "Link form publik vendor (HSP) berhasil dibuat." : "Link form vendor dicabut.");
      router.refresh();
    });
  }

  function handleSaveSurvey(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    startTransition(async () => {
      const res = await saveTicketSurvey({
        ticketId: ticket.id,
        leadId: ticket.lead_id,
        score,
        benefit,
        improve,
      });
      if (!res.ok) return setError(res.message);
      setSurveyOpen(false);
      setSavedMsg("Survei kepuasan tersimpan.");
      router.refresh();
    });
  }

  async function runPdf(kind: "wo" | "quote" | "ba") {
    setPdfBusy(kind);
    try {
      const liveTicket: AfterSalesTicket = {
        ...ticket,
        sla_category: slaCategory,
        warranty_decision: warrantyDecision,
        warranty_reason: warrantyReason || null,
        vendor_name: vendorName || null,
        wo_number: woNumber || null,
        sla_due_on: slaDueOn || null,
        root_cause: rootCause || null,
        resolution: resolution || null,
        service_quote_items: quoteItems,
        service_quote_amount: quoteTotal,
      };
      if (kind === "wo") {
        await downloadWorkOrderPdf(liveTicket, me.full_name, pdfMode);
      } else if (kind === "quote") {
        await downloadServiceQuotePdf(liveTicket, { items: quoteItems, printedBy: me.full_name, mode: pdfMode });
      } else {
        await downloadRepairBaPdf(liveTicket, { swaps, printedBy: me.full_name, mode: pdfMode });
      }
    } finally {
      setPdfBusy("");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header kartu tiket */}
      <section className={`rounded-2xl border p-4 shadow-sm ${ticket.status === "closed" ? "border-slate-200 bg-white" : prio.cardStyle}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-sm font-bold text-slate-800">{ticket.number}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${prio.badgeStyle}`}>{prio.label}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${lvl.style}`}>{lvl.label}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.style}`}>{st.label}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${slaCat.badgeStyle}`}>{slaCat.shortLabel}</span>
          {slaAlert.state !== "none" && (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${slaAlert.badgeStyle}`}>{slaAlert.label}</span>
          )}
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${warranty.style}`}>{warranty.shortLabel}</span>
        </div>

        <h1 className="mt-2 text-xl font-bold text-slate-900">{ticket.title}</h1>
        <p className="mt-1 text-xs text-slate-600">
          Pelanggan: <strong className="text-slate-900">{customerLabel}</strong>
          {ticket.lead ? ` · Lead ${ticket.lead.number}` : " · (Tanpa Lead / Mandiri)"}
          {ticket.asset?.device_uid ? (
            <>
              {" · ID Unit: "}
              <strong className="font-mono text-slate-900">{ticket.asset.device_uid}</strong>
            </>
          ) : null}
          {ticket.asset ? ` · Alat: ${[ticket.asset.code, ticket.asset.name].filter(Boolean).join(" ")}` : ""}
          {ticket.wo_number ? ` · No. WO: ${ticket.wo_number}` : ""}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          Dibuka {formatDateTime(ticket.opened_at)}
          {ticket.opener ? ` oleh ${ticket.opener.full_name}` : ""}
          {ticket.assignee ? ` · PIC: ${ticket.assignee.full_name}` : " · PIC belum ditetapkan"}
          {` · Cek awal L1: ${countPrecheckDone(ticket.precheck)}/4`}
        </p>

        {ticket.symptoms && (
          <p className="mt-3 whitespace-pre-wrap rounded-xl bg-white/90 px-3.5 py-2.5 text-sm text-slate-800">
            {ticket.symptoms}
          </p>
        )}

        <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-white/80 p-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-slate-500">Target Selesai SLA</dt>
            <dd className="font-semibold text-slate-900">
              {ticket.sla_due_on ? formatDate(ticket.sla_due_on) : ticket.warranty_decision === "out_of_warranty" ? "Menunggu bayar servis" : "-"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Vendor Pelaksana</dt>
            <dd className="font-semibold text-slate-900">{ticket.vendor_name || "-"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Penawaran Servis</dt>
            <dd className="font-semibold text-slate-900">
              {quoteSt.label}
              {ticket.service_quote_amount ? ` (${rp(ticket.service_quote_amount)})` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Klaim Pabrikan / HSP</dt>
            <dd className="font-semibold text-slate-900">{mfrSt.label}</dd>
          </div>
        </dl>
      </section>

      {savedMsg && (
        <p className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-medium text-brand-900">
          ✓ {savedMsg}
        </p>
      )}
      {copiedMsg && (
        <p className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-medium text-sky-900">
          ✓ {copiedMsg}
        </p>
      )}
      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800">{error}</p>
      )}

      {/* Panel Compact: Cetak PDF Otomatis (B&W Kop Resmi) & Koordinasi Vendor / Pelanggan */}
      <CollapsibleCard
        title="📄 Dokumen PDF & Koordinasi Vendor / Pelanggan"
        subtitle="PDF hitam-putih Kop Surat resmi · Klausul Non-PKP"
        size="sm"
        bodyClassName="flex flex-col gap-2.5"
      >
        {/* Baris 1: 3 tombol PDF + pilihan Pratinjau/Unduh + WA & Ajukan Pembayaran HSP */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold" role="group" aria-label="Mode buka PDF">
            <button
              type="button"
              onClick={() => setPdfMode("preview")}
              className={`rounded-md px-2 py-1 transition ${pdfMode === "preview" ? "bg-white text-brand-800 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
            >
              Pratinjau
            </button>
            <button
              type="button"
              onClick={() => setPdfMode("download")}
              className={`rounded-md px-2 py-1 transition ${pdfMode === "download" ? "bg-white text-brand-800 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
            >
              Unduh
            </button>
          </div>
          <button
            type="button"
            disabled={pdfBusy !== ""}
            onClick={() => void runPdf("wo")}
            title={pdfMode === "preview" ? "Buka pratinjau PDF WO di tab baru" : "Unduh PDF WO"}
            className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {pdfBusy === "wo" ? "Membuat…" : "📄 PDF WO"}
          </button>
          <button
            type="button"
            disabled={pdfBusy !== ""}
            onClick={() => void runPdf("quote")}
            title={pdfMode === "preview" ? "Buka pratinjau PDF Penawaran di tab baru" : "Unduh PDF Penawaran"}
            className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100 disabled:opacity-60"
          >
            {pdfBusy === "quote" ? "Membuat…" : "💰 PDF Penawaran (Non-PKP)"}
          </button>
          <button
            type="button"
            disabled={pdfBusy !== ""}
            onClick={() => void runPdf("ba")}
            title={pdfMode === "preview" ? "Buka pratinjau PDF Berita Acara di tab baru" : "Unduh PDF Berita Acara"}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            {pdfBusy === "ba" ? "Membuat…" : "📋 PDF Berita Acara"}
          </button>

          <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block" />

          <button
            type="button"
            onClick={() =>
              void copyText(
                buildVendorWhatsAppText(ticket, vendorUrl || null),
                "Pesan WhatsApp untuk Vendor (HSP) berhasil disalin!",
              )
            }
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
          >
            💬 WA Vendor
          </button>
          <button
            type="button"
            onClick={() =>
              void copyText(
                buildCustomerWhatsAppText(ticket),
                "Pesan WhatsApp untuk Pelanggan berhasil disalin!",
              )
            }
            className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
          >
            💬 WA Pelanggan
          </button>
          {(warrantyDecision === "out_of_warranty" || Boolean(vendorName.trim())) && (
            <Link
              href="/pengajuan/pembayaran/baru"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100"
            >
              💳 Ajukan Bayar ke HSP
            </Link>
          )}
        </div>

        {/* Strip compact: Link Form Publik Vendor Eksternal (HSP — Tanpa Login) */}
        {migration124Ready && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-slate-800">🔗 Link Form Vendor (HSP):</span>
              {vendorUrl ? (
                <>
                  <code className="max-w-xs truncate rounded bg-white px-2 py-0.5 font-mono text-[11px] text-brand-900 ring-1 ring-slate-200">
                    {vendorUrl}
                  </code>
                  {vendorExpiresAt && (
                    <span className="text-[11px] text-slate-500">s.d. {formatDate(vendorExpiresAt.slice(0, 10))}</span>
                  )}
                </>
              ) : (
                <span className="text-[11px] text-slate-500">
                  Belum aktif — vendor bisa melihat foto awal &amp; kirim diagnosa/BA tanpa login.
                </span>
              )}
            </div>

            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
              {vendorUrl && (
                <>
                  <button
                    type="button"
                    onClick={() => void copyText(vendorUrl, "Link form vendor berhasil disalin!")}
                    className="rounded-md bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-800"
                  >
                    Salin Link
                  </button>
                  <Link
                    href={`/vendor-tiket/${vendorToken}`}
                    target="_blank"
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Buka ↗
                  </Link>
                </>
              )}
              {canManage && (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleVendorToken("generate")}
                    className="rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-900 disabled:opacity-60"
                  >
                    {vendorToken ? "Perbarui" : "Buat Link"}
                  </button>
                  {vendorToken && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => handleVendorToken("revoke")}
                      className="rounded-md border border-red-300 bg-white px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      Cabut
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </CollapsibleCard>

      {/* Lampiran Tiket: Dipisah antara Lampiran Internal (keluhan awal / WO / penawaran / BA) & Kiriman Vendor HSP */}
      <CollapsibleCard
        title="📎 Lampiran Tiket (Foto Keluhan, WO, Penawaran, BA)"
        subtitle="File disimpan aman di Google Drive perusahaan (privat). Lampiran di bagian ini juga tampil sebagai foto keluhan awal di link form vendor."
        open={attCardOpen}
        onOpenChange={setAttCardOpen}
        actions={
          canManage && migration124Ready ? (
            <button
              type="button"
              onClick={() => {
                setAttOpen((v) => {
                  if (!v) setAttCardOpen(true);
                  return !v;
                });
              }}
              className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100"
            >
              {attOpen ? "Tutup kelola lampiran" : "+ Unggah / kelola file"}
            </button>
          ) : undefined
        }
        bodyClassName="flex flex-col gap-3"
      >
        <ModuleAttachmentList
          attachments={internalAttachments}
          emptyText="Belum ada foto keluhan, dokumen WO, penawaran, atau Berita Acara yang diunggah tim internal."
          compact
        />

        {attOpen && canManage && migration124Ready && (
          <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <FileOrLinkInput
              compact
              items={attItems}
              onChange={setAttItems}
              onUploadingChange={setUploading}
              uploadContext={{
                module: "after_sales_ticket",
                purpose: "ticket",
                recordId: ticket.id,
                sublabel: ticket.number,
                employeeId: me.id,
              }}
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pending || uploading}
                onClick={handleSaveAttachments}
                className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                {pending ? "Menyimpan..." : uploading ? "Menunggu unggahan..." : "Simpan lampiran"}
              </button>
              <button
                type="button"
                onClick={() => setAttOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        {vendorAttachments.length > 0 && (
          <div className="mt-1 border-t border-slate-100 pt-3">
            <p className="mb-1.5 text-xs font-semibold text-slate-800">
              🔧 Lampiran Kiriman Vendor Eksternal / HSP ({vendorAttachments.length})
            </p>
            <ModuleAttachmentList attachments={vendorAttachments} compact />
          </div>
        )}
      </CollapsibleCard>

      {/* Form Update Tiket Lengkap (Status, SLA, Garansi, WO, Penawaran Servis, Klaim Pabrikan, Diagnosa & Solusi) */}
      {canManage && (
        <CollapsibleCard title="🛠️ Tindak Lanjut, Garansi, WO & SLA">
          <form onSubmit={handleSaveUpdate} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Status tiket</span>
              <SearchableSelect
                value={status}
                onChange={(v) => setStatus(v as TicketStatus)}
                searchable={false}
                ariaLabel="Status tiket"
                className={inputCls}
                options={(Object.entries(TICKET_STATUSES) as [TicketStatus, { label: string }][]).map(([k, v]) => ({
                  value: k,
                  label: v.label,
                }))}
              />
            </div>
            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Level eskalasi</span>
              <SearchableSelect
                value={level}
                onChange={(v) => setLevel(v as TicketLevel)}
                searchable={false}
                ariaLabel="Level eskalasi"
                className={inputCls}
                options={(Object.entries(TICKET_LEVELS) as [TicketLevel, { label: string }][]).map(([k, v]) => ({
                  value: k,
                  label: v.label,
                }))}
              />
            </div>
            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>PIC penanganan</span>
              <SearchableSelect
                value={assignedTo}
                onChange={setAssignedTo}
                ariaLabel="PIC penanganan"
                searchPlaceholder="Cari karyawan…"
                className={inputCls}
                options={[
                  { value: "", label: "Belum ditetapkan" },
                  ...people.map((p) => ({ value: p.id, label: p.full_name })),
                ]}
              />
            </div>
          </div>

          {migration124Ready && (
            <>
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>Kategori SLA</span>
                  <SearchableSelect
                    value={slaCategory}
                    onChange={(v) => {
                      const next = v as TicketSlaCategory;
                      setSlaCategory(next);
                      recalcSlaPreview(next, warrantyDecision, servicePaidAt);
                    }}
                    searchable={false}
                    ariaLabel="Kategori SLA"
                    className={inputCls}
                    options={(Object.entries(TICKET_SLA_CATEGORIES) as [TicketSlaCategory, { label: string }][]).map(
                      ([k, v]) => ({ value: k, label: v.label }),
                    )}
                  />
                </div>
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>Keputusan Garansi</span>
                  <SearchableSelect
                    value={warrantyDecision}
                    onChange={(v) => {
                      const next = v as WarrantyDecision;
                      setWarrantyDecision(next);
                      recalcSlaPreview(slaCategory, next, servicePaidAt);
                    }}
                    searchable={false}
                    ariaLabel="Keputusan garansi"
                    className={inputCls}
                    options={(Object.entries(WARRANTY_DECISIONS) as [WarrantyDecision, { label: string }][]).map(
                      ([k, v]) => ({ value: k, label: v.label }),
                    )}
                  />
                </div>
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="detail-ticket-sla-due">Target selesai SLA</label>
                    <button
                      type="button"
                      onClick={() => recalcSlaPreview(slaCategory, warrantyDecision, servicePaidAt, true)}
                      className="shrink-0 text-[11px] font-semibold text-brand-700 hover:underline"
                    >
                      Hitung otomatis
                    </button>
                  </div>
                  <input
                    id="detail-ticket-sla-due"
                    type="date"
                    value={slaDueOn}
                    onChange={(e) => {
                      setSlaCalcMsg("");
                      setSlaDueOn(e.target.value);
                    }}
                    className={inputCls}
                  />
                  <DatePreview value={slaDueOn} compact />
                  {slaCalcMsg && (
                    <p
                      className={`text-[11px] font-normal ${
                        slaCalcMsg.startsWith("✓") ? "text-brand-800" : "text-amber-800"
                      }`}
                    >
                      {slaCalcMsg}
                    </p>
                  )}
                </div>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Vendor Pelaksana (mis. HSP)
                  <input value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="mis. HSP" className={inputCls} />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Nomor Work Order (WO)
                  <input value={woNumber} onChange={(e) => setWoNumber(e.target.value)} placeholder="mis. WO-2026-014" className={inputCls} />
                </label>
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>Status Klaim Pabrikan / HSP</span>
                  <SearchableSelect
                    value={manufacturerClaimStatus}
                    onChange={(v) => setManufacturerClaimStatus(v as ManufacturerClaimStatus)}
                    searchable={false}
                    ariaLabel="Status klaim pabrikan"
                    className={inputCls}
                    options={(
                      Object.entries(MANUFACTURER_CLAIM_STATUSES) as [ManufacturerClaimStatus, { label: string }][]
                    ).map(([k, v]) => ({ value: k, label: v.label }))}
                  />
                </div>
                <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  <span>Status Penawaran Servis</span>
                  <SearchableSelect
                    value={serviceQuoteStatus}
                    onChange={(v) => setServiceQuoteStatus(v as ServiceQuoteStatus)}
                    searchable={false}
                    ariaLabel="Status penawaran servis"
                    className={inputCls}
                    options={(Object.entries(SERVICE_QUOTE_STATUSES) as [ServiceQuoteStatus, { label: string }][]).map(
                      ([k, v]) => ({ value: k, label: v.label }),
                    )}
                  />
                </div>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Tgl bayar servis Crustea → HSP
                  <input
                    type="date"
                    value={servicePaidAt}
                    onChange={(e) => {
                      setServicePaidAt(e.target.value);
                      recalcSlaPreview(slaCategory, warrantyDecision, e.target.value);
                    }}
                    className={inputCls}
                  />
                  <DatePreview value={servicePaidAt} compact />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-3">
                  Alasan keputusan garansi
                  <input
                    value={warrantyReason}
                    onChange={(e) => setWarrantyReason(e.target.value)}
                    placeholder="mis. Masih dalam masa garansi 6 bulan / Di luar garansi karena korsleting eksternal"
                    className={inputCls}
                  />
                </label>
              </div>

              {/* Editor Rincian Item Penawaran Servis (untuk PDF Penawaran Non-PKP) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setQuoteOpen((v) => !v)}
                    className="text-xs font-semibold text-brand-800 hover:underline"
                  >
                    {quoteOpen ? "▾ Tutup rincian biaya penawaran servis" : "▸ Edit rincian biaya penawaran servis (untuk cetak PDF Non-PKP)"}
                  </button>
                  <span className="text-xs font-bold tabular-nums text-slate-800">Total: {rp(quoteTotal)}</span>
                </div>
                {quoteOpen && (
                  <div className="mt-2.5 flex flex-col gap-2">
                    {quoteItems.map((it, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <input
                          value={it.description}
                          onChange={(e) =>
                            setQuoteItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)),
                            )
                          }
                          placeholder="Uraian jasa / suku cadang"
                          className={`${inputCls} sm:col-span-5`}
                        />
                        <input
                          type="number"
                          min={1}
                          value={it.qty}
                          onChange={(e) =>
                            setQuoteItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, qty: Math.max(1, Number(e.target.value) || 1) } : row)),
                            )
                          }
                          aria-label="Qty"
                          className={`${inputCls} sm:col-span-2`}
                        />
                        <input
                          value={it.unit}
                          onChange={(e) =>
                            setQuoteItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row)),
                            )
                          }
                          placeholder="Satuan"
                          className={`${inputCls} sm:col-span-2`}
                        />
                        <div className="sm:col-span-2">
                          <RupiahInput
                            value={it.unit_price}
                            onChange={(n) =>
                              setQuoteItems((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, unit_price: n } : row)),
                              )
                            }
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setQuoteItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 sm:col-span-1"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setQuoteItems((prev) => [...prev, { description: "", qty: 1, unit: "unit", unit_price: 0 }])
                      }
                      className="self-start text-xs font-semibold text-brand-700 hover:underline"
                    >
                      + Tambah baris biaya
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Diagnosa / Penyebab {(status === "resolved" || status === "closed") && <span className="text-red-600">(wajib)</span>}
              <textarea
                rows={2}
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                placeholder="Hasil diagnosa teknis / penyebab kerusakan"
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Solusi &amp; Tindakan {(status === "resolved" || status === "closed") && <span className="text-red-600">(wajib)</span>}
              <textarea
                rows={2}
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                placeholder="Tindakan perbaikan, penggantian komponen, hasil uji fungsi"
                className={inputCls}
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Catatan serah-terima / log baru (opsional)
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Catat perkembangan terbaru, jadwal kunjungan HSP, atau konfirmasi ke pelanggan…"
              className={inputCls}
            />
          </label>

          <div>
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Menyimpan..." : "Simpan perubahan tiket"}
            </button>
          </div>
          </form>
        </CollapsibleCard>
      )}

      {/* Checklist 4 Cek Awal L1 */}
      <CollapsibleCard
        title={`Checklist 4 Cek Awal L1 (${countPrecheckDone(ticket.precheck)}/4)`}
        titleClassName="text-sm font-semibold text-slate-900"
      >
        <ul className="grid grid-cols-1 gap-1.5 text-xs text-slate-700 sm:grid-cols-2">
          {PRECHECK_ITEMS.map((item) => (
            <li key={item.key} className="flex items-center gap-2">
              <span className={ticket.precheck[item.key] ? "text-brand-700" : "text-slate-400"}>
                {ticket.precheck[item.key] ? "✓" : "○"}
              </span>
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
      </CollapsibleCard>

      {/* Survei Kepuasan (muncul saat Selesai / Ditutup) */}
      {(ticket.status === "resolved" || ticket.status === "closed") && (
        <CollapsibleCard
          title="Survei Kepuasan Pasca Perbaikan"
          titleClassName="text-sm font-semibold text-slate-900"
          bodyClassName="text-xs"
        >
          {ticket.survey_score !== null ? (
            <div>
              <p className="font-bold text-slate-900">
                Skor {ticket.survey_score} / 5{" "}
                {ticket.survey_score >= 4 ? (
                  <span className="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-[11px] text-brand-900">✓ Layak testimoni</span>
                ) : (
                  <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-950">⚠️ Perlu tindak lanjut ≤ 2 HK</span>
                )}
              </p>
              {ticket.survey_benefit && <p className="mt-1 text-slate-700">Manfaat terbesar: {ticket.survey_benefit}</p>}
              {ticket.survey_improve && <p className="mt-0.5 text-slate-700">Perlu diperbaiki: {ticket.survey_improve}</p>}
            </div>
          ) : canManage ? (
            <div>
              <button
                type="button"
                onClick={() => setSurveyOpen((v) => !v)}
                className="font-semibold text-brand-700 hover:underline"
              >
                {surveyOpen ? "Batal" : "+ Catat survei kepuasan (skor 1–5)"}
              </button>
              {surveyOpen && (
                <form onSubmit={handleSaveSurvey} className="mt-2.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-700">Skor:</span>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setScore(n)}
                        className={`h-8 w-8 rounded-lg text-xs font-bold ${
                          score === n ? "bg-brand-700 text-white" : "border border-slate-300 bg-white text-slate-700"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <input
                    value={benefit}
                    onChange={(e) => setBenefit(e.target.value)}
                    placeholder="Manfaat terbesar yang dirasakan customer"
                    className={inputCls}
                  />
                  <input
                    value={improve}
                    onChange={(e) => setImprove(e.target.value)}
                    placeholder="Hal yang perlu diperbaiki Crustea"
                    className={inputCls}
                  />
                  <button
                    type="submit"
                    disabled={pending}
                    className="self-start rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
                  >
                    Simpan survei
                  </button>
                </form>
              )}
            </div>
          ) : (
            <p className="text-slate-500">Belum ada survei kepuasan.</p>
          )}
        </CollapsibleCard>
      )}

      {/* Riwayat Tiket */}
      <CollapsibleCard title={`Riwayat Tiket (${events.length})`}>
        {events.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada catatan riwayat.</p>
        ) : (
          <ol className="flex flex-col pt-1">
            {[...events].reverse().map((ev) => (
              <li key={ev.id} className="relative border-l-2 border-slate-200 pb-4 pl-4 text-xs last:pb-0">
                <span
                  className={`absolute -left-[7px] top-1 h-3 w-3 rounded-full ring-2 ring-white ${
                    ev.action === "vendor_update"
                      ? "bg-amber-500"
                      : ev.action === "escalate"
                        ? "bg-red-500"
                        : "bg-brand-600"
                  }`}
                />
                <p className="text-slate-800">
                  <span className="font-semibold">
                    {ev.action === "vendor_update" ? "Vendor Eksternal (Form Publik)" : ev.actor?.full_name ?? "Sistem"}
                  </span>{" "}
                  <span className="text-slate-400">· {formatDateTime(ev.created_at)}</span>
                </p>
                {ev.note && (
                  <p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-slate-700">{ev.note}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </CollapsibleCard>
    </div>
  );
}
