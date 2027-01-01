// Aturan bisnis, status, platform, filter, dan kalender Modul Digital Marketing (migrasi 115).
// Selaras dengan helper SQL `can_manage_dm()` di database.

import { normalizeText, searchTerms } from "@/lib/search";

type Me = { id: string; dept_code: string | null; app_role: string };

// Hak kelola penuh DM: tim DM, CMO (Head BDS), CEO, dan Admin.
export function canManageDm(me: Me): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (me.dept_code === "DM") return true;
  return me.app_role === "head" && me.dept_code === "BDS";
}

export const DM_CONTENT_KINDS = {
  social: "Media Sosial",
  article: "Artikel Website",
} as const;
export type DmContentKind = keyof typeof DM_CONTENT_KINDS;

export const DM_STATUS_KEYS = [
  "idea",
  "in_progress",
  "review",
  "scheduled",
  "published",
  "cancelled",
] as const;
export type DmContentStatus = (typeof DM_STATUS_KEYS)[number];

export const DM_KANBAN_STATUSES: readonly DmContentStatus[] = [
  "idea",
  "in_progress",
  "review",
  "scheduled",
  "published",
] as const;

export const DM_STATUS_INFO: Record<
  DmContentStatus,
  { label: string; shortLabel: string; style: string; columnAccent: string; rank: number }
> = {
  idea: {
    label: "Ide / Brief",
    shortLabel: "Ide / Brief",
    style: "bg-slate-100 text-slate-700 border-slate-200",
    columnAccent: "border-t-slate-400",
    rank: 0,
  },
  in_progress: {
    label: "Dikerjakan",
    shortLabel: "Dikerjakan",
    style: "bg-sky-100 text-sky-900 border-sky-200",
    columnAccent: "border-t-sky-500",
    rank: 1,
  },
  review: {
    label: "Perlu Review",
    shortLabel: "Review",
    style: "bg-amber-100 text-amber-900 border-amber-200",
    columnAccent: "border-t-amber-500",
    rank: 2,
  },
  scheduled: {
    label: "Siap Tayang",
    shortLabel: "Siap Tayang",
    style: "bg-violet-100 text-violet-900 border-violet-200",
    columnAccent: "border-t-violet-500",
    rank: 3,
  },
  published: {
    label: "Dipublikasikan",
    shortLabel: "Tayang",
    style: "bg-brand-100 text-brand-900 border-brand-200",
    columnAccent: "border-t-brand-600",
    rank: 4,
  },
  cancelled: {
    label: "Dibatalkan",
    shortLabel: "Batal",
    style: "bg-red-100 text-red-700 border-red-200",
    columnAccent: "border-t-red-400",
    rank: 5,
  },
};

export const DM_PILLAR_KEYS = [
  "actual_activity",
  "edukasi_budidaya",
  "edukasi_alat",
  "edukasi_re",
  "project_crustea",
  "press_release",
  "promo",
  "testimoni",
  "artikel_website",
  "lainnya",
] as const;
export type DmPillar = (typeof DM_PILLAR_KEYS)[number];

export const DM_PILLAR_LABEL: Record<DmPillar, string> = {
  actual_activity: "Actual Kegiatan Crustea",
  edukasi_budidaya: "Edukasi Budidaya",
  edukasi_alat: "Edukasi Alat Crustea",
  edukasi_re: "Edukasi Energi Bersih (RE)",
  project_crustea: "Project Crustea",
  press_release: "Press Release",
  promo: "Promo",
  testimoni: "Testimoni",
  artikel_website: "Artikel Website",
  lainnya: "Lainnya",
};

export const DM_PLATFORMS = [
  "Instagram Feed",
  "Instagram Reels",
  "Instagram Story",
  "Facebook Feed",
  "Facebook Video",
  "Facebook Story",
  "LinkedIn Feed",
  "LinkedIn Video",
  "TikTok Video",
  "TikTok Slide",
  "YouTube",
  "Grup FB Petambak",
  "Website / Blog",
] as const;

export const DM_LANGUAGES = ["ID", "EN", "ID & EN"] as const;
export type DmLanguage = (typeof DM_LANGUAGES)[number];

export type DmContentItem = {
  id: string;
  title: string;
  content_kind: DmContentKind;
  pillar: DmPillar;
  platforms: string[];
  language: DmLanguage | null;
  status: DmContentStatus;
  publish_date: string | null;
  pic_content_id: string | null;
  pic_content_label: string | null;
  pic_design_id: string | null;
  pic_design_label: string | null;
  hook: string | null;
  key_points: string | null;
  caption: string | null;
  cta: string | null;
  design_url: string | null;
  published_links: Record<string, string>;
  notes: string | null;
  is_request: boolean;
  requested_by: string | null;
  requested_dept: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  requester?: { full_name: string } | null;
};

export type DmContentInput = {
  title: string;
  content_kind: DmContentKind;
  pillar: DmPillar;
  platforms: string[];
  language: DmLanguage | "";
  status: DmContentStatus;
  publish_date: string;
  pic_content_id: string;
  pic_content_label: string;
  pic_design_id: string;
  pic_design_label: string;
  hook: string;
  key_points: string;
  caption: string;
  cta: string;
  design_url: string;
  published_links: Record<string, string>;
  notes: string;
};

export type DmContentRequestInput = {
  title: string;
  content_kind: DmContentKind;
  pillar: DmPillar;
  platforms: string[];
  publish_date: string;
  key_points: string;
  design_url: string;
  notes: string;
};

export const DM_INFLUENCER_STATUS_INFO = {
  prospect: { label: "Prospek", style: "bg-slate-100 text-slate-700 border-slate-200" },
  contacted: { label: "Sudah Dihubungi", style: "bg-sky-100 text-sky-900 border-sky-200" },
  partnered: { label: "Kerja Sama", style: "bg-brand-100 text-brand-900 border-brand-200" },
  archived: { label: "Arsip", style: "bg-slate-100 text-slate-500 border-slate-200" },
} as const;
export type DmInfluencerStatus = keyof typeof DM_INFLUENCER_STATUS_INFO;

export type DmInfluencer = {
  id: string;
  name: string;
  platform: string;
  niche: string | null;
  followers: string | null;
  ratecard: string | null;
  profile_url: string | null;
  insight: string | null;
  status: DmInfluencerStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export const DM_COMMUNITY_STATUS_INFO = {
  joined: { label: "Sudah Join", style: "bg-brand-100 text-brand-900 border-brand-200" },
  target: { label: "Target Join", style: "bg-amber-100 text-amber-900 border-amber-200" },
  inactive: { label: "Nonaktif", style: "bg-slate-100 text-slate-500 border-slate-200" },
} as const;
export type DmCommunityStatus = keyof typeof DM_COMMUNITY_STATUS_INFO;

export type DmCommunity = {
  id: string;
  name: string;
  platform: string;
  focus: string | null;
  status: DmCommunityStatus;
  group_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export function isDmContentKind(v: string | null | undefined): v is DmContentKind {
  return v === "social" || v === "article";
}

export function isDmContentStatus(v: string | null | undefined): v is DmContentStatus {
  return Boolean(v && (DM_STATUS_KEYS as readonly string[]).includes(v));
}

export function isDmPillar(v: string | null | undefined): v is DmPillar {
  return Boolean(v && (DM_PILLAR_KEYS as readonly string[]).includes(v));
}

export function normalizePublishedLinks(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    const val = typeof v === "string" ? v.trim() : "";
    if (key && /^https?:\/\/\S+$/i.test(val)) {
      out[key] = val;
    }
  }
  return out;
}

export const DM_CONTENT_SORTS = {
  date_desc: "Tanggal tayang terbaru",
  date_asc: "Tanggal tayang terlama",
  updated_desc: "Terakhir diperbarui",
  created_desc: "Baru ditambahkan",
  status: "Tahap (Ide → Tayang)",
  title_asc: "Judul A–Z",
  title_desc: "Judul Z–A",
} as const;
export type DmContentSort = keyof typeof DM_CONTENT_SORTS;

// Ubah teks followers ("21.6K", "303k", "21,6 rb", "7.480", "1.2M") ke angka agar bisa diurutkan akurat.
export function parseFollowerCount(raw: string | null | undefined): number {
  const s = (raw ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return -1;
  const suffixMatch = s.match(/^([0-9]+(?:[.,][0-9]+)?)(rb|jt|[km])$/);
  if (suffixMatch) {
    const num = Number(suffixMatch[1].replace(",", "."));
    if (!Number.isFinite(num)) return -1;
    const mult = suffixMatch[2] === "m" || suffixMatch[2] === "jt" ? 1_000_000 : 1_000;
    return Math.round(num * mult);
  }
  const digitsOnly = s.replace(/[.,]/g, "");
  const plain = Number(digitsOnly);
  return Number.isFinite(plain) && digitsOnly.length > 0 ? plain : -1;
}

// Standarkan tampilan jumlah pengikut ("303 rb", "21,6 rb", "7.480", "1,2 jt") tanpa mengubah data asli.
export function formatFollowerCount(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const n = parseFollowerCount(trimmed);
  if (n < 0) return trimmed;
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${v.toLocaleString("id-ID", { maximumFractionDigits: v >= 100 ? 0 : 1 })} jt`;
  }
  if (n >= 10_000) {
    const v = n / 1_000;
    return `${v.toLocaleString("id-ID", { maximumFractionDigits: v >= 100 ? 0 : 1 })} rb`;
  }
  return n.toLocaleString("id-ID");
}

// Normalisasi tampilan awalan "@" pada handle akun tanpa mengubah database.
export function formatInfluencerHandle(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("@")) return `@${trimmed.replace(/^@+/, "")}`;
  if (/^[a-zA-Z0-9._-]+$/.test(trimmed)) return `@${trimmed}`;
  return trimmed;
}

export function filterDmContentItems(
  list: DmContentItem[],
  opts: {
    kind?: string;
    status?: string;
    pillar?: string;
    platform?: string;
    pic?: string;
    onlyRequests?: boolean;
    q?: string;
    sort?: DmContentSort;
  },
): DmContentItem[] {
  const terms = searchTerms(opts.q ?? "");
  const hasQuery = terms.length > 0;
  const sort: DmContentSort = opts.sort ?? "date_desc";

  return [...list]
    .filter((item) => {
      if (opts.kind && isDmContentKind(opts.kind) && item.content_kind !== opts.kind) return false;
      if (opts.status && isDmContentStatus(opts.status) && item.status !== opts.status) return false;
      if (opts.pillar && isDmPillar(opts.pillar) && item.pillar !== opts.pillar) return false;
      if (opts.platform && !item.platforms.includes(opts.platform)) return false;
      if (opts.pic) {
        const pNorm = opts.pic.toLowerCase();
        const matchPic =
          (item.pic_content_label ?? "").toLowerCase() === pNorm ||
          (item.pic_design_label ?? "").toLowerCase() === pNorm;
        if (!matchPic) return false;
      }
      if (opts.onlyRequests && !item.is_request) return false;
      if (hasQuery) {
        const hay = normalizeText(
          [
            item.title,
            DM_PILLAR_LABEL[item.pillar],
            item.platforms.join(" "),
            item.pic_content_label ?? "",
            item.pic_design_label ?? "",
            item.requester?.full_name ?? "",
            item.requested_dept ?? "",
            item.hook ?? "",
            item.key_points ?? "",
            item.caption ?? "",
            item.notes ?? "",
          ].join(" "),
        );
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sort === "title_asc") return a.title.localeCompare(b.title, "id");
      if (sort === "title_desc") return b.title.localeCompare(a.title, "id");
      if (sort === "updated_desc") return (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at);
      if (sort === "created_desc") return b.created_at.localeCompare(a.created_at);
      if (sort === "status") {
        const diff = DM_STATUS_INFO[a.status].rank - DM_STATUS_INFO[b.status].rank;
        if (diff !== 0) return diff;
      }
      if (sort === "date_asc") {
        const da = a.publish_date ?? "9999-99-99";
        const db = b.publish_date ?? "9999-99-99";
        if (da !== db) return da.localeCompare(db);
        return a.title.localeCompare(b.title, "id");
      }
      // default: date_desc
      const da = a.publish_date ?? "0000-00-00";
      const db = b.publish_date ?? "0000-00-00";
      if (da !== db) return db.localeCompare(da);
      return b.created_at.localeCompare(a.created_at);
    });
}

// Susun grid kalender bulanan (Senin–Minggu) untuk tampilan Kalender Tayang Content Planning.
export type DmCalendarCell = {
  ymd: string;
  day: number;
  inMonth: boolean;
};

export function buildMonthCalendarGrid(ym: string): DmCalendarCell[] {
  const match = ym.match(/^(\d{4})-(\d{2})$/);
  const year = match ? Number(match[1]) : 2026;
  const monthIdx = match ? Number(match[2]) - 1 : 0;

  const first = new Date(Date.UTC(year, monthIdx, 1));
  // Senin = 0, Minggu = 6
  const startOffset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: DmCalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(Date.UTC(year, monthIdx, 1 - startOffset + i));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = d.getUTCDate();
    cells.push({
      ymd: `${y}-${m}-${String(day).padStart(2, "0")}`,
      day,
      inMonth: d.getUTCMonth() === monthIdx,
    });
  }
  return cells;
}

export function shiftMonthYm(ym: string, deltaMonths: number): string {
  const match = ym.match(/^(\d{4})-(\d{2})$/);
  const year = match ? Number(match[1]) : 2026;
  const monthIdx = match ? Number(match[2]) - 1 : 0;
  const d = new Date(Date.UTC(year, monthIdx + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
