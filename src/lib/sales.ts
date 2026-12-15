// Penjualan teknologi, stok, dan aset (migrasi 012, docs/fase-2-3/07-penjualan-aset.md).
// Aturan alur resmi ada di database (change_lead_stage, change_asset_status); di sini label & bantuan tampilan.

type Me = { id: string; dept_code: string | null; app_role: string };

// ---------- Penjualan ----------

export const LEAD_STAGES = [
  "lead",
  "contacted",
  "site_visit",
  "stock_checked",
  "quotation",
  "quotation_approved",
  "negotiation",
  "contract",
  "won",
  "paid",
  "work_order",
  "installed",
  "feedback",
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number] | "lost";

export const STAGE_LABEL: Record<LeadStage, string> = {
  lead: "Lead masuk",
  contacted: "Kontak awal",
  site_visit: "Site visit",
  stock_checked: "Stok dicek",
  quotation: "Quotation (F&A)",
  quotation_approved: "Quotation siap",
  negotiation: "Negosiasi",
  contract: "Kontrak",
  won: "Closing (Sales Order)",
  paid: "Lunas",
  work_order: "Work order",
  installed: "Terpasang (BAST)",
  feedback: "Feedback customer",
  lost: "Gagal",
};

// Penjelasan singkat tiap tahap + batas waktu dari SOP.
export const STAGE_HINT: Partial<Record<LeadStage, string>> = {
  lead: "Catat ≤ 1×24 jam setelah lead masuk.",
  contacted: "Jelaskan solusi dan jadwalkan site visit.",
  site_visit: "Site visit report ≤ 2 hari kerja setelah visit.",
  stock_checked: "Cek stok & lead time ke TechOps ≤ 1 hari kerja.",
  quotation: "Sales kirim detail order ke Finance; Finance membuat quotation (target SLA maks. 3 jam). Diskon/custom butuh approval CMO.",
  quotation_approved: "Quotation siap dari Finance / disetujui CMO; Sales kirim ke customer.",
  negotiation: "Follow-up ≤ 2×24 jam.",
  contract: "Bila perlu: Form Permohonan Kontrak ke CA.",
  won: "Sales Order ke F&A & TO. Customer boleh DP 50% atau Lunas; target SLA invoice Finance maks. 3 jam setelah bayar.",
  paid: "Finance mengonfirmasi pelunasan. Pengiriman boleh dimulai sejak DP 50%; setelah barang diterima, Sales tagih pelunasan.",
  work_order: "Work order instalasi ≤ 1 hari kerja setelah lunas.",
  installed: "Instalasi 1 hari + BAST.",
  feedback: "Follow-up kepuasan H+7 setelah BAST.",
};

export const STAGE_STYLE: Record<LeadStage, string> = {
  lead: "bg-slate-100 text-slate-700",
  contacted: "bg-slate-100 text-slate-700",
  site_visit: "bg-sky-100 text-sky-800",
  stock_checked: "bg-sky-100 text-sky-800",
  quotation: "bg-amber-100 text-amber-800",
  quotation_approved: "bg-amber-100 text-amber-800",
  negotiation: "bg-amber-100 text-amber-800",
  contract: "bg-amber-100 text-amber-800",
  won: "bg-brand-100 text-brand-800",
  paid: "bg-brand-700 text-white",
  work_order: "bg-violet-100 text-violet-800",
  installed: "bg-violet-100 text-violet-800",
  feedback: "bg-logo-lime/30 text-slate-900",
  lost: "bg-red-100 text-red-700",
};

export function stageRank(s: LeadStage): number {
  return (LEAD_STAGES as readonly string[]).indexOf(s);
}

export const WON_RANK = stageRank("won");

// Produk/unit/nilai/kode referral terkunci setelah closing (dasar komisi & realisasi), juga bila lead yang pernah
// closing ditandai Gagal lalu dibuka lagi (closed_on tetap terisi; audit S-15, migrasi 071 menjaga hal yang sama).
export function isLeadLocked(l: { stage: LeadStage; closed_on: string | null }): boolean {
  return (l.stage !== "lost" && stageRank(l.stage) >= WON_RANK) || l.closed_on !== null;
}

// Tahap yang dihitung sebagai kebutuhan stok (quotation sampai lunas, belum work order).
export const DEMAND_STAGES: LeadStage[] = ["quotation", "quotation_approved", "negotiation", "contract", "won", "paid"];

export const LEAD_SOURCES = {
  dm: "Digital marketing (DM)",
  referral: "Referral",
  event: "Event",
  visit: "Kunjungan",
  other: "Lainnya",
} as const;

export type LeadSource = keyof typeof LEAD_SOURCES;

// Satu baris produk dalam lead (migrasi 023). product_code kosong = produk belum dipilih.
export type LeadItem = { product_code: string | null; units: number; value: number };

export type Lead = {
  id: string;
  number: string;
  lead_date: string;
  source: LeadSource;
  referral_code: string | null;
  referral_id: string | null;
  customer: string;
  contact: string | null;
  location: string | null;
  product_code: string | null; // ringkasan: produk pertama
  units: number; // ringkasan: total unit
  value: number; // ringkasan: total nilai
  items: LeadItem[];
  sales_id: string;
  notes: string | null;
  stage: LeadStage;
  stage_since: string;
  lost_reason: string | null;
  so_number: string | null;
  closed_on: string | null;
  paid_on: string | null;
  installed_on: string | null;
  created_by: string | null;
  created_at: string;
  sales: { full_name: string } | null;
  referral: { full_name: string } | null;
};

export const LEAD_COLUMNS =
  "id, number, lead_date, source, referral_code, referral_id, customer, contact, location, product_code, units, value, items, sales_id, notes, stage, stage_since, lost_reason, so_number, closed_on, paid_on, installed_on, created_by, created_at, sales:employees!sales_leads_sales_id_fkey(full_name), referral:employees!sales_leads_referral_id_fkey(full_name)";

export function toLead(row: Record<string, unknown>): Lead {
  const lead = row as unknown as Lead;
  const items = (Array.isArray(row.items) ? (row.items as LeadItem[]) : []).map((it) => ({
    product_code: it.product_code || null,
    units: Number(it.units),
    value: Number(it.value),
  }));
  return {
    ...lead,
    value: Number(row.value),
    units: Number(row.units),
    // Lead lama tanpa baris produk: pakai kolom ringkasan.
    items: items.length ? items : [{ product_code: lead.product_code, units: Number(row.units), value: Number(row.value) }],
  };
}

export const MAX_LEAD_ITEMS = 20;

export type LeadInput = {
  lead_date: string;
  source: LeadSource;
  referral_code: string;
  customer: string;
  contact: string;
  location: string;
  items: LeadItem[];
  sales_id: string;
  notes: string;
};

export function isSalesManager(me: Me): boolean {
  return (me.app_role === "head" && me.dept_code === "BDS") || me.app_role === "ceo" || me.app_role === "admin";
}

// Boleh mengubah data lead (RLS update_sales_leads).
export function canEditLead(me: Me, lead: Pick<Lead, "sales_id" | "created_by">): boolean {
  return lead.sales_id === me.id || lead.created_by === me.id || isSalesManager(me);
}

// Pengklaim komisi sebuah penjualan: pemilik kode referral, atau PIC sales bila tanpa referral.
export function commissionOwner(lead: Pick<Lead, "referral_id" | "sales_id">): string {
  return lead.referral_id ?? lead.sales_id;
}

export type LeadEvent = {
  id: number;
  action: "create" | "stage" | "note" | "complaint";
  from_stage: LeadStage | null;
  to_stage: LeadStage | null;
  note: string | null;
  created_at: string;
  actor: { full_name: string } | null;
};

export type LeadClaim = { lead_id: string; request_id: string; number: string; status: string; requester_name: string };

// ---------- Jenis teknologi (untuk filter & label di daftar pipeline) ----------

export const TECH_FAMILIES = {
  brush: "Brush aerator",
  mini: "Mini aerator",
  ebii: "EBII",
  smart_energy: "Smart Energy",
  solar: "Panel surya / PLTS",
  bundle: "Paket (Ecoaerator / Full set)",
  other: "Lainnya / belum dipilih",
} as const;
export type TechFamily = keyof typeof TECH_FAMILIES;

const FAMILY_BY_CODE: Record<string, TechFamily> = {
  "aerator-brush-1f": "brush",
  "aerator-brush-3f": "brush",
  "aerator-mini": "mini",
  "ebii-system": "ebii",
  "smart-energy": "smart_energy",
  "panel-surya-on-grid": "solar",
  "panel-surya-off-grid": "solar",
  ecoaerator: "bundle",
  "full-set-technology": "bundle",
};

// Nama produk dari sheet impor ("Produk di sheet: Brush Aerator (1 Fasa)") untuk lead tanpa produk master.
export function sheetProduct(notes: string | null): string | null {
  return notes?.match(/Produk di sheet: ([^.]+)/)?.[1]?.trim() ?? null;
}

function familyOf(code: string | null, notes: string | null): TechFamily {
  if (code) return FAMILY_BY_CODE[code] ?? "other";
  const s = (sheetProduct(notes) ?? "").toLowerCase();
  if (s.includes("brush")) return "brush";
  if (s.includes("mini")) return "mini";
  if (s.includes("ebii")) return "ebii";
  if (s.includes("smart energy")) return "smart_energy";
  if (s.includes("plts") || s.includes("surya")) return "solar";
  if (s.includes("full set")) return "bundle";
  return "other";
}

// Semua jenis teknologi dalam lead (satu per baris produk).
export function techFamilies(lead: Pick<Lead, "items" | "notes">): TechFamily[] {
  return [...new Set(lead.items.map((it) => familyOf(it.product_code, lead.notes)))];
}

// Nama satu baris produk: produk master, atau nama di sheet impor.
export function itemLabel(it: LeadItem, notes: string | null, productName: Map<string, string>): string {
  if (it.product_code) return productName.get(it.product_code) ?? it.product_code;
  return sheetProduct(notes) ?? "Produk belum dipilih";
}

// Label teknologi yang tampil di daftar, mis. "Aerator Mini ×4 · EBII System ×1".
export function techLabel(lead: Pick<Lead, "items" | "notes">, productName: Map<string, string>): string {
  return lead.items.map((it) => `${itemLabel(it, lead.notes, productName)} ×${it.units}`).join(" · ");
}

// ---------- Stok ----------

export type StockItem = {
  id: string;
  code: string;
  name: string;
  product_code: string | null;
  unit: string;
  min_qty: number;
  notes: string | null;
  is_active: boolean;
};

export const STOCK_MOVE_LABEL = { in: "Masuk", out: "Keluar", adjust: "Penyesuaian (opname)" } as const;
export type StockMoveKind = keyof typeof STOCK_MOVE_LABEL;

export type StockRow = { item: StockItem; onHand: number; demand: number };

// Kondisi barang di daftar Stok: dibandingkan kebutuhan pipeline dan batas minimal.
export function stockCondition(r: StockRow): { label: string; style: string; attention: boolean } {
  const gap = r.onHand - r.demand;
  if (r.onHand < 0) return { label: "Minus", style: "bg-red-100 text-red-800", attention: true };
  if (gap < 0) return { label: `Kurang ${new Intl.NumberFormat("id-ID").format(-gap)}`, style: "bg-red-100 text-red-800", attention: true };
  if (r.onHand === 0) return { label: "Habis", style: "bg-orange-100 text-orange-800", attention: true };
  if (r.item.min_qty > 0 && r.onHand <= r.item.min_qty)
    return { label: "Menipis", style: "bg-orange-100 text-orange-800", attention: true };
  return { label: "Cukup", style: "bg-brand-100 text-brand-800", attention: false };
}

export function canManageStock(me: Me): boolean {
  return me.dept_code === "TO" || me.dept_code === "FA" || me.app_role === "admin";
}

// ---------- Aset ----------

export const ASSET_CATEGORIES = {
  ebii: "EBII",
  smart_energy: "Smart Energy",
  aerator: "Aerator",
  solar: "Panel surya",
  tools: "Perkakas",
  other: "Lainnya",
} as const;
export type AssetCategory = keyof typeof ASSET_CATEGORIES;

export const ASSET_STATUS_LABEL = {
  received: "Diterima (belum terdaftar)",
  registered: "Terdaftar",
  placed: "Ditempatkan",
  damaged: "Rusak",
  lost: "Hilang",
  disposal_proposed: "Diusulkan dihapus",
  disposed: "Dihapus",
} as const;
export type AssetStatus = keyof typeof ASSET_STATUS_LABEL;

export const ASSET_STATUS_STYLE: Record<AssetStatus, string> = {
  received: "bg-amber-100 text-amber-800",
  registered: "bg-brand-100 text-brand-800",
  placed: "bg-brand-700 text-white",
  damaged: "bg-orange-100 text-orange-800",
  lost: "bg-red-100 text-red-700",
  disposal_proposed: "bg-violet-100 text-violet-800",
  disposed: "bg-slate-200 text-slate-600",
};

export type Asset = {
  id: string;
  code: string | null;
  name: string;
  category: AssetCategory;
  status: AssetStatus;
  status_since: string;
  received_on: string;
  location: string | null;
  holder: string | null;
  holder_id?: string | null; // pemegang karyawan (migrasi 088); teks holder dipakai untuk pemegang di luar perusahaan
  value: number | null;
  useful_life_months: number | null;
  reference: string | null;
  lead_id: string | null;
  notes: string | null;
  registered_on: string | null;
  disposal_ceo_at: string | null;
  disposal_fa_at: string | null;
  created_at: string;
  request_id?: string | null; // pengadaan asal (migrasi 034)
};

// Tab di daftar aset: dikelompokkan menurut pekerjaan, bukan nama status.
export const ASSET_TABS = {
  all: "Semua aktif",
  attention: "Perlu tindakan",
  placed: "Ditempatkan",
  registered: "Terdaftar, belum ditempatkan",
  disposed: "Dihapus",
} as const;
export type AssetTab = keyof typeof ASSET_TABS;

export function assetTabOf(status: AssetStatus): AssetTab[] {
  if (status === "disposed") return ["disposed"];
  if (status === "placed") return ["all", "placed"];
  if (status === "registered") return ["all", "registered"];
  return ["all", "attention"]; // diterima (belum terdaftar), rusak, hilang, diusulkan dihapus
}

// Label status singkat di baris daftar aset.
export function assetRowLabel(status: AssetStatus): string {
  if (status === "received") return "Perlu registrasi F&A";
  if (status === "disposal_proposed") return "Usul hapus";
  return ASSET_STATUS_LABEL[status];
}

export const ASSET_COLUMNS =
  "id, code, name, category, status, status_since, received_on, location, holder, holder_id, value, useful_life_months, reference, lead_id, notes, registered_on, disposal_ceo_at, disposal_fa_at, created_at";

export function toAsset(row: Record<string, unknown>): Asset {
  return { ...(row as unknown as Asset), value: row.value === null ? null : Number(row.value) };
}

export function canManageAssets(me: Me): boolean {
  return canManageStock(me);
}

// Nilai buku garis lurus: nilai × (1 − bulan berjalan / umur manfaat), tidak kurang dari 0.
export function bookValue(a: Pick<Asset, "value" | "useful_life_months" | "received_on">, today: string): number | null {
  if (a.value === null || !a.useful_life_months) return null;
  const [y1, m1] = a.received_on.split("-").map(Number);
  const [y2, m2] = today.split("-").map(Number);
  const months = Math.max(0, (y2 - y1) * 12 + (m2 - m1));
  return Math.max(0, Math.round(a.value * (1 - months / a.useful_life_months)));
}

export type AssetEvent = {
  id: number;
  action: "create" | "status" | "maintenance" | "opname" | "note";
  from_status: AssetStatus | null;
  to_status: AssetStatus | null;
  note: string | null;
  done_on: string | null;
  created_at: string;
  actor: { full_name: string } | null;
};

// Lama di tahap/status yang sama, dalam hari.
export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));
}

// Target SLA (SOP Pengiriman Produk kepada Customer): pembuatan quotation & invoice maks. 3 jam.
export const QUOTATION_SLA_HOURS = 3;
export const INVOICE_SLA_HOURS = 3;

export type SlaInfo = {
  targetHours: number;
  elapsedMs: number;
  overdue: boolean;
  label: string;
};

export function formatShortDuration(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  if (totalMin < 60) return `${totalMin} mnt`;
  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) return remMin > 0 ? `${totalHours}j ${remMin}m` : `${totalHours} jam`;
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}h ${remHours}j` : `${days} hari`;
}

// Status SLA 3 jam pada tahap Quotation (Finance membuat quotation dari detail order Sales).
export function leadSlaStatus(stage: LeadStage, stageSince: string | null | undefined, nowMs = Date.now()): SlaInfo | null {
  if (stage !== "quotation" || !stageSince) return null;
  const start = Date.parse(stageSince);
  if (Number.isNaN(start)) return null;
  const limitMs = QUOTATION_SLA_HOURS * 3_600_000;
  const elapsedMs = Math.max(0, nowMs - start);
  const overdue = elapsedMs > limitMs;
  const label = overdue
    ? `Lewat SLA ${QUOTATION_SLA_HOURS} jam (+${formatShortDuration(elapsedMs - limitMs)})`
    : `SLA ${QUOTATION_SLA_HOURS} jam · sisa ${formatShortDuration(limitMs - elapsedMs)}`;
  return { targetHours: QUOTATION_SLA_HOURS, elapsedMs, overdue, label };
}
