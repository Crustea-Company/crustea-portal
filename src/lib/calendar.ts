// Inti Kalender: fungsi murni tanpa akses database (pemuat data ada di calendar-data.ts).
// Minggu dihitung Senin-Minggu, sama dengan aturan ATS.
import { addDays, daysUntil } from "@/lib/reminder-brief";

export type CalKind = "task" | "milestone" | "program" | "request" | "shipment" | "holiday" | "event";

export type CalItem = {
  id: string;
  kind: CalKind;
  date: string; // YYYY-MM-DD
  end?: string; // tanggal akhir bila lebih dari sehari
  allDay: boolean;
  time?: string; // "HH:MM" (WIB) bila bukan sepanjang hari
  title: string;
  href: string;
  overdue: boolean;
  done?: boolean;
  dept?: string | null;
};

export const CAL_KINDS: CalKind[] = ["task", "milestone", "program", "request", "shipment", "event", "holiday"];

// Urutan tampil dalam satu hari: libur dulu, lalu acara, lalu pekerjaan.
const KIND_ORDER: Record<CalKind, number> = {
  holiday: 0,
  event: 1,
  request: 2,
  task: 3,
  milestone: 4,
  program: 5,
  shipment: 6,
};

export type KindStyle = { label: string; chip: string; dot: string };

const KIND_STYLE: Record<CalKind, KindStyle> = {
  task: { label: "Tugas", chip: "bg-brand-50 text-brand-800", dot: "bg-brand-600" },
  milestone: { label: "Milestone", chip: "bg-indigo-50 text-indigo-800", dot: "bg-indigo-500" },
  program: { label: "Program", chip: "bg-violet-50 text-violet-800", dot: "bg-violet-500" },
  request: { label: "Pengajuan", chip: "bg-amber-50 text-amber-800", dot: "bg-amber-500" },
  shipment: { label: "Pengiriman", chip: "bg-slate-100 text-slate-700", dot: "bg-slate-500" },
  event: { label: "Acara", chip: "bg-emerald-50 text-emerald-800", dot: "bg-emerald-500" },
  holiday: { label: "Libur", chip: "bg-rose-50 text-rose-700", dot: "bg-rose-400" },
};

export function kindStyle(kind: CalKind): KindStyle {
  return KIND_STYLE[kind];
}

export const DAY_HEADERS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

const MONTH_LONG = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const DAY_LONG = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

function utc(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Bulan dari ?bulan=; yang tidak valid memakai bulan hari ini. Hasil "YYYY-MM". */
export function parseMonth(v: string | string[] | undefined, today: string): string {
  const s = Array.isArray(v) ? v[0] : v;
  return s && MONTH_RE.test(s) ? s : today.slice(0, 7);
}

/** Bulan sebelum/sesudah ("2026-12", +1 -> "2027-01"). */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return iso(d).slice(0, 7);
}

/** "Desember 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_LONG[m - 1]} ${y}`;
}

/** "Senin, 7 Des" */
export function dayLabel(date: string): string {
  const d = utc(date);
  return `${DAY_LONG[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
}

/** Nomor hari dalam bulan (1-31). */
export function dayNumber(date: string): number {
  return Number(date.slice(8, 10));
}

export type MonthGrid = {
  month: string; // YYYY-MM
  weeks: string[][]; // tiap minggu 7 tanggal (Senin-Minggu)
  from: string; // tanggal pertama grid
  to: string; // tanggal terakhir grid
};

/** Grid bulan: minggu penuh Senin-Minggu yang menutupi seluruh bulan (4-6 baris). */
export function monthGrid(month: string): MonthGrid {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const lead = (first.getUTCDay() + 6) % 7; // Senin = 0
  const trail = 6 - ((last.getUTCDay() + 6) % 7);
  const start = iso(first);
  const gridFrom = addDays(start, -lead);
  const gridTo = addDays(iso(last), trail);
  const days = daysUntil(gridTo, gridFrom) + 1;
  const weeks: string[][] = [];
  for (let i = 0; i < days; i += 7) {
    weeks.push(Array.from({ length: 7 }, (_, k) => addDays(gridFrom, i + k)));
  }
  return { month, weeks, from: gridFrom, to: gridTo };
}

function compareItems(a: CalItem, b: CalItem): number {
  if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  // Dalam jenis yang sama: yang bertanda waktu dulu (urut jam), lalu yang sepanjang hari menurut judul.
  if (a.allDay !== b.allDay) return a.allDay ? 1 : -1;
  if (!a.allDay && a.time !== b.time) return (a.time ?? "").localeCompare(b.time ?? "");
  return a.title.localeCompare(b.title, "id");
}

/**
 * Kelompokkan item per tanggal. Item yang berentang (end) muncul di setiap harinya,
 * dibatasi pada rentang from..to bila diberikan.
 */
export function groupByDay(items: CalItem[], range?: { from: string; to: string }): Map<string, CalItem[]> {
  const map = new Map<string, CalItem[]>();
  const push = (day: string, it: CalItem) => {
    if (range && (day < range.from || day > range.to)) return;
    const list = map.get(day);
    if (list) list.push(it);
    else map.set(day, [it]);
  };
  for (const it of items) {
    const last = it.end && it.end > it.date ? it.end : it.date;
    for (let d = it.date; d <= last; d = addDays(d, 1)) push(d, it);
  }
  for (const list of map.values()) list.sort(compareItems);
  return map;
}

/** Tanggal lewat dan belum selesai = terlambat. */
export function isOverdue(date: string, today: string, done = false): boolean {
  return !done && date < today;
}

export type CalScopeRequest = "saya" | "dept" | "semua";

export function parseScope(v: string | string[] | undefined): CalScopeRequest {
  const s = Array.isArray(v) ? v[0] : v;
  return s === "dept" || s === "semua" ? s : "saya";
}

/** ?jenis=task,request -> daftar jenis yang valid; kosong/semua tidak valid = semua jenis. */
export function parseKinds(v: string | string[] | undefined): CalKind[] {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) return CAL_KINDS;
  const picked = s.split(",").filter((k): k is CalKind => (CAL_KINDS as string[]).includes(k));
  return picked.length > 0 ? CAL_KINDS.filter((k) => picked.includes(k)) : CAL_KINDS;
}

/** Nilai ?jenis= untuk daftar jenis (kosong bila semua jenis). */
export function kindsParam(kinds: CalKind[]): string {
  return kinds.length === CAL_KINDS.length ? "" : kinds.join(",");
}
