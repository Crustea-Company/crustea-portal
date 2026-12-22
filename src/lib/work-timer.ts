// Fungsi murni untuk Timer Kerja (ATS) dan Pintasan Aktivitas Rutin.
// Tidak bergantung pada database atau DOM agar mudah diuji lewat Vitest.

import { MAX_DAY_MINUTES } from "./work-log-form";

/** Batas peringatan lupa mematikan timer (12 jam). */
export const TIMER_WARN_SECONDS = 12 * 3600;
/** Batas maksimal durasi satu log kerja (24 jam = 86.400 detik). */
export const TIMER_MAX_SECONDS = MAX_DAY_MINUTES * 60;
/** Maksimal pintasan favorit (Pin) per karyawan. */
export const MAX_PINNED_SHORTCUTS = 20;

export type WorkTimerSnapshot = {
  employee_id: string;
  activity: string;
  task_id: string | null;
  project_id: string | null;
  kpi_item_id: number | null;
  started_at: string;
  running_since: string | null;
  accumulated_seconds: number;
  updated_at: string;
  // Label tampilan opsional dari relasi (untuk bar mengambang)
  task_label?: string | null;
  project_label?: string | null;
  kpi_label?: string | null;
};

export type ActivityShortcutItem = {
  /** Kunci unik untuk deduplikasi & tombol Pin. */
  key: string;
  /** ID baris `work_log_shortcuts` bila sudah di-Pin. */
  pinnedId: string | null;
  activity: string;
  minutes: number | null;
  task_id: string | null;
  project_id: string | null;
  kpi_item_id: number | null;
  task_label?: string | null;
  project_label?: string | null;
  kpi_label?: string | null;
  /** Asal item: favorit yang di-Pin atau riwayat log terakhir. */
  source: "pinned" | "recent";
};

export type PinnedShortcutRow = {
  id: string;
  activity: string;
  default_minutes: number | null;
  task_id: string | null;
  project_id: string | null;
  kpi_item_id: number | null;
  task?: { code: string | null; title: string } | null;
  project?: { number: string | null; name: string } | null;
  kpi?: { objective_code: string; item: string } | null;
};

export type RecentLogRow = {
  activity: string;
  minutes: number;
  task_id: string | null;
  project_id: string | null;
  kpi_item_id: number | null;
  task?: { code: string | null; title: string } | null;
  project?: { number: string | null; name: string } | null;
  kpi?: { objective_code: string; item: string } | null;
};

/** Tanggal YYYY-MM-DD menurut zona waktu WIB (Asia/Jakarta, UTC+7). */
export function jakartaDateOf(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
}

/** Total detik berjalan dari sebuah timer pada waktu `nowMs`. */
export function computeElapsedSeconds(
  timer: Pick<WorkTimerSnapshot, "accumulated_seconds" | "running_since">,
  nowMs: number = Date.now(),
): number {
  const base = Math.max(0, Math.floor(timer.accumulated_seconds || 0));
  if (!timer.running_since) return base;
  const startedMs = Date.parse(timer.running_since);
  if (!Number.isFinite(startedMs)) return base;
  const delta = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  return base + delta;
}

/** Format durasi detik menjadi JJ:MM:DD (mis. 01:05:32). */
export function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/**
 * Konversi detik timer ke pasangan jam & menit untuk form Log Kerja.
 * - Minimal 1 menit jika timer sempat berjalan (>= 1 detik) agar tidak ditolak validasi > 0.
 * - Dibulatkan ke menit terdekat, dibatasi maksimal 24 jam (1.440 menit).
 */
export function timerToLogDuration(totalSeconds: number): {
  hours: number;
  minutes: number;
  totalMinutes: number;
  clampedToMax: boolean;
} {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe === 0) return { hours: 0, minutes: 1, totalMinutes: 1, clampedToMax: false };
  const rounded = Math.max(1, Math.round(safe / 60));
  const clampedToMax = rounded > MAX_DAY_MINUTES;
  const totalMinutes = Math.min(MAX_DAY_MINUTES, rounded);
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
    totalMinutes,
    clampedToMax,
  };
}

export type TimerWarningInfo = {
  overTwelveHours: boolean;
  crossedMidnight: boolean;
  overMaxDay: boolean;
  suggestedDate: string;
  messages: string[];
};

/** Pengaman lupa mematikan timer: cek durasi > 12 jam, > 24 jam, atau lewat tengah malam (WIB). */
export function timerWarnings(
  timer: Pick<WorkTimerSnapshot, "started_at" | "accumulated_seconds" | "running_since">,
  nowMs: number,
  todayWib: string,
): TimerWarningInfo {
  const elapsed = computeElapsedSeconds(timer, nowMs);
  const startedDate = jakartaDateOf(timer.started_at);
  const crossedMidnight = Boolean(startedDate && todayWib && startedDate < todayWib);
  const overTwelveHours = elapsed > TIMER_WARN_SECONDS;
  const overMaxDay = elapsed > TIMER_MAX_SECONDS;

  const messages: string[] = [];
  if (overMaxDay) {
    messages.push(
      "Timer berjalan lebih dari 24 jam dan otomatis dibatasi maksimal 24 jam. Periksa kembali durasi kerja yang sebenarnya sebelum menyimpan.",
    );
  } else if (overTwelveHours) {
    messages.push(
      "Timer sudah berjalan lebih dari 12 jam. Jika sempat lupa menekan Jeda saat istirahat/pulang, silakan koreksi jam & menit di bawah.",
    );
  }
  if (crossedMidnight) {
    messages.push(
      `Timer dimulai pada tanggal ${startedDate} (melewati tengah malam). Pastikan tanggal dan durasi log kerja sudah sesuai.`,
    );
  }

  // Tanggal saran: hari ini WIB (paling umum bila lupa matikan atau lanjut esok pagi);
  // kalau tidak lewat tengah malam, startedDate === todayWib.
  const suggestedDate = startedDate && startedDate <= todayWib ? startedDate : todayWib;

  return { overTwelveHours, crossedMidnight, overMaxDay, suggestedDate, messages };
}

/** Kunci normalisasi agar aktivitas identik (beda huruf besar/spasi berlebih) dianggap sama. */
export function shortcutKeyOf(item: {
  activity: string;
  task_id: string | null;
  project_id: string | null;
  kpi_item_id: number | null;
}): string {
  const norm = item.activity.trim().replace(/\s+/g, " ").toLowerCase();
  return `${norm}|${item.task_id ?? ""}|${item.project_id ?? ""}|${item.kpi_item_id ?? ""}`;
}

function formatTaskLabel(t?: { code: string | null; title: string } | null): string | null {
  if (!t) return null;
  return t.code ? `${t.code} · ${t.title}` : t.title;
}

function formatProjectLabel(p?: { number: string | null; name: string } | null): string | null {
  if (!p) return null;
  return p.number ? `${p.number} · ${p.name}` : p.name;
}

function formatKpiLabel(k?: { objective_code: string; item: string } | null): string | null {
  if (!k) return null;
  return `${k.objective_code} · ${k.item}`;
}

/**
 * Gabungkan pintasan favorit (Pin) dengan aktivitas unik terbaru dari riwayat log kerja.
 * Item yang sudah di-Pin tampil paling atas dan tidak diulang di daftar riwayat.
 */
export function buildActivitySuggestions(
  pinned: PinnedShortcutRow[],
  recent: RecentLogRow[],
  maxRecent = 6,
): ActivityShortcutItem[] {
  const out: ActivityShortcutItem[] = [];
  const seen = new Set<string>();

  for (const p of pinned) {
    const cleanActivity = p.activity.trim();
    if (!cleanActivity) continue;
    const key = shortcutKeyOf({
      activity: cleanActivity,
      task_id: p.task_id,
      project_id: p.project_id,
      kpi_item_id: p.kpi_item_id,
    });
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      pinnedId: p.id,
      activity: cleanActivity,
      minutes: p.default_minutes,
      task_id: p.task_id,
      project_id: p.project_id,
      kpi_item_id: p.kpi_item_id,
      task_label: formatTaskLabel(p.task),
      project_label: formatProjectLabel(p.project),
      kpi_label: formatKpiLabel(p.kpi),
      source: "pinned",
    });
  }

  let recentAdded = 0;
  for (const r of recent) {
    if (recentAdded >= maxRecent) break;
    const cleanActivity = r.activity.trim();
    if (!cleanActivity) continue;
    const key = shortcutKeyOf({
      activity: cleanActivity,
      task_id: r.task_id,
      project_id: r.project_id,
      kpi_item_id: r.kpi_item_id,
    });
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      pinnedId: null,
      activity: cleanActivity,
      minutes: r.minutes > 0 ? r.minutes : null,
      task_id: r.task_id,
      project_id: r.project_id,
      kpi_item_id: r.kpi_item_id,
      task_label: formatTaskLabel(r.task),
      project_label: formatProjectLabel(r.project),
      kpi_label: formatKpiLabel(r.kpi),
      source: "recent",
    });
    recentAdded += 1;
  }

  return out;
}
