import type { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { LEAD_COLUMNS, LEAD_STAGES, WON_RANK, toLead, type Lead, type LeadClaim } from "@/lib/sales";
import type { LeadPayment } from "@/lib/sales-payments";
import type { ReferralOwner } from "@/lib/commission";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type LeadFormProps = {
  products: { code: string; name: string }[];
  referrals: ReferralOwner[];
  people: { id: string; full_name: string }[];
  projects: { id: string; number: string; name: string; type: string }[];
};

// Pilihan produk (satu per kode, nama versi terbaru), kode referral, karyawan aktif (PIC sales; BDS di atas), dan proyek aktif.
// Juga mengembalikan daftar karyawan aktif apa adanya agar pemanggil (mis. /penjualan) tidak perlu query employees dua kali.
export async function loadLeadFormPropsWithEmployees(supabase: Supabase): Promise<{
  formProps: LeadFormProps;
  employees: { id: string; full_name: string }[];
}> {
  const [prodRes, empRes, projRes] = await Promise.all([
    supabase.from("products").select("code, name, valid_from").order("valid_from"),
    supabase.from("employees").select("id, full_name, dept_code, referral_code").eq("is_active", true).order("full_name"),
    supabase
      .from("aqua_projects")
      .select("id, number, name, type")
      .neq("stage", "cancelled")
      .order("number", { ascending: false })
      .limit(200),
  ]);
  const products = [
    ...new Map(((prodRes.data ?? []) as { code: string; name: string }[]).map((p) => [p.code, { code: p.code, name: p.name }])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const emps = (empRes.data ?? []) as { id: string; full_name: string; dept_code: string | null; referral_code: string | null }[];
  return {
    formProps: {
      products,
      referrals: emps.filter((e) => e.referral_code).map((e) => ({ code: e.referral_code as string, name: e.full_name })),
      people: [...emps.filter((e) => e.dept_code === "BDS"), ...emps.filter((e) => e.dept_code !== "BDS")].map((e) => ({
        id: e.id,
        full_name: e.dept_code === "BDS" ? e.full_name : `${e.full_name} (${e.dept_code ?? "-"})`,
      })),
      projects: ((projRes.data ?? []) as { id: string; number: string; name: string; type: string }[]),
    },
    employees: emps.map((e) => ({ id: e.id, full_name: e.full_name })),
  };
}

export async function loadLeadFormProps(supabase: Supabase): Promise<LeadFormProps> {
  return (await loadLeadFormPropsWithEmployees(supabase)).formProps;
}

export async function loadLeadClaims(supabase: Supabase, ids: string[]): Promise<LeadClaim[]> {
  if (ids.length === 0) return [];
  const { data } = await supabase.rpc("lead_commission_claims", { p_ids: ids });
  return (data ?? []) as LeadClaim[];
}

// Penjualan yang bisa saya klaim komisinya: sudah closing, saya pemilik referral (atau PIC sales bila tanpa
// referral), dan belum diklaim di pengajuan lain (klaim yang sedang diubah, requestId, tetap dihitung milik saya).
export async function loadClaimableLeads(supabase: Supabase, meId: string, requestId: string | null): Promise<Lead[]> {
  const closed = LEAD_STAGES.slice(WON_RANK);
  const { data } = await supabase
    .from("sales_leads")
    .select(LEAD_COLUMNS)
    .in("stage", closed)
    .or(`referral_id.eq.${meId},and(referral_id.is.null,sales_id.eq.${meId})`)
    .order("closed_on", { ascending: false });
  const leads = (data ?? []).map((r) => toLead(r as Record<string, unknown>));
  const claims = await loadLeadClaims(supabase, leads.map((l) => l.id));
  const taken = new Set(claims.filter((c) => c.request_id !== requestId).map((c) => c.lead_id));
  return leads.filter((l) => !taken.has(l.id));
}

type RawRevenueLink = {
  lead_id: string;
  revenue_id: string;
  revenue: {
    id: string;
    revenue_date: string;
    amount: number;
    description: string;
    status: "paid" | "unpaid";
    allocation: string | null;
    project_tx_id?: string | null;
  } | null;
};

// Muat seluruh pembayaran tertaut (DP / termin / pelunasan) untuk semua lead sekaligus.
export async function loadLeadPaymentsMap(supabase: Supabase): Promise<Record<string, LeadPayment[]>> {
  const { data } = await fetchAll<RawRevenueLink>(() =>
    supabase
      .from("revenue_leads")
      .select("lead_id, revenue_id, revenue:revenues(id, revenue_date, amount, description, status, allocation, project_tx_id)"),
  );
  const revCounts = new Map<string, number>();
  for (const row of data) {
    revCounts.set(row.revenue_id, (revCounts.get(row.revenue_id) ?? 0) + 1);
  }
  const map: Record<string, LeadPayment[]> = {};
  for (const row of data) {
    if (!row.revenue) continue;
    const list = map[row.lead_id] ?? [];
    list.push({
      id: row.revenue.id,
      revenue_date: row.revenue.revenue_date,
      amount: Number(row.revenue.amount),
      description: row.revenue.description,
      status: row.revenue.status,
      allocation: row.revenue.allocation,
      shared: (revCounts.get(row.revenue_id) ?? 0) > 1,
      fromJournal: Boolean(row.revenue.project_tx_id),
    });
    map[row.lead_id] = list;
  }
  for (const list of Object.values(map)) {
    list.sort((a, b) => a.revenue_date.localeCompare(b.revenue_date) || a.id.localeCompare(b.id));
  }
  return map;
}

// Muat pembayaran tertaut untuk satu lead (termasuk penanda apakah pembayaran gabungan lintas lead).
export async function loadLeadPayments(supabase: Supabase, leadId: string): Promise<LeadPayment[]> {
  const { data } = await supabase
    .from("revenue_leads")
    .select("lead_id, revenue_id, revenue:revenues(id, revenue_date, amount, description, status, allocation, project_tx_id)")
    .eq("lead_id", leadId);
  const rows = (data ?? []) as unknown as RawRevenueLink[];
  const revIds = [...new Set(rows.map((r) => r.revenue_id))];
  const revCounts = new Map<string, number>();
  if (revIds.length > 0) {
    const { data: allLinks } = await supabase.from("revenue_leads").select("revenue_id").in("revenue_id", revIds);
    for (const l of (allLinks ?? []) as { revenue_id: string }[]) {
      revCounts.set(l.revenue_id, (revCounts.get(l.revenue_id) ?? 0) + 1);
    }
  }
  return rows
    .flatMap((r) =>
      r.revenue
        ? [
            {
              id: r.revenue.id,
              revenue_date: r.revenue.revenue_date,
              amount: Number(r.revenue.amount),
              description: r.revenue.description,
              status: r.revenue.status,
              allocation: r.revenue.allocation,
              shared: (revCounts.get(r.revenue_id) ?? 0) > 1,
              fromJournal: Boolean(r.revenue.project_tx_id),
            },
          ]
        : [],
    )
    .sort((a, b) => a.revenue_date.localeCompare(b.revenue_date) || a.id.localeCompare(b.id));
}
