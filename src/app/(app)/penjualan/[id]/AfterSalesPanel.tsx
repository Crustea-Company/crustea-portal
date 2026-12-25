"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  PRECHECK_ITEMS,
  TICKET_LEVELS,
  TICKET_PRIORITIES,
  TICKET_SLA_CATEGORIES,
  TICKET_STATUSES,
  WARRANTY_DECISIONS,
  canManageTicket,
  computeTicketSlaDue,
  countPrecheckDone,
  ticketSlaAlertOf,
  type AfterSalesTicket,
  type TicketEventRow,
  type TicketLevel,
  type TicketPrecheck,
  type TicketPriority,
  type TicketSlaCategory,
  type TicketStatus,
  type WarrantyDecision,
} from "@/lib/after-sales";
import {
  formItemsToModuleAttachments,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import {
  createAfterSalesTicket,
  saveTicketSurvey,
  updateAfterSalesTicket,
} from "../ticket-actions";

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

// Panel Tiket After Sales langsung di halaman detail Lead (/penjualan/[id]#after-sales).
export default function AfterSalesPanel({
  leadId,
  leadSalesId,
  defaultProgramLabel,
  me,
  today,
  tickets,
  eventsByTicket,
  attachmentsByTicket = {},
  assets,
  techPeople,
  migrationReady,
}: {
  leadId: string;
  leadSalesId: string;
  defaultProgramLabel: string;
  me: { id: string; app_role: string; dept_code: string | null };
  today: string;
  tickets: AfterSalesTicket[];
  eventsByTicket: Record<string, TicketEventRow[]>;
  attachmentsByTicket?: Record<string, ModuleAttachmentRow[]>;
  assets: { id: string; code: string | null; name: string }[];
  techPeople: { id: string; full_name: string }[];
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [formOpen, setFormOpen] = useState(false);
  const [priority, setPriority] = useState<TicketPriority>("p2");
  const [slaCategory, setSlaCategory] = useState<TicketSlaCategory>("non_plts");
  const [warrantyDecision, setWarrantyDecision] = useState<WarrantyDecision>("pending");
  const [vendorName, setVendorName] = useState("");
  const [woNumber, setWoNumber] = useState("");
  const [title, setTitle] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [assetId, setAssetId] = useState("");
  const [programLabel, setProgramLabel] = useState(defaultProgramLabel);
  const [precheck, setPrecheck] = useState<TicketPrecheck>({});
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const openSatisfactionFollowUp = (ticketNumber: string) => {
    setPriority("p2");
    setTitle(`Tindak lanjut kepuasan pasca ${ticketNumber}`);
    setSymptoms("Skor survei kepuasan ≤ 3. Perlu ditindaklanjuti bersama Tim Teknologi dalam ≤ 2 HK lalu survei diulang.");
    setPrecheck({});
    setFormOpen(true);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    setError(null);
    startTransition(async () => {
      const slaDueOn = computeTicketSlaDue({
        slaCategory,
        warrantyDecision,
        servicePaidAt: null,
        baseDate: today,
      });
      const res = await createAfterSalesTicket({
        leadId,
        priority,
        title,
        symptoms,
        precheck,
        assetId: assetId || undefined,
        programLabel,
        slaCategory,
        warrantyDecision,
        vendorName,
        woNumber,
        slaDueOn: slaDueOn ?? undefined,
        attachments: formItemsToModuleAttachments(attachments),
      });
      if (!res.ok) return setError(res.message);
      setTitle("");
      setSymptoms("");
      setPrecheck({});
      setAssetId("");
      setVendorName("");
      setWoNumber("");
      setAttachments([]);
      setFormOpen(false);
      router.refresh();
    });
  };

  const openCount = tickets.filter((t) => t.status !== "closed").length;

  return (
    <section
      id="after-sales"
      className="scroll-mt-24 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-slate-900">Tiket After Sales &amp; Kendala</h2>
            {openCount > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                {openCount} terbuka
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Satu pintu lewat Order Owner · Prioritas P1/P2/P3 · Eskalasi L1 → L2 → L3.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/penjualan/tiket" className="text-xs font-medium text-brand-700 hover:underline">
            Semua tiket →
          </Link>
          {migrationReady && (
            <button
              type="button"
              onClick={() => setFormOpen((v) => !v)}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              {formOpen ? "Tutup form" : "+ Buka tiket"}
            </button>
          )}
        </div>
      </div>

      {!migrationReady && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Jalankan migrasi <code>111_sop_pengiriman_aset_dan_after_sales.sql</code> di Supabase untuk mengaktifkan Tiket After Sales.
        </p>
      )}

      {/* Form buka tiket baru */}
      {formOpen && migrationReady && (
        <form onSubmit={handleCreate} className="flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/30 p-3.5">
          <div>
            <p className="mb-1.5 text-xs font-bold text-slate-700">1. Pilih Prioritas Tiket</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(["p1", "p2", "p3"] as TicketPriority[]).map((p) => {
                const info = TICKET_PRIORITIES[p];
                const active = priority === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={`rounded-xl border p-2.5 text-left transition-all ${
                      active ? `${info.cardStyle} ring-2 ring-brand-600/40` : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${info.badgeStyle}`}>
                      {info.label}
                    </span>
                    <p className="mt-1 text-[11px] font-semibold text-slate-800">{info.slaShort}</p>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-slate-600">{TICKET_PRIORITIES[priority].examples}</p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
              Ringkasan keluhan / gejala
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="mis. EBII offline sejak pagi / Aerator tidak berputar"
                className={inputCls}
              />
            </label>

            {assets.length > 0 && (
              <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <span>Perangkat terkait (opsional)</span>
                <SearchableSelect
                  value={assetId}
                  onChange={setAssetId}
                  ariaLabel="Perangkat terkait"
                  searchPlaceholder="Cari perangkat…"
                  className={inputCls}
                  options={[
                    { value: "", label: "Belum dipilih" },
                    ...assets.map((a) => ({ value: a.id, label: `${a.code ? `${a.code} · ` : ""}${a.name}` })),
                  ]}
                />
              </div>
            )}

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Label program (opsional)
              <input
                value={programLabel}
                onChange={(e) => setProgramLabel(e.target.value)}
                placeholder="mis. Program P4G / CSR ..."
                className={inputCls}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
              Kronologi &amp; detail gejala
              <textarea
                rows={2}
                value={symptoms}
                onChange={(e) => setSymptoms(e.target.value)}
                placeholder="Kapan mulai terjadi, tanda-tanda di alat/dashboard..."
                className={inputCls}
              />
            </label>

            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Kategori SLA</span>
              <SearchableSelect
                value={slaCategory}
                onChange={(v) => setSlaCategory(v as TicketSlaCategory)}
                searchable={false}
                ariaLabel="Kategori SLA"
                className={inputCls}
                options={(Object.entries(TICKET_SLA_CATEGORIES) as [TicketSlaCategory, { label: string }][]).map(
                  ([k, v]) => ({ value: k, label: v.label }),
                )}
              />
            </div>

            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Status Garansi</span>
              <SearchableSelect
                value={warrantyDecision}
                onChange={(v) => setWarrantyDecision(v as WarrantyDecision)}
                searchable={false}
                ariaLabel="Status garansi"
                className={inputCls}
                options={(Object.entries(WARRANTY_DECISIONS) as [WarrantyDecision, { label: string }][]).map(
                  ([k, v]) => ({ value: k, label: v.label }),
                )}
              />
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Vendor pelaksana (opsional)
              <input
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                placeholder="mis. HSP / Tim TechOps"
                className={inputCls}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Nomor WO (opsional)
              <input
                value={woNumber}
                onChange={(e) => setWoNumber(e.target.value)}
                placeholder="mis. WO-2026-014"
                className={inputCls}
              />
            </label>

            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
              <span>Lampiran foto / video / WO / dokumen (opsional)</span>
              <FileOrLinkInput
                compact
                items={attachments}
                onChange={setAttachments}
                onUploadingChange={setUploading}
                uploadContext={{ module: "after_sales_ticket", purpose: "ticket", employeeId: me.id }}
              />
            </div>
          </div>

          {/* Checklist 4 langkah cek awal sebelum kirim teknisi */}
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs font-bold text-slate-800">
              2. Checklist 4 Cek Awal L1 (lakukan lewat telepon sebelum kirim teknisi)
            </p>
            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {PRECHECK_ITEMS.map((item) => (
                <label key={item.key} className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(precheck[item.key])}
                    onChange={(e) => setPrecheck((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 accent-brand-700"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-amber-900">
              Jika paket data habis, cukup perpanjang tanpa perlu kunjungan teknisi lapangan.
            </p>
          </div>

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={pending || uploading}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Membuka tiket..." : uploading ? "Menunggu unggahan..." : `Buka tiket ${TICKET_PRIORITIES[priority].code}`}
            </button>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Daftar tiket */}
      {tickets.length === 0 ? (
        <p className="text-sm text-slate-500">Belum ada tiket after sales untuk customer ini.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {tickets.map((t) => (
            <TicketCard
              key={t.id}
              ticket={t}
              today={today}
              events={eventsByTicket[t.id] ?? []}
              attachments={attachmentsByTicket[t.id] ?? []}
              canManage={canManageTicket(me, t, leadSalesId)}
              techPeople={techPeople}
              onRequestSatisfactionTicket={() => openSatisfactionFollowUp(t.number)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function TicketCard({
  ticket,
  today,
  events,
  attachments,
  canManage,
  techPeople,
  onRequestSatisfactionTicket,
}: {
  ticket: AfterSalesTicket;
  today: string;
  events: TicketEventRow[];
  attachments: ModuleAttachmentRow[];
  canManage: boolean;
  techPeople: { id: string; full_name: string }[];
  onRequestSatisfactionTicket: () => void;
}) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [status, setStatus] = useState<TicketStatus>(ticket.status);
  const [level, setLevel] = useState<TicketLevel>(ticket.level);
  const [assignedTo, setAssignedTo] = useState(ticket.assigned_to ?? "");
  const [rootCause, setRootCause] = useState(ticket.root_cause ?? "");
  const [resolution, setResolution] = useState(ticket.resolution ?? "");
  const [note, setNote] = useState("");
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [score, setScore] = useState<number>(ticket.survey_score ?? 5);
  const [benefit, setBenefit] = useState(ticket.survey_benefit ?? "");
  const [improve, setImprove] = useState(ticket.survey_improve ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const prio = TICKET_PRIORITIES[ticket.priority];
  const lvl = TICKET_LEVELS[ticket.level];
  const st = TICKET_STATUSES[ticket.status];
  const slaCat = TICKET_SLA_CATEGORIES[ticket.sla_category];
  const slaAlert = ticketSlaAlertOf(ticket, today);
  const warranty = WARRANTY_DECISIONS[ticket.warranty_decision];
  const precheckCount = countPrecheckDone(ticket.precheck);

  const handleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await updateAfterSalesTicket({
        ticketId: ticket.id,
        leadId: ticket.lead_id,
        status,
        level,
        assignedTo: assignedTo || undefined,
        rootCause,
        resolution,
        note,
      });
      if (!res.ok) return setError(res.message);
      setNote("");
      setEditOpen(false);
      router.refresh();
    });
  };

  const quickEscalateL3 = () => {
    const reason = window.prompt("Alasan eskalasi ke Head of Tech & Ops (L3)? (mis. lewat SLA / perlu ganti unit / klaim vendor)");
    if (reason === null) return;
    setError(null);
    startTransition(async () => {
      const res = await updateAfterSalesTicket({
        ticketId: ticket.id,
        leadId: ticket.lead_id,
        level: "l3",
        status: ticket.status === "new" ? "in_progress" : ticket.status,
        note: reason.trim() || "Dieskalasi ke Head of Tech & Ops (L3).",
      });
      if (!res.ok) return setError(res.message);
      router.refresh();
    });
  };

  const handleSurvey = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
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
      router.refresh();
    });
  };

  return (
    <article className={`rounded-xl border p-3.5 ${ticket.status === "closed" ? "border-slate-200 bg-slate-50/50" : prio.cardStyle}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-slate-700">{ticket.number}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${prio.badgeStyle}`}>{prio.label}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${lvl.style}`}>{lvl.label}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>{st.label}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${slaCat.badgeStyle}`}>{slaCat.shortLabel}</span>
            {slaAlert.state !== "none" && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${slaAlert.badgeStyle}`}>{slaAlert.label}</span>
            )}
            {ticket.warranty_decision !== "pending" && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${warranty.style}`}>{warranty.shortLabel}</span>
            )}
            {ticket.program_label && (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                {ticket.program_label}
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-sm font-bold text-slate-900">{ticket.title}</h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Dibuka {formatDateTime(ticket.opened_at)}
            {ticket.opener ? ` oleh ${ticket.opener.full_name}` : ""}
            {ticket.assignee ? ` · PIC: ${ticket.assignee.full_name}` : ""}
            {ticket.asset ? ` · Alat: ${ticket.asset.name}` : ""}
            {ticket.vendor_name ? ` · Vendor: ${ticket.vendor_name}` : ""}
            {ticket.wo_number ? ` · WO: ${ticket.wo_number}` : ""}
            {ticket.sla_due_on ? ` · SLA s/d ${formatDate(ticket.sla_due_on)}` : ""}
            {` · Cek awal L1: ${precheckCount}/4`}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Link
            href={`/penjualan/tiket/${ticket.id}`}
            className="rounded-lg bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800"
          >
            Detail, PDF &amp; Vendor →
          </Link>
          {canManage && ticket.status !== "closed" && ticket.level !== "l3" && (
            <button
              type="button"
              disabled={pending}
              onClick={quickEscalateL3}
              className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              ⬆️ Eskalasi L3
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setEditOpen((v) => !v)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {editOpen ? "Tutup" : "Update cepat"}
            </button>
          )}
        </div>
      </div>

      {ticket.symptoms && (
        <p className="mt-2 whitespace-pre-wrap rounded-lg bg-white/80 px-3 py-2 text-xs text-slate-700">{ticket.symptoms}</p>
      )}

      {attachments.length > 0 && (
        <div className="mt-2">
          <ModuleAttachmentList attachments={attachments} compact />
        </div>
      )}

      {(ticket.root_cause || ticket.resolution) && (
        <div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-brand-200/70 bg-white px-3 py-2 text-xs sm:grid-cols-2">
          <div>
            <p className="font-semibold text-slate-500">Penyebab</p>
            <p className="mt-0.5 text-slate-900">{ticket.root_cause || "-"}</p>
          </div>
          <div>
            <p className="font-semibold text-slate-500">Solusi &amp; tindakan</p>
            <p className="mt-0.5 text-slate-900">{ticket.resolution || "-"}</p>
          </div>
        </div>
      )}

      {/* Hasil / tombol Survei Kepuasan 3 Pertanyaan (muncul saat Selesai atau Ditutup) */}
      {(ticket.status === "resolved" || ticket.status === "closed") && (
        <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
          {ticket.survey_score !== null ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-slate-900">
                  Survei Kepuasan: Skor {ticket.survey_score} / 5{" "}
                  {ticket.survey_score >= 4 ? (
                    <span className="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-[11px] text-brand-900">
                      ✓ Layak testimoni
                    </span>
                  ) : (
                    <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-950">
                      ⚠️ Tindak lanjut ≤ 2 HK (jangan minta testimoni dulu)
                    </span>
                  )}
                </p>
                {ticket.survey_benefit && <p className="mt-1 text-slate-700">Manfaat terbesar: {ticket.survey_benefit}</p>}
                {ticket.survey_improve && <p className="mt-0.5 text-slate-700">Perlu diperbaiki: {ticket.survey_improve}</p>}
              </div>
              {ticket.survey_score <= 3 && (
                <button
                  type="button"
                  onClick={onRequestSatisfactionTicket}
                  className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600"
                >
                  + Buka Tiket P2 Kepuasan
                </button>
              )}
            </div>
          ) : canManage ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-600">Belum ada survei kepuasan pasca perbaikan (3 pertanyaan, skor 1–5).</span>
              <button
                type="button"
                onClick={() => setSurveyOpen((v) => !v)}
                className="font-semibold text-brand-700 hover:underline"
              >
                {surveyOpen ? "Batal" : "+ Catat survei kepuasan"}
              </button>
            </div>
          ) : null}

          {surveyOpen && (
            <form onSubmit={handleSurvey} className="mt-2.5 flex flex-col gap-2 border-t border-slate-100 pt-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-700">Skor kepuasan (1–5):</span>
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
                placeholder="Pertanyaan 2: Manfaat terbesar yang dirasakan customer"
                className={inputCls}
              />
              <input
                value={improve}
                onChange={(e) => setImprove(e.target.value)}
                placeholder="Pertanyaan 3: Hal yang perlu diperbaiki Crustea"
                className={inputCls}
              />
              <button
                type="submit"
                disabled={pending}
                className="self-start rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                {pending ? "Menyimpan..." : "Simpan survei"}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Form update status / eskalasi / penyebab & solusi */}
      {editOpen && (
        <form onSubmit={handleUpdate} className="mt-3 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Status</span>
              <SearchableSelect
                value={status}
                onChange={(v) => setStatus(v as TicketStatus)}
                searchable={false}
                ariaLabel="Status"
                className={inputCls}
                options={(Object.entries(TICKET_STATUSES) as [TicketStatus, { label: string }][]).map(([k, v]) => ({
                  value: k,
                  label: v.label,
                }))}
              />
            </div>
            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Level penanganan</span>
              <SearchableSelect
                value={level}
                onChange={(v) => setLevel(v as TicketLevel)}
                searchable={false}
                ariaLabel="Level penanganan"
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
                searchPlaceholder="Cari PIC…"
                className={inputCls}
                options={[
                  { value: "", label: "Belum ditetapkan" },
                  ...techPeople.map((p) => ({ value: p.id, label: p.full_name })),
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Penyebab {(status === "resolved" || status === "closed") && <span className="text-red-600">(wajib)</span>}
              <input
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                placeholder="mis. Paket data SIM habis / konektor kendor"
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Solusi &amp; tindakan {(status === "resolved" || status === "closed") && <span className="text-red-600">(wajib)</span>}
              <input
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                placeholder="mis. Kuota diperpanjang & sensor online kembali"
                className={inputCls}
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Catatan serah-terima antar tim (opsional)
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Hasil diagnosis L2, jadwal kunjungan teknisi, atau pesan ke Order Owner..."
              className={inputCls}
            />
          </label>

          {error && <p className="text-xs font-medium text-red-700">{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Menyimpan..." : "Simpan update"}
            </button>
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {error && !editOpen && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}

      {/* Riwayat singkat tiket */}
      {events.length > 0 && (
        <details className="mt-2.5 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-600 hover:text-slate-900">
            Riwayat tiket ({events.length} catatan)
          </summary>
          <ul className="mt-1.5 flex flex-col gap-1.5 border-l-2 border-slate-200 pl-3">
            {events.map((ev) => (
              <li key={ev.id} className="text-slate-700">
                <span className="font-semibold">{ev.actor?.full_name ?? "Sistem"}</span>{" "}
                <span className="text-slate-400">· {formatDateTime(ev.created_at)}</span>
                {ev.note && <p className="whitespace-pre-wrap text-slate-600">{ev.note}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
