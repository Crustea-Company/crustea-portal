import { stripVisualSyntaxForText } from "./procedure-visuals";

// Pembantu filter, sortir, hak kelola, daftar isi, estimasi baca, dan banner untuk modul Prosedur.

export type ProcedureKind = "all" | "faq" | "sop" | "app" | "other";
export type ProcedureSort = "default" | "updated_desc" | "code_asc" | "title_asc";
export type BannerTheme = "brand" | "lime" | "amber";

export type ProcedureFilterItem = {
  id: string;
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  sort_order: number;
  updated_at: string;
};

export type ProcedureReadMark = {
  procedure_id: string;
  employee_id?: string;
  revision: number;
  read_at: string;
};

export type ProcedureHeading = {
  id: string;
  level: 2 | 3;
  text: string;
};

export type HomeBannerConfig = {
  is_active: boolean;
  badge: string;
  title: string;
  message: string;
  cta_label: string;
  cta_href: string;
  theme: BannerTheme;
  updated_at: string;
};

export const DEFAULT_HOME_BANNER: HomeBannerConfig = {
  is_active: true,
  badge: "Panduan Kerja",
  title: "SOP & Panduan Kerja Crustea Kini Lebih Ringkas!",
  message:
    "Tampilan Prosedur sudah diperbarui agar lebih mudah dibaca di HP maupun laptop. Yuk cek SOP penting departemenmu sekarang.",
  cta_label: "Buka Prosedur",
  cta_href: "/prosedur",
  theme: "brand",
  updated_at: "2026-12-22T00:00:00Z",
};

export const PROCEDURE_KIND_LABELS: Record<ProcedureKind, string> = {
  all: "Semua",
  sop: "SOP",
  app: "Panduan aplikasi",
  faq: "FAQ",
  other: "Lainnya",
};

export const PROCEDURE_SORT_OPTIONS: { value: ProcedureSort; label: string }[] = [
  { value: "default", label: "Urutan standar" },
  { value: "updated_desc", label: "Terbaru diperbarui" },
  { value: "code_asc", label: "Kode (A–Z)" },
  { value: "title_asc", label: "Judul (A–Z)" },
];

// Admin, CEO, dan tim Corporate Affairs (CA) boleh mengelola Prosedur/SOP, pantauan baca, dan Banner Beranda.
// Aturan yang sama dijaga di database oleh fungsi can_manage_procedures() (migrasi 109).
export function canManageProcedures(me: { app_role: string; dept_code?: string | null }): boolean {
  return me.app_role === "admin" || me.app_role === "ceo" || me.dept_code === "CA";
}

export function procedureKindOf(sopCode: string | null): Exclude<ProcedureKind, "all"> {
  const code = (sopCode ?? "").trim().toUpperCase();
  if (code === "FAQ" || code.startsWith("FAQ-")) return "faq";
  if (code === "SOP" || code.startsWith("SOP-")) return "sop";
  if (code.startsWith("APP-")) return "app";
  return "other";
}

// deptFilter: "all" = semua, "umum" = dept_code kosong, selain itu = kode departemen (mis. "CA", "TO").
export function filterProcedures<T extends ProcedureFilterItem>(
  rows: T[],
  { dept = "all", kind = "all" }: { dept?: string; kind?: ProcedureKind },
): T[] {
  return rows.filter((r) => {
    if (dept === "umum" && r.dept_code) return false;
    if (dept !== "all" && dept !== "umum" && r.dept_code !== dept) return false;
    if (kind !== "all" && procedureKindOf(r.sop_code) !== kind) return false;
    return true;
  });
}

const naturalCompare = (a: string, b: string) =>
  a.localeCompare(b, "id", { numeric: true, sensitivity: "base" });

export function sortProcedures<T extends ProcedureFilterItem>(rows: T[], sort: ProcedureSort): T[] {
  const copy = [...rows];
  if (sort === "default") {
    return copy.sort((a, b) => a.sort_order - b.sort_order || naturalCompare(a.title, b.title));
  }
  if (sort === "updated_desc") {
    return copy.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || naturalCompare(a.title, b.title));
  }
  if (sort === "code_asc") {
    return copy.sort((a, b) => {
      const ca = (a.sop_code ?? "").trim();
      const cb = (b.sop_code ?? "").trim();
      if (ca && !cb) return -1;
      if (!ca && cb) return 1;
      return naturalCompare(ca, cb) || naturalCompare(a.title, b.title);
    });
  }
  return copy.sort((a, b) => naturalCompare(a.title, b.title));
}

// Estimasi waktu baca (kata per menit Bahasa Indonesia ~180 kata/menit, minimal 1 menit).
export function estimateReadMinutes(body: string, summary?: string | null): number {
  const cleanBody = stripVisualSyntaxForText(body ?? "", false);
  const combined = `${summary ?? ""} ${cleanBody}`
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*|>`_\-[\]()]/g, " ")
    .trim();
  if (!combined) return 1;
  const words = combined.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 180));
}

// Cuplikan bersih untuk kartu daftar (utamakan Ringkasan 30 Detik bila diisi).
export function buildProcedureExcerpt(body: string, summary?: string | null, maxLen = 155): string {
  const cleanSummary = (summary ?? "").replace(/\s+/g, " ").trim();
  if (cleanSummary) {
    return cleanSummary.length > maxLen ? `${cleanSummary.slice(0, maxLen - 1).trimEnd()}…` : cleanSummary;
  }
  const plain = stripVisualSyntaxForText(body ?? "", false)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[#*|>`_\-[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return "";
  return plain.length > maxLen ? `${plain.slice(0, maxLen - 1).trimEnd()}…` : plain;
}

// Slug deterministik untuk tautan Daftar Isi (dipakai bersama oleh extractHeadings dan Markdown).
export function slugifyHeading(text: string): string {
  const base = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
  return base || "bagian";
}

export function createHeadingSlugger(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = slugifyHeading(text);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
}

// Ambil daftar sub-bab (## dan ###, serta # yang dirender sebagai h2) dari teks Markdown.
export function extractProcedureHeadings(markdown: string): ProcedureHeading[] {
  const nextSlug = createHeadingSlugger();
  const headings: ProcedureHeading[] = [];
  let inFence = false;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (!match) continue;
    const level: 2 | 3 = match[1].length >= 3 ? 3 : 2;
    const text = match[2]
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`~]/g, "")
      .trim();
    if (!text) continue;
    headings.push({ id: nextSlug(text), level, text });
  }
  return headings;
}

// Status baca seorang karyawan terhadap satu prosedur.
export type ReadStatus = "unread" | "outdated" | "read";

export function readStatusOf(procedureRevision: number, readMark?: { revision: number } | null): ReadStatus {
  if (!readMark) return "unread";
  return readMark.revision >= procedureRevision ? "read" : "outdated";
}

// Pastikan alamat tombol Banner Beranda aman (hanya path internal /... atau https://).
export function sanitizeBannerHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "/prosedur";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return "/prosedur";
}

export function isBannerTheme(value: string): value is BannerTheme {
  return value === "brand" || value === "lime" || value === "amber";
}
