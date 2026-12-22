"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { TicketLevel, TicketPrecheck, TicketPriority, TicketStatus } from "@/lib/after-sales";

type ActionResult = { ok: true; id?: string } | { ok: false; message: string };

function revalidateTickets(leadId?: string) {
  revalidatePath("/penjualan/tiket");
  revalidatePath("/penjualan");
  revalidatePath("/");
  if (leadId) revalidatePath(`/penjualan/${leadId}`);
}

export async function createAfterSalesTicket(input: {
  leadId: string;
  priority: TicketPriority;
  title: string;
  symptoms: string;
  precheck: TicketPrecheck;
  assetId?: string;
  programLabel?: string;
}): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!input.title.trim()) return { ok: false, message: "Ringkasan keluhan wajib diisi." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_after_sales_ticket", {
    p_lead_id: input.leadId,
    p_priority: input.priority,
    p_title: input.title.trim(),
    p_symptoms: input.symptoms.trim(),
    p_precheck: input.precheck,
    p_asset_id: input.assetId || null,
    p_program_label: input.programLabel?.trim() || null,
  });

  if (error) {
    if (error.code === "42883" || error.code === "42P01") {
      return {
        ok: false,
        message: "Modul Tiket After Sales belum aktif di database. Jalankan migrasi 111 di Supabase terlebih dahulu.",
      };
    }
    return { ok: false, message: error.message };
  }
  revalidateTickets(input.leadId);
  return { ok: true, id: String(data) };
}

export async function updateAfterSalesTicket(input: {
  ticketId: string;
  leadId: string;
  status?: TicketStatus;
  level?: TicketLevel;
  assignedTo?: string;
  rootCause?: string;
  resolution?: string;
  note?: string;
}): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_after_sales_ticket", {
    p_ticket_id: input.ticketId,
    p_status: input.status || null,
    p_level: input.level || null,
    p_assigned_to: input.assignedTo || null,
    p_root_cause: input.rootCause ?? null,
    p_resolution: input.resolution ?? null,
    p_note: input.note ?? null,
  });

  if (error) return { ok: false, message: error.message };
  revalidateTickets(input.leadId);
  return { ok: true };
}

export async function saveTicketSurvey(input: {
  ticketId: string;
  leadId: string;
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
  revalidateTickets(input.leadId);
  return { ok: true };
}
