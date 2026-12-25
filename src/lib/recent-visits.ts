// Penyimpanan riwayat halaman terakhir dibuka + pintasan disematkan (pin) di browser (localStorage).
// - Dikelompokkan per karyawan (employeeId) supaya tidak tertukar antar akun atau saat Mode Preview.
// - Tidak membebani database Supabase (instan di perangkat masing-masing).

import { resolvePageIcon, resolvePageTitle, type IconName } from "@/lib/navigation";
import type { StorageLike } from "@/lib/draft-storage";

export const RECENT_VISITS_PREFIX = "crustea:recent-visits:v1:";
export const RECENT_VISITS_EVENT = "crustea:recent-visits-changed";
export const MAX_RECENT_VISITS = 8;
export const MAX_PINNED_VISITS = 4;

export type RecentVisit = {
  href: string;
  label: string;
  moduleLabel?: string;
  icon: IconName;
  visitedAt: number;
  pinned: boolean;
};

type StoredVisits = {
  v: 1;
  items: RecentVisit[];
};

const EXCLUDED_EXACT = new Set(["/", "/cari", "/komunitas/kirim"]);
const EXCLUDED_PREFIXES = ["/login", "/auth", "/akses-ditolak", "/investor", "/verifikasi-slip"];

const ADMIN_SECTION_LABELS: Record<string, string> = {
  karyawan: "Admin · Karyawan",
  periode: "Admin · Periode ATS",
  dinas: "Admin · Tarif Dinas",
  riwayat: "Admin · Riwayat Perubahan",
  gaji: "Admin · Pengaturan Gaji",
  "rekap-gaji": "Admin · Rekap Gaji",
  whatsapp: "Admin · Bot WhatsApp",
  drive: "Admin · Google Drive",
};

// Prefix halaman yang punya sub-halaman detail (mis. /projects/[id], /prosedur/[slug]).
const DETAIL_PREFIXES = [
  "/projects/",
  "/program/",
  "/prosedur/",
  "/penjualan/",
  "/pelanggan/",
  "/pengajuan/reimburse/",
  "/pengajuan/pembayaran/",
  "/pengajuan/dinas/",
  "/pengajuan/pengadaan/",
  "/pengajuan/komisi/",
  "/survei/",
  "/tugas/",
  "/aset/",
  "/pengiriman/",
  "/digital-marketing/",
];

function getStorage(custom?: StorageLike): StorageLike | null {
  if (custom) return custom;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function notifyChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(RECENT_VISITS_EVENT));
  } catch {
    // abaikan di lingkungan tanpa CustomEvent
  }
}

export function recentVisitsKey(employeeId: string): string {
  return `${RECENT_VISITS_PREFIX}${employeeId}`;
}

function cleanPath(pathname: string): string {
  if (!pathname) return "/";
  const trimmed = pathname.trim();
  if (trimmed.length > 1 && trimmed.endsWith("/")) return trimmed.slice(0, -1);
  return trimmed;
}

/** Tentukan apakah halaman layak dicatat di daftar "Terakhir dibuka". */
export function shouldRecordVisit(rawPathname: string): boolean {
  const pathname = cleanPath(rawPathname);
  if (!pathname.startsWith("/")) return false;
  if (EXCLUDED_EXACT.has(pathname)) return false;
  if (EXCLUDED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return false;
  // Form buat data baru atau edit sekali pakai tidak perlu menumpuk di riwayat.
  if (pathname.endsWith("/baru") || pathname.endsWith("/edit") || pathname.endsWith("/ubah")) return false;
  return true;
}

/**
 * Bangun href kanonik (menghapus parameter sementara seperti ?flash= atau ?q=,
 * namun mempertahankan tab/bagian bermakna seperti /admin?bagian=karyawan atau /projects?tab=tasks).
 */
export function canonicalizeVisitHref(rawPathname: string, rawSearch?: string): string {
  const pathname = cleanPath(rawPathname);
  if (!rawSearch) return pathname;
  const params = new URLSearchParams(rawSearch.startsWith("?") ? rawSearch.slice(1) : rawSearch);

  if (pathname === "/admin") {
    const bagian = params.get("bagian")?.trim();
    if (bagian) return `/admin?bagian=${encodeURIComponent(bagian)}`;
  }
  if (pathname === "/projects") {
    const tab = params.get("tab")?.trim();
    if (tab === "tasks") return "/projects?tab=tasks";
  }
  if (pathname === "/projects/dashboard") {
    const proyek = params.get("proyek")?.trim();
    if (proyek) return `/projects/dashboard?proyek=${encodeURIComponent(proyek)}`;
  }
  return pathname;
}

/** Cek apakah halaman mengarah ke detail item tertentu (baik lewat segmen URL maupun query ?proyek=). */
export function isDetailPath(rawPathname: string, rawSearch?: string): boolean {
  const pathname = cleanPath(rawPathname);
  if (pathname === "/projects/dashboard" && rawSearch) {
    const params = new URLSearchParams(rawSearch.startsWith("?") ? rawSearch.slice(1) : rawSearch);
    return Boolean(params.get("proyek")?.trim());
  }
  const nonDetailExact = new Set([
    "/tugas/riwayat",
    "/penjualan/tiket",
    "/projects/dashboard",
    "/digital-marketing/direktori",
    "/pengajuan/review",
  ]);
  if (nonDetailExact.has(pathname)) return false;
  return DETAIL_PREFIXES.some((prefix) => pathname.startsWith(prefix) && pathname.length > prefix.length);
}

function truncateLabel(text: string, maxLen = 48): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

/** Susun label & sub-label yang mudah dipahami dari pathname, query, dan judul heading halaman (bila ada). */
export function buildVisitMetadata(
  rawPathname: string,
  rawSearch?: string,
  pageHeading?: string | null,
): { href: string; label: string; moduleLabel?: string; icon: IconName } {
  const pathname = cleanPath(rawPathname);
  const href = canonicalizeVisitHref(pathname, rawSearch);
  const icon = resolvePageIcon(pathname, rawSearch);
  const baseTitle = resolvePageTitle(pathname);

  if (href === "/projects?tab=tasks") {
    return { href, label: "Daftar Tugas", icon };
  }

  if (pathname === "/admin" && rawSearch) {
    const bagian = new URLSearchParams(rawSearch).get("bagian")?.trim();
    if (bagian && ADMIN_SECTION_LABELS[bagian]) {
      return { href, label: ADMIN_SECTION_LABELS[bagian], icon };
    }
  }

  const cleanedHeading = pageHeading?.replace(/\s+/g, " ").trim() ?? "";
  const lowerHeading = cleanedHeading.toLowerCase();
  const isGenericHeading =
    !cleanedHeading ||
    lowerHeading === baseTitle.toLowerCase() ||
    lowerHeading === "dashboard realisasi" ||
    lowerHeading === "crustea portal" ||
    lowerHeading.startsWith("halo,");

  if (isDetailPath(pathname, rawSearch) && !isGenericHeading) {
    return {
      href,
      label: truncateLabel(cleanedHeading),
      moduleLabel: pathname === "/projects/dashboard" ? "Dashboard Realisasi" : baseTitle,
      icon,
    };
  }

  return { href, label: baseTitle, icon };
}

function sortVisits(items: RecentVisit[]): RecentVisit[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.visitedAt - a.visitedAt;
  });
}

function trimVisits(items: RecentVisit[]): RecentVisit[] {
  const sorted = sortVisits(items);
  const pinned = sorted.filter((i) => i.pinned).slice(0, MAX_PINNED_VISITS);
  const unpinnedLimit = Math.max(0, MAX_RECENT_VISITS - pinned.length);
  const unpinned = sorted.filter((i) => !i.pinned).slice(0, unpinnedLimit);
  return [...pinned, ...unpinned];
}

function saveVisits(employeeId: string, items: RecentVisit[], opts?: { storage?: StorageLike }): RecentVisit[] {
  const trimmed = trimVisits(items);
  const store = getStorage(opts?.storage);
  if (!store || !employeeId) return trimmed;
  try {
    const payload: StoredVisits = { v: 1, items: trimmed };
    store.setItem(recentVisitsKey(employeeId), JSON.stringify(payload));
    notifyChanged();
  } catch {
    // Abaikan diam-diam jika localStorage penuh atau dalam mode privat.
  }
  return trimmed;
}

export function loadRecentVisits(employeeId: string, opts?: { storage?: StorageLike }): RecentVisit[] {
  const store = getStorage(opts?.storage);
  if (!store || !employeeId) return [];
  const fullKey = recentVisitsKey(employeeId);
  try {
    const raw = store.getItem(fullKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredVisits>;
    if (parsed.v !== 1 || !Array.isArray(parsed.items)) {
      store.removeItem(fullKey);
      return [];
    }
    const valid = parsed.items.filter(
      (item): item is RecentVisit =>
        Boolean(item) &&
        typeof item.href === "string" &&
        item.href.startsWith("/") &&
        typeof item.label === "string" &&
        item.label.length > 0 &&
        typeof item.icon === "string" &&
        typeof item.visitedAt === "number" &&
        typeof item.pinned === "boolean",
    );
    return trimVisits(valid);
  } catch {
    try {
      store.removeItem(fullKey);
    } catch {
      // abaikan
    }
    return [];
  }
}

export function recordRecentVisit(
  employeeId: string,
  input: { pathname: string; search?: string; pageHeading?: string | null },
  opts?: { storage?: StorageLike; nowMs?: number },
): RecentVisit[] {
  if (!employeeId || !shouldRecordVisit(input.pathname)) {
    return loadRecentVisits(employeeId, opts);
  }
  const meta = buildVisitMetadata(input.pathname, input.search, input.pageHeading);
  const current = loadRecentVisits(employeeId, opts);
  const existing = current.find((i) => i.href === meta.href);
  const updated: RecentVisit = {
    href: meta.href,
    label: meta.label,
    ...(meta.moduleLabel ? { moduleLabel: meta.moduleLabel } : {}),
    icon: meta.icon,
    visitedAt: opts?.nowMs ?? Date.now(),
    pinned: existing?.pinned ?? false,
  };
  const next = [updated, ...current.filter((i) => i.href !== meta.href)];
  return saveVisits(employeeId, next, opts);
}

export function togglePinRecentVisit(
  employeeId: string,
  href: string,
  opts?: { storage?: StorageLike },
): { items: RecentVisit[]; limitReached: boolean } {
  const current = loadRecentVisits(employeeId, opts);
  const target = current.find((i) => i.href === href);
  if (!target) return { items: current, limitReached: false };

  if (!target.pinned) {
    const pinnedCount = current.filter((i) => i.pinned).length;
    if (pinnedCount >= MAX_PINNED_VISITS) {
      return { items: current, limitReached: true };
    }
  }

  const next = current.map((i) => (i.href === href ? { ...i, pinned: !i.pinned } : i));
  return { items: saveVisits(employeeId, next, opts), limitReached: false };
}

export function removeRecentVisit(
  employeeId: string,
  href: string,
  opts?: { storage?: StorageLike },
): RecentVisit[] {
  const current = loadRecentVisits(employeeId, opts);
  const next = current.filter((i) => i.href !== href);
  return saveVisits(employeeId, next, opts);
}

/** Hapus semua riwayat yang tidak disematkan (pintasan yang di-pin tetap aman). */
export function clearUnpinnedVisits(
  employeeId: string,
  opts?: { storage?: StorageLike },
): RecentVisit[] {
  const current = loadRecentVisits(employeeId, opts);
  const next = current.filter((i) => i.pinned);
  return saveVisits(employeeId, next, opts);
}

/** Format waktu relatif singkat dalam bahasa Indonesia untuk kartu "Terakhir dibuka". */
export function formatVisitTime(visitedAt: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - visitedAt) / 1000));
  if (diffSec < 60) return "Baru saja";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return "Kemarin";
  if (diffDay < 7) return `${diffDay} hr lalu`;
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" }).format(new Date(visitedAt));
}
