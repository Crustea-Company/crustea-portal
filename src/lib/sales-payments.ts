// Progres pembayaran (DP / termin / pelunasan) untuk modul Penjualan yang langsung sinkron ke KPI Target Kuartal.
// Sumber data: tabel `revenues` yang ditautkan lewat `revenue_leads` (migrasi 016), tanpa mengubah skema database.

import { countedFromRevenue } from "./kpi";
import { WON_RANK, stageRank, type Lead, type LeadStage } from "./sales";

export type LeadPayment = {
  id: string; // id baris di tabel revenues
  revenue_date: string; // YYYY-MM-DD
  amount: number; // nominal rupiah (> 0)
  description: string; // keterangan di revenues (tampil di Target Kuartal)
  status: "paid" | "unpaid"; // paid = sudah masuk & dihitung KPI; unpaid = jadwal/rencana termin
  allocation: string | null;
  shared?: boolean; // true bila 1 baris revenues tertaut ke lebih dari 1 lead (mis. impor lama)
  fromJournal?: boolean; // true bila cermin jurnal proyek (project_tx_id terisi)
};

export type LeadPaymentProgress = {
  totalValue: number;
  paidAmount: number; // uang yang sudah benar-benar masuk (masuk KPI)
  plannedUnpaidAmount: number; // nominal termin berstatus belum masuk
  remainingAmount: number; // sisa tagihan dari total deal
  paidCount: number; // jumlah termin yang sudah masuk
  totalCount: number; // total termin tercatat
  pct: number; // 0..100
  state: "paid" | "dp" | "unpaid" | "prospect";
  hasLinkedPaid: boolean;
};

export type SalesWorkbenchTab = "prospek" | "tagihan" | "purna_jual" | "semua" | "gagal";

export const SALES_WORKBENCH_TABS: {
  key: SalesWorkbenchTab;
  label: string;
  hint: string;
}[] = [
  {
    key: "prospek",
    label: "Prospek aktif",
    hint: "Lead masuk sampai tahap kontrak yang belum menerima pembayaran",
  },
  {
    key: "tagihan",
    label: "Menunggu Bayar / DP",
    hint: "Sudah Closing (Sales Order) belum lunas, atau sudah masuk DP sebagian",
  },
  {
    key: "purna_jual",
    label: "Lunas & Purna Jual",
    hint: "Sudah lunas, work order, terpasang (BAST), hingga feedback",
  },
  {
    key: "semua",
    label: "Semua",
    hint: "Seluruh pipeline penjualan",
  },
  {
    key: "gagal",
    label: "Gagal",
    hint: "Lead yang tidak jadi closing",
  },
];

const PAID_RANK = stageRank("paid");

type MeLite = { dept_code: string | null; app_role: string };

// Sama dengan fungsi can_record_revenue() di database (migrasi 013).
export function canRecordSalesPayment(me: MeLite): boolean {
  return me.app_role === "admin" || me.app_role === "ceo" || me.dept_code === "FA";
}

export function isStagePaid(stage: LeadStage): boolean {
  return stage !== "lost" && stageRank(stage) >= PAID_RANK;
}

// [112] Status lunas nyata: mengikuti `paid_on` (atau tahap persis `paid`), bukan hanya urutan tahap,
// karena sejak migrasi 112 work_order & instalasi boleh berjalan sejak DP 50% (sebelum lunas).
export function isLeadPaid(lead: Pick<Lead, "stage" | "paid_on">): boolean {
  return lead.stage !== "lost" && (lead.stage === "paid" || Boolean(lead.paid_on));
}

export function canSettleLead(lead: Pick<Lead, "stage" | "paid_on">): boolean {
  return (
    !isLeadPaid(lead) &&
    (lead.stage === "won" || lead.stage === "work_order" || lead.stage === "installed" || lead.stage === "feedback")
  );
}

export function isStageClosed(stage: LeadStage): boolean {
  return stage !== "lost" && stageRank(stage) >= WON_RANK;
}

export function computeLeadPaymentProgress(
  lead: Pick<Lead, "stage" | "value" | "paid_on">,
  payments: LeadPayment[] = [],
): LeadPaymentProgress {
  const totalValue = Math.max(0, Math.round(lead.value || 0));
  const totalCount = payments.length;
  let paidCount = 0;
  let linkedPaidAmount = 0;
  let plannedUnpaidAmount = 0;

  for (const p of payments) {
    const amt = Math.max(0, Math.round(p.amount || 0));
    if (p.status === "paid") {
      paidCount += 1;
      linkedPaidAmount += amt;
    } else {
      plannedUnpaidAmount += amt;
    }
  }

  const hasLinkedPaid = paidCount > 0;
  const leadPaid = isLeadPaid(lead);

  if (leadPaid) {
    // Jika sudah lunas dan ada catatan pembayaran tertaut, pakai total uang masuk tertaut
    // (tetapi tidak lebih kecil dari totalValue bila ada pembayaran gabungan).
    const paidAmount = hasLinkedPaid ? linkedPaidAmount : totalValue;
    return {
      totalValue,
      paidAmount,
      plannedUnpaidAmount: 0,
      remainingAmount: 0,
      paidCount: hasLinkedPaid ? paidCount : totalCount,
      totalCount,
      pct: 100,
      state: "paid",
      hasLinkedPaid,
    };
  }

  const paidAmount = linkedPaidAmount;
  const remainingAmount = Math.max(0, totalValue - paidAmount);
  const pct =
    totalValue > 0
      ? Math.min(100, Math.round((paidAmount / totalValue) * 100))
      : paidAmount > 0
        ? 100
        : 0;

  const state: LeadPaymentProgress["state"] =
    paidAmount > 0 ? "dp" : isStageClosed(lead.stage) ? "unpaid" : "prospect";

  return {
    totalValue,
    paidAmount,
    plannedUnpaidAmount,
    remainingAmount,
    paidCount,
    totalCount,
    pct,
    state,
    hasLinkedPaid,
  };
}

export function matchesSalesTab(
  lead: Pick<Lead, "stage" | "value" | "paid_on">,
  payments: LeadPayment[],
  tab: SalesWorkbenchTab,
): boolean {
  if (tab === "semua") return true;
  if (tab === "gagal") return lead.stage === "lost";
  if (lead.stage === "lost") return false;
  const paid = isLeadPaid(lead);
  const prog = computeLeadPaymentProgress(lead, payments);
  if (tab === "purna_jual") {
    return paid || isStagePaid(lead.stage);
  }
  if (tab === "tagihan") {
    return (isStageClosed(lead.stage) && !paid) || prog.state === "dp";
  }
  // tab === "prospek"
  return !isStageClosed(lead.stage) && prog.state !== "dp";
}

// Mendukung parameter ?tab= lama ("aktif", "closing") maupun baru agar tautan lama tetap bekerja.
export function resolveSalesTab(raw: string | undefined): SalesWorkbenchTab {
  if (raw === "prospek" || raw === "tagihan" || raw === "purna_jual" || raw === "semua" || raw === "gagal") {
    return raw;
  }
  if (raw === "aktif") return "prospek";
  if (raw === "closing") return "tagihan";
  return "prospek";
}

export function paymentBadgeInfo(
  lead: Pick<Lead, "stage" | "value" | "paid_on">,
  payments: LeadPayment[],
): { label: string; state: "paid" | "dp" | "unpaid" | "lost" | "prospect" } {
  if (lead.stage === "lost") return { label: "GAGAL", state: "lost" };
  const prog = computeLeadPaymentProgress(lead, payments);
  if (prog.state === "paid") return { label: "LUNAS", state: "paid" };
  if (prog.state === "dp") return { label: "DP / SEBAGIAN", state: "dp" };
  if (prog.state === "unpaid") return { label: "BELUM BAYAR", state: "unpaid" };
  return { label: "PROSPEK", state: "prospect" };
}

// Format keterangan di tabel `revenues` agar jelas di halaman KPI Target Kuartal
// sekaligus mudah diparsing ulang jadi label termin singkat di modul Penjualan.
export function formatLeadPaymentDescription(
  customer: string,
  leadNumber: string,
  label: string,
): string {
  const cleanLabel = label.trim();
  const prefix = `${customer.trim()} (${leadNumber.trim()}) · `;
  if (!cleanLabel) return `${customer.trim()} (${leadNumber.trim()}) · Pembayaran`;
  if (cleanLabel.startsWith(prefix)) return cleanLabel;
  return `${prefix}${cleanLabel}`;
}

export function extractLeadPaymentLabel(
  description: string,
  customer: string,
  leadNumber: string,
): string {
  const prefix = `${customer.trim()} (${leadNumber.trim()}) · `;
  if (description.startsWith(prefix)) {
    return description.slice(prefix.length).trim() || description;
  }
  return description.trim();
}

// Hitung uang masuk aktual (DP & Lunas) pada bulan tertentu (YYYY-MM) agar konsisten 100% dengan KPI Target Kuartal.
// Pembayaran gabungan yang tertaut ke >1 lead dihitung sekali di total perusahaan (dedup per revenue.id).
export function computeMonthlyCashIn(
  leads: Pick<Lead, "id" | "sales_id" | "value" | "paid_on">[],
  paymentsByLead: Record<string, LeadPayment[]>,
  month: string,
): {
  totalCashIn: number;
  cashInCount: number;
  bySales: Map<string, number>;
} {
  const seenRevIds = new Set<string>();
  let totalCashIn = 0;
  let cashInCount = 0;
  const bySales = new Map<string, number>();

  for (const lead of leads) {
    const pays = paymentsByLead[lead.id] ?? [];
    const linkedPaid = countedFromRevenue(pays.map((p) => ({ status: p.status })));

    if (linkedPaid) {
      for (const p of pays) {
        if (p.status !== "paid" || !p.revenue_date.startsWith(month)) continue;
        if (seenRevIds.has(p.id)) continue;
        seenRevIds.add(p.id);
        const amt = Math.max(0, Math.round(p.amount || 0));
        totalCashIn += amt;
        cashInCount += 1;
        bySales.set(lead.sales_id, (bySales.get(lead.sales_id) ?? 0) + amt);
      }
    } else if (lead.paid_on && lead.paid_on.startsWith(month)) {
      const amt = Math.max(0, Math.round(lead.value || 0));
      totalCashIn += amt;
      cashInCount += 1;
      bySales.set(lead.sales_id, (bySales.get(lead.sales_id) ?? 0) + amt);
    }
  }

  return { totalCashIn, cashInCount, bySales };
}
