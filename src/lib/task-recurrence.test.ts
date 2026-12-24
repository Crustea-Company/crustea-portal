import { describe, expect, it } from "vitest";
import type { Sprint } from "./tasks";
import {
  adjustForHoliday,
  canDeleteRecurrence,
  canManageRecurrence,
  computeFirstOccurrence,
  computeNextOccurrence,
  computeTaskDates,
  describeRecurrence,
  matchSprintForDate,
  previewOccurrences,
  resetChecklistForSpawn,
  shouldSpawnToday,
  type RecurrenceScheduleRule,
} from "./task-recurrence";

const baseRule = (over: Partial<RecurrenceScheduleRule>): RecurrenceScheduleRule => ({
  frequency: "weekly",
  interval_value: 1,
  weekdays: [1],
  day_of_month: null,
  is_month_end: false,
  duration_days: 0,
  shift_holiday: "next_workday",
  start_on: "2026-12-21",
  end_on: null,
  ...over,
});

describe("adjustForHoliday", () => {
  const holidays = new Set(["2026-12-25", "2027-01-01"]);

  it("melewati akhir pekan dan libur nasional ke hari kerja berikutnya", () => {
    // 2026-12-25 = Jumat (libur) -> 26 Sab -> 27 Min -> 28 Senin
    expect(adjustForHoliday("2026-12-25", "next_workday", holidays)).toBe("2026-12-28");
  });

  it("menggeser mundur ke hari kerja sebelumnya bila dipilih prev_workday", () => {
    // 2026-12-25 = Jumat (libur) -> 2026-12-24 (Kamis)
    expect(adjustForHoliday("2026-12-25", "prev_workday", holidays)).toBe("2026-12-24");
  });

  it("mempertahankan tanggal bila shift = none", () => {
    expect(adjustForHoliday("2026-12-25", "none", holidays)).toBe("2026-12-25");
  });
});

describe("computeFirstOccurrence & computeNextOccurrence", () => {
  const holidays = new Set(["2026-12-25", "2027-01-01"]);

  it("daily_workday melewati akhir pekan dan tanggal merah", () => {
    const rule = baseRule({ frequency: "daily_workday", start_on: "2026-12-24" });
    expect(previewOccurrences(rule, "2026-12-24", holidays, 4)).toEqual([
      "2026-12-24",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
    ]);
  });

  it("weekly dengan multi-hari (Senin & Kamis) menghitung berurutan dengan akurat", () => {
    const rule = baseRule({
      frequency: "weekly",
      weekdays: [1, 4],
      start_on: "2026-12-21",
    });
    expect(previewOccurrences(rule, "2026-12-22", holidays, 4)).toEqual([
      "2026-12-24",
      "2026-12-28",
      "2026-12-31",
      "2027-01-04",
    ]);
  });

  it("weekly dengan geser mundur libur tidak mengulang siklus yang sama", () => {
    // Jumat 25 Des 2026 libur -> geser mundur ke Kamis 24 Des 2026.
    // Jumat 1 Jan 2027 libur -> geser mundur ke Kamis 31 Des 2026.
    const rule = baseRule({
      frequency: "weekly",
      weekdays: [5],
      shift_holiday: "prev_workday",
      start_on: "2026-12-21",
    });
    expect(previewOccurrences(rule, "2026-12-21", holidays, 3)).toEqual([
      "2026-12-24",
      "2026-12-31",
      "2027-01-08",
    ]);
  });

  it("biweekly melompat tepat 2 minggu dari minggu start_on", () => {
    const rule = baseRule({
      frequency: "biweekly",
      weekdays: [1], // Senin
      start_on: "2026-12-21",
    });
    expect(previewOccurrences(rule, "2026-12-21", holidays, 3)).toEqual([
      "2026-12-21",
      "2027-01-04",
      "2027-01-18",
    ]);
  });

  it("monthly tanggal 31 menyesuaikan jumlah hari tiap bulan (clamping Feb 28)", () => {
    const rule = baseRule({
      frequency: "monthly",
      day_of_month: 31,
      shift_holiday: "none",
      start_on: "2027-01-01",
    });
    expect(previewOccurrences(rule, "2027-01-01", new Set(), 4)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
  });

  it("monthly akhir bulan dengan geser libur mundur tidak duplikat", () => {
    const rule = baseRule({
      frequency: "monthly",
      is_month_end: true,
      shift_holiday: "prev_workday",
      start_on: "2026-12-01",
    });
    // Des 31 (Kam), Jan 31 2027 (Min -> Jum 29 Jan), Feb 28 2027 (Min -> Jum 26 Feb)
    expect(previewOccurrences(rule, "2026-12-01", new Set(), 3)).toEqual([
      "2026-12-31",
      "2027-01-29",
      "2027-02-26",
    ]);
  });

  it("quarterly melompat setiap 3 bulan", () => {
    const rule = baseRule({
      frequency: "quarterly",
      day_of_month: 10,
      shift_holiday: "none",
      start_on: "2026-10-01",
    });
    expect(previewOccurrences(rule, "2026-10-01", new Set(), 4)).toEqual([
      "2026-10-10",
      "2027-01-10",
      "2027-04-10",
      "2027-07-10",
    ]);
  });

  it("after_completion menambah interval_value hari setelah tanggal selesai", () => {
    const rule = baseRule({
      frequency: "after_completion",
      interval_value: 14,
      shift_holiday: "next_workday",
      start_on: "2026-12-22",
    });
    // 2026-12-22 + 14 = 2027-01-05 (Selasa)
    expect(computeNextOccurrence(rule, "2026-12-22", holidays)).toBe("2027-01-05");
  });

  it("menghormati tanggal berhenti end_on", () => {
    const rule = baseRule({
      frequency: "weekly",
      weekdays: [1],
      start_on: "2026-12-21",
      end_on: "2026-12-30",
    });
    expect(previewOccurrences(rule, "2026-12-21", new Set(), 5)).toEqual([
      "2026-12-21",
      "2026-12-28",
    ]);
    expect(computeFirstOccurrence(rule, "2027-01-01", new Set())).toBeNull();
  });
});

describe("computeTaskDates & matchSprintForDate", () => {
  it("menghitung start_date dan deadline sesuai duration_days", () => {
    expect(computeTaskDates("2026-12-21", 0)).toEqual({
      start_date: "2026-12-21",
      deadline: "2026-12-21",
    });
    // 2026-12-21 + 4 = 2026-12-25 (libur) -> geser ke 2026-12-28
    expect(computeTaskDates("2026-12-21", 4, "next_workday", new Set(["2026-12-25"]))).toEqual({
      start_date: "2026-12-21",
      deadline: "2026-12-28",
    });
  });

  it("mencocokkan sprint yang rentangnya mencakup tanggal atau sprint terdekat berikutnya", () => {
    const sprints: Sprint[] = [
      { id: 10, name: "Des 26 · W3–W4", start_date: "2026-12-14", end_date: "2026-12-27" },
      { id: 11, name: "Jan 27 · W1–W2", start_date: "2027-01-04", end_date: "2027-01-17" },
    ];
    expect(matchSprintForDate(sprints, "2026-12-22")).toBe(10);
    // Jeda 28 Des - 3 Jan -> masuk ke sprint berikutnya (11)
    expect(matchSprintForDate(sprints, "2026-12-30")).toBe(11);
    // Jauh di masa depan tanpa sprint -> null
    expect(matchSprintForDate(sprints, "2027-06-01")).toBeNull();
  });
});

describe("shouldSpawnToday, resetChecklistForSpawn, describeRecurrence & hak akses", () => {
  it("menolak spawn bila tugas sebelumnya masih terbuka dan skip_if_open = true", () => {
    const rec = {
      is_active: true,
      frequency: "weekly" as const,
      next_run_on: "2026-12-22",
      end_on: null,
      skip_if_open: true,
    };
    expect(shouldSpawnToday(rec, "2026-12-22", true)).toEqual({ spawn: false, reason: "open_exists" });
    expect(shouldSpawnToday(rec, "2026-12-22", false)).toEqual({ spawn: true });
    expect(shouldSpawnToday({ ...rec, skip_if_open: false }, "2026-12-22", true)).toEqual({ spawn: true });
    expect(shouldSpawnToday({ ...rec, frequency: "after_completion" }, "2026-12-22", false)).toEqual({
      spawn: false,
      reason: "after_completion",
    });
  });

  it("mereset checklist menjadi belum dicentang", () => {
    const res = resetChecklistForSpawn([
      { id: "a", text: "Cek server", done: true, done_at: "2026-12-20" },
      { id: "b", text: "Cek backup", done: true, done_at: "2026-12-20" },
    ]);
    expect(res).toEqual([
      { id: "a", text: "Cek server", done: false, done_at: null },
      { id: "b", text: "Cek backup", done: false, done_at: null },
    ]);
  });

  it("membuat label Bahasa Indonesia yang rapi", () => {
    expect(
      describeRecurrence({
        frequency: "weekly",
        interval_value: 1,
        weekdays: [1, 4],
        day_of_month: null,
        is_month_end: false,
      }),
    ).toBe("Mingguan · Tiap Senin & Kamis");
    expect(
      describeRecurrence({
        frequency: "monthly",
        interval_value: 1,
        weekdays: [],
        day_of_month: null,
        is_month_end: true,
      }),
    ).toBe("Bulanan · Akhir bulan");
    expect(
      describeRecurrence({
        frequency: "after_completion",
        interval_value: 14,
        weekdays: [],
        day_of_month: null,
        is_month_end: false,
      }),
    ).toBe("Berulang 14 hari setelah selesai");
  });

  it("hak kelola & hapus selaras dengan RLS", () => {
    const rec = { dept_code: "TO", created_by: "u-creator", pic_ids: ["u-pic"] };
    expect(canManageRecurrence(rec, { id: "u-admin", app_role: "admin", dept_code: "CA" })).toBe(true);
    expect(canManageRecurrence(rec, { id: "u-ceo", app_role: "ceo", dept_code: "MGT" })).toBe(true);
    expect(canManageRecurrence(rec, { id: "u-head", app_role: "head", dept_code: "TO" })).toBe(true);
    expect(canManageRecurrence(rec, { id: "u-head2", app_role: "head", dept_code: "FA" })).toBe(false);
    expect(canManageRecurrence(rec, { id: "u-pic", app_role: "staff", dept_code: "TO" })).toBe(true);
    expect(canManageRecurrence(rec, { id: "u-other", app_role: "staff", dept_code: "TO" })).toBe(false);

    expect(canDeleteRecurrence(rec, { id: "u-admin", app_role: "admin", dept_code: "CA" })).toBe(true);
    expect(canDeleteRecurrence(rec, { id: "u-head", app_role: "head", dept_code: "TO" })).toBe(true);
    expect(canDeleteRecurrence(rec, { id: "u-ceo", app_role: "ceo", dept_code: "MGT" })).toBe(false);
    expect(canDeleteRecurrence(rec, { id: "u-pic", app_role: "staff", dept_code: "TO" })).toBe(false);
  });
});
