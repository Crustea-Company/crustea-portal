// Papan Pelanggan (halaman /pelanggan): menggabungkan riwayat lead, proyek, kiriman, dan aset per pelanggan
// supaya rinciannya bisa dibuka langsung di daftar, plus kelompok (tab), filter, dan urutan.

import { normalizeText, searchTerms } from "./search";
import { WON_RANK, stageRank, type AssetStatus, type LeadStage } from "./sales";
import type { ShipmentStage } from "./shipments";
import type { AquaStage, ProjectType } from "./aquaculture";

export type CustLead = {
  id: string;
  number: string | null;
  customer: string;
  customer_id: string;
  stage: LeadStage;
  lead_date: string;
  contact: string | null;
  location: string | null;
  value: number;
  closed_on: string | null;
  paid_on: string | null;
  lost_reason: string | null;
  sales_id: string | null;
  sales_name: string | null;
  updated_at?: string;
};
export type CustProject = {
  id: string;
  number: string | null;
  name: string;
  type: ProjectType;
  stage: AquaStage;
  partner: string | null;
  customer_id: string;
  created_at: string;
  updated_at?: string;
};
export type CustShipment = {
  id: string;
  number: string | null;
  purpose: string;
  stage: ShipmentStage;
  ship_date: string | null;
  receiver_name: string | null;
  receiver_location: string | null;
  customer_id: string;
  created_at: string;
  updated_at?: string;
};
export type CustAsset = {
  id: string;
  code: string | null;
  name: string;
  status: AssetStatus;
  location: string | null;
  holder: string | null;
  customer_id: string;
  created_at: string;
  updated_at?: string;
};

export type CustomerRow = {
  id: string;
  name: string;
  note: string | null;
  created_at: string;
  updated_at?: string;
  lastUpdated: string;
  leads: CustLead[]; // semua lead (terbaru dulu)
  activeLeads: CustLead[]; // lead bukan gagal (terbaru dulu)
  lostLeads: CustLead[]; // lead berstatus gagal / dibatalkan (terbaru dulu)
  latestDeal: CustLead | null; // deal sah terbaru
  latestOpen: CustLead | null; // prospek aktif terbaru
  projects: CustProject[];
  shipments: CustShipment[];
  assets: CustAsset[];
  contacts: string[];
  locations: string[];
  aliases: string[];
  salesNames: string[];
  salesIds: string[];
  dealCount: number;
  dealValue: number; // total nilai pembelian sah (tahap ≥ Closing dan BUKAN gagal)
  openCount: number;
  openValue: number; // nilai prospek berjalan (belum closing, bukan gagal)
  lostCount: number; // jumlah lead gagal (tidak dihitung ke nilai pembelian/prospek)
  lastActivity: string; // tanggal (YYYY-MM-DD) kegiatan aktif terakhir, atau fallback ke gagal/tercatat
  activeTotal: number; // jumlah riwayat aktif (lead bukan gagal + proyek + kiriman + aset)
  total: number; // jumlah seluruh riwayat termasuk lead gagal
  duplicate: boolean;
};

/** Lead dihitung sebagai pembelian HANYA bila tahapnya ≥ Closing dan TIDAK berstatus Gagal (konsisten dengan Penjualan). */
export const isDeal = (l: Pick<CustLead, "stage">) => l.stage !== "lost" && stageRank(l.stage) >= WON_RANK;
export const isOpenLead = (l: Pick<CustLead, "stage">) => l.stage !== "lost" && stageRank(l.stage) < WON_RANK;
export const isLostLead = (l: Pick<CustLead, "stage">) => l.stage === "lost";

const tidy = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ");
const uniq = (list: (string | null | undefined)[]) => {
  const seen = new Map<string, string>();
  for (const v of list) {
    const t = tidy(v);
    if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  }
  return [...seen.values()];
};

function groupBy<T extends { customer_id: string }>(rows: T[]) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const arr = m.get(r.customer_id);
    if (arr) arr.push(r);
    else m.set(r.customer_id, [r]);
  }
  return m;
}

export function buildCustomerRows(
  customers: { id: string; name: string; note: string | null; created_at: string; updated_at?: string }[],
  leads: CustLead[],
  projects: CustProject[],
  shipments: CustShipment[],
  assets: CustAsset[],
  duplicateIds: Set<string> = new Set(),
): CustomerRow[] {
  const L = groupBy(leads);
  const P = groupBy(projects);
  const S = groupBy(shipments);
  const A = groupBy(assets);
  return customers.map((c) => {
    const ls = [...(L.get(c.id) ?? [])].sort((a, b) => b.lead_date.localeCompare(a.lead_date));
    const ps = [...(P.get(c.id) ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const ss = [...(S.get(c.id) ?? [])].sort((a, b) => (b.ship_date ?? b.created_at).localeCompare(a.ship_date ?? a.created_at));
    const as = [...(A.get(c.id) ?? [])].sort((a, b) => (a.code ?? "").localeCompare(b.code ?? ""));
    const activeLeads = ls.filter((l) => !isLostLead(l));
    const lostLeads = ls.filter(isLostLead);
    const deals = activeLeads.filter(isDeal);
    const open = activeLeads.filter(isOpenLead);

    const activeDates = [
      ...activeLeads.flatMap((l) => [l.lead_date, l.closed_on, l.paid_on]),
      ...ps.map((p) => p.created_at.slice(0, 10)),
      ...ss.map((s) => s.ship_date ?? s.created_at.slice(0, 10)),
      ...as.map((a) => a.created_at.slice(0, 10)),
    ].filter((d): d is string => !!d);
    const fallbackDates = lostLeads.map((l) => l.lead_date).filter(Boolean);
    const dates = activeDates.length ? activeDates : fallbackDates;
    const lastActivity = dates.length ? dates.reduce((m, d) => (d > m ? d : m)) : c.created_at.slice(0, 10);
    const updateStamps = [
      c.updated_at ?? c.created_at,
      ...ls.map((l) => l.updated_at ?? l.lead_date),
      ...ps.map((p) => p.updated_at ?? p.created_at),
      ...ss.map((s) => s.updated_at ?? s.created_at),
      ...as.map((a) => a.updated_at ?? a.created_at),
    ].filter(Boolean);
    const lastUpdated = updateStamps.reduce((m, d) => (d > m ? d : m), c.updated_at ?? c.created_at);

    const own = c.name.trim().toLowerCase();
    const sales = new Map<string, string>();
    for (const l of activeLeads.length ? activeLeads : ls) if (l.sales_id) sales.set(l.sales_id, l.sales_name ?? "-");
    const allSalesIds = new Set<string>();
    for (const l of ls) if (l.sales_id) allSalesIds.add(l.sales_id);

    return {
      id: c.id,
      name: c.name,
      note: c.note,
      created_at: c.created_at,
      updated_at: c.updated_at,
      lastUpdated,
      leads: ls,
      activeLeads,
      lostLeads,
      latestDeal: deals[0] ?? null,
      latestOpen: open[0] ?? null,
      projects: ps,
      shipments: ss,
      assets: as,
      contacts: uniq([...activeLeads.map((l) => l.contact), ...lostLeads.map((l) => l.contact)]),
      locations: uniq([
        ...activeLeads.map((l) => l.location),
        ...ss.map((s) => s.receiver_location),
        ...as.map((a) => a.location),
        ...lostLeads.map((l) => l.location),
      ]),
      aliases: uniq([...ls.map((l) => l.customer), ...ps.map((p) => p.partner), ...ss.map((s) => s.receiver_name), ...as.map((a) => a.holder)]).filter(
        (n) => n.toLowerCase() !== own,
      ),
      salesNames: [...sales.values()],
      salesIds: [...allSalesIds],
      dealCount: deals.length,
      dealValue: deals.reduce((s, l) => s + l.value, 0),
      openCount: open.length,
      openValue: open.reduce((s, l) => s + l.value, 0),
      lostCount: lostLeads.length,
      lastActivity,
      activeTotal: activeLeads.length + ps.length + ss.length + as.length,
      total: ls.length + ps.length + ss.length + as.length,
      duplicate: duplicateIds.has(c.id),
    };
  });
}

export const CUSTOMER_TABS = [
  { key: "semua", label: "Semua", hint: "Seluruh pelanggan" },
  { key: "beli", label: "Sudah beli", hint: "Punya pembelian sah (closing dan bukan gagal)" },
  { key: "prospek", label: "Prospek", hint: "Punya lead aktif berjalan, belum pernah closing" },
  { key: "proyek", label: "Mitra proyek", hint: "Tercatat sebagai mitra/klien proyek" },
  { key: "kiriman", label: "Kiriman & aset", hint: "Pernah menerima kiriman atau memegang aset" },
  { key: "arsip", label: "Gagal / Kosong", hint: "Hanya punya lead gagal atau belum ada riwayat aktif" },
] as const;
export type CustomerTab = (typeof CUSTOMER_TABS)[number]["key"];

export function matchesCustomerTab(c: CustomerRow, tab: CustomerTab): boolean {
  switch (tab) {
    case "beli":
      return c.dealCount > 0;
    case "prospek":
      return c.dealCount === 0 && c.openCount > 0;
    case "proyek":
      return c.projects.length > 0;
    case "kiriman":
      return c.shipments.length > 0 || c.assets.length > 0;
    case "arsip":
      return c.activeTotal === 0;
    default:
      return true;
  }
}

export const CUSTOMER_SORTS = {
  aktif: "Aktivitas terbaru",
  diperbarui: "Terakhir diperbarui",
  az: "Nama A–Z",
  za: "Nama Z–A",
  nilai: "Nilai pembelian terbesar",
  pipeline: "Nilai prospek terbesar",
  riwayat: "Riwayat terbanyak",
  lama: "Paling lama tidak aktif",
  baru: "Baru tercatat",
} as const;
export type CustomerSort = keyof typeof CUSTOMER_SORTS;

export function sortCustomers(list: CustomerRow[], sort: CustomerSort): CustomerRow[] {
  const byName = (a: CustomerRow, b: CustomerRow) => a.name.localeCompare(b.name, "id");
  const f: Record<CustomerSort, (a: CustomerRow, b: CustomerRow) => number> = {
    aktif: (a, b) => b.lastActivity.localeCompare(a.lastActivity),
    diperbarui: (a, b) => b.lastUpdated.localeCompare(a.lastUpdated),
    az: byName,
    za: (a, b) => -byName(a, b),
    nilai: (a, b) => b.dealValue - a.dealValue,
    pipeline: (a, b) => b.openValue - a.openValue,
    riwayat: (a, b) => b.activeTotal - a.activeTotal || b.total - a.total,
    lama: (a, b) => a.lastActivity.localeCompare(b.lastActivity),
    baru: (a, b) => b.created_at.localeCompare(a.created_at),
  };
  return [...list].sort((a, b) => f[sort](a, b) || byName(a, b));
}

export type CustomerFilter = {
  q: string;
  sales: string | string[]; // id PIC sales
  leadStage: string | string[]; // tahap lead (salah satu lead pelanggan ada di tahap ini)
  activity: "" | "30" | "90" | "365" | "lama"; // aktif dalam N hari / tidak aktif > 1 tahun
  duplicateOnly: boolean;
};

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function customerSearchText(c: CustomerRow): string {
  return normalizeText(
    [
      c.name,
      c.note,
      ...c.aliases,
      ...c.contacts,
      ...c.locations,
      ...c.salesNames,
      ...c.leads.map((l) => `${l.number ?? ""} ${l.lost_reason ?? ""}`),
      ...c.projects.map((p) => `${p.number ?? ""} ${p.name}`),
      ...c.shipments.map((s) => `${s.number ?? ""} ${s.purpose}`),
      ...c.assets.map((a) => `${a.code ?? ""} ${a.name}`),
    ]
      .filter(Boolean)
      .join(" "),
  );
}

export function filterCustomerRows(list: CustomerRow[], f: CustomerFilter, today: string): CustomerRow[] {
  const terms = searchTerms(f.q);
  const salesList = Array.isArray(f.sales) ? f.sales : f.sales ? [f.sales] : [];
  const stageList = Array.isArray(f.leadStage) ? f.leadStage : f.leadStage ? [f.leadStage] : [];
  return list.filter((c) => {
    if (f.duplicateOnly && !c.duplicate) return false;
    if (salesList.length > 0 && !salesList.some((id) => c.salesIds.includes(id))) return false;
    if (stageList.length > 0 && !c.leads.some((l) => stageList.includes(l.stage))) return false;
    if (f.activity) {
      const age = daysBetween(c.lastActivity, today);
      if (f.activity === "lama" ? age <= 365 : age > Number(f.activity)) return false;
    }
    if (terms.length) {
      const hay = customerSearchText(c);
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}
