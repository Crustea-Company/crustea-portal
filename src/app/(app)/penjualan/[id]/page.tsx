import type { Metadata } from "next";
import CollapsibleCard from "@/components/CollapsibleCard";
import CustomerLink, { loadCustomerOf } from "@/components/CustomerLink";
import MentionText from "@/components/MentionText";
import SalesPaymentPanel from "@/components/sales/SalesPaymentPanel";
import { loadActiveMentionPeople } from "@/lib/mentions-server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, formatNumber, todayJakarta } from "@/lib/format";
import { canReviewRequests, isTechOps } from "@/lib/requests";
import {
  LEAD_COLUMNS,
  LEAD_COLUMNS_FULL,
  LEAD_STAGES,
  STAGE_HINT,
  STAGE_LABEL,
  STAGE_STYLE,
  WON_RANK,
  canEditLead,
  commissionOwner,
  daysSince,
  isSalesManager,
  leadSlaStatus,
  stageRank,
  toLead,
  type LeadEvent,
} from "@/lib/sales";
import {
  ORDER_CHANNELS,
  canUpdateLeadOnboarding,
} from "@/lib/sales-order";
import {
  toAfterSalesTicket,
  type AfterSalesTicket,
  type TicketEventRow,
} from "@/lib/after-sales";
import { loadLeadClaims, loadLeadFormProps, loadLeadPayments } from "@/lib/sales-data";
import { canUploadSalesDoc } from "@/lib/sales-docs";
import { canRecordSalesPayment, computeLeadPaymentProgress } from "@/lib/sales-payments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AfterSalesPanel from "./AfterSalesPanel";
import LeadDetailCard from "./LeadDetailCard";
import LeadDocumentsPanel from "./LeadDocumentsPanel";
import OnboardingPanel from "./OnboardingPanel";
import { LeadNoteForm, StagePanel } from "./StagePanel";
import { SHIPMENT_STAGE_LABEL, SHIPMENT_STAGE_STYLE, type ShipmentStage } from "@/lib/shipments";

export const metadata: Metadata = { title: "Detail Lead - Crustea Portal" };

const rp = (n: number) => `Rp${formatNumber(n)}`;

function describe(e: LeadEvent): string {
  switch (e.action) {
    case "create":
      return "Mencatat lead";
    case "stage":
      return `Mengubah tahap menjadi ${e.to_stage ? STAGE_LABEL[e.to_stage] : "-"}`;
    case "note":
      return "Memberi catatan";
    case "complaint":
      return "Mencatat keluhan customer";
  }
}

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  // Jalankan cek karyawan, klaim komisi, dan seluruh data lead secara paralel (hemat 2 ronde latensi Sydney + hapus query ganda products).
  const [meRes, leadRes, eventRes, payments, shipmentRes, customer, mentionPeople, ticketsRes, leadAssetsRes, leadDocs, formProps, claims] = await Promise.all([
    getCurrentEmployee(),
    supabase.from("sales_leads").select(LEAD_COLUMNS_FULL).eq("id", id).maybeSingle(),
    supabase
      .from("sales_lead_events")
      .select("id, action, from_stage, to_stage, note, created_at, actor:employees!sales_lead_events_actor_fkey(full_name)")
      .eq("lead_id", id)
      .order("created_at"),
    loadLeadPayments(supabase, id),
    // Pengiriman alat untuk lead ini (migrasi 036; kosong bila belum dijalankan).
    supabase.from("shipments").select("id, number, stage, ship_date, received_on").eq("lead_id", id).order("number"),
    loadCustomerOf(supabase, "sales_leads", id),
    loadActiveMentionPeople(supabase),
    supabase
      .from("after_sales_tickets")
      .select(
        "*, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name, device_uid)",
      )
      .eq("lead_id", id)
      .order("opened_at", { ascending: false }),
    supabase.from("assets").select("id, code, name").eq("lead_id", id).neq("status", "disposed").order("name"),
    loadModuleAttachments(supabase, { module: "sales_lead", recordIds: [id] }),
    loadLeadFormProps(supabase),
    loadLeadClaims(supabase, [id]),
  ]);
  const me = meRes!;
  const migration111Ready = !(ticketsRes.error && ticketsRes.error.code === "42P01");
  const unwrap = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null));
  const tickets: AfterSalesTicket[] = !ticketsRes.error
    ? ((ticketsRes.data ?? []) as unknown as Record<string, unknown>[]).map(toAfterSalesTicket)
    : [];
  const leadAssets = (leadAssetsRes.data ?? []) as { id: string; code: string | null; name: string }[];
  const eventsByTicket: Record<string, TicketEventRow[]> = {};
  const attachmentsByTicket: Record<string, import("@/lib/module-attachments").ModuleAttachmentRow[]> = {};
  if (tickets.length > 0) {
    const ticketIds = tickets.map((t) => t.id);
    const [{ data: evRows }, tkAtts] = await Promise.all([
      supabase
        .from("after_sales_ticket_events")
        .select("id, ticket_id, action, note, created_at, actor:employees!after_sales_ticket_events_actor_fkey(full_name)")
        .in("ticket_id", ticketIds)
        .order("created_at"),
      loadModuleAttachments(supabase, { module: "after_sales_ticket", recordIds: ticketIds }),
    ]);
    for (const rawEv of (evRows ?? []) as unknown as Record<string, unknown>[]) {
      const tid = String(rawEv.ticket_id);
      const list = eventsByTicket[tid] ?? [];
      list.push({
        id: Number(rawEv.id),
        ticket_id: tid,
        action: rawEv.action as TicketEventRow["action"],
        note: (rawEv.note as string | null) ?? null,
        created_at: String(rawEv.created_at),
        actor: unwrap<{ full_name: string }>(rawEv.actor),
      });
      eventsByTicket[tid] = list;
    }
    for (const att of tkAtts) {
      const list = attachmentsByTicket[att.record_id] ?? [];
      list.push(att);
      attachmentsByTicket[att.record_id] = list;
    }
  }
  const shipments = (shipmentRes.data ?? []) as {
    id: string;
    number: string;
    stage: ShipmentStage;
    ship_date: string | null;
    received_on: string | null;
  }[];

  let rawLead: Record<string, unknown> | null = leadRes.data as Record<string, unknown> | null;
  let migration110Ready = true;
  if (leadRes.error && leadRes.error.code === "42703") {
    migration110Ready = false;
    const legacy = await supabase.from("sales_leads").select(LEAD_COLUMNS).eq("id", id).maybeSingle();
    rawLead = legacy.data as Record<string, unknown> | null;
  }
  if (!rawLead) notFound();
  const lead = toLead(rawLead);
  const channelInfo = ORDER_CHANNELS[lead.order_channel];
  const showOnboarding = Boolean(lead.installed_on || lead.stage === "installed" || lead.stage === "feedback");
  const events = (eventRes.data ?? []) as unknown as LeadEvent[];
  const productNames = Object.fromEntries(formProps.products.map((p) => [p.code, p.name]));
  const paymentProg = computeLeadPaymentProgress(lead, payments);
  const today = todayJakarta();

  const manager = isSalesManager(me);
  const own = lead.sales_id === me.id || manager;
  const canUploadDocs = canUploadSalesDoc(me, lead);
  const uploaderNames = Object.fromEntries(mentionPeople.map((p) => [p.id, p.full_name]));
  const closed = lead.stage !== "lost" && stageRank(lead.stage) >= WON_RANK;
  const canClaim = closed && claims.length === 0 && commissionOwner(lead) === me.id;
  // Hanya tampilkan arsip keluhan lawas dari sebelum sistem Tiket After Sales (yang bukan diawali "[TK-").
  const legacyComplaints = events.filter(
    (e) => e.action === "complaint" && !(e.note ?? "").trim().startsWith("[TK-"),
  );
  const rank = stageRank(lead.stage);
  const quotationSla = leadSlaStatus(lead.stage, lead.stage_since);
  const installedUnpaid = (lead.stage === "work_order" || lead.stage === "installed" || lead.stage === "feedback") && !lead.paid_on;
  const receivedWhileDp = lead.stage === "won" && shipments.some((s) => s.stage === "received" || s.stage === "done");

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <span className="font-mono font-semibold text-slate-700">{lead.number}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STAGE_STYLE[lead.stage]}`}>{STAGE_LABEL[lead.stage]}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${channelInfo.badgeStyle}`}>
            {channelInfo.shortLabel}
          </span>
          {quotationSla && (
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                quotationSla.overdue ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"
              }`}
            >
              {quotationSla.label}
            </span>
          )}
          <span>· {daysSince(lead.stage_since)} hari di tahap ini</span>
        </div>
        <h1 className="text-xl font-bold text-slate-900">{lead.customer}</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-900">
            <span>
              {channelInfo.ownerRole.trim().toLowerCase() === "order owner" ? "Order Owner:" : `Order Owner (${channelInfo.ownerRole}):`}
            </span>
            <span>{lead.sales?.full_name ?? "-"}</span>
          </span>
          {lead.project && (
            <Link
              href={`/projects/${lead.project.id}`}
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-semibold text-sky-900 hover:bg-sky-100"
            >
              <span>Proyek {lead.project.number} · {lead.project.name} →</span>
            </Link>
          )}
        </div>
        <CustomerLink customer={customer} />
        <p className="text-2xl font-bold text-brand-800">{rp(lead.value)}</p>
        {STAGE_HINT[lead.stage] && <p className="text-sm text-slate-600">{STAGE_HINT[lead.stage]}</p>}
      </div>

      {(receivedWhileDp || installedUnpaid) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
          <p className="font-semibold">
            {installedUnpaid
              ? "Instalasi diproses / sudah terpasang (BAST) — pembayaran belum lunas"
              : "Barang sudah diterima customer — lanjutkan pelunasan"}
          </p>
          <p className="mt-0.5 text-xs text-amber-900">
            {installedUnpaid
              ? "Order ini sedang dalam work order atau sudah terpasang dengan status DP / belum lunas. Order Owner dapat menagih pelunasan agar Finance menandai Lunas (tanpa memundurkan tahap instalasi)."
              : "Pengiriman untuk pesanan ini sudah diterima customer, sementara status pembayaran masih DP / belum lunas. Sales dapat mengonfirmasi ke customer & meminta bukti pelunasan agar Finance menandai Lunas."}
          </p>
        </div>
      )}

      {lead.stage === "lost" && lead.lost_reason && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <p className="font-semibold">Alasan gagal:</p>
          <p className="whitespace-pre-wrap">{lead.lost_reason}</p>
        </div>
      )}

      {/* Langkah pipeline */}
      <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Progres tahap pipeline">
        {LEAD_STAGES.map((s, i) => {
          const reached = lead.stage !== "lost" && i <= rank;
          const stepLabel = `Tahap ${i + 1}: ${STAGE_LABEL[s]}`;
          return (
            <li
              key={s}
              title={stepLabel}
              aria-label={stepLabel}
              className={`h-2 min-w-6 flex-1 rounded-full ${reached ? "anim-bar-grow bg-brand-600" : "bg-slate-200"}`}
              style={reached ? { animationDelay: `${i * 35}ms`, animationFillMode: "backwards" } : undefined}
            />
          );
        })}
      </ol>

      <LeadDetailCard
        lead={lead}
        meId={me.id}
        today={today}
        canEdit={canEditLead(me, lead)}
        canClaim={canClaim}
        closed={closed}
        claims={claims}
        paidAmount={paymentProg.paidAmount}
        remainingAmount={paymentProg.remainingAmount}
        productNames={productNames}
        formProps={formProps}
      />

      {showOnboarding && (
        <OnboardingPanel
          leadId={lead.id}
          installedOn={lead.installed_on}
          initialChecks={lead.onboarding_checks}
          today={today}
          canUpdate={canUpdateLeadOnboarding(me, lead)}
          migrationReady={migration110Ready}
        />
      )}

      <SalesPaymentPanel
        leadId={lead.id}
        leadNumber={lead.number}
        customer={lead.customer}
        stage={lead.stage}
        totalValue={lead.value}
        paidOn={lead.paid_on}
        payments={payments}
        today={today}
        canRecord={canRecordSalesPayment(me)}
        canMarkPaid={canReviewRequests(me)}
      />

      <AfterSalesPanel
        leadId={lead.id}
        leadSalesId={lead.sales_id}
        defaultProgramLabel={
          lead.order_channel === "p4g"
            ? "Program P4G"
            : lead.project
              ? `${lead.project.number} · ${lead.project.name}`
              : lead.order_channel === "csr_grant"
                ? "Program CSR / Proyek"
                : ""
        }
        me={me}
        today={today}
        tickets={tickets}
        eventsByTicket={eventsByTicket}
        attachmentsByTicket={attachmentsByTicket}
        assets={leadAssets}
        techPeople={mentionPeople.map((p) => ({ id: p.id, full_name: p.full_name }))}
        migrationReady={migration111Ready}
      />

      {legacyComplaints.length > 0 && (
        <CollapsibleCard
          title={`Arsip keluhan lama (${legacyComplaints.length})`}
          tone="orange"
          titleClassName="text-sm font-semibold text-orange-900"
        >
          <ul className="flex flex-col gap-2 text-xs text-orange-900 sm:text-sm">
            {legacyComplaints.map((c) => (
              <li key={c.id}>
                <span className="font-medium">{formatDateTime(c.created_at)}</span> · {c.actor?.full_name ?? "-"}: {c.note}
              </li>
            ))}
          </ul>
        </CollapsibleCard>
      )}

      {(shipments.length > 0 || (closed && !shipmentRes.error)) && (
        <CollapsibleCard
          title="Pengiriman alat"
          bodyClassName="flex flex-col gap-2"
          actions={
            <Link href={`/pengiriman/baru?lead=${lead.id}`} className="text-sm font-medium text-brand-700 hover:underline">
              + Buat pengiriman
            </Link>
          }
        >
          {shipments.length === 0 ? (
            <p className="text-sm text-slate-500">Belum ada pengiriman untuk penjualan ini.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-slate-100 text-sm">
              {shipments.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/pengiriman/${s.id}`} className="font-semibold text-brand-700 hover:underline">
                    {s.number}
                  </Link>
                  <span className="text-xs text-slate-500">
                    {s.received_on ? `diterima ${formatDate(s.received_on)}` : s.ship_date ? `kirim ${formatDate(s.ship_date)}` : ""}
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${SHIPMENT_STAGE_STYLE[s.stage]}`}>
                    {SHIPMENT_STAGE_LABEL[s.stage]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleCard>
      )}

      <LeadDocumentsPanel
        leadId={lead.id}
        leadNumber={lead.number}
        leadDate={lead.lead_date}
        customer={lead.customer}
        stage={lead.stage}
        closedOn={lead.closed_on}
        paidOn={lead.paid_on}
        today={today}
        me={me}
        canUpload={canUploadDocs}
        attachments={leadDocs}
        uploaderNames={uploaderNames}
      />

      <StagePanel
        key={`${lead.stage}-${lead.paid_on ?? ""}`}
        id={lead.id}
        leadNumber={lead.number}
        leadDate={lead.lead_date}
        customer={lead.customer}
        employeeId={me.id}
        canUploadDocs={canUploadDocs}
        stage={lead.stage}
        stageSince={lead.stage_since}
        today={today}
        own={own}
        manager={manager}
        finance={canReviewRequests(me)}
        techops={isTechOps(me)}
        paidOn={lead.paid_on}
        paidAmount={paymentProg.paidAmount}
        remainingAmount={paymentProg.remainingAmount}
      />

      <CollapsibleCard title="Riwayat" bodyClassName="flex flex-col gap-3">
        <ol className="flex flex-col">
          {[...events].reverse().map((e) => (
            <li key={e.id} className="relative border-l-2 border-slate-200 pb-4 pl-4 last:pb-0">
              <span
                className={`absolute -left-[7px] top-1 h-3 w-3 rounded-full ring-2 ring-white ${
                  e.action === "complaint" ? "bg-orange-500" : e.action === "note" ? "bg-logo-lime" : "bg-brand-600"
                }`}
              />
              <p className="text-sm text-slate-800">
                <span className="font-semibold">{e.actor?.full_name ?? "Sistem"}</span> · {describe(e)}
              </p>
              <p className="text-xs text-slate-500">{formatDateTime(e.created_at)}</p>
              {e.note && (
                <MentionText
                  text={e.note}
                  people={mentionPeople}
                  className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"
                />
              )}
            </li>
          ))}
        </ol>
        <LeadNoteForm id={lead.id} employeeId={me.id} mentionPeople={mentionPeople} />
      </CollapsibleCard>

      <Link href="/penjualan" className="text-sm font-medium text-brand-700 hover:underline">
        ← Pipeline penjualan
      </Link>
    </main>
  );
}
