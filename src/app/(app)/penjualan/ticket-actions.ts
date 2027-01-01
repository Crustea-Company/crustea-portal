"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  canManageTicket,
  normalizeServiceQuoteItems,
  sumServiceQuoteItems,
  type ManufacturerClaimStatus,
  type ServiceQuoteItem,
  type ServiceQuoteStatus,
  type TicketLevel,
  type TicketPrecheck,
  type TicketPriority,
  type TicketSlaCategory,
  type TicketStatus,
  type WarrantyDecision,
} from "@/lib/after-sales";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import { precheckModuleAttachments, syncModuleAttachments } from "@/lib/module-attachments-server";

type ActionResult = { ok: true; id?: string } | { ok: false; message: string };

function revalidateTickets(opts?: {
  ticketId?: string;
  leadId?: string | null;
  assetId?: string | null;
  customerId?: string | null;
}) {
  revalidatePath("/penjualan/tiket");
  revalidatePath("/penjualan");
  revalidatePath("/pelanggan");
  revalidatePath("/aset");
  revalidatePath("/");
  if (opts?.ticketId) revalidatePath(`/penjualan/tiket/${opts.ticketId}`);
  if (opts?.leadId) revalidatePath(`/penjualan/${opts.leadId}`);
  if (opts?.assetId) revalidatePath(`/aset/${opts.assetId}`);
  if (opts?.customerId) revalidatePath(`/pelanggan/${opts.customerId}`);
}

export async function createAfterSalesTicket(input: {
  leadId?: string | null;
  assetId?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  priority: TicketPriority;
  title: string;
  symptoms: string;
  precheck: TicketPrecheck;
  programLabel?: string;
  slaCategory?: TicketSlaCategory;
  warrantyDecision?: WarrantyDecision;
  warrantyReason?: string;
  vendorName?: string;
  woNumber?: string;
  serviceQuoteStatus?: ServiceQuoteStatus;
  servicePaidAt?: string;
  slaDueOn?: string;
  manufacturerClaimStatus?: ManufacturerClaimStatus;
  attachments?: ModuleAttachmentInput[];
}): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!input.title.trim()) return { ok: false, message: "Ringkasan keluhan wajib diisi." };

  const attList = input.attachments ?? [];
  if (attList.length > 0) {
    const check = await precheckModuleAttachments(attList, me.id);
    if (!check.ok) return { ok: false, message: check.message };
  }

  const supabase = await createClient();

  // CL4-01: Sinkronkan customer_id tiket dengan customer_id dari lead sumber agar relasi pelanggan tidak terpecah.
  let resolvedCustomerId = input.customerId || null;
  if (input.leadId) {
    const { data: leadRow } = await supabase
      .from("sales_leads")
      .select("customer_id")
      .eq("id", input.leadId)
      .maybeSingle();
    if (leadRow?.customer_id) {
      resolvedCustomerId = leadRow.customer_id as string;
    }
  }

  const { data, error } = await supabase.rpc("create_after_sales_ticket", {
    p_lead_id: input.leadId || null,
    p_priority: input.priority,
    p_title: input.title.trim(),
    p_symptoms: input.symptoms.trim(),
    p_precheck: input.precheck,
    p_asset_id: input.assetId || null,
    p_program_label: input.programLabel?.trim() || null,
    p_customer_id: resolvedCustomerId,
    p_customer_name: input.customerName?.trim() || null,
    p_sla_category: input.slaCategory || null,
    p_warranty_decision: input.warrantyDecision || "pending",
    p_warranty_reason: input.warrantyReason?.trim() || null,
    p_vendor_name: input.vendorName?.trim() || null,
    p_wo_number: input.woNumber?.trim() || null,
    p_service_quote_status: input.serviceQuoteStatus || "none",
    p_service_paid_at: input.servicePaidAt?.trim() || null,
    p_sla_due_on: input.slaDueOn?.trim() || null,
    p_manufacturer_claim_status: input.manufacturerClaimStatus || "none",
  });

  if (error) {
    if (error.code === "42883" || error.code === "42P01") {
      return {
        ok: false,
        message: "Modul Tiket After Sales versi terbaru belum aktif di database. Jalankan migrasi 124 di Supabase terlebih dahulu.",
      };
    }
    return { ok: false, message: error.message };
  }

  const ticketId = String(data);
  if (attList.length > 0) {
    const { data: tk } = await supabase
      .from("after_sales_tickets")
      .select("number, title")
      .eq("id", ticketId)
      .maybeSingle();
    const sublabel = (tk?.number as string | undefined) || ticketId;
    const folderTitle = [tk?.number, tk?.title].filter(Boolean).join(" - ") || ticketId;
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "after_sales_ticket",
      recordId: ticketId,
      purpose: "ticket",
      sublabel,
      list: attList,
      replace: true,
      folderTitle,
    });
    if (!syncRes.ok) {
      revalidateTickets({
        ticketId,
        leadId: input.leadId,
        assetId: input.assetId,
        customerId: input.customerId,
      });
      return {
        ok: false,
        message: `Tiket berhasil dibuka, tetapi lampiran gagal disimpan: ${syncRes.message}`,
      };
    }
  }

  revalidateTickets({
    ticketId,
    leadId: input.leadId,
    assetId: input.assetId,
    customerId: input.customerId,
  });
  return { ok: true, id: ticketId };
}

export async function updateAfterSalesTicket(input: {
  ticketId: string;
  leadId?: string | null;
  assetId?: string | null;
  customerId?: string | null;
  status?: TicketStatus;
  level?: TicketLevel;
  assignedTo?: string;
  rootCause?: string;
  resolution?: string;
  note?: string;
  slaCategory?: TicketSlaCategory;
  warrantyDecision?: WarrantyDecision;
  warrantyReason?: string;
  vendorName?: string;
  woNumber?: string;
  serviceQuoteStatus?: ServiceQuoteStatus;
  serviceQuoteAmount?: number | null;
  serviceQuoteItems?: ServiceQuoteItem[];
  servicePaidAt?: string | null;
  slaDueOn?: string | null;
  clearServicePaid?: boolean;
  clearSlaDue?: boolean;
  manufacturerClaimStatus?: ManufacturerClaimStatus;
  recalcSla?: boolean;
}): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const normalizedItems =
    input.serviceQuoteItems !== undefined ? normalizeServiceQuoteItems(input.serviceQuoteItems) : undefined;
  const computedAmount =
    input.serviceQuoteAmount !== undefined
      ? input.serviceQuoteAmount
      : normalizedItems && normalizedItems.length > 0
        ? sumServiceQuoteItems(normalizedItems)
        : undefined;

  const supabase = await createClient();
  const baseParams = {
    p_ticket_id: input.ticketId,
    p_status: input.status || null,
    p_level: input.level || null,
    p_assigned_to: input.assignedTo || null,
    p_root_cause: input.rootCause ?? null,
    p_resolution: input.resolution ?? null,
    p_note: input.note ?? null,
    p_sla_category: input.slaCategory || null,
    p_warranty_decision: input.warrantyDecision || null,
    p_warranty_reason: input.warrantyReason ?? null,
    p_vendor_name: input.vendorName ?? null,
    p_wo_number: input.woNumber ?? null,
    p_service_quote_status: input.serviceQuoteStatus || null,
    p_service_quote_amount: computedAmount ?? null,
    p_service_quote_items: normalizedItems ?? null,
    p_service_paid_at: input.servicePaidAt?.trim() || null,
    p_sla_due_on: input.slaDueOn?.trim() || null,
    p_manufacturer_claim_status: input.manufacturerClaimStatus || null,
    p_recalc_sla: Boolean(input.recalcSla),
  };

  let { error } = await supabase.rpc("update_after_sales_ticket", {
    ...baseParams,
    p_clear_service_paid: Boolean(input.clearServicePaid),
    p_clear_sla_due: Boolean(input.clearSlaDue),
  });

  // Fallback jika migrasi 125 belum dijalankan (signature 124 tanpa 2 parameter clear).
  if (error && error.code === "42883") {
    if (input.clearServicePaid || input.clearSlaDue) {
      return {
        ok: false,
        message: "Untuk menghapus tanggal bayar servis / target SLA, jalankan migrasi 125 di Supabase terlebih dahulu.",
      };
    }
    const retry = await supabase.rpc("update_after_sales_ticket", baseParams);
    error = retry.error;
  }

  if (error) {
    if (error.code === "42883") {
      return {
        ok: false,
        message: "Fungsi update tiket versi terbaru belum aktif di database. Jalankan migrasi 124 di Supabase terlebih dahulu.",
      };
    }
    return { ok: false, message: error.message };
  }
  revalidateTickets({
    ticketId: input.ticketId,
    leadId: input.leadId,
    assetId: input.assetId,
    customerId: input.customerId,
  });
  return { ok: true };
}

export async function saveTicketAttachments(
  ticketId: string,
  list: ModuleAttachmentInput[],
  meta?: { leadId?: string | null; assetId?: string | null; customerId?: string | null },
): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const check = await precheckModuleAttachments(list, me.id);
  if (!check.ok) return check;

  const supabase = await createClient();
  const { data: tk } = await supabase
    .from("after_sales_tickets")
    .select("id, number, title, opened_by, lead_id, asset_id, customer_id, lead:sales_leads(sales_id)")
    .eq("id", ticketId)
    .maybeSingle();
  if (!tk) return { ok: false, message: "Tiket tidak ditemukan." };
  const leadRel = Array.isArray(tk.lead) ? tk.lead[0] : tk.lead;
  const leadSalesId = (leadRel as { sales_id?: string | null } | null)?.sales_id ?? null;
  if (!canManageTicket(me, { opened_by: tk.opened_by as string }, leadSalesId)) {
    return { ok: false, message: "Anda tidak memiliki izin mengubah lampiran tiket ini." };
  }

  const sublabel = (tk.number as string | null) || ticketId;
  const folderTitle = [tk.number, tk.title].filter(Boolean).join(" - ") || ticketId;
  const syncRes = await syncModuleAttachments(supabase, {
    employeeId: me.id,
    module: "after_sales_ticket",
    recordId: ticketId,
    purpose: "ticket",
    sublabel,
    list,
    replace: true,
    folderTitle,
  });
  if (!syncRes.ok) return syncRes;

  revalidateTickets({
    ticketId,
    leadId: meta?.leadId ?? (tk.lead_id as string | null),
    assetId: meta?.assetId ?? (tk.asset_id as string | null),
    customerId: meta?.customerId ?? (tk.customer_id as string | null),
  });
  return { ok: true };
}

export async function saveTicketSurvey(input: {
  ticketId: string;
  leadId?: string | null;
  score: number;
  benefit: string;
  improve: string;
}): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (input.score < 1 || input.score > 5) return { ok: false, message: "Pilih skor kepuasan antara 1 sampai 5." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_ticket_survey", {
    p_ticket_id: input.ticketId,
    p_score: input.score,
    p_benefit: input.benefit.trim() || null,
    p_improve: input.improve.trim() || null,
  });

  if (error) return { ok: false, message: error.message };
  revalidateTickets({ ticketId: input.ticketId, leadId: input.leadId });
  return { ok: true };
}

export async function manageTicketVendorToken(input: {
  ticketId: string;
  action: "generate" | "revoke";
  days?: number;
}): Promise<{ ok: true; token: string | null; expiresAt: string | null } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("manage_ticket_vendor_token", {
    p_ticket_id: input.ticketId,
    p_action: input.action,
    p_days: input.days ?? 30,
  });

  if (error) {
    if (error.code === "42883") {
      return {
        ok: false,
        message: "Fitur link form vendor belum aktif di database. Jalankan migrasi 124 di Supabase terlebih dahulu.",
      };
    }
    return { ok: false, message: error.message };
  }

  const obj = (data ?? {}) as { token?: string | null; expires_at?: string | null };
  revalidateTickets({ ticketId: input.ticketId });
  return { ok: true, token: obj.token ?? null, expiresAt: obj.expires_at ?? null };
}
