import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  buildOnboardingSchedule,
  canUpdateLeadOnboarding,
  hasPondSpecs,
  normalizeOnboardingChecks,
  normalizePondSpecs,
} from "./sales-order";

describe("sales-order (Paket A SOP Order hingga After Sales)", () => {
  it("menghitung tanggal jatuh tempo onboarding H+1, H+7, H+30 dengan benar", () => {
    expect(addDaysIso("2026-12-20", 1)).toBe("2026-12-21");
    expect(addDaysIso("2026-12-20", 7)).toBe("2026-12-27");
    expect(addDaysIso("2026-12-20", 30)).toBe("2027-01-19");

    const schedule = buildOnboardingSchedule(
      "2026-12-10",
      { h1: { done_at: "2026-12-11T09:00:00+07:00", done_by_name: "Vio" } },
      "2026-12-17",
    );

    expect(schedule.map((s) => [s.key, s.dueDate, s.state])).toEqual([
      ["h1", "2026-12-11", "done"],
      ["h7", "2026-12-17", "due_today"],
      ["h30", "2027-01-09", "upcoming"],
      ["cycle_end", null, "flexible"],
    ]);

    const late = buildOnboardingSchedule("2026-12-01", {}, "2026-12-20");
    expect(late[0].state).toBe("overdue");
    expect(late[1].state).toBe("overdue");
    expect(late[2].state).toBe("upcoming");
  });

  it("membersihkan spesifikasi teknis tambak dan mendeteksi apakah terisi", () => {
    expect(hasPondSpecs(normalizePondSpecs(null))).toBe(false);
    expect(hasPondSpecs(normalizePondSpecs({ commodity: "   ", pond_count: "" }))).toBe(false);
    const filled = normalizePondSpecs({ commodity: " Udang Vaname ", power_source: "PLN 3 Fasa (380V)" });
    expect(filled.commodity).toBe("Udang Vaname");
    expect(hasPondSpecs(filled)).toBe(true);
  });

  it("memvalidasi data onboarding_checks dan hak akses update onboarding", () => {
    const parsed = normalizeOnboardingChecks({
      h30: { done_at: "2026-12-22T10:00:00+07:00", benefit_status: "terbukti", note: "Hemat 25%" },
      invalid_key: { done_at: "2026-12-22" },
    });
    expect(parsed.h30?.benefit_status).toBe("terbukti");
    expect(Object.keys(parsed)).toEqual(["h30"]);

    const lead = { sales_id: "u-sales", created_by: "u-creator" };
    expect(canUpdateLeadOnboarding({ id: "u-sales", app_role: "staff", dept_code: "BDS" }, lead)).toBe(true);
    expect(canUpdateLeadOnboarding({ id: "u-to", app_role: "staff", dept_code: "TO" }, lead)).toBe(true);
    expect(canUpdateLeadOnboarding({ id: "u-aq", app_role: "staff", dept_code: "AQ" }, lead)).toBe(true);
    expect(canUpdateLeadOnboarding({ id: "u-ceo", app_role: "ceo", dept_code: "MGT" }, lead)).toBe(true);
    expect(canUpdateLeadOnboarding({ id: "u-fa", app_role: "staff", dept_code: "FA" }, lead)).toBe(false);
  });
});
