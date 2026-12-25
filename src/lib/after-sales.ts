// Sistem Tiket After Sales (migrasi 111 & 124).
// Prioritas P1/P2/P3, Eskalasi L1->L2->L3, Checklist 4 Cek Awal, Wajib Penyebab & Solusi, Survei Kepuasan 1–5,
// SLA PLTS (maks. 14 hari) / Non-PLTS (maks. 7 hari), Garansi, Nomor WO, Penawaran Servis, Klaim Pabrikan HSP,
// & Link Form Publik Vendor HSP.

export type TicketPriority = "p1" | "p2" | "p3";
export type TicketLevel = "l1" | "l2" | "l3";
export type TicketStatus = "new" | "in_progress" | "waiting_customer" | "resolved" | "closed";
export type TicketSlaCategory = "plts" | "non_plts";
export type WarrantyDecision = "pending" | "in_warranty" | "out_of_warranty";
export type ServiceQuoteStatus = "none" | "draft" | "sent" | "approved" | "rejected" | "paid";
export type ManufacturerClaimStatus = "none" | "submitted" | "in_review" | "approved" | "replaced" | "rejected";

export type ServiceQuoteItem = {
  description: string;
  qty: number;
  unit: string;
  unit_price: number;
};

export type TicketPrecheck = {
  sim_ok?: boolean;
  power_ok?: boolean;
  signal_ok?: boolean;
  device_ok?: boolean;
};

export type TicketEventRow = {
  id: number;
  ticket_id: string;
  action: "open" | "status" | "escalate" | "note" | "survey" | "vendor_update";
  note: string | null;
  created_at: string;
  actor: { full_name: string } | null;
};

export type AfterSalesTicket = {
  id: string;
  number: string;
  lead_id: string | null;
  asset_id: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  priority: TicketPriority;
  level: TicketLevel;
  status: TicketStatus;
  program_label: string | null;
  title: string;
  symptoms: string;
  precheck: TicketPrecheck;
  opened_by: string;
  assigned_to: string | null;
  root_cause: string | null;
  resolution: string | null;
  survey_score: number | null;
  survey_benefit: string | null;
  survey_improve: string | null;
  survey_at: string | null;
  opened_at: string;
  updated_at: string;
  closed_at: string | null;
  // Migrasi 124: SLA PLTS/Non-PLTS, Garansi, WO, Penawaran Servis, Klaim Pabrikan, Token Vendor HSP.
  sla_category: TicketSlaCategory;
  warranty_decision: WarrantyDecision;
  warranty_reason: string | null;
  vendor_name: string | null;
  wo_number: string | null;
  service_quote_status: ServiceQuoteStatus;
  service_quote_amount: number | null;
  service_quote_items: ServiceQuoteItem[];
  service_paid_at: string | null;
  sla_due_on: string | null;
  manufacturer_claim_status: ManufacturerClaimStatus;
  vendor_share_token?: string | null;
  vendor_token_expires_at?: string | null;
  opener?: { full_name: string } | null;
  assignee?: { full_name: string } | null;
  asset?: {
    id: string;
    code: string | null;
    name: string;
    device_uid?: string | null;
    category?: string | null;
    location?: string | null;
    imei?: string | null;
    warranty_expires_on?: string | null;
    vendor_name?: string | null;
  } | null;
  lead?: { id: string; number: string; customer: string; sales_id: string; location?: string | null; contact?: string | null } | null;
  customer?: { id: string; name: string } | null;
};

export const TICKET_SLA_CATEGORIES: Record<
  TicketSlaCategory,
  { label: string; shortLabel: string; days: number; badgeStyle: string }
> = {
  plts: {
    label: "PLTS / Smart Energy (SLA maks. 14 hari)",
    shortLabel: "PLTS · 14 hr",
    days: 14,
    badgeStyle: "bg-amber-100 text-amber-950",
  },
  non_plts: {
    label: "Non-PLTS / EBII / Aerator (SLA maks. 7 hari)",
    shortLabel: "Non-PLTS · 7 hr",
    days: 7,
    badgeStyle: "bg-sky-100 text-sky-900",
  },
};

export const WARRANTY_DECISIONS: Record<WarrantyDecision, { label: string; shortLabel: string; style: string }> = {
  pending: { label: "Belum ditentukan", shortLabel: "Cek garansi", style: "bg-slate-100 text-slate-700" },
  in_warranty: { label: "Ya — Masuk Garansi", shortLabel: "Masuk Garansi", style: "bg-brand-100 text-brand-900" },
  out_of_warranty: { label: "Tidak — Di Luar Garansi (Berbayar)", shortLabel: "Luar Garansi", style: "bg-orange-100 text-orange-900" },
};

export const SERVICE_QUOTE_STATUSES: Record<ServiceQuoteStatus, { label: string; style: string }> = {
  none: { label: "Tidak perlu penawaran", style: "bg-slate-100 text-slate-600" },
  draft: { label: "Draf penawaran", style: "bg-slate-200 text-slate-800" },
  sent: { label: "Penawaran dikirim", style: "bg-sky-100 text-sky-900" },
  approved: { label: "Disetujui customer", style: "bg-brand-100 text-brand-900" },
  rejected: { label: "Ditolak customer", style: "bg-red-100 text-red-800" },
  paid: { label: "Biaya servis dibayar", style: "bg-brand-700 text-white" },
};

export const MANUFACTURER_CLAIM_STATUSES: Record<ManufacturerClaimStatus, { label: string; style: string }> = {
  none: { label: "Tidak ada klaim pabrikan", style: "bg-slate-100 text-slate-600" },
  submitted: { label: "Diajukan ke pabrikan / HSP", style: "bg-sky-100 text-sky-900" },
  in_review: { label: "Sedang diperiksa pabrikan", style: "bg-amber-100 text-amber-950" },
  approved: { label: "Klaim disetujui", style: "bg-brand-100 text-brand-900" },
  replaced: { label: "Part pengganti diterima", style: "bg-brand-700 text-white" },
  rejected: { label: "Klaim ditolak pabrikan", style: "bg-red-100 text-red-800" },
};

export const TICKET_PRIORITIES: Record<
  TicketPriority,
  {
    code: string;
    label: string;
    slaShort: string;
    examples: string;
    badgeStyle: string;
    cardStyle: string;
  }
> = {
  p1: {
    code: "P1",
    label: "P1 Kritis",
    slaShort: "Darurat · Target selesai maks. 14 hr (PLTS) / 7 hr (Non-PLTS)",
    examples: "Aerator/PLTS/monitoring mati total, risiko kematian udang/ikan, atau offline ≥ 24 jam saat kolam berisi. Segera eskalasi & koordinasi PIC!",
    badgeStyle: "bg-red-600 text-white",
    cardStyle: "border-red-200 bg-red-50/40",
  },
  p2: {
    code: "P2",
    label: "P2 Penting",
    slaShort: "Prioritas tinggi · Target selesai maks. 14 hr (PLTS) / 7 hr (Non-PLTS)",
    examples: "Sensor tidak akurat, perangkat offline / paket data habis, atau inverter/Smart Energy bermasalah tanpa risiko langsung ke panen.",
    badgeStyle: "bg-amber-500 text-white",
    cardStyle: "border-amber-200 bg-amber-50/40",
  },
  p3: {
    code: "P3",
    label: "P3 Umum",
    slaShort: "Umum · Jadwal penanganan menyesuaikan kategori perangkat & kesepakatan customer",
    examples: "Pertanyaan penggunaan, permintaan pelatihan ulang, pengecekan berkala, atau permintaan laporan data.",
    badgeStyle: "bg-sky-600 text-white",
    cardStyle: "border-sky-200 bg-sky-50/40",
  },
};

export const TICKET_LEVELS: Record<TicketLevel, { label: string; style: string }> = {
  l1: { label: "L1 · Order Owner / BDS", style: "bg-brand-100 text-brand-900" },
  l2: { label: "L2 · Tim Teknologi", style: "bg-sky-100 text-sky-900" },
  l3: { label: "L3 · Head of Tech & Ops", style: "bg-red-100 text-red-900" },
};

export const TICKET_STATUSES: Record<TicketStatus, { label: string; style: string }> = {
  new: { label: "Baru", style: "bg-amber-100 text-amber-900" },
  in_progress: { label: "Dalam penanganan", style: "bg-sky-100 text-sky-900" },
  waiting_customer: { label: "Menunggu customer / vendor / part", style: "bg-violet-100 text-violet-900" },
  resolved: { label: "Selesai (tunggu konfirmasi)", style: "bg-brand-100 text-brand-900" },
  closed: { label: "Ditutup", style: "bg-slate-200 text-slate-700" },
};

export const PRECHECK_ITEMS: { key: keyof TicketPrecheck; label: string }[] = [
  { key: "sim_ok", label: "Paket data / kartu SIM aktif dan masih berkuota" },
  { key: "power_ok", label: "Sumber listrik / panel surya / baterai menyala normal" },
  { key: "signal_ok", label: "Kekuatan sinyal seluler di lokasi perangkat mencukupi" },
  { key: "device_ok", label: "Perangkat & sensor tidak dimatikan, dipindah, atau kotor" },
];

export function isTicketSlaCategory(v: unknown): v is TicketSlaCategory {
  return v === "plts" || v === "non_plts";
}

export function isWarrantyDecision(v: unknown): v is WarrantyDecision {
  return v === "pending" || v === "in_warranty" || v === "out_of_warranty";
}

export function isServiceQuoteStatus(v: unknown): v is ServiceQuoteStatus {
  return v === "none" || v === "draft" || v === "sent" || v === "approved" || v === "rejected" || v === "paid";
}

export function isManufacturerClaimStatus(v: unknown): v is ManufacturerClaimStatus {
  return v === "none" || v === "submitted" || v === "in_review" || v === "approved" || v === "replaced" || v === "rejected";
}

export function normalizePrecheck(raw: unknown): TicketPrecheck {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  return {
    sim_ok: Boolean(o.sim_ok),
    power_ok: Boolean(o.power_ok),
    signal_ok: Boolean(o.signal_ok),
    device_ok: Boolean(o.device_ok),
  };
}

export function normalizeServiceQuoteItems(raw: unknown): ServiceQuoteItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ServiceQuoteItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const description = typeof o.description === "string" ? o.description.trim() : "";
    const qty = Math.max(0, Number(o.qty) || 0);
    const unit = typeof o.unit === "string" && o.unit.trim() ? o.unit.trim() : "unit";
    const unit_price = Math.max(0, Math.round(Number(o.unit_price) || 0));
    if (!description && unit_price === 0) continue;
    out.push({ description: description || "Biaya servis", qty: qty || 1, unit, unit_price });
  }
  return out;
}

export function sumServiceQuoteItems(items: readonly ServiceQuoteItem[]): number {
  return items.reduce((acc, it) => acc + Math.round((it.qty || 0) * (it.unit_price || 0)), 0);
}

export function countPrecheckDone(p: TicketPrecheck): number {
  return PRECHECK_ITEMS.filter((it) => Boolean(p[it.key])).length;
}

function addDaysIso(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function diffDaysIso(targetIso: string, todayIso: string): number {
  const [ty, tm, td] = targetIso.split("-").map(Number);
  const [ny, nm, nd] = todayIso.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(ny, nm - 1, nd)) / 86_400_000);
}

// Hitung target tanggal selesai SLA:
// - PLTS / Smart Energy: +14 hari
// - Non-PLTS: +7 hari
// - Di luar garansi: mulai dihitung sejak tanggal pembayaran biaya servis (service_paid_at); jika belum dibayar, null.
export function computeTicketSlaDue(input: {
  slaCategory: TicketSlaCategory;
  warrantyDecision: WarrantyDecision;
  servicePaidAt: string | null | undefined;
  baseDate: string; // YYYY-MM-DD (tanggal buka tiket)
}): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.baseDate)) return null;
  const days = input.slaCategory === "plts" ? 14 : 7;
  if (input.warrantyDecision === "out_of_warranty") {
    if (!input.servicePaidAt || !/^\d{4}-\d{2}-\d{2}$/.test(input.servicePaidAt)) return null;
    return addDaysIso(input.servicePaidAt, days);
  }
  return addDaysIso(input.baseDate, days);
}

export type TicketSlaAlert = {
  state: "waiting_payment" | "overdue" | "soon" | "ok" | "none";
  daysLeft: number | null;
  label: string;
  badgeStyle: string;
};

export function ticketSlaAlertOf(
  ticket: Pick<AfterSalesTicket, "status" | "sla_due_on" | "warranty_decision" | "service_paid_at" | "sla_category">,
  today: string,
): TicketSlaAlert {
  if (ticket.status === "closed") {
    return { state: "none", daysLeft: null, label: "", badgeStyle: "" };
  }
  if (ticket.warranty_decision === "out_of_warranty" && !ticket.service_paid_at && !ticket.sla_due_on) {
    return {
      state: "waiting_payment",
      daysLeft: null,
      label: "SLA menunggu bayar servis",
      badgeStyle: "bg-slate-100 text-slate-700 border border-slate-200",
    };
  }
  if (!ticket.sla_due_on || !/^\d{4}-\d{2}-\d{2}$/.test(ticket.sla_due_on)) {
    return { state: "none", daysLeft: null, label: "", badgeStyle: "" };
  }
  const daysLeft = diffDaysIso(ticket.sla_due_on, today);
  if (daysLeft < 0) {
    return {
      state: "overdue",
      daysLeft,
      label: `Lewat SLA ${Math.abs(daysLeft)} hr`,
      badgeStyle: "bg-red-100 text-red-800 border border-red-200",
    };
  }
  if (daysLeft <= 2) {
    return {
      state: "soon",
      daysLeft,
      label: daysLeft === 0 ? "SLA jatuh tempo hari ini!" : `SLA sisa ${daysLeft} hr`,
      badgeStyle: "bg-orange-100 text-orange-900 border border-orange-300",
    };
  }
  return {
    state: "ok",
    daysLeft,
    label: `SLA sisa ${daysLeft} hr`,
    badgeStyle: "bg-brand-50 text-brand-800 border border-brand-200",
  };
}

export function ticketCustomerLabel(t: Pick<AfterSalesTicket, "lead" | "customer" | "customer_name" | "asset">): string {
  return (
    t.lead?.customer ||
    t.customer?.name ||
    t.customer_name ||
    t.asset?.name ||
    "Pelanggan"
  );
}

export function toAfterSalesTicket(row: Record<string, unknown>): AfterSalesTicket {
  const unwrap = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null));
  return {
    ...(row as unknown as AfterSalesTicket),
    lead_id: typeof row.lead_id === "string" ? row.lead_id : null,
    asset_id: typeof row.asset_id === "string" ? row.asset_id : null,
    customer_id: typeof row.customer_id === "string" ? row.customer_id : null,
    customer_name: typeof row.customer_name === "string" ? row.customer_name : null,
    precheck: normalizePrecheck(row.precheck),
    sla_category: isTicketSlaCategory(row.sla_category) ? row.sla_category : "non_plts",
    warranty_decision: isWarrantyDecision(row.warranty_decision) ? row.warranty_decision : "pending",
    warranty_reason: typeof row.warranty_reason === "string" ? row.warranty_reason : null,
    vendor_name: typeof row.vendor_name === "string" ? row.vendor_name : null,
    wo_number: typeof row.wo_number === "string" ? row.wo_number : null,
    service_quote_status: isServiceQuoteStatus(row.service_quote_status) ? row.service_quote_status : "none",
    service_quote_amount:
      row.service_quote_amount === null || row.service_quote_amount === undefined
        ? null
        : Number(row.service_quote_amount),
    service_quote_items: normalizeServiceQuoteItems(row.service_quote_items),
    service_paid_at: typeof row.service_paid_at === "string" ? row.service_paid_at : null,
    sla_due_on: typeof row.sla_due_on === "string" ? row.sla_due_on : null,
    manufacturer_claim_status: isManufacturerClaimStatus(row.manufacturer_claim_status)
      ? row.manufacturer_claim_status
      : "none",
    vendor_share_token: typeof row.vendor_share_token === "string" ? row.vendor_share_token : null,
    vendor_token_expires_at: typeof row.vendor_token_expires_at === "string" ? row.vendor_token_expires_at : null,
    opener: unwrap<{ full_name: string }>(row.opener),
    assignee: unwrap<{ full_name: string }>(row.assignee),
    asset: unwrap<NonNullable<AfterSalesTicket["asset"]>>(row.asset),
    lead: unwrap<NonNullable<AfterSalesTicket["lead"]>>(row.lead),
    customer: unwrap<{ id: string; name: string }>(row.customer),
  };
}

export function canManageTicket(
  me: { id: string; app_role: string; dept_code?: string | null },
  ticket: { opened_by: string },
  leadSalesId?: string | null,
): boolean {
  const isManager =
    (me.app_role === "head" && me.dept_code === "BDS") ||
    me.app_role === "ceo" ||
    me.app_role === "admin";
  return (
    ticket.opened_by === me.id ||
    (Boolean(leadSalesId) && leadSalesId === me.id) ||
    isManager ||
    me.dept_code === "BDS" ||
    me.dept_code === "TO" ||
    me.dept_code === "AQ"
  );
}

// Menentukan apakah sebuah tiket terbuka perlu muncul di tab "Menunggu saya" Beranda untuk karyawan ini.
export function ticketActionFor(
  me: { id: string; app_role: string; dept_code?: string | null },
  ticket: {
    status: TicketStatus;
    level: TicketLevel;
    priority: TicketPriority;
    lead_sales_id?: string | null;
    opened_by?: string | null;
  },
): string | null {
  if (ticket.status === "closed") return null;
  const ownerId = ticket.lead_sales_id || ticket.opened_by || "";
  if (ticket.status === "resolved") {
    if (ownerId === me.id || me.app_role === "ceo") {
      return "Konfirmasi customer & tutup tiket";
    }
    return null;
  }
  if (ticket.level === "l3") {
    if ((me.dept_code === "TO" && me.app_role === "head") || me.app_role === "ceo" || me.app_role === "admin") {
      return `Eskalasi L3 (${TICKET_PRIORITIES[ticket.priority].code})`;
    }
    return null;
  }
  if (ticket.level === "l2" || ticket.priority === "p1" || ticket.priority === "p2") {
    if (me.dept_code === "TO") {
      return `Tangani tiket ${TICKET_PRIORITIES[ticket.priority].code}`;
    }
  }
  if (ownerId === me.id && ticket.status === "waiting_customer") {
    return "Follow-up customer / vendor";
  }
  return null;
}

// Template pesan WhatsApp siap kirim ke Vendor (mis. HSP) lengkap dengan ID Unit QR, detail WO & link form update tanpa login.
export function buildVendorWhatsAppText(
  ticket: AfterSalesTicket,
  vendorPortalUrl?: string | null,
): string {
  const lines: string[] = [
    `*WORK ORDER / PENANGANAN AFTER SALES — CRUSTEA*`,
    `No. Tiket: ${ticket.number}`,
  ];
  if (ticket.wo_number) lines.push(`No. WO: ${ticket.wo_number}`);
  lines.push(`Pelanggan: ${ticketCustomerLabel(ticket)}`);
  const loc = ticket.asset?.location || ticket.lead?.location;
  if (loc) lines.push(`Lokasi: ${loc}`);
  if (ticket.asset) {
    if (ticket.asset.device_uid) lines.push(`ID Unit (QR): ${ticket.asset.device_uid}`);
    lines.push(`Perangkat: ${[ticket.asset.code, ticket.asset.name].filter(Boolean).join(" · ")}`);
    if (ticket.asset.imei) lines.push(`IMEI / SN: ${ticket.asset.imei}`);
  }
  lines.push(`Kategori SLA: ${TICKET_SLA_CATEGORIES[ticket.sla_category].label}`);
  if (ticket.sla_due_on) lines.push(`Target Selesai (SLA): ${ticket.sla_due_on}`);
  lines.push(`Status Garansi: ${WARRANTY_DECISIONS[ticket.warranty_decision].label}`);
  lines.push(``);
  lines.push(`*Keluhan:*`);
  lines.push(ticket.title);
  if (ticket.symptoms) lines.push(ticket.symptoms);
  if (vendorPortalUrl) {
    lines.push(``);
    lines.push(`Foto keluhan awal dapat dilihat langsung di tautan berikut, sekaligus untuk input hasil diagnosa, tindakan perbaikan, & unggah foto/BA (tanpa perlu login):`);
    lines.push(vendorPortalUrl);
  }
  lines.push(``);
  lines.push(`Terima kasih — Tim Crustea Indonesia`);
  return lines.join("\n");
}

// Template pesan WhatsApp siap kirim ke Pelanggan (keputusan garansi, penawaran servis, atau konfirmasi BA selesai).
export function buildCustomerWhatsAppText(ticket: AfterSalesTicket): string {
  const customer = ticketCustomerLabel(ticket);
  const unitLabel = ticket.asset
    ? [ticket.asset.device_uid, ticket.asset.name].filter(Boolean).join(" — ")
    : null;
  const lines: string[] = [
    `Halo Bapak/Ibu ${customer},`,
    ``,
    `Berikut pembaruan penanganan kendala perangkat Anda dari tim Crustea Indonesia:`,
    `• No. Tiket: ${ticket.number}`,
  ];
  if (unitLabel) lines.push(`• Perangkat / ID Unit: ${unitLabel}`);
  lines.push(`• Keluhan: ${ticket.title}`);
  lines.push(`• Status Garansi: ${WARRANTY_DECISIONS[ticket.warranty_decision].label}`);
  if (ticket.warranty_reason) lines.push(`  Keterangan: ${ticket.warranty_reason}`);

  if (ticket.status === "resolved" || ticket.status === "closed") {
    lines.push(``);
    lines.push(`Perbaikan perangkat telah selesai dilakukan:`);
    if (ticket.root_cause) lines.push(`• Penyebab: ${ticket.root_cause}`);
    if (ticket.resolution) lines.push(`• Tindakan: ${ticket.resolution}`);
    lines.push(``);
    lines.push(`Terlampir Berita Acara (BA) Perbaikan. Mohon konfirmasi apabila perangkat sudah beroperasi normal agar tiket dapat kami tutup. Apabila berkenan, mohon kesediaan mengisi penilaian kepuasan layanan (skala 1–5).`);
  } else if (ticket.warranty_decision === "out_of_warranty") {
    lines.push(``);
    lines.push(`Karena perbaikan berada di luar cakupan garansi, kami lampirkan Penawaran Biaya Servis (PT Eco Karya Teknologi berstatus Non-PKP / tidak memungut PPN).`);
    lines.push(`Target pengerjaan maksimal ${TICKET_SLA_CATEGORIES[ticket.sla_category].days} hari kalender sejak pembayaran biaya servis diterima & dikonfirmasi.`);
  } else {
    if (ticket.sla_due_on) lines.push(`• Target Selesai (SLA): ${ticket.sla_due_on}`);
    lines.push(``);
    lines.push(`Saat ini tim teknis kami sedang memproses penanganan tiket ini. Kami akan segera mengabarkan jadwal/perkembangan selanjutnya.`);
  }

  lines.push(``);
  lines.push(`Terima kasih,`);
  lines.push(`Tim After Sales — Crustea Indonesia`);
  return lines.join("\n");
}
