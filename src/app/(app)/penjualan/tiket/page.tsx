import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/format";
import {
  TICKET_LEVELS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  countPrecheckDone,
  normalizePrecheck,
  type AfterSalesTicket,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/after-sales";

export const metadata: Metadata = { title: "Tiket After Sales - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export default async function AfterSalesTicketListPage({ searchParams }: { searchParams: SearchParams }) {
  await getCurrentEmployee();
  const sp = await searchParams;
  const tab = one(sp.status) || "open"; // open | closed | all
  const prioFilter = (one(sp.prioritas) in TICKET_PRIORITIES ? one(sp.prioritas) : "") as TicketPriority | "";
  const levelFilter = one(sp.level) === "l3" ? "l3" : "";

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("after_sales_tickets")
    .select(
      "id, number, lead_id, asset_id, priority, level, status, program_label, title, symptoms, precheck, opened_by, assigned_to, root_cause, resolution, survey_score, survey_benefit, survey_improve, survey_at, opened_at, updated_at, closed_at, opener:employees!after_sales_tickets_opened_by_fkey(full_name), assignee:employees!after_sales_tickets_assigned_to_fkey(full_name), asset:assets(id, code, name), lead:sales_leads(id, number, customer, sales_id)",
    )
    .order("opened_at", { ascending: false })
    .limit(300);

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

  const openAll = all.filter((t) => t.status !== "closed");
  const p1Open = openAll.filter((t) => t.priority === "p1").length;
  const p2Open = openAll.filter((t) => t.priority === "p2").length;
  const l3Open = openAll.filter((t) => t.level === "l3").length;

  const visible = all
    .filter((t) => {
      if (tab === "open" && t.status === "closed") return false;
      if (tab === "closed" && t.status !== "closed") return false;
      if (prioFilter && t.priority !== prioFilter) return false;
      if (levelFilter && t.level !== levelFilter) return false;
      return true;
    })
    .sort((a, b) => {
      const rank = (p: TicketPriority) => (p === "p1" ? 0 : p === "p2" ? 1 : 2);
      if (tab === "open" && rank(a.priority) !== rank(b.priority)) return rank(a.priority) - rank(b.priority);
      return b.opened_at.localeCompare(a.opened_at);
    });

  const href = (patch: Record<string, string | null>) => {
    const cur: Record<string, string | null> = {
      status: tab === "open" ? null : tab,
      prioritas: prioFilter || null,
      level: levelFilter || null,
      ...patch,
    };
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/penjualan/tiket?${s}` : "/penjualan/tiket";
  };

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

      {/* Ringkasan kartu prioritas */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Link href={href({ status: null, prioritas: "p1", level: null })}>
          <StatCard label="P1 Kritis (≤ 1 jam)" value={p1Open} tone={p1Open > 0 ? "red" : "plain"} />
        </Link>
        <Link href={href({ status: null, prioritas: "p2", level: null })}>
          <StatCard label="P2 Penting (≤ 4 jam)" value={p2Open} tone={p2Open > 0 ? "amber" : "plain"} />
        </Link>
        <Link href={href({ status: null, prioritas: null, level: "l3" })}>
          <StatCard label="Eskalasi L3 (Head TO)" value={l3Open} tone={l3Open > 0 ? "red" : "plain"} />
        </Link>
        <Link href={href({ status: null, prioritas: null, level: null })}>
          <StatCard label="Total tiket terbuka" value={openAll.length} tone="plain" />
        </Link>
      </div>

      {/* Tab status & filter prioritas */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 text-sm">
        <div className="flex gap-3">
          {(
            [
              ["open", `Terbuka (${openAll.length})`],
              ["closed", `Ditutup (${all.length - openAll.length})`],
              ["all", `Semua (${all.length})`],
            ] as const
          ).map(([k, lbl]) => (
            <Link
              key={k}
              href={href({ status: k === "open" ? null : k })}
              className={`border-b-2 pb-1.5 font-semibold ${
                tab === k ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {lbl}
            </Link>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(["p1", "p2", "p3"] as TicketPriority[]).map((p) => (
            <Link
              key={p}
              href={href({ prioritas: prioFilter === p ? null : p })}
              className={`rounded-full px-2.5 py-1 font-semibold ${
                prioFilter === p ? TICKET_PRIORITIES[p].badgeStyle : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {TICKET_PRIORITIES[p].label}
            </Link>
          ))}
          {(prioFilter || levelFilter) && (
            <Link href={href({ prioritas: null, level: null })} className="ml-1 font-semibold text-brand-700 hover:underline">
              Reset
            </Link>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Tidak ada tiket after sales pada filter ini.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((t) => {
            const prio = TICKET_PRIORITIES[t.priority];
            const lvl = TICKET_LEVELS[t.level];
            const st = TICKET_STATUSES[t.status as TicketStatus];
            return (
              <li key={t.id}>
                <Link
                  href={`/penjualan/${t.lead_id}#after-sales`}
                  className={`block rounded-2xl border p-4 transition-all hover:border-brand-400 hover:shadow-sm ${
                    t.status === "closed" ? "border-slate-200 bg-white" : prio.cardStyle
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-slate-700">{t.number}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${prio.badgeStyle}`}>{prio.label}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${lvl.style}`}>{lvl.label}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>{st.label}</span>
                    {t.program_label && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                        {t.program_label}
                      </span>
                    )}
                    {t.survey_score !== null && (
                      <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200">
                        ★ Survei {t.survey_score}/5
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-sm font-bold text-slate-900">{t.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {t.lead ? `${t.lead.number} · ${t.lead.customer}` : "Customer"}
                    {t.asset ? ` · Alat: ${t.asset.name}` : ""}
                    {t.assignee ? ` · PIC: ${t.assignee.full_name}` : ""}
                    {` · Cek awal L1: ${countPrecheckDone(t.precheck)}/4`}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Dibuka {formatDateTime(t.opened_at)}
                    {t.opener ? ` oleh ${t.opener.full_name}` : ""}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

function StatCard({ label, value, tone }: { label: string; value: number; tone: "red" | "amber" | "plain" }) {
  const cls =
    tone === "red"
      ? "border-red-200 bg-red-50 text-red-900"
      : tone === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-950"
        : "border-slate-200 bg-white text-slate-900";
  return (
    <div className={`h-full rounded-xl border p-3 shadow-2xs ${cls}`}>
      <p className="text-xs opacity-80">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums">{value}</p>
    </div>
  );
}
