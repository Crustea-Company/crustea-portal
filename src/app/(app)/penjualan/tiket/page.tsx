import type { Metadata } from "next";
import Link from "next/link";
import {
  TICKET_LEVELS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  toAfterSalesTicket,
  type AfterSalesTicket,
  type TicketLevel,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/after-sales";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { isTicketSort, type TicketSort } from "@/lib/list-sort";
import { createClient } from "@/lib/supabase/server";
import TicketList, {
  type TicketAssetOption,
  type TicketCustomerOption,
  type TicketLeadOption,
  type TicketTab,
} from "./TicketList";

export const metadata: Metadata = { title: "Tiket After Sales - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function AfterSalesTicketListPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawTab = one(sp.status);
  const tab: TicketTab = rawTab === "closed" || rawTab === "all" ? rawTab : "open";
  const prioFilter: TicketPriority | "" = one(sp.prioritas) in TICKET_PRIORITIES ? (one(sp.prioritas) as TicketPriority) : "";
  const levelFilter: TicketLevel | "" = one(sp.level) in TICKET_LEVELS ? (one(sp.level) as TicketLevel) : "";
  const statusFilter: TicketStatus | "" = one(sp.tahap) in TICKET_STATUSES ? (one(sp.tahap) as TicketStatus) : "";
  const rawPic = one(sp.pic);
  const picId = rawPic === "__none__" || UUID_RE.test(rawPic) ? rawPic : "";
  const q = one(sp.q);
  const rawSort = one(sp.urut);
  const sort: TicketSort = isTicketSort(rawSort) ? rawSort : "sla";
  const openForm = one(sp.buat) === "1";
  const prefillAssetId = UUID_RE.test(one(sp.aset)) ? one(sp.aset) : "";
  const prefillLeadId = UUID_RE.test(one(sp.lead)) ? one(sp.lead) : "";
  const prefillCustomerId = UUID_RE.test(one(sp.pelanggan)) ? one(sp.pelanggan) : "";

  const supabase = await createClient();
  const today = todayJakarta();

  const [me, ticketsRes, leadsRes, assetsRes, customersRes] = await Promise.all([
    getCurrentEmployee(),
    supabase
      .from("after_sales_tickets")
      .select(
        "*, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name, device_uid, category, location), lead:sales_leads(id, number, customer, sales_id), customer:customers(id, name)",
      )
      .order("opened_at", { ascending: false })
      .limit(300),
    supabase
      .from("sales_leads")
      .select("id, number, customer, customer_id")
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("assets")
      .select("id, code, name, device_uid, category, lead_id, customer_id, holder, vendor_name, warranty_expires_on")
      .neq("status", "disposed")
      .order("name")
      .limit(500),
    supabase.from("customers").select("id, name").order("name").limit(500),
  ]);

  let ticketRows = ticketsRes.data;
  let error = ticketsRes.error;
  let migration124Ready = true;

  // Fallback jika migrasi 124 belum dijalankan (kolom customer_id/vendor_name/dll. belum ada).
  if (error && (error.code === "42703" || error.code === "PGRST200")) {
    migration124Ready = false;
    const legacy = await supabase
      .from("after_sales_tickets")
      .select(
        "id, number, lead_id, asset_id, priority, level, status, program_label, title, symptoms, precheck, opened_by, assigned_to, root_cause, resolution, survey_score, survey_benefit, survey_improve, survey_at, opened_at, updated_at, closed_at, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name), lead:sales_leads(id, number, customer, sales_id)",
      )
      .order("opened_at", { ascending: false })
      .limit(300);
    ticketRows = legacy.data as unknown as typeof ticketRows;
    error = legacy.error;
  }

  let assetsData = assetsRes.data;
  if (assetsRes.error && assetsRes.error.code === "42703") {
    migration124Ready = false;
    const legacyAssets = await supabase
      .from("assets")
      .select("id, code, name, category, lead_id, customer_id, holder")
      .neq("status", "disposed")
      .order("name")
      .limit(500);
    assetsData = legacyAssets.data as unknown as typeof assetsData;
  }

  if (error && error.code === "42P01") {
    return (
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan &amp; After Sales</p>
          <h1 className="text-2xl font-bold text-slate-900">Tiket After Sales</h1>
        </div>
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Modul Tiket After Sales belum aktif di database. Jalankan migrasi{" "}
          <code>111_sop_pengiriman_aset_dan_after_sales.sql</code> dan{" "}
          <code>124_upgrade_aset_tiket_after_sales.sql</code> di Supabase SQL Editor terlebih dahulu.
        </p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat tiket after sales: {error.message}
        </p>
      </main>
    );
  }

  const all: AfterSalesTicket[] = ((ticketRows ?? []) as unknown as Record<string, unknown>[]).map(toAfterSalesTicket);
  const leadOptions = ((leadsRes.data ?? []) as TicketLeadOption[]).sort((a, b) =>
    `${a.customer} ${a.number}`.localeCompare(`${b.customer} ${b.number}`, "id"),
  );
  const assetOptions = ((assetsData ?? []) as TicketAssetOption[]).sort((a, b) =>
    a.name.localeCompare(b.name, "id"),
  );
  const customerOptions = (customersRes.data ?? []) as TicketCustomerOption[];

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan &amp; After Sales</p>
          <h1 className="text-2xl font-bold text-slate-900">Tiket After Sales</h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola tiket keluhan pelanggan (bisa terhubung ke Penjualan, Aset, atau Pelanggan langsung), pantau SLA (PLTS ≤ 14 hr / Non-PLTS ≤ 7 hr), garansi, WO, dan link vendor HSP.
          </p>
        </div>
        <Link
          href="/penjualan"
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          ← Pipeline Penjualan
        </Link>
      </div>

      {!migration124Ready && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          Sebagian fitur baru (buat tiket tanpa wajib lead, SLA PLTS/Non-PLTS, garansi, WO, upload file tiket, &amp; link vendor HSP) menunggu migrasi{" "}
          <code>124_upgrade_aset_tiket_after_sales.sql</code> dijalankan di Supabase SQL Editor.
        </p>
      )}

      <TicketList
        tickets={all}
        today={today}
        employeeId={me!.id}
        leads={leadOptions}
        assets={assetOptions}
        customers={customerOptions}
        initialOpenCreate={openForm}
        prefillAssetId={prefillAssetId}
        prefillLeadId={prefillLeadId}
        prefillCustomerId={prefillCustomerId}
        initialTab={tab}
        initialPriority={prioFilter}
        initialLevel={levelFilter}
        initialStatus={statusFilter}
        initialPicId={picId}
        initialQ={q}
        initialSort={sort}
      />
    </main>
  );
}
