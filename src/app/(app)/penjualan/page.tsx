import type { Metadata } from "next";
import Link from "next/link";
import CollapsibleSection from "@/components/CollapsibleSection";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { formatNumber, todayJakarta } from "@/lib/format";
import { canReviewRequests, isTechOps } from "@/lib/requests";
import { LEAD_COLUMNS, LEAD_COLUMNS_FULL, isSalesManager, toLead } from "@/lib/sales";
import { loadLeadFormPropsWithEmployees, loadLeadPaymentsMap } from "@/lib/sales-data";
import { canUploadSalesDoc } from "@/lib/sales-docs";
import {
  canRecordSalesPayment,
  computeMonthlyCashIn,
  resolveSalesTab,
} from "@/lib/sales-payments";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import LeadBoard from "./LeadBoard";

export const metadata: Metadata = { title: "Penjualan - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const rp = (n: number) => `Rp${formatNumber(n)}`;

const monthLabel = (ym: string) =>
  new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${ym}-01T00:00:00Z`));

export default async function PenjualanPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const initialTab = resolveSalesTab(str("tab") || undefined);
  const today = todayJakarta();
  const month = /^\d{4}-\d{2}$/.test(str("bulan")) ? str("bulan") : today.slice(0, 7);

  const supabase = await createClient();
  // Jalankan getCurrentEmployee bersamaan dengan seluruh query utama, dan pakai ulang
  // products + employees dari loadLeadFormPropsWithEmployees (tanpa query ganda).
  const [meRes, leadsRes, paymentsByLead, { formProps, employees }] = await Promise.all([
    getCurrentEmployee(),
    fetchAll(() => supabase.from("sales_leads").select(LEAD_COLUMNS_FULL).order("created_at", { ascending: false })),
    loadLeadPaymentsMap(supabase),
    loadLeadFormPropsWithEmployees(supabase),
  ]);
  const me = meRes!;
  let rows = leadsRes.data as unknown as Record<string, unknown>[];
  if (leadsRes.error && leadsRes.error.message.includes("order_channel")) {
    const legacy = await fetchAll(() => supabase.from("sales_leads").select(LEAD_COLUMNS).order("created_at", { ascending: false }));
    rows = legacy.data as unknown as Record<string, unknown>[];
  }
  const all = rows.map(toLead);
  // Nama produk per kode (versi terbaru, sudah dideduplikasi di loadLeadFormPropsWithEmployees).
  const productNames = Object.fromEntries(formProps.products.map((p) => [p.code, p.name]));

  // Laporan sales bulan terpilih (termasuk uang masuk DP & Pelunasan yang sinkron dengan KPI).
  const inMonth = (d: string | null) => !!d && d.startsWith(month);
  const newLeads = all.filter((l) => inMonth(l.lead_date));
  const deals = all.filter((l) => inMonth(l.closed_on));
  const lost = all.filter((l) => l.stage === "lost" && inMonth(l.stage_since.slice(0, 10)));
  const cashIn = computeMonthlyCashIn(all, paymentsByLead, month);

  const perSales = new Map<string, { name: string; leads: number; deals: number; value: number; cashIn: number }>();
  for (const l of all) {
    const row = perSales.get(l.sales_id) ?? {
      name: l.sales?.full_name ?? "-",
      leads: 0,
      deals: 0,
      value: 0,
      cashIn: 0,
    };
    if (inMonth(l.lead_date)) row.leads++;
    if (inMonth(l.closed_on)) {
      row.deals++;
      row.value += l.value;
    }
    perSales.set(l.sales_id, row);
  }
  for (const [salesId, amt] of cashIn.bySales) {
    const row = perSales.get(salesId);
    if (row) row.cashIn = amt;
  }
  const salesRows = [...perSales.values()]
    .filter((r) => r.leads || r.deals || r.cashIn)
    .sort((a, b) => b.cashIn - a.cashIn || b.value - a.value);

  const paymentMonths = Object.values(paymentsByLead)
    .flat()
    .filter((p) => p.status === "paid")
    .map((p) => p.revenue_date.slice(0, 7));

  const months = [
    ...new Set([
      today.slice(0, 7),
      ...all.map((l) => l.lead_date.slice(0, 7)),
      ...all.flatMap((l) => (l.closed_on ? [l.closed_on.slice(0, 7)] : [])),
      ...all.flatMap((l) => (l.paid_on ? [l.paid_on.slice(0, 7)] : [])),
      ...paymentMonths,
    ]),
  ]
    .sort()
    .reverse();

  // Ganti bulan laporan; pilihan daftar (tab, filter, urutan) ikut dibawa.
  const href = (bulan: string | null) => {
    const p = new URLSearchParams();
    for (const k of ["tab", "saya", "q", "tahap", "tek", "jalur", "pic", "urut"]) if (str(k)) p.set(k, str(k));
    if (bulan) p.set("bulan", bulan);
    p.set("laporan", "1");
    return `/penjualan?${p}`;
  };

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan</p>
          <h1 className="text-2xl font-bold text-slate-900">Pipeline Penjualan</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Pantau prospek, pembuatan quotation oleh Finance (SLA 3 jam), uang masuk DP 50% / pelunasan (masuk KPI), hingga pengiriman &amp; purna jual.
          </p>
        </div>
        <Link
          href="/penjualan/baru"
          className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
        >
          + Catat lead
        </Link>
      </div>

      <GuideBox code="APP-09" title="Cara mencatat lead" />

      <section className="rounded-2xl border border-slate-200 bg-white px-4 pt-3 shadow-sm [&>details:not([open])]:pb-0 [&>details[open]]:pb-4">
        <CollapsibleSection
          title={`Laporan ${monthLabel(month)}`}
          summary={`${formatNumber(newLeads.length)} lead baru · ${formatNumber(deals.length)} deal · uang masuk (DP/Lunas) ${rp(cashIn.totalCashIn)}`}
          defaultOpen={str("laporan") === "1"}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1">
              {months.slice(0, 6).map((m) => (
                <Link
                  key={m}
                  href={href(m === today.slice(0, 7) ? null : m)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${m === month ? "bg-brand-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                >
                  {monthLabel(m)}
                </Link>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Lead baru" value={formatNumber(newLeads.length)} />
              <Stat label="Deal (closing)" value={formatNumber(deals.length)} sub={rp(deals.reduce((s, l) => s + l.value, 0))} />
              <Stat label="Uang masuk (DP & Lunas)" value={rp(cashIn.totalCashIn)} sub={`${formatNumber(cashIn.cashInCount)} transaksi · masuk KPI`} highlight />
              <Stat label="Gagal" value={formatNumber(lost.length)} />
            </div>
            {salesRows.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                      <th className="py-1.5 pr-2 font-medium">PIC sales</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Lead baru</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Deal</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Nilai deal</th>
                      <th className="py-1.5 text-right font-medium">Uang masuk (DP &amp; Lunas)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesRows.map((r) => (
                      <tr key={r.name} className="border-b border-slate-100 last:border-0">
                        <td className="py-1.5 pr-2 font-medium text-slate-900">{r.name}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{formatNumber(r.leads)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{formatNumber(r.deals)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{rp(r.value)}</td>
                        <td className="py-1.5 text-right font-semibold tabular-nums text-emerald-800">{rp(r.cashIn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Target vs aktual per kuartal (otomatis menghitung DP &amp; pelunasan):{" "}
              <Link href="/kpi/target" className="font-medium text-brand-700 hover:underline">
                Monitoring KPI → Target kuartal
              </Link>
              .
            </p>
          </div>
        </CollapsibleSection>
      </section>

      <LeadBoard
        leads={all}
        paymentsByLead={paymentsByLead}
        productNames={productNames}
        meId={me.id}
        manager={isSalesManager(me)}
        canRecordPayment={canRecordSalesPayment(me)}
        canMarkPaid={canReviewRequests(me)}
        isTechOps={isTechOps(me)}
        canUploadAnyDoc={canUploadSalesDoc(me, { sales_id: "" })}
        employees={employees ?? []}
        formProps={formProps}
        meName={me.full_name}
        today={today}
        initial={{
          tab: initialTab,
          mine: str("saya") === "1",
          q: str("q"),
          stage: str("tahap"),
          tech: str("tek"),
          channel: str("jalur"),
          pic: str("pic"),
          sort: str("urut"),
        }}
      />
    </main>
  );
}

function Stat({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${highlight ? "border border-emerald-200 bg-emerald-50/60" : "bg-slate-50"}`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums sm:text-xl ${highlight ? "text-emerald-900" : "text-slate-900"}`}>{value}</p>
      {sub && <p className="text-xs tabular-nums text-slate-600">{sub}</p>}
    </div>
  );
}
