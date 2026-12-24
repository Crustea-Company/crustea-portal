import type { Employee } from "@/lib/auth";
import type { Sprint } from "@/lib/tasks";
import { normalizeChecklist, type TaskChecklistItem } from "@/lib/task-checklist";

// ---------- Tipe & Konstanta ----------

export type RecurrenceFrequency =
  | "daily_workday"
  | "weekly"
  | "biweekly"
  | "monthly"
  | "quarterly"
  | "after_completion";

export type HolidayShift = "next_workday" | "prev_workday" | "none";

export const RECURRENCE_FREQUENCIES: RecurrenceFrequency[] = [
  "daily_workday",
  "weekly",
  "biweekly",
  "monthly",
  "quarterly",
  "after_completion",
];

export const FREQUENCY_LABEL: Record<RecurrenceFrequency, string> = {
  daily_workday: "Tiap hari kerja",
  weekly: "Mingguan",
  biweekly: "Tiap 2 minggu",
  monthly: "Bulanan",
  quarterly: "Kuartalan",
  after_completion: "Setelah selesai",
};

export const FREQUENCY_SHORT_LABEL: Record<RecurrenceFrequency, string> = {
  daily_workday: "Harian",
  weekly: "Mingguan",
  biweekly: "2 Mingguan",
  monthly: "Bulanan",
  quarterly: "Kuartalan",
  after_completion: "Setelah selesai",
};

export const SHIFT_HOLIDAY_LABEL: Record<HolidayShift, string> = {
  next_workday: "Geser ke hari kerja berikutnya",
  prev_workday: "Geser ke hari kerja sebelumnya",
  none: "Tetap di tanggal tersebut",
};

// Hari dalam seminggu mengikuti standar ISO (1 = Senin .. 7 = Minggu).
export const WEEKDAY_OPTIONS: { iso: number; short: string; full: string }[] = [
  { iso: 1, short: "Sen", full: "Senin" },
  { iso: 2, short: "Sel", full: "Selasa" },
  { iso: 3, short: "Rab", full: "Rabu" },
  { iso: 4, short: "Kam", full: "Kamis" },
  { iso: 5, short: "Jum", full: "Jumat" },
  { iso: 6, short: "Sab", full: "Sabtu" },
  { iso: 7, short: "Min", full: "Minggu" },
];

export type TaskRecurrence = {
  id: string;
  dept_code: string;
  title: string;
  workstream: string | null;
  output: string | null;
  is_priority: boolean;
  program_id: string | null;
  project_id?: string | null;
  kpi_item_id: number | null;
  notes: string | null;
  checklist: TaskChecklistItem[];
  pic_ids: string[];
  support_ids: string[];
  frequency: RecurrenceFrequency;
  interval_value: number;
  weekdays: number[];
  day_of_month: number | null;
  is_month_end: boolean;
  duration_days: number;
  shift_holiday: HolidayShift;
  skip_if_open: boolean;
  start_on: string;
  end_on: string | null;
  next_run_on: string | null;
  last_generated_on: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type RecurrenceScheduleRule = Pick<
  TaskRecurrence,
  | "frequency"
  | "interval_value"
  | "weekdays"
  | "day_of_month"
  | "is_month_end"
  | "duration_days"
  | "shift_holiday"
  | "start_on"
  | "end_on"
>;

// ---------- Helper Tanggal (100% UTC-safe untuk format "YYYY-MM-DD") ----------

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string | null | undefined): s is string {
  return typeof s === "string" && ISO_DATE_RE.test(s);
}

function parseIso(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

function toIso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addDays(iso: string, days: number): string {
  const { y, m, d } = parseIso(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function diffDays(a: string, b: string): number {
  const pa = parseIso(a);
  const pb = parseIso(b);
  const ta = Date.UTC(pa.y, pa.m - 1, pa.d);
  const tb = Date.UTC(pb.y, pb.m - 1, pb.d);
  return Math.round((ta - tb) / 86_400_000);
}

// 1 = Senin .. 7 = Minggu
export function isoWeekday(iso: string): number {
  const { y, m, d } = parseIso(iso);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

// Senin di minggu yang memuat tanggal `iso`.
function mondayOfWeek(iso: string): string {
  return addDays(iso, -(isoWeekday(iso) - 1));
}

export function isWeekend(iso: string): boolean {
  const w = isoWeekday(iso);
  return w === 6 || w === 7;
}

export function isWorkdayDate(iso: string, holidays: ReadonlySet<string>): boolean {
  return !isWeekend(iso) && !holidays.has(iso);
}

// Geser tanggal bila jatuh di Sabtu/Minggu atau hari libur nasional.
export function adjustForHoliday(
  iso: string,
  shift: HolidayShift,
  holidays: ReadonlySet<string>,
): string {
  if (shift === "none" || isWorkdayDate(iso, holidays)) return iso;
  const step = shift === "prev_workday" ? -1 : 1;
  let cur = iso;
  for (let i = 0; i < 14; i++) {
    cur = addDays(cur, step);
    if (isWorkdayDate(cur, holidays)) return cur;
  }
  return iso;
}

function normalizedWeekdays(rule: Pick<RecurrenceScheduleRule, "weekdays" | "start_on">): number[] {
  const clean = [...new Set(rule.weekdays.filter((w) => Number.isInteger(w) && w >= 1 && w <= 7))].sort(
    (a, b) => a - b,
  );
  if (clean.length > 0) return clean;
  return [isIsoDate(rule.start_on) ? isoWeekday(rule.start_on) : 1];
}

function monthCandidate(year: number, month: number, dayOfMonth: number | null, isMonthEnd: boolean): string {
  const last = daysInMonth(year, month);
  const day = isMonthEnd ? last : Math.min(Math.max(1, dayOfMonth ?? 1), last);
  return toIso(year, month, day);
}

// Cari siklus pertama yang tanggal efektifnya memenuhi predicate (`>=` untuk first, `>` untuk next).
function findOccurrence(
  rule: RecurrenceScheduleRule,
  anchorMinDate: string,
  strictlyAfter: boolean,
  holidays: ReadonlySet<string>,
): string | null {
  const startOn = isIsoDate(rule.start_on) ? rule.start_on : anchorMinDate;
  const endOn = isIsoDate(rule.end_on) ? rule.end_on : null;
  const minEffective = strictlyAfter ? addDays(anchorMinDate, 1) : anchorMinDate > startOn ? anchorMinDate : startOn;

  if (endOn && minEffective > endOn) return null;

  const accepts = (eff: string) => {
    if (eff < minEffective) return false;
    if (!strictlyAfter && eff < startOn) return false;
    if (endOn && eff > endOn) return false;
    return true;
  };

  if (rule.frequency === "after_completion") {
    const base = strictlyAfter
      ? addDays(anchorMinDate, Math.max(1, rule.interval_value || 1))
      : minEffective;
    const eff = adjustForHoliday(base, rule.shift_holiday, holidays);
    if (endOn && eff > endOn) return null;
    if (strictlyAfter && eff <= anchorMinDate) {
      // Kalau geser mundur membuat tanggal <= tanggal selesai, geser maju ke hari kerja berikutnya.
      const nextWork = adjustForHoliday(base, "next_workday", holidays);
      return endOn && nextWork > endOn ? null : nextWork;
    }
    return eff;
  }

  if (rule.frequency === "daily_workday") {
    let cur = minEffective;
    for (let i = 0; i < 60; i++) {
      if (isWorkdayDate(cur, holidays)) {
        return endOn && cur > endOn ? null : cur;
      }
      cur = addDays(cur, 1);
    }
    return null;
  }

  if (rule.frequency === "weekly" || rule.frequency === "biweekly") {
    const days = normalizedWeekdays(rule);
    const stepWeeks = rule.frequency === "biweekly" ? 2 : 1;
    const anchorMonday = mondayOfWeek(startOn);

    // Mundur sedikit (14 hari) supaya kasus shift_holiday = next_workday dari hari sebelumnya tetap tertangkap.
    const scanStart = addDays(minEffective, -14);
    let weekOffset = Math.floor(diffDays(mondayOfWeek(scanStart), anchorMonday) / 7);
    if (weekOffset < 0) weekOffset = 0;
    if (stepWeeks === 2 && weekOffset % 2 !== 0) weekOffset -= 1;
    if (weekOffset < 0) weekOffset = 0;

    for (let iter = 0; iter < 200; iter++) {
      const mon = addDays(anchorMonday, weekOffset * 7);
      for (const w of days) {
        const nominal = addDays(mon, w - 1);
        if (nominal < startOn) continue;
        const eff = adjustForHoliday(nominal, rule.shift_holiday, holidays);
        if (endOn && eff > endOn && nominal > addDays(endOn, 14)) return null;
        if (accepts(eff)) return eff;
      }
      weekOffset += stepWeeks;
    }
    return null;
  }

  if (rule.frequency === "monthly" || rule.frequency === "quarterly") {
    const stepMonths = rule.frequency === "quarterly" ? 3 : 1;
    const startParts = parseIso(startOn);
    const minParts = parseIso(minEffective);
    const anchorMonthIndex = startParts.y * 12 + (startParts.m - 1);
    const minMonthIndex = minParts.y * 12 + (minParts.m - 1);

    // Mulai 1 siklus sebelum minMonthIndex agar kasus geser maju lintas bulan tetap tertangkap.
    let k = Math.floor((minMonthIndex - anchorMonthIndex) / stepMonths) - 1;
    if (k < 0) k = 0;

    const targetDay = rule.is_month_end ? null : (rule.day_of_month ?? startParts.d);

    for (let iter = 0; iter < 120; iter++) {
      const mIdx = anchorMonthIndex + k * stepMonths;
      const year = Math.floor(mIdx / 12);
      const month = (mIdx % 12) + 1;
      const nominal = monthCandidate(year, month, targetDay, rule.is_month_end);
      if (nominal >= startOn) {
        const eff = adjustForHoliday(nominal, rule.shift_holiday, holidays);
        if (endOn && eff > endOn && nominal > addDays(endOn, 14)) return null;
        if (accepts(eff)) return eff;
      }
      k += 1;
    }
    return null;
  }

  return null;
}

/** Hitung tanggal siklus pertama yang berlaku mulai `fromDate` (inklusif). */
export function computeFirstOccurrence(
  rule: RecurrenceScheduleRule,
  fromDate: string,
  holidays: ReadonlySet<string> = new Set(),
): string | null {
  return findOccurrence(rule, fromDate, false, holidays);
}

/** Hitung tanggal siklus berikutnya ketat setelah `afterDate`. */
export function computeNextOccurrence(
  rule: RecurrenceScheduleRule,
  afterDate: string,
  holidays: ReadonlySet<string> = new Set(),
): string | null {
  return findOccurrence(rule, afterDate, true, holidays);
}

/** Pratinjau N tanggal siklus mendatang untuk ditampilkan di form & modal. */
export function previewOccurrences(
  rule: RecurrenceScheduleRule,
  fromDate: string,
  holidays: ReadonlySet<string> = new Set(),
  count = 3,
): string[] {
  const out: string[] = [];
  let cur = computeFirstOccurrence(rule, fromDate, holidays);
  while (cur && out.length < count) {
    out.push(cur);
    cur = computeNextOccurrence(rule, cur, holidays);
  }
  return out;
}

/** Hitung tanggal mulai dan tenggat kartu tugas yang lahir pada `occurrenceDate`. */
export function computeTaskDates(
  occurrenceDate: string,
  durationDays: number,
  shiftHoliday: HolidayShift = "none",
  holidays: ReadonlySet<string> = new Set(),
): { start_date: string; deadline: string } {
  const dur = Math.max(0, Math.min(90, Math.trunc(durationDays || 0)));
  if (dur === 0) {
    return { start_date: occurrenceDate, deadline: occurrenceDate };
  }
  const rawDeadline = addDays(occurrenceDate, dur);
  const deadline = adjustForHoliday(rawDeadline, shiftHoliday, holidays);
  return {
    start_date: occurrenceDate,
    deadline: deadline < occurrenceDate ? rawDeadline : deadline,
  };
}

/**
 * Cocokkan periode kerja (bi-weekly sprint) yang mencakup `targetDate`.
 * Jika berada di jeda antar periode, pilih periode terdekat berikutnya.
 */
export function matchSprintForDate(sprints: Sprint[], targetDate: string): number | null {
  if (!isIsoDate(targetDate) || sprints.length === 0) return null;
  const sorted = [...sprints]
    .filter((s) => isIsoDate(s.start_date) && isIsoDate(s.end_date))
    .sort((a, b) => (a.start_date ?? "").localeCompare(b.start_date ?? "") || a.id - b.id);

  const exact = sorted.find((s) => s.start_date! <= targetDate && targetDate <= s.end_date!);
  if (exact) return exact.id;

  const upcoming = sorted.find((s) => s.start_date! > targetDate);
  return upcoming?.id ?? null;
}

/** Reset semua item checklist menjadi belum dicentang untuk kartu siklus baru. */
export function resetChecklistForSpawn(items: unknown): TaskChecklistItem[] {
  return normalizeChecklist(items).map((it, idx) => ({
    id: it.id || `st-${idx + 1}`,
    text: it.text,
    done: false,
    done_at: null,
  }));
}

/** Apakah penjadwal otomatis boleh melahirkan kartu baru hari ini? */
export function shouldSpawnToday(
  rec: Pick<TaskRecurrence, "is_active" | "frequency" | "next_run_on" | "end_on" | "skip_if_open">,
  today: string,
  hasOpenTask: boolean,
): { spawn: boolean; reason?: "inactive" | "after_completion" | "no_schedule" | "not_due" | "ended" | "open_exists" } {
  if (!rec.is_active) return { spawn: false, reason: "inactive" };
  if (rec.frequency === "after_completion") return { spawn: false, reason: "after_completion" };
  if (!isIsoDate(rec.next_run_on)) return { spawn: false, reason: "no_schedule" };
  if (rec.next_run_on > today) return { spawn: false, reason: "not_due" };
  if (isIsoDate(rec.end_on) && rec.next_run_on > rec.end_on) return { spawn: false, reason: "ended" };
  if (rec.skip_if_open && hasOpenTask) return { spawn: false, reason: "open_exists" };
  return { spawn: true };
}

// ---------- Ringkasan Bahasa Indonesia ----------

function formatWeekdays(weekdays: number[]): string {
  const clean = [...new Set(weekdays.filter((w) => w >= 1 && w <= 7))].sort((a, b) => a - b);
  if (clean.length === 0) return "";
  const names = clean.map((w) => WEEKDAY_OPTIONS.find((o) => o.iso === w)?.full ?? "");
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
}

export function describeRecurrence(
  rec: Pick<TaskRecurrence, "frequency" | "interval_value" | "weekdays" | "day_of_month" | "is_month_end">,
): string {
  switch (rec.frequency) {
    case "daily_workday":
      return "Tiap hari kerja (Sen–Jum)";
    case "weekly": {
      const days = formatWeekdays(rec.weekdays);
      return days ? `Mingguan · Tiap ${days}` : "Mingguan";
    }
    case "biweekly": {
      const days = formatWeekdays(rec.weekdays);
      return days ? `Tiap 2 minggu · ${days}` : "Tiap 2 minggu";
    }
    case "monthly":
      return rec.is_month_end ? "Bulanan · Akhir bulan" : `Bulanan · Tgl ${rec.day_of_month ?? 1}`;
    case "quarterly":
      return rec.is_month_end ? "Kuartalan · Akhir bulan" : `Kuartalan · Tgl ${rec.day_of_month ?? 1}`;
    case "after_completion":
      return `Berulang ${Math.max(1, rec.interval_value || 1)} hari setelah selesai`;
  }
}

// ---------- Hak Akses (selaras dengan RLS migrasi 118) ----------

export function canManageRecurrence(
  rec: Pick<TaskRecurrence, "dept_code" | "created_by" | "pic_ids">,
  me: Pick<Employee, "id" | "app_role" | "dept_code">,
): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (me.app_role === "head" && rec.dept_code === me.dept_code) return true;
  if (rec.created_by && rec.created_by === me.id) return true;
  return rec.pic_ids.includes(me.id);
}

export function canDeleteRecurrence(
  rec: Pick<TaskRecurrence, "dept_code">,
  me: Pick<Employee, "id" | "app_role" | "dept_code">,
): boolean {
  return me.app_role === "admin" || (me.app_role === "head" && rec.dept_code === me.dept_code);
}
