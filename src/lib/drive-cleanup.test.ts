import { describe, expect, it } from "vitest";
import { pendingCutoffIso, summarizeCleanupOutcomes } from "./drive-cleanup";

describe("drive-cleanup helpers", () => {
  it("menghitung batas waktu 24 jam ke belakang secara akurat", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    expect(pendingCutoffIso(now)).toBe("2026-12-20T12:00:00.000Z");
    expect(pendingCutoffIso(now, 48)).toBe("2026-12-19T12:00:00.000Z");
    // Nilai tidak valid kembali ke default 24 jam.
    expect(pendingCutoffIso(now, 0)).toBe("2026-12-20T12:00:00.000Z");
  });

  it("merangkum hasil pembersihan dan membatasi contoh pesan error maksimal 5", () => {
    const summary = summarizeCleanupOutcomes([
      { id: "1", ok: true },
      { id: "2", ok: true },
      { id: "3", ok: false, message: "err 1" },
      { id: "4", ok: false, message: "err 2" },
      { id: "5", ok: false, message: "err 3" },
      { id: "6", ok: false, message: "err 4" },
      { id: "7", ok: false, message: "err 5" },
      { id: "8", ok: false, message: "err 6" },
    ]);
    expect(summary).toEqual({
      checked: 8,
      trashed: 2,
      failed: 6,
      errors: ["err 1", "err 2", "err 3", "err 4", "err 5"],
    });
  });
});
