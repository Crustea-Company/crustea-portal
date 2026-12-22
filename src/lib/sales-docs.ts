// Aturan & panduan dokumen per tahap Pipeline Penjualan (migrasi 113).
// Selaras dengan kebijakan RLS `can_upload_sales_doc` dan `delete_module_attachments` di database.

import { SALES_DOC_FOLDER } from "@/lib/gdrive-rules";
import { isSalesManager, stageRank, type Lead, type LeadStage } from "@/lib/sales";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";

type Me = { id: string; dept_code: string | null; app_role: string };

export const SALES_DOC_GROUP_KEYS = [
  "site_visit",
  "quotation",
  "contract",
  "won",
  "paid",
  "work_order",
  "installed",
  "feedback",
] as const;

export type SalesDocGroupKey = (typeof SALES_DOC_GROUP_KEYS)[number];

export type SalesDocGroupDef = {
  key: SalesDocGroupKey;
  label: string;
  shortLabel: string;
  folderName: string;
  minStage: LeadStage;
  optionalOnly?: boolean; // mis. Kontrak / Legal tidak selalu diperlukan untuk order sederhana
  recommendedDocs: string;
  typicalOwners: string;
};

export const SALES_DOC_GROUPS: readonly SalesDocGroupDef[] = [
  {
    key: "site_visit",
    label: "Site visit & Cek teknis",
    shortLabel: "Site visit",
    folderName: SALES_DOC_FOLDER.site_visit,
    minStage: "site_visit",
    recommendedDocs: "Site Visit Report, foto kondisi kolam/listrik/sinyal, form baseline pra-pasang.",
    typicalOwners: "Sales / BDS / TechOps",
  },
  {
    key: "quotation",
    label: "Quotation & Penawaran",
    shortLabel: "Quotation",
    folderName: SALES_DOC_FOLDER.quotation,
    minStage: "quotation",
    recommendedDocs: "Quotation (PDF/Excel), rincian harga atau diskon, persetujuan CMO (bila custom).",
    typicalOwners: "Finance / Sales / CMO",
  },
  {
    key: "contract",
    label: "Kontrak / Legal",
    shortLabel: "Kontrak / Legal",
    folderName: SALES_DOC_FOLDER.contract,
    minStage: "contract",
    optionalOnly: true,
    recommendedDocs: "Form Permohonan Kontrak ke CA, draf/final PKS atau MoU, persetujuan data (UU PDP).",
    typicalOwners: "CA / Sales",
  },
  {
    key: "won",
    label: "Closing (SO & PO)",
    shortLabel: "Closing / SO & PO",
    folderName: SALES_DOC_FOLDER.won,
    minStage: "won",
    recommendedDocs: "Sales Order (SO), Purchase Order (PO) customer, bukti konfirmasi deal.",
    typicalOwners: "Sales / BDS",
  },
  {
    key: "paid",
    label: "Pembayaran / Invoice",
    shortLabel: "Pembayaran / Invoice",
    folderName: SALES_DOC_FOLDER.paid,
    minStage: "won", // Invoice DP 50% mulai diterbitkan sejak Closing (won)
    recommendedDocs: "Invoice DP / pelunasan, bukti transfer customer, kwitansi.",
    typicalOwners: "Finance / Sales",
  },
  {
    key: "work_order",
    label: "Work Order",
    shortLabel: "Work Order",
    folderName: SALES_DOC_FOLDER.work_order,
    minStage: "work_order",
    recommendedDocs: "Dokumen Work Order instalasi, checklist persiapan alat & kelistrikan.",
    typicalOwners: "TechOps / Sales",
  },
  {
    key: "installed",
    label: "Instalasi & BAST",
    shortLabel: "Instalasi & BAST",
    folderName: SALES_DOC_FOLDER.installed,
    minStage: "installed",
    recommendedDocs: "BAST bertanda tangan, foto/video instalasi alat, bukti uji fungsi & serah terima.",
    typicalOwners: "TechOps / Sales",
  },
  {
    key: "feedback",
    label: "Feedback / Lainnya",
    shortLabel: "Feedback / Lainnya",
    folderName: SALES_DOC_FOLDER.feedback,
    minStage: "feedback",
    recommendedDocs: "Form kepuasan customer, dokumentasi onboarding H+1/H+7/H+30, atau dokumen pendukung lain.",
    typicalOwners: "Sales / TechOps / BDS",
  },
] as const;

export const SALES_DOC_GROUP_MAP: Record<SalesDocGroupKey, SalesDocGroupDef> = Object.fromEntries(
  SALES_DOC_GROUPS.map((g) => [g.key, g]),
) as Record<SalesDocGroupKey, SalesDocGroupDef>;

export function isSalesDocGroupKey(value: string | null | undefined): value is SalesDocGroupKey {
  if (!value) return false;
  return (SALES_DOC_GROUP_KEYS as readonly string[]).includes(value);
}

// Petakan tahap pipeline ke kelompok dokumen bawaan (untuk upload cepat saat pindah tahap di StagePanel).
export function salesDocGroupForStage(stage: LeadStage): SalesDocGroupKey {
  switch (stage) {
    case "site_visit":
    case "stock_checked":
      return "site_visit";
    case "quotation":
    case "quotation_approved":
    case "negotiation":
      return "quotation";
    case "contract":
      return "contract";
    case "won":
      return "won";
    case "paid":
      return "paid";
    case "work_order":
      return "work_order";
    case "installed":
      return "installed";
    case "feedback":
    case "lead":
    case "contacted":
    case "lost":
    default:
      return "feedback";
  }
}

// Susun nama folder induk lead di Google Drive: "[No. Lead] - [Nama Customer]"
// Contoh: "LD-2026-001 - Tambak Pak Budi"
export function buildLeadDriveSublabel(leadNumber: string | null | undefined, customer: string): string {
  const num = (leadNumber ?? "").trim();
  const cust = customer.trim();
  if (num && cust) return `${num} - ${cust}`;
  return num || cust || "Lead";
}

// Hak unggah/tambah dokumen pipeline:
// Order Owner (PIC Sales), tim BDS/CMO, Finance (FA), TechOps (TO), Corporate Affairs (CA), Admin, CEO.
// Selaras dengan fungsi SQL `can_upload_sales_doc(p_lead_id)` di migrasi 113.
const SALES_DOC_UPLOAD_DEPTS = new Set(["BDS", "FA", "TO", "CA"]);

export function canUploadSalesDoc(me: Me, lead: Pick<Lead, "sales_id">): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (me.dept_code && SALES_DOC_UPLOAD_DEPTS.has(me.dept_code)) return true;
  return lead.sales_id === me.id;
}

// Hak hapus dokumen pipeline:
// Pengunggahnya sendiri, CMO (Head BDS), Admin, CEO.
// Selaras dengan kebijakan RLS `delete_module_attachments` di migrasi 113.
export function canDeleteSalesDoc(me: Me, uploadedBy: string | null | undefined): boolean {
  if (isSalesManager(me)) return true;
  return Boolean(uploadedBy && uploadedBy === me.id);
}

export type SalesDocGroupStatus = "filled" | "recommended" | "optional" | "upcoming";

export type SalesDocGroupSummary = {
  def: SalesDocGroupDef;
  count: number;
  status: SalesDocGroupStatus;
};

export type SalesDocSummary = {
  totalFiles: number;
  filledExpected: number;
  totalExpected: number;
  percent: number;
  groups: SalesDocGroupSummary[];
};

// Hitung indikator kelengkapan dokumen pipeline berdasarkan tahap lead saat ini.
// Sifatnya panduan (opsional, tidak memblokir pindah tahap).
export function computeSalesDocSummary(
  lead: Pick<Lead, "stage" | "paid_on" | "closed_on">,
  attachments: Pick<ModuleAttachmentRow, "purpose">[],
): SalesDocSummary {
  const countByGroup = new Map<SalesDocGroupKey, number>();
  for (const a of attachments) {
    const key: SalesDocGroupKey = isSalesDocGroupKey(a.purpose) ? a.purpose : "feedback";
    countByGroup.set(key, (countByGroup.get(key) ?? 0) + 1);
  }

  const currentRank = lead.stage === "lost" ? -1 : stageRank(lead.stage);
  const hasClosed = lead.closed_on !== null || (lead.stage !== "lost" && currentRank >= stageRank("won"));
  const hasPaid = lead.paid_on !== null || lead.stage === "paid";

  let filledExpected = 0;
  let totalExpected = 0;

  const groups: SalesDocGroupSummary[] = SALES_DOC_GROUPS.map((def) => {
    const count = countByGroup.get(def.key) ?? 0;
    const minRank = stageRank(def.minStage);

    // Tahap sudah tercapai jika:
    // - lead tidak gagal dan urutan tahap saat ini >= minStage, ATAU
    // - untuk `won`/`paid`: sudah closing atau sudah ada tanggal lunas.
    let reached = lead.stage !== "lost" && currentRank >= minRank;
    if (def.key === "won" && hasClosed) reached = true;
    if (def.key === "paid" && (hasClosed || hasPaid)) reached = true;

    let status: SalesDocGroupStatus;
    if (count > 0) {
      status = "filled";
    } else if (!reached) {
      status = "upcoming";
    } else if (def.optionalOnly) {
      status = "optional";
    } else {
      status = "recommended";
    }

    // Indikator kelengkapan utama hanya menghitung tahap utama yang sudah dicapai (tidak termasuk Kontrak yang opsional).
    if (reached && !def.optionalOnly) {
      totalExpected += 1;
      if (count > 0) filledExpected += 1;
    }

    return { def, count, status };
  });

  const totalFiles = attachments.length;
  const percent = totalExpected > 0 ? Math.round((filledExpected / totalExpected) * 100) : totalFiles > 0 ? 100 : 0;

  return {
    totalFiles,
    filledExpected,
    totalExpected,
    percent,
    groups,
  };
}
