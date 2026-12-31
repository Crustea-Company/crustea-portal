import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { REVENUE_COLUMNS, countedFromRevenue, quarterMonths, realization, type QuarterTarget, type Revenue, type TargetSource } from "@/lib/kpi";
import type { LeadItem } from "@/lib/sales";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type PaidLead = {
  id: string;
  number: string;
  customer: string;
  value: number;
  units: number;
  product_code: string | null;
  items: LeadItem[];
  notes: string | null;
  stage: string;
  closed_on: string | null;
  paid_on: string | null;
  linked: boolean; // punya pendapatan tertaut yang Lunas: dihitung dari pendapatannya, bukan dari value
  linkedUnpaid: boolean; // punya pendapatan tertaut, tetapi semuanya Belum lunas: tetap dihitung dari value
};

type QuarterPeriod = Pick<QuarterTarget, "year" | "quarter">;
export type QuarterRows = Awaited<ReturnType<typeof loadQuarterRows>>;

// Sumber, pendapatan, dan penjualan lunas satu kuartal (3 query bersamaan). Cukup tahun + kuartal (target unik
// per kuartal), sehingga bisa dimuat bersamaan dengan baris target-nya (audit S-23: dulu berurutan).
// Gagal memuat = melempar error (audit S-23: dulu realisasi tampil 0).
export async function loadQuarterRows(supabase: Supabase, p: QuarterPeriod) {
  const months = quarterMonths(p);
  const from = `${months[0]}-01`;
  const end = new Date(Date.UTC(p.year, p.quarter * 3, 1)).toISOString().slice(0, 10); // awal kuartal berikutnya

  const [sourceRes, revRes, leadRes] = await Promise.all([
    supabase
      .from("target_sources")
      .select(
        "id, target_id, name, division, weight, target_amount, alloc_label, from_sales, sort, strategies:target_strategies(id, source_id, strategy, projection, note, realization, realization_note, sort), quarter_targets!inner(year, quarter)",
      )
      .eq("quarter_targets.year", p.year)
      .eq("quarter_targets.quarter", p.quarter)
      .order("sort"),
    fetchAll(() => supabase.from("revenues").select(REVENUE_COLUMNS).gte("revenue_date", from).lt("revenue_date", end).order("revenue_date")),
    fetchAll(() =>
      supabase
        .from("sales_leads")
        .select("id, number, customer, value, units, product_code, items, notes, stage, closed_on, paid_on, revenue_links:revenue_leads(revenue:revenues(status))")
        .gte("paid_on", from).lt("paid_on", end).order("paid_on"),
    ),
  ]);
  const failed = sourceRes.error ?? revRes.error ?? leadRes.error;
  if (failed) throw new Error(`Gagal memuat data target kuartal: ${failed.message}`);
  const sources = (
    (sourceRes.data ?? []) as unknown as (TargetSource & { quarter_targets?: unknown })[]
  ).map((row) => {
    const s = { ...row };
    delete s.quarter_targets; // kolom penyaring kuartal tidak ikut ke data sumber
    return { ...s, weight: s.weight == null ? null : Number(s.weight), strategies: [...s.strategies].sort((a, b) => a.sort - b.sort) };
  });
  const revenues = revRes.data as unknown as Revenue[];
  const leads: PaidLead[] = (
    leadRes.data as unknown as (Omit<PaidLead, "linked" | "linkedUnpaid"> & { revenue_links: { revenue: { status: string } | null }[] })[]
  ).map(({ revenue_links, ...l }) => {
    const links = revenue_links.map((x) => ({ status: x.revenue?.status ?? null }));
    const linked = countedFromRevenue(links);
    return { ...l, linked, linkedUnpaid: !linked && links.length > 0 };
  });
  return { months, sources, revenues, leads, period: { year: p.year, quarter: p.quarter } };
}

/** Realisasi target t dari baris kuartalnya (baris harus untuk kuartal yang sama). */
export function quarterResult(t: QuarterTarget, rows: QuarterRows) {
  return { ...rows, real: realization(t, rows.sources, rows.revenues, rows.leads) };
}

// Sumber, pendapatan, penjualan lunas, dan realisasi satu kuartal (dipakai halaman Target kuartal dan Beranda).
export async function loadQuarter(supabase: Supabase, t: QuarterTarget) {
  return quarterResult(t, await loadQuarterRows(supabase, t));
}

// Pendapatan lunas dan lead lunas satu tahun penuh (Jan–Des) untuk KPI penjualan teknologi berperiode tahunan.
export async function loadYearSalesRows(supabase: Supabase, year: number) {
  const from = `${year}-01-01`;
  const end = `${year + 1}-01-01`;

  const [revRes, leadRes] = await Promise.all([
    fetchAll(() =>
      supabase
        .from("revenues")
        .select(REVENUE_COLUMNS)
        .eq("status", "paid")
        .gte("revenue_date", from)
        .lt("revenue_date", end)
        .order("revenue_date"),
    ),
    fetchAll(() =>
      supabase
        .from("sales_leads")
        .select("id, number, customer, value, units, product_code, items, notes, stage, closed_on, paid_on, revenue_links:revenue_leads(revenue:revenues(status))")
        .gte("paid_on", from)
        .lt("paid_on", end)
        .order("paid_on"),
    ),
  ]);
  const failed = revRes.error ?? leadRes.error;
  if (failed) throw new Error(`Gagal memuat data penjualan tahunan: ${failed.message}`);
  const revenues = revRes.data as unknown as Revenue[];
  const leads: PaidLead[] = (
    leadRes.data as unknown as (Omit<PaidLead, "linked" | "linkedUnpaid"> & { revenue_links: { revenue: { status: string } | null }[] })[]
  ).map(({ revenue_links, ...l }) => {
    const links = revenue_links.map((x) => ({ status: x.revenue?.status ?? null }));
    const linked = countedFromRevenue(links);
    return { ...l, linked, linkedUnpaid: !linked && links.length > 0 };
  });
  return { year, revenues, leads };
}
