import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import {
  canManageTicket,
  toAfterSalesTicket,
  type TicketEventRow,
} from "@/lib/after-sales";
import type { AssetComponentSwap } from "@/lib/asset-iot";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import TicketDetailClient from "./TicketDetailClient";

export const metadata: Metadata = { title: "Detail Tiket After Sales - Crustea Portal" };

export default async function TicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const today = todayJakarta();

  // Jalankan cek karyawan, detail tiket, riwayat, lampiran, dan tukar komponen dalam satu ronde Promise.all.
  const [meRes, ticketRes, eventsRes, peopleRes, attachments, swapsRes] = await Promise.all([
    getCurrentEmployee(),
    supabase
      .from("after_sales_tickets")
      .select(
        "*, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name, device_uid, category, location, imei, warranty_expires_on, vendor_name), lead:sales_leads(id, number, customer, sales_id, location, contact), customer:customers(id, name)",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("after_sales_ticket_events")
      .select("id, ticket_id, action, note, created_at, actor:employees!after_sales_ticket_events_actor_fkey(full_name)")
      .eq("ticket_id", id)
      .order("created_at"),
    supabase.from("employees").select("id, full_name").eq("is_active", true).order("full_name"),
    loadModuleAttachments(supabase, { module: "after_sales_ticket", recordIds: [id] }),
    // Muat riwayat tukar komponen KHUSUS milik tiket ini saja agar PDF Berita Acara (BA)
    // tidak ikut mencetak penggantian komponen dari tiket-tiket lama pada aset yang sama.
    supabase
      .from("asset_component_swaps")
      .select("id, asset_id, swapped_on, component_name, old_serial, new_serial, vendor_name, ticket_id, note, created_at")
      .eq("ticket_id", id)
      .order("swapped_on", { ascending: false })
      .limit(30),
  ]);
  const me = meRes!;

  let rawTicket = ticketRes.data as Record<string, unknown> | null;
  let migration124Ready = true;
  if (ticketRes.error && (ticketRes.error.code === "42703" || ticketRes.error.code === "PGRST200")) {
    migration124Ready = false;
    const legacy = await supabase
      .from("after_sales_tickets")
      .select(
        "id, number, lead_id, asset_id, priority, level, status, program_label, title, symptoms, precheck, opened_by, assigned_to, root_cause, resolution, survey_score, survey_benefit, survey_improve, survey_at, opened_at, updated_at, closed_at, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name, location), lead:sales_leads(id, number, customer, sales_id, location, contact)",
      )
      .eq("id", id)
      .maybeSingle();
    rawTicket = legacy.data as Record<string, unknown> | null;
  }

  if (!rawTicket) notFound();
  const ticket = toAfterSalesTicket(rawTicket);
  const unwrap = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null));
  const events: TicketEventRow[] = ((eventsRes.data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
    id: Number(r.id),
    ticket_id: String(r.ticket_id),
    action: r.action as TicketEventRow["action"],
    note: (r.note as string | null) ?? null,
    created_at: String(r.created_at),
    actor: unwrap<{ full_name: string }>(r.actor),
  }));
  const people = (peopleRes.data ?? []) as { id: string; full_name: string }[];

  const swaps: AssetComponentSwap[] =
    migration124Ready && !swapsRes.error ? ((swapsRes.data ?? []) as AssetComponentSwap[]) : [];

  const canManage = canManageTicket(me, ticket, ticket.lead?.sales_id ?? null);
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://internal.crustea.id").replace(/\/$/, "");

  // CL4-03: Jika asset_id kosong, deteksi kode aset (AST-...) pada judul/gejala dan cek aset terkait lead.
  const mentionedAssetCodes = !ticket.asset_id
    ? [...new Set(`${ticket.title} ${ticket.symptoms ?? ""}`.match(/\bAST-\d{4}-\d+\b/gi)?.map((c) => c.toUpperCase()) ?? [])]
    : [];

  const suggestedAssets: { id: string; code: string | null; name: string; device_uid: string | null }[] = [];
  if (!ticket.asset_id && (ticket.lead_id || mentionedAssetCodes.length > 0)) {
    const queries = [];
    if (ticket.lead_id) {
      queries.push(
        supabase
          .from("assets")
          .select("id, code, name, device_uid")
          .eq("lead_id", ticket.lead_id)
          .neq("status", "disposed")
          .limit(5),
      );
    }
    if (mentionedAssetCodes.length > 0) {
      queries.push(
        supabase
          .from("assets")
          .select("id, code, name, device_uid")
          .in("code", mentionedAssetCodes)
          .limit(5),
      );
    }
    const results = await Promise.all(queries);
    const seen = new Set<string>();
    for (const r of results) {
      for (const row of (r.data ?? []) as { id: string; code: string | null; name: string; device_uid: string | null }[]) {
        if (!seen.has(row.id)) {
          seen.add(row.id);
          suggestedAssets.push(row);
        }
      }
    }
  }

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href="/penjualan/tiket" className="font-medium text-brand-700 hover:underline">
          ← Semua tiket after sales
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {ticket.lead_id && (
            <Link
              href={`/penjualan/${ticket.lead_id}`}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-brand-300"
            >
              Lead {ticket.lead?.number ?? ""} ↗
            </Link>
          )}
          {ticket.asset_id && (
            <Link
              href={`/aset/${ticket.asset_id}`}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-brand-300"
            >
              Aset {ticket.asset?.code ?? ticket.asset?.name ?? ""} ↗
            </Link>
          )}
          {ticket.customer_id && (
            <Link
              href={`/pelanggan/${ticket.customer_id}`}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-brand-300"
            >
              Profil Pelanggan ↗
            </Link>
          )}
        </div>
      </div>

      {!ticket.asset_id && (suggestedAssets.length > 0 || mentionedAssetCodes.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">Aset belum ditautkan resmi ke tiket ini.</span>
            {suggestedAssets.length > 0 ? (
              <>
                <span>Ditemukan aset terkait:</span>
                {suggestedAssets.map((a) => (
                  <Link
                    key={a.id}
                    href={`/aset/${a.id}`}
                    className="rounded-md border border-amber-300 bg-white px-2 py-0.5 font-semibold text-brand-800 hover:bg-brand-50"
                  >
                    {[a.code, a.name].filter(Boolean).join(" · ")} ↗
                  </Link>
                ))}
              </>
            ) : (
              <span>
                Kode aset <code className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold">{mentionedAssetCodes.join(", ")}</code> disebut di deskripsi.
              </span>
            )}
          </div>
          <Link
            href={`/aset?q=${encodeURIComponent(mentionedAssetCodes[0] ?? ticket.lead?.customer ?? "")}`}
            className="shrink-0 font-semibold text-brand-800 underline underline-offset-2 hover:text-brand-900"
          >
            Cari di daftar Aset ↗
          </Link>
        </div>
      )}

      {!migration124Ready && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          Jalankan migrasi <code>124_upgrade_aset_tiket_after_sales.sql</code> di Supabase untuk mengaktifkan semua kolom baru (Garansi, WO, SLA, Klaim Pabrikan, Upload File, &amp; Link Vendor HSP).
        </p>
      )}

      <TicketDetailClient
        ticket={ticket}
        events={events}
        swaps={swaps}
        attachments={attachments}
        people={people}
        me={{ id: me.id, full_name: me.full_name }}
        today={today}
        siteUrl={siteUrl}
        canManage={canManage}
        migration124Ready={migration124Ready}
      />
    </main>
  );
}
