import type { Metadata } from "next";
import CustomerLink, { loadCustomerOf } from "@/components/CustomerLink";
import MentionText from "@/components/MentionText";
import SalesPaymentPanel from "@/components/sales/SalesPaymentPanel";
import { loadActiveMentionPeople } from "@/lib/mentions-server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, formatNumber, todayJakarta } from "@/lib/format";
import { canReviewRequests, isTechOps, statusLabel, type RequestStatus } from "@/lib/requests";
import {
  LEAD_COLUMNS,
  LEAD_COLUMNS_FULL,
  LEAD_SOURCES,
  LEAD_STAGES,
  STAGE_HINT,
  STAGE_LABEL,
  STAGE_STYLE,
  WON_RANK,
  canEditLead,
  commissionOwner,
  daysSince,
  isSalesManager,
  itemLabel,
  leadSlaStatus,
  stageRank,
  toLead,
  type LeadEvent,
} from "@/lib/sales";
import {
  DATA_CONSENT_OPTIONS,
  ORDER_CHANNELS,
  canUpdateLeadOnboarding,
  hasPondSpecs,
} from "@/lib/sales-order";
import {
  normalizePrecheck,
  type AfterSalesTicket,
  type TicketEventRow,
} from "@/lib/after-sales";
import { loadLeadClaims, loadLeadPayments } from "@/lib/sales-data";
import { canUploadSalesDoc } from "@/lib/sales-docs";
import { canRecordSalesPayment, computeLeadPaymentProgress } from "@/lib/sales-payments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import AfterSalesPanel from "./AfterSalesPanel";
import LeadDocumentsPanel from "./LeadDocumentsPanel";
import OnboardingPanel from "./OnboardingPanel";
import { LeadNoteForm, StagePanel } from "./StagePanel";
import { SHIPMENT_STAGE_LABEL, SHIPMENT_STAGE_STYLE, type ShipmentStage } from "@/lib/shipments";

export const metadata: Metadata = { title: "Detail Lead - Crustea Portal" };

const rp = (n: number) => `Rp${formatNumber(n)}`;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm text-slate-900">{children}</dd>
    </div>
  );
}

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
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const [leadRes, eventRes, productRes, payments, shipmentRes, customer, mentionPeople, ticketsRes, leadAssetsRes, leadDocs] = await Promise.all([
    supabase.from("sales_leads").select(LEAD_COLUMNS_FULL).eq("id", id).maybeSingle(),
    supabase
      .from("sales_lead_events")
      .select("id, action, from_stage, to_stage, note, created_at, actor:employees!sales_lead_events_actor_fkey(full_name)")
      .eq("lead_id", id)
      .order("created_at"),
    supabase.from("products").select("code, name, valid_from").order("valid_from"),
    loadLeadPayments(supabase, id),
    // Pengiriman alat untuk lead ini (migrasi 036; kosong bila belum dijalankan).
    supabase.from("shipments").select("id, number, stage, ship_date, received_on").eq("lead_id", id).order("number"),
    loadCustomerOf(supabase, "sales_leads", id),
    loadActiveMentionPeople(supabase),
    supabase
      .from("after_sales_tickets")
      .select(
        "id, number, lead_id, asset_id, priority, level, status, program_label, title, symptoms, precheck, opened_by, assigned_to, root_cause, resolution, survey_score, survey_benefit, survey_improve, survey_at, opened_at, updated_at, closed_at, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name)",
      )
      .eq("lead_id", id)
      .order("opened_at", { ascending: false }),
    supabase.from("assets").select("id, code, name").eq("lead_id", id).neq("status", "disposed").order("name"),
    loadModuleAttachments(supabase, { module: "sales_lead", recordIds: [id] }),
  ]);
  const migration111Ready = !(ticketsRes.error && ticketsRes.error.code === "42P01");
  const unwrap = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null));
  const tickets: AfterSalesTicket[] = !ticketsRes.error
    ? ((ticketsRes.data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
        ...(r as unknown as AfterSalesTicket),
        precheck: normalizePrecheck(r.precheck),
        opener: unwrap<{ full_name: string }>(r.opener),
        assignee: unwrap<{ full_name: string }>(r.assignee),
        asset: unwrap<{ id: string; code: string | null; name: string }>(r.asset),
      }))
    : [];
  const leadAssets = (leadAssetsRes.data ?? []) as { id: string; code: string | null; name: string }[];
  const eventsByTicket: Record<string, TicketEventRow[]> = {};
  if (tickets.length > 0) {
    const { data: evRows } = await supabase
      .from("after_sales_ticket_events")
      .select("id, ticket_id, action, note, created_at, actor:employees!after_sales_ticket_events_actor_fkey(full_name)")
      .in("ticket_id", tickets.map((t) => t.id))
      .order("created_at");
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
  const consentInfo = DATA_CONSENT_OPTIONS[lead.data_consent_status];
  const hasSpecs = hasPondSpecs(lead.pond_specs);
  const showOnboarding = Boolean(lead.installed_on || lead.stage === "installed" || lead.stage === "feedback");
  const events = (eventRes.data ?? []) as unknown as LeadEvent[];
  const productName = new Map(((productRes.data ?? []) as { code: string; name: string }[]).map((p) => [p.code, p.name]));
  const claims = await loadLeadClaims(supabase, [lead.id]);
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
            <span>Order Owner ({channelInfo.ownerRole}):</span>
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
      <ol className="flex gap-1 overflow-x-auto pb-1">
        {LEAD_STAGES.map((s, i) => {
          const reached = lead.stage !== "lost" && i <= rank;
          return (
            <li
              key={s}
              title={STAGE_LABEL[s]}
              className={`h-2 min-w-6 flex-1 rounded-full ${reached ? "anim-bar-grow bg-brand-600" : "bg-slate-200"}`}
              style={reached ? { animationDelay: `${i * 35}ms`, animationFillMode: "backwards" } : undefined}
            />
          );
        })}
      </ol>

      <div className="flex flex-wrap gap-2">
        {canEditLead(me, lead) && (
          <Link href={`/penjualan/${lead.id}/ubah`} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Ubah data
          </Link>
        )}
        {canClaim && (
          <Link href={`/pengajuan/komisi/baru?lead=${lead.id}`} className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">
            Buat klaim komisi
          </Link>
        )}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Tanggal lead masuk">{formatDate(lead.lead_date)}</Field>
          <Field label="Sumber & Jalur Order">
            {LEAD_SOURCES[lead.source]} · {channelInfo.label}
          </Field>
          <Field label="Kode referral (asal lead)">
            {lead.referral_code ? `${lead.referral_code} · ${lead.referral?.full_name ?? "-"}` : "Tanpa kode referral"}
          </Field>
          <Field label={`Order Owner (${channelInfo.ownerRole})`}>{lead.sales?.full_name ?? "-"}</Field>
          <Field label="Kontak">{lead.contact || "-"}</Field>
          <Field label="Lokasi">{lead.location || "-"}</Field>
          <Field label="Total unit">{formatNumber(lead.units)}</Field>
          <Field label="Persetujuan data & konten (UU PDP)">
            <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${consentInfo.style}`}>
              {consentInfo.label}
            </span>
            {lead.data_consent_at && <span className="ml-1.5 text-xs text-slate-500">({formatDate(lead.data_consent_at)})</span>}
            {lead.data_consent_note && <span className="mt-1 block text-xs text-slate-600">{lead.data_consent_note}</span>}
          </Field>
          {lead.so_number && <Field label="No. Sales Order / invoice">{lead.so_number}</Field>}
          {lead.closed_on && <Field label="Tanggal closing">{formatDate(lead.closed_on)}</Field>}
          {(closed || paymentProg.paidAmount > 0) && (
            <Field label="Pembayaran">
              {lead.paid_on ? (
                <span className="font-semibold text-brand-800">Lunas {formatDate(lead.paid_on)}</span>
              ) : paymentProg.paidAmount > 0 ? (
                <span className="font-semibold text-amber-800">
                  Masuk DP {rp(paymentProg.paidAmount)} (KPI) · Sisa {rp(paymentProg.remainingAmount)}
                </span>
              ) : (
                <span className="font-semibold text-orange-800">Belum lunas</span>
              )}
            </Field>
          )}
          {lead.installed_on && <Field label="Instalasi & BAST">{formatDate(lead.installed_on)}</Field>}
          {closed && (
            <Field label="Klaim komisi">
              {claims.length
                ? claims.map((c) => `${c.number} · ${statusLabel(c.status as RequestStatus, "commission")} · ${c.requester_name}`).join("\n")
                : "Belum diklaim"}
            </Field>
          )}
        </dl>
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-1.5 pr-2 font-medium">Produk</th>
              <th className="py-1.5 pr-2 text-right font-medium">Unit</th>
              <th className="py-1.5 text-right font-medium">Nilai</th>
            </tr>
          </thead>
          <tbody>
            {lead.items.map((it, i) => (
              <tr key={i} className="border-b border-slate-100">
                <td className="py-1.5 pr-2">{itemLabel(it, lead.notes, productName)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{formatNumber(it.units)}</td>
                <td className="py-1.5 text-right tabular-nums">{it.value ? rp(it.value) : "-"}</td>
              </tr>
            ))}
          </tbody>
          {lead.items.length > 1 && (
            <tfoot>
              <tr className="font-semibold text-slate-900">
                <td className="py-1.5 pr-2">Total</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{formatNumber(lead.units)}</td>
                <td className="py-1.5 text-right tabular-nums">{rp(lead.value)}</td>
              </tr>
            </tfoot>
          )}
        </table>
        {lead.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{lead.notes}</p>}
      </section>

      {/* Data Teknis & Baseline Tambak (SOP Tahap 1 & 2) */}
      {(hasSpecs || canEditLead(me, lead)) && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">Data Teknis &amp; Baseline Tambak</h2>
            {canEditLead(me, lead) && (
              <Link
                href={`/penjualan/${lead.id}/ubah#data-teknis`}
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                {hasSpecs ? "Ubah data teknis →" : "+ Lengkapi data teknis & baseline"}
              </Link>
            )}
          </div>
          {hasSpecs ? (
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {lead.pond_specs.commodity && <Field label="Komoditas">{lead.pond_specs.commodity}</Field>}
              {(lead.pond_specs.pond_count || lead.pond_specs.pond_area_m2) && (
                <Field label="Jumlah & luas kolam">
                  {[lead.pond_specs.pond_count, lead.pond_specs.pond_area_m2].filter(Boolean).join(" · ")}
                </Field>
              )}
              {(lead.pond_specs.power_source || lead.pond_specs.power_capacity) && (
                <Field label="Listrik & kapasitas daya">
                  {[lead.pond_specs.power_source, lead.pond_specs.power_capacity].filter(Boolean).join(" · ")}
                </Field>
              )}
              {lead.pond_specs.signal_quality && <Field label="Kualitas sinyal">{lead.pond_specs.signal_quality}</Field>}
              {lead.pond_specs.baseline_energy && (
                <Field label="Baseline energi pra-pasang">{lead.pond_specs.baseline_energy}</Field>
              )}
              {lead.pond_specs.baseline_production && (
                <Field label="Baseline SR / kematian / panen">{lead.pond_specs.baseline_production}</Field>
              )}
            </dl>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">
              Belum diisi. Lengkapi komoditas, listrik, sinyal, serta baseline energi/panen sebagai acuan cek teknis &amp; pemastian manfaat.
            </p>
          )}
        </section>
      )}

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
        tickets={tickets}
        eventsByTicket={eventsByTicket}
        assets={leadAssets}
        techPeople={mentionPeople.map((p) => ({ id: p.id, full_name: p.full_name }))}
        migrationReady={migration111Ready}
      />

      {legacyComplaints.length > 0 && (
        <section className="rounded-2xl border border-orange-200 bg-orange-50/70 p-4">
          <h2 className="mb-2 text-sm font-semibold text-orange-900">
            Arsip keluhan lama ({legacyComplaints.length})
          </h2>
          <ul className="flex flex-col gap-2 text-xs text-orange-900 sm:text-sm">
            {legacyComplaints.map((c) => (
              <li key={c.id}>
                <span className="font-medium">{formatDateTime(c.created_at)}</span> · {c.actor?.full_name ?? "-"}: {c.note}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(shipments.length > 0 || (closed && !shipmentRes.error)) && (
        <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">Pengiriman alat</h2>
            <Link href={`/pengiriman/baru?lead=${lead.id}`} className="text-sm font-medium text-brand-700 hover:underline">
              + Buat pengiriman
            </Link>
          </div>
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
        </section>
      )}

      <LeadDocumentsPanel
        leadId={lead.id}
        leadNumber={lead.number}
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

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">Riwayat</h2>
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
      </section>

      <Link href="/penjualan" className="text-sm font-medium text-brand-700 hover:underline">
        ← Pipeline penjualan
      </Link>
    </main>
  );
}
