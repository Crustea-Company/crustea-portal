// Monitoring KPI + target kuartal (migrasi 013). Lihat docs/fase-2-3/08-monitoring-kpi-target.md.

export const DEPT_ORDER = ["MGT", "CA", "FA", "BDS", "DM", "AQ", "TO"];

export type KpiItem = {
  id: number;
  objective_code: string;
  objective: string;
  dept_code: string;
  item: string;
  pic_type: "person" | "department";
  pic_id: string | null;
  target_value: number | null;
  target_unit: string | null;
  target_period: string | null;
  target_weeks: string | null;
  is_done: boolean;
  realization_note: string | null;
  program_id?: string | null; // program terkait (migrasi 087)
  alloc_label?: string | null; // label alokasi target kuartal: sumber realisasi otomatis (migrasi 087)
  program?: { id: string; name: string } | null;
  updated_at: string | null;
  pic: { full_name: string } | null;
  editor: { full_name: string } | null;
};

export const KPI_COLUMNS =
  "id, objective_code, objective, dept_code, item, pic_type, pic_id, target_value, target_unit, target_period, target_weeks, is_done, realization_note, program_id, alloc_label, program:programs(id, name), updated_at, pic:employees!kpi_items_pic_id_fkey(full_name), editor:employees!kpi_items_updated_by_fkey(full_name)";

type Me = { id: string; dept_code: string | null; app_role: string };

// Sama dengan fungsi can_edit_kpi di database.
export function canEditKpi(me: Me, k: Pick<KpiItem, "dept_code" | "pic_type" | "pic_id">): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (me.app_role === "head" && me.dept_code === k.dept_code) return true;
  return k.pic_type === "person" ? k.pic_id === me.id : me.dept_code === k.dept_code;
}

// Tambah/ubah/hapus item KPI: admin, CEO, head departemen item (sama dengan aturan write_kpi di database).
export function canManageKpi(me: Me, dept: string): boolean {
  return me.app_role === "admin" || me.app_role === "ceo" || (me.app_role === "head" && me.dept_code === dept);
}

export function isMyKpi(me: Me, k: Pick<KpiItem, "dept_code" | "pic_type" | "pic_id">): boolean {
  return k.pic_type === "person" ? k.pic_id === me.id : me.dept_code === k.dept_code;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

// "9-W1;9-W2" -> "Sep W1, Sep W2"
export function formatWeeks(weeks: string | null): string {
  if (!weeks) return "";
  return weeks
    .split(";")
    .map((w) => {
      const [m, wk] = w.trim().split("-");
      const name = MONTHS[Number(m) - 1];
      return name ? `${name} ${wk ?? ""}`.trim() : w.trim();
    })
    .join(", ");
}

export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

// ---------- Realisasi angka per kuartal kalender (migrasi 027) ----------

export type KpiRealization = { kpi_id: number; year: number; quarter: number; value: number; note: string | null; auto?: boolean };
export type Quarter = { year: number; quarter: number };

export const quarterOf = (isoDate: string): Quarter => ({
  year: Number(isoDate.slice(0, 4)),
  quarter: Math.floor((Number(isoDate.slice(5, 7)) - 1) / 3) + 1,
});
export const quarterParam = (q: Quarter) => `${q.year}-Q${q.quarter}`;
export function parseQuarter(s: string | undefined, fallback: Quarter): Quarter {
  const m = s?.match(/^(\d{4})-Q([1-4])$/);
  return m ? { year: Number(m[1]), quarter: Number(m[2]) } : fallback;
}
export function shiftQuarter(q: Quarter, by: number): Quarter {
  const i = q.year * 4 + (q.quarter - 1) + by;
  return { year: Math.floor(i / 4), quarter: (i % 4) + 1 };
}
// Persen capaian angka (null bila item tidak punya target angka).
export const achievement = (value: number, target: number | null) => (target && target > 0 ? Math.round((value / target) * 100) : null);

// ---------- Target kuartal ----------

export type QuarterTarget = { id: number; year: number; quarter: number; total: number; notes: string | null };

export type TargetStrategy = {
  id: number;
  source_id: number;
  strategy: string;
  projection: number;
  note: string | null;
  realization: number | null; // diisi manual; kosong = belum dirinci
  realization_note: string | null;
  sort: number;
};

// Divisi PIC target kuartal (Open Project = TechOps).
export const TARGET_DIVISIONS = ["Bisdev", "Aquaculture", "TechOps"] as const;

export type TargetSource = {
  id: number;
  target_id: number;
  name: string;
  division: string;
  weight: number | null; // persen
  target_amount: number | null; // target alokasi tetap; bila ada, menggantikan bobot x total
  alloc_label: string;
  from_sales: boolean;
  sort: number;
  strategies: TargetStrategy[];
};

export type Revenue = {
  id: string;
  revenue_date: string;
  amount: number;
  allocation: string | null;
  status: "paid" | "unpaid";
  description: string;
  creator: { full_name: string } | null;
  aqua_project_id?: string | null;
  project?: { id?: string; number?: string | null; name?: string | null; type: string } | null; // proyek asal (record_aqua_income), bila ada
  project_tx_id?: string | null; // cermin baris Pemasukan jurnal proyek (migrasi 078): ubah nilai/tanggal di jurnal
  lead_links?: {
    lead: {
      id: string;
      number: string;
      customer: string;
      value: number;
      units: number;
      product_code: string | null;
      items: { product_code: string | null; units: number; value: number }[];
      notes: string | null;
      stage: string;
      paid_on: string | null;
    } | null;
  }[];
};

export const REVENUE_COLUMNS =
  "id, revenue_date, amount, allocation, status, description, aqua_project_id, project_tx_id, creator:employees!revenues_created_by_fkey(full_name), project:aqua_projects(id, number, name, type), lead_links:revenue_leads(lead:sales_leads(id, number, customer, value, units, product_code, items, notes, stage, paid_on))";

// Dana masuk proyek Aquagrowth = modal investor, bukan penjualan (keputusan Athar 4 Des 2026, audit D-1): tidak dihitung
// ke target. Sejak migrasi 077 dicatat di jurnal proyek (Modal masuk); baris pendapatan lama tetap ada tetapi dilewati.
export const isInvestorCapital = (r: { project?: { type: string } | null }) => r.project?.type === "aquagrowth";

export const REVENUE_STATUS = { paid: "Lunas (PAID)", unpaid: "Belum lunas" } as const;

export const quarterLabel = (t: { year: number; quarter: number }) => `Q${t.quarter} ${t.year}`;

// Kuartal kalender: Q4 = Okt-Des. Mengembalikan ["2026-10", "2026-11", "2026-12"].
export function quarterMonths(t: { year: number; quarter: number }): string[] {
  return [0, 1, 2].map((i) => `${t.year}-${String((t.quarter - 1) * 3 + i + 1).padStart(2, "0")}`);
}

export const sourceTarget = (total: number, s: Pick<TargetSource, "weight" | "target_amount">) =>
  s.target_amount != null ? s.target_amount : s.weight == null ? 0 : Math.round((total * s.weight) / 100);

export const hasTarget = (s: Pick<TargetSource, "weight" | "target_amount">) => s.weight != null || s.target_amount != null;

export const sourceProjection = (s: Pick<TargetSource, "strategies">) =>
  s.strategies.reduce((sum, g) => sum + g.projection, 0);

export const OTHER_KEY = "__other";

// Lead lunas dihitung dari pendapatan tertautnya hanya bila ada pendapatan tertaut yang sudah Lunas. Bila semua
// pendapatan tertautnya masih Belum lunas, lead dihitung dari nilainya sendiri (audit P-15): pendapatan belum lunas
// tidak masuk realisasi, jadi tanpa ini penjualannya tidak terhitung di mana pun.
export function countedFromRevenue(links: { status: string | null }[]): boolean {
  return links.some((x) => x.status === "paid");
}

// Realisasi per sumber per bulan. Lunas saja: lead penjualan pada bulan paid_on (ke sumber from_sales),
// pendapatan manual pada bulan tanggalnya (ke sumber dengan label alokasi yang sama; selain itu "lain").
// Lead yang punya pendapatan tertaut LUNAS (revenue_leads, migrasi 016; countedFromRevenue) dihitung dari pendapatannya
// saja, supaya tidak dobel.
export function realization(
  t: QuarterTarget,
  sources: TargetSource[],
  revenues: Pick<Revenue, "revenue_date" | "amount" | "allocation" | "status" | "project">[],
  sales: { paid_on: string | null; value: number; linked?: boolean }[],
): Map<string, number[]> {
  const months = quarterMonths(t);
  const out = new Map<string, number[]>();
  const add = (key: string, date: string, amount: number) => {
    const i = months.indexOf(date.slice(0, 7));
    if (i < 0) return;
    const row = out.get(key) ?? [0, 0, 0];
    row[i] += amount;
    out.set(key, row);
  };
  const byLabel = new Map(sources.map((s) => [allocationKey(s.alloc_label), String(s.id)]));
  const salesSource = sources.find((s) => s.from_sales);
  for (const l of sales) if (l.paid_on && !l.linked) add(salesSource ? String(salesSource.id) : OTHER_KEY, l.paid_on, l.value);
  for (const r of revenues) {
    if (r.status !== "paid" || isInvestorCapital(r)) continue;
    add(byLabel.get(allocationKey(r.allocation)) ?? OTHER_KEY, r.revenue_date, r.amount);
  }
  return out;
}

export const allocationKey = (label: string | null | undefined) => (label ?? "").trim().toLowerCase();

export type AllocationIssue = { label: string | null; count: number; amount: number };

// Pendapatan Lunas (yang dihitung ke target) yang jatuh ke "Alokasi lain" karena labelnya belum dipilih (label null)
// atau tidak sama dengan label sumber mana pun di kuartal ini (audit D-5: dulu tanpa peringatan). Urut nilai terbesar.
export function allocationIssues(
  sources: Pick<TargetSource, "alloc_label">[],
  revenues: Pick<Revenue, "amount" | "allocation" | "status" | "project">[],
): AllocationIssue[] {
  const known = new Set(sources.map((s) => allocationKey(s.alloc_label)));
  const out = new Map<string, AllocationIssue>();
  for (const r of revenues) {
    if (r.status !== "paid" || isInvestorCapital(r)) continue;
    const key = allocationKey(r.allocation);
    if (key && known.has(key)) continue;
    const row = out.get(key) ?? { label: key ? r.allocation!.trim() : null, count: 0, amount: 0 };
    row.count += 1;
    row.amount += r.amount;
    out.set(key, row);
  }
  return [...out.values()].sort((a, b) => b.amount - a.amount);
}

/**
 * Realisasi otomatis item KPI dari target kuartal (audit I-5): jumlah realisasi sumber target yang label alokasinya
 * sama dengan `alloc_label` item. Angka yang diketik manual selalu menang; tanpa sumber yang cocok = tanpa angka.
 */
export function autoRealization(
  k: Pick<KpiItem, "id" | "alloc_label">,
  q: Quarter,
  sources: Pick<TargetSource, "id" | "alloc_label">[],
  real: Map<string, number[]>,
): KpiRealization | null {
  const key = allocationKey(k.alloc_label);
  if (!key) return null;
  const src = sources.find((s) => allocationKey(s.alloc_label) === key);
  if (!src) return null;
  const value = (real.get(String(src.id)) ?? []).reduce((t, x) => t + x, 0);
  return { kpi_id: k.id, year: q.year, quarter: q.quarter, value, note: "Otomatis dari realisasi target kuartal", auto: true };
}
