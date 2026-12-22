// Inti Kalender: fungsi murni tanpa akses database (pemuat data ada di calendar-data.ts).
// Minggu dihitung Senin-Minggu, sama dengan aturan ATS.
import { addDays, daysUntil } from "@/lib/reminder-brief";

export type CalKind =
  | "task"
  | "milestone"
  | "program"
  | "request"
  | "shipment"
  | "travel"
  | "leave"
  | "reminder"
  | "project"
  | "period"
  | "holiday"
  | "event";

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

export const CAL_KINDS: CalKind[] = ["task", "milestone", "program", "request", "shipment", "travel", "leave", "reminder", "project", "period", "event", "holiday"];

// Urutan tampil dalam satu hari: libur dulu, lalu acara, lalu pekerjaan.
const KIND_ORDER: Record<CalKind, number> = {
  holiday: 0,
  event: 1,
  leave: 2,
  request: 3,
  task: 4,
  milestone: 5,
  program: 6,
  shipment: 7,
  travel: 8,
  reminder: 9,
  project: 10,
  period: 11,
};

export type KindStyle = { label: string; chip: string; dot: string };

const KIND_STYLE: Record<CalKind, KindStyle> = {
  task: { label: "Tugas", chip: "bg-brand-50 text-brand-800", dot: "bg-brand-600" },
  milestone: { label: "Milestone", chip: "bg-indigo-50 text-indigo-800", dot: "bg-indigo-500" },
  program: { label: "Program", chip: "bg-violet-50 text-violet-800", dot: "bg-violet-500" },
  request: { label: "Pengajuan", chip: "bg-amber-50 text-amber-800", dot: "bg-amber-500" },
  shipment: { label: "Pengiriman", chip: "bg-slate-100 text-slate-700", dot: "bg-slate-500" },
  travel: { label: "Dinas", chip: "bg-sky-50 text-sky-800", dot: "bg-sky-500" },
  leave: { label: "Cuti / Izin", chip: "bg-cyan-50 text-cyan-900", dot: "bg-cyan-500" },
  reminder: { label: "Pengingat", chip: "bg-yellow-50 text-yellow-800", dot: "bg-yellow-500" },
  project: { label: "Proyek", chip: "bg-teal-50 text-teal-800", dot: "bg-teal-500" },
  period: { label: "Periode ATS", chip: "bg-orange-50 text-orange-800", dot: "bg-orange-500" },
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

/**
 * Tanggal tutup periode ATS (tanggal 28 tiap bulan; sama dengan periodRange di ats.ts) yang jatuh dalam from..to.
 * Dipakai Kalender supaya batas pencatatan log kerja terlihat (audit I-8).
 */
export function periodEndsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  for (;;) {
    const d = `${y}-${String(m).padStart(2, "0")}-28`;
    if (d > to) break;
    if (d >= from) out.push(d);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

// ---------- Acara (migrasi 041) ----------

export type EventVisibility = "company" | "dept" | "private";

export const EVENT_VISIBILITY: Record<EventVisibility, { label: string; hint: string }> = {
  company: { label: "Semua karyawan", hint: "Terlihat oleh seluruh karyawan." },
  dept: { label: "Departemen", hint: "Terlihat oleh anggota departemen, admin/CEO, dan peserta." },
  private: { label: "Pribadi", hint: "Hanya Anda dan peserta yang diundang." },
};

export type CalEvent = {
  id: string;
  title: string;
  starts_at: string; // timestamptz (ISO)
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  meet_url: string | null;
  note: string | null;
  visibility: EventVisibility;
  dept_code: string | null;
  created_by: string;
  creator_name: string | null;
  people: { id: string; full_name: string }[];
  canEdit: boolean;
};

const WIB_MS = 7 * 3_600_000;

/** Waktu (ISO, zona apa pun) -> tanggal dan jam WIB: { date: "2026-12-07", time: "09:00" }. */
export function jakartaParts(ts: string): { date: string; time: string } {
  const s = new Date(Date.parse(ts) + WIB_MS).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

/** Tanggal + jam WIB -> waktu UTC (ISO). Tanpa jam = 00.00 WIB. */
export function jakartaToUtc(date: string, time = "00:00"): string {
  return new Date(Date.parse(`${date}T${time}:00Z`) - WIB_MS).toISOString();
}

/** Acara -> item kalender (bisa beberapa hari). Klik acara membuka panel detail. */
export function eventItem(ev: CalEvent): CalItem {
  const start = jakartaParts(ev.starts_at);
  const end = ev.ends_at ? jakartaParts(ev.ends_at) : null;
  return {
    id: `ev-${ev.id}`,
    kind: "event",
    date: start.date,
    end: end && end.date > start.date ? end.date : undefined,
    allDay: ev.all_day,
    time: ev.all_day ? undefined : start.time,
    title: ev.title,
    href: `/kalender?acara=${ev.id}`,
    overdue: false,
    dept: ev.dept_code,
  };
}

/** "Senin, 7 Des 2026 · 09:00–10:30" atau "7–9 Des 2026 (sepanjang hari)". */
export function eventWhen(ev: Pick<CalEvent, "starts_at" | "ends_at" | "all_day">): string {
  const s = jakartaParts(ev.starts_at);
  const e = ev.ends_at ? jakartaParts(ev.ends_at) : null;
  const year = (d: string) => d.slice(0, 4);
  const day = (d: string) => `${dayLabel(d)} ${year(d)}`;
  if (ev.all_day) {
    if (!e || e.date === s.date) return `${day(s.date)} (sepanjang hari)`;
    return `${day(s.date)} – ${day(e.date)} (sepanjang hari)`;
  }
  if (!e) return `${day(s.date)} · ${s.time}`;
  if (e.date === s.date) return `${day(s.date)} · ${s.time}–${e.time}`;
  return `${day(s.date)} ${s.time} – ${day(e.date)} ${e.time}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ?acara=<uuid>; selain uuid diabaikan. */
export function parseEventId(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && UUID_RE.test(s) ? s.toLowerCase() : null;
}
