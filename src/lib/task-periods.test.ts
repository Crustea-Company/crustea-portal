import { describe, expect, it } from "vitest";
import { canManagePeriods, nextBiweeklyPeriod, suggestBiweeklyName } from "./task-periods";

describe("task-periods", () => {
  it("membuat nama periode format 'Des 26 · W3–W4' dalam bulan yang sama", () => {
    expect(suggestBiweeklyName("2026-12-01", "2026-12-14")).toBe("Des 26 · W1–W2");
    expect(suggestBiweeklyName("2026-12-15", "2026-12-28")).toBe("Des 26 · W3–W4");
    expect(suggestBiweeklyName("2026-12-15", "2026-12-31")).toBe("Des 26 · W3–W4");
    expect(suggestBiweeklyName("2026-12-01", "2026-12-07")).toBe("Des 26 · W1");
  });

  it("menangani periode lintas bulan/tahun mengikuti bulan mayoritas", () => {
    expect(suggestBiweeklyName("2026-12-29", "2027-01-11")).toBe("Jan 27 · W1–W2");
    expect(suggestBiweeklyName("2026-12-18", "2027-01-01")).toBe("Des 26 · W3–W4");
  });

  it("menyarankan periode bi-weekly (+14 hari) berikutnya dari periode terakhir", () => {
    const next = nextBiweeklyPeriod(
      [{ id: 10, name: "Des 26 · W3–W4", start_date: "2026-12-15", end_date: "2026-12-28" }],
      "2026-12-22",
    );
    expect(next).toEqual({
      start_date: "2026-12-29",
      end_date: "2027-01-11",
      name: "Jan 27 · W1–W2",
    });
  });

  it("hanya admin dan ceo yang boleh mengelola jadwal periode", () => {
    expect(canManagePeriods({ app_role: "admin" })).toBe(true);
    expect(canManagePeriods({ app_role: "ceo" })).toBe(true);
    expect(canManagePeriods({ app_role: "head" })).toBe(false);
    expect(canManagePeriods({ app_role: "staff" })).toBe(false);
  });
});
