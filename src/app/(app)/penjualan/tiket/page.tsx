import type { Metadata } from "next";
import Link from "next/link";
import {
  TICKET_LEVELS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  normalizePrecheck,
  type AfterSalesTicket,
  type TicketLevel,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/after-sales";
import { getCurrentEmployee } from "@/lib/auth";
import { isTicketSort, type TicketSort } from "@/lib/list-sort";
import { createClient } from "@/lib/supabase/server";
import TicketList, { type TicketTab } from "./TicketList";

export const metadata: Metadata = { title: "Tiket After Sales - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export default async function AfterSalesTicketListPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawTab = one(sp.status);
  const tab: TicketTab = rawTab === "closed" || rawTab === "all" ? rawTab : "open";
  const prioFilter: TicketPriority | "" = one(sp.prioritas) in TICKET_PRIORITIES ? (one(sp.prioritas) as TicketPriority) : "";
  const levelFilter: TicketLevel | "" = one(sp.level) in TICKET_LEVELS ? (one(sp.level) as TicketLevel) : "";
  const statusFilter: TicketStatus | "" = one(sp.tahap) in TICKET_STATUSES ? (one(sp.tahap) as TicketStatus) : "";
  const rawPic = one(sp.pic);
  const picId = rawPic === "__none__" || /^[0-9a-f-]{36}$/i.test(rawPic) ? rawPic : "";
  const q = one(sp.q);
  const rawSort = one(sp.urut);
  const sort: TicketSort = isTicketSort(rawSort) ? rawSort : "sla";

  const supabase = await createClient();
  const [, { data, error }] = await Promise.all([
    getCurrentEmployee(),
    supabase
      .from("after_sales_tickets")
      .select(
        "id, number, lead_id, asset_id, priority, level, status, program_label, title, symptoms, precheck, opened_by, assigned_to, root_cause, resolution, survey_score, survey_benefit, survey_improve, survey_at, opened_at, updated_at, closed_at, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name), lead:sales_leads(id, number, customer, sales_id)",
      )
      .order("opened_at", { ascending: false })
      .limit(300),
  ]);

  if (error && error.code === "42P01") {
    return (
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan &amp; After Sales</p>
          <h1 className="text-2xl font-bold text-slate-900">Tiket After Sales</h1>
        </div>
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Modul Tiket After Sales belum aktif di database. Jalankan migrasi{" "}
          <code>111_sop_pengiriman_aset_dan_after_sales.sql</code> di Supabase SQL Editor terlebih dahulu.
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

  const all: AfterSalesTicket[] = ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => {
    const unwrap = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null));
    return {
      ...(r as unknown as AfterSalesTicket),
      precheck: normalizePrecheck(r.precheck),
      opener: unwrap<{ full_name: string }>(r.opener),
      assignee: unwrap<{ full_name: string }>(r.assignee),
      asset: unwrap<{ id: string; code: string | null; name: string }>(r.asset),
      lead: unwrap<{ id: string; number: string; customer: string; sales_id: string }>(r.lead),
    };
  });

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan &amp; After Sales</p>
          <h1 className="text-2xl font-bold text-slate-900">Tiket After Sales</h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau seluruh tiket kendala customer (P1/P2/P3) dan eskalasi L1 → L2 → L3. Untuk membuka tiket baru, buka halaman detail Lead customer terkait.
          </p>
        </div>
        <Link
          href="/penjualan"
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          ← Pipeline Penjualan
        </Link>
      </div>

      <TicketList
        tickets={all}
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
