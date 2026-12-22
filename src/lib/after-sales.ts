// Sistem Tiket After Sales sesuai SOP Order hingga After Sales Hal. 8–10 & 12 (Paket D, migrasi 111).
// Prioritas P1/P2/P3, Eskalasi L1->L2->L3, Checklist 4 Cek Awal, Wajib Penyebab & Solusi, Survei Kepuasan 1–5.

export type TicketPriority = "p1" | "p2" | "p3";
export type TicketLevel = "l1" | "l2" | "l3";
export type TicketStatus = "new" | "in_progress" | "waiting_customer" | "resolved" | "closed";

export type TicketPrecheck = {
  sim_ok?: boolean;
  power_ok?: boolean;
  signal_ok?: boolean;
  device_ok?: boolean;
};

export type TicketEventRow = {
  id: number;
  ticket_id: string;
  action: "open" | "status" | "escalate" | "note" | "survey";
  note: string | null;
  created_at: string;
  actor: { full_name: string } | null;
};

export type AfterSalesTicket = {
  id: string;
  number: string;
  lead_id: string;
  asset_id: string | null;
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
  opener?: { full_name: string } | null;
  assignee?: { full_name: string } | null;
  asset?: { id: string; code: string | null; name: string } | null;
  lead?: { id: string; number: string; customer: string; sales_id: string } | null;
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
    slaShort: "Respon ≤ 1 jam · Diagnosis ≤ 4 jam · Onsite ≤ 2 HK (Jawa) / ≤ 5 HK (luar Jawa)",
    examples: "Aerator/monitoring mati total, risiko kematian udang/ikan, atau offline ≥ 24 jam saat kolam berisi. Wajib telepon PIC Teknologi/piket!",
    badgeStyle: "bg-red-600 text-white",
    cardStyle: "border-red-200 bg-red-50/40",
  },
  p2: {
    code: "P2",
    label: "P2 Penting",
    slaShort: "Respon ≤ 4 jam kerja · Diagnosis ≤ 1 HK · Onsite ≤ 5 HK",
    examples: "Sensor tidak akurat, perangkat offline / paket data habis, atau Smart Energy tidak merespons tanpa risiko langsung ke panen.",
    badgeStyle: "bg-amber-500 text-white",
    cardStyle: "border-amber-200 bg-amber-50/40",
  },
  p3: {
    code: "P3",
    label: "P3 Umum",
    slaShort: "Respon ≤ 1 HK · Onsite dijadwalkan bersama customer",
    examples: "Pertanyaan penggunaan, permintaan pelatihan ulang, atau permintaan laporan data.",
    badgeStyle: "bg-sky-600 text-white",
    cardStyle: "border-sky-200 bg-sky-50/40",
  },
};

export const TICKET_LEVELS: Record<TicketLevel, { label: string; style: string }> = {
  l1: { label: "L1 · Order Owner", style: "bg-brand-100 text-brand-900" },
  l2: { label: "L2 · Tim Teknologi", style: "bg-sky-100 text-sky-900" },
  l3: { label: "L3 · Head of Tech & Ops", style: "bg-red-100 text-red-900" },
};

export const TICKET_STATUSES: Record<TicketStatus, { label: string; style: string }> = {
  new: { label: "Baru", style: "bg-amber-100 text-amber-900" },
  in_progress: { label: "Dalam penanganan", style: "bg-sky-100 text-sky-900" },
  waiting_customer: { label: "Menunggu customer / suku cadang", style: "bg-violet-100 text-violet-900" },
  resolved: { label: "Selesai (tunggu konfirmasi)", style: "bg-brand-100 text-brand-900" },
  closed: { label: "Ditutup", style: "bg-slate-200 text-slate-700" },
};

export const PRECHECK_ITEMS: { key: keyof TicketPrecheck; label: string }[] = [
  { key: "sim_ok", label: "Paket data / kartu SIM aktif dan masih berkuota" },
  { key: "power_ok", label: "Sumber listrik / panel surya / baterai menyala normal" },
  { key: "signal_ok", label: "Kekuatan sinyal seluler di lokasi perangkat mencukupi" },
  { key: "device_ok", label: "Perangkat & sensor tidak dimatikan, dipindah, atau kotor" },
];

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

export function countPrecheckDone(p: TicketPrecheck): number {
  return PRECHECK_ITEMS.filter((it) => Boolean(p[it.key])).length;
}

export function canManageTicket(
  me: { id: string; app_role: string; dept_code?: string | null },
  ticket: { opened_by: string },
  leadSalesId: string,
): boolean {
  const isManager =
    (me.app_role === "head" && me.dept_code === "BDS") ||
    me.app_role === "ceo" ||
    me.app_role === "admin";
  return (
    ticket.opened_by === me.id ||
    leadSalesId === me.id ||
    isManager ||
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
    lead_sales_id: string;
  },
): string | null {
  if (ticket.status === "closed") return null;
  if (ticket.status === "resolved") {
    if (ticket.lead_sales_id === me.id || me.app_role === "ceo") {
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
  if (ticket.lead_sales_id === me.id && ticket.status === "waiting_customer") {
    return "Follow-up customer";
  }
  return null;
}
