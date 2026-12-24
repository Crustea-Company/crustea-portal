// Aturan, kategori, status, filter, dan hak kelola Perpustakaan Template & Materi (/template, migrasi 114).
// Selaras dengan fungsi SQL `can_manage_templates()` di database.

import { TEMPLATE_CATEGORY_FOLDER } from "@/lib/gdrive-rules";
import { normalizeText, searchTerms } from "@/lib/search";

type Me = { id: string; dept_code: string | null; app_role: string };

export const TEMPLATE_CATEGORY_KEYS = [
  "template_form",
  "legal_contract",
  "pitch_compro",
  "presentation",
  "catalog_brochure",
  "branding_print",
  "social_poster",
  "report_strategy",
  "other_verify",
] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORY_KEYS)[number];

export type TemplateCategoryDef = {
  key: TemplateCategory;
  label: string;
  shortLabel: string;
  hint: string;
  folderName: string;
};

export const TEMPLATE_CATEGORIES: readonly TemplateCategoryDef[] = [
  {
    key: "template_form",
    label: "Template & Form Kerja",
    shortLabel: "Template & Form",
    hint: "Cover PPT, template laporan, form kerja, guideline, dan format Word/Excel/Canva.",
    folderName: TEMPLATE_CATEGORY_FOLDER.template_form,
  },
  {
    key: "legal_contract",
    label: "Surat, Kontrak & Legal",
    shortLabel: "Surat & Legal",
    hint: "Template surat resmi, PKS, MoU, NDA, surat tugas, dan dokumen HR/Legal.",
    folderName: TEMPLATE_CATEGORY_FOLDER.legal_contract,
  },
  {
    key: "pitch_compro",
    label: "Pitch Deck & Company Profile",
    shortLabel: "Pitch & Compro",
    hint: "Company profile (ID/EN), pitchdeck investor, dan profil ekosistem Crustea.",
    folderName: TEMPLATE_CATEGORY_FOLDER.pitch_compro,
  },
  {
    key: "presentation",
    label: "Presentasi Program & Proyek (PPT)",
    shortLabel: "Presentasi (PPT)",
    hint: "Deck presentasi Aquagrowth, P4G, CSR, teknologi, rapat, dan event.",
    folderName: TEMPLATE_CATEGORY_FOLDER.presentation,
  },
  {
    key: "catalog_brochure",
    label: "Katalog & Brosur",
    shortLabel: "Katalog & Brosur",
    hint: "Katalog produk (ID/EN), brosur trifold, dan pamflet promosi.",
    folderName: TEMPLATE_CATEGORY_FOLDER.catalog_brochure,
  },
  {
    key: "branding_print",
    label: "Materi Cetak & Branding",
    shortLabel: "Cetak & Branding",
    hint: "Kop surat, kartu nama, banner, stiker, label kemasan, dan merchandise.",
    folderName: TEMPLATE_CATEGORY_FOLDER.branding_print,
  },
  {
    key: "social_poster",
    label: "Konten Medsos & Poster",
    shortLabel: "Medsos & Poster",
    hint: "Template/desain carousel Instagram, poster rekrutmen, dan publikasi.",
    folderName: TEMPLATE_CATEGORY_FOLDER.social_poster,
  },
  {
    key: "report_strategy",
    label: "Laporan & Dokumen Strategi",
    shortLabel: "Laporan & Strategi",
    hint: "Laporan proyek, sustainability report, dokumen strategi, dan rundown.",
    folderName: TEMPLATE_CATEGORY_FOLDER.report_strategy,
  },
  {
    key: "other_verify",
    label: "Lainnya / Perlu Verifikasi",
    shortLabel: "Lainnya / Cek",
    hint: "Tautan atau berkas lain yang masih perlu dicek atau dikelompokkan ulang.",
    folderName: TEMPLATE_CATEGORY_FOLDER.other_verify,
  },
] as const;

export const TEMPLATE_CATEGORY_MAP: Record<TemplateCategory, TemplateCategoryDef> = Object.fromEntries(
  TEMPLATE_CATEGORIES.map((c) => [c.key, c]),
) as Record<TemplateCategory, TemplateCategoryDef>;

export const TEMPLATE_STATUS_KEYS = ["final", "in_progress", "needs_review", "archived"] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUS_KEYS)[number];

export const TEMPLATE_STATUS_INFO: Record<
  TemplateStatus,
  { label: string; shortLabel: string; style: string; rank: number }
> = {
  final: {
    label: "Resmi / Final",
    shortLabel: "Resmi",
    style: "bg-brand-100 text-brand-900 border-brand-200",
    rank: 0,
  },
  in_progress: {
    label: "Sedang Diperbarui",
    shortLabel: "Diperbarui",
    style: "bg-sky-100 text-sky-900 border-sky-200",
    rank: 1,
  },
  needs_review: {
    label: "Perlu Review",
    shortLabel: "Perlu Review",
    style: "bg-amber-100 text-amber-900 border-amber-200",
    rank: 2,
  },
  archived: {
    label: "Arsip / Referensi",
    shortLabel: "Arsip",
    style: "bg-slate-100 text-slate-600 border-slate-200",
    rank: 3,
  },
};

export type CompanyTemplate = {
  id: string;
  title: string;
  category: TemplateCategory;
  sub_label: string | null;
  dept_code: string | null;
  status: TemplateStatus;
  platform: string | null;
  external_url: string | null;
  description: string | null;
  review_note: string | null;
  is_pinned: boolean;
  last_updated_on: string | null;
  updated_by_label: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type TemplateInput = {
  title: string;
  category: TemplateCategory;
  sub_label: string;
  dept_code: string;
  status: TemplateStatus;
  platform: string;
  external_url: string;
  description: string;
  review_note: string;
  is_pinned: boolean;
  last_updated_on: string;
};

export function isTemplateCategory(value: string | null | undefined): value is TemplateCategory {
  if (!value) return false;
  return (TEMPLATE_CATEGORY_KEYS as readonly string[]).includes(value);
}

export function isTemplateStatus(value: string | null | undefined): value is TemplateStatus {
  if (!value) return false;
  return (TEMPLATE_STATUS_KEYS as readonly string[]).includes(value);
}

// Hak kelola: Admin, CEO, Kepala Departemen (Head), tim Corporate Affairs (CA), dan tim Digital Marketing (DM).
// Selaras dengan fungsi SQL `can_manage_templates()` di migrasi 114.
export function canManageTemplates(me: Me): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo" || me.app_role === "head") return true;
  return me.dept_code === "CA" || me.dept_code === "DM";
}

// Deteksi label platform otomatis dari alamat link eksternal agar pengguna tidak perlu mengetik manual.
export function detectPlatformFromUrl(rawUrl: string | null | undefined): string {
  const url = (rawUrl ?? "").trim().toLowerCase();
  if (!url) return "";
  if (url.includes("canva.com") || url.includes("canva.link")) return "Canva";
  if (url.includes("docs.google.com/document")) return "Google Docs";
  if (url.includes("docs.google.com/spreadsheets")) return "Google Sheets";
  if (url.includes("docs.google.com/presentation")) return "Google Slides";
  if (url.includes("docs.google.com/forms")) return "Google Forms";
  if (url.includes("drive.google.com")) return "Google Drive";
  if (url.includes("figma.com")) return "Figma";
  if (url.includes("notion.so") || url.includes("notion.site")) return "Notion";
  return "Link Eksternal";
}

export function isActiveTemplateStatus(status: TemplateStatus): boolean {
  return status !== "archived";
}

export const TEMPLATE_SORTS = {
  default: "Bawaan (Unggulan → Resmi)",
  updated_desc: "Terbaru diperbarui",
  updated_asc: "Terlama diperbarui",
  title_asc: "Judul A–Z",
  title_desc: "Judul Z–A",
  status: "Status dokumen",
} as const;
export type TemplateSort = keyof typeof TEMPLATE_SORTS;

export function sortTemplates(list: CompanyTemplate[], sort: TemplateSort = "default"): CompanyTemplate[] {
  return [...list].sort((a, b) => {
    if (sort === "title_asc") return a.title.localeCompare(b.title, "id");
    if (sort === "title_desc") return b.title.localeCompare(a.title, "id");
    if (sort === "updated_desc") {
      const da = a.last_updated_on ?? a.updated_at.slice(0, 10);
      const db = b.last_updated_on ?? b.updated_at.slice(0, 10);
      if (da !== db) return db.localeCompare(da);
      return a.title.localeCompare(b.title, "id");
    }
    if (sort === "updated_asc") {
      const da = a.last_updated_on ?? a.updated_at.slice(0, 10);
      const db = b.last_updated_on ?? b.updated_at.slice(0, 10);
      if (da !== db) return da.localeCompare(db);
      return a.title.localeCompare(b.title, "id");
    }
    if (sort === "status") {
      const rankDiff = TEMPLATE_STATUS_INFO[a.status].rank - TEMPLATE_STATUS_INFO[b.status].rank;
      if (rankDiff !== 0) return rankDiff;
      return a.title.localeCompare(b.title, "id");
    }
    // default: Pinned -> Status -> Terbaru -> Judul A-Z
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    const rankDiff = TEMPLATE_STATUS_INFO[a.status].rank - TEMPLATE_STATUS_INFO[b.status].rank;
    if (rankDiff !== 0) return rankDiff;
    const dateA = a.last_updated_on ?? a.updated_at.slice(0, 10);
    const dateB = b.last_updated_on ?? b.updated_at.slice(0, 10);
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return a.title.localeCompare(b.title, "id");
  });
}

export type TemplateViewTab = "active" | "archived" | "all";

export function filterTemplates(
  list: CompanyTemplate[],
  opts: {
    view: TemplateViewTab;
    category?: string;
    categories?: string[];
    dept?: string;
    depts?: string[];
    status?: string;
    statuses?: string[];
    platform?: string;
    platforms?: string[];
    onlyWithReviewNote?: boolean;
    q?: string;
    sort?: TemplateSort;
  },
): CompanyTemplate[] {
  const terms = searchTerms(opts.q ?? "");
  const hasQuery = terms.length > 0;
  const catList = opts.categories?.length ? opts.categories : opts.category ? [opts.category] : [];
  const deptList = opts.depts?.length ? opts.depts : opts.dept ? [opts.dept] : [];
  const statusList = opts.statuses?.length ? opts.statuses : opts.status ? [opts.status] : [];
  const platformList = (opts.platforms?.length ? opts.platforms : opts.platform ? [opts.platform] : []).map((p) =>
    p.toLowerCase(),
  );

  return sortTemplates(
    list.filter((item) => {
      // Saat pengguna mengetik pencarian, Arsip ikut dicari agar file lama tetap mudah ditemukan.
      if (!hasQuery) {
        if (opts.view === "active" && item.status === "archived") return false;
        if (opts.view === "archived" && item.status !== "archived") return false;
      }
      if (statusList.length > 0 && !statusList.includes(item.status)) return false;
      if (catList.length > 0 && !catList.includes(item.category)) return false;
      if (deptList.length > 0) {
        const matchesDept = deptList.some((d) => (d === "UMUM" ? item.dept_code === null : item.dept_code === d));
        if (!matchesDept) return false;
      }
      if (platformList.length > 0) {
        const effPlatform = item.platform || (item.external_url ? detectPlatformFromUrl(item.external_url) : "Google Drive");
        if (!platformList.includes(effPlatform.toLowerCase())) return false;
      }
      if (opts.onlyWithReviewNote && !(item.review_note ?? "").trim()) return false;
      if (hasQuery) {
        const hay = normalizeText(
          [
            item.title,
            item.sub_label ?? "",
            TEMPLATE_CATEGORY_MAP[item.category].label,
            item.dept_code ?? "umum",
            item.platform ?? "",
            item.description ?? "",
            item.review_note ?? "",
            item.updated_by_label ?? "",
          ].join(" "),
        );
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    }),
    opts.sort ?? "default",
  );
}
