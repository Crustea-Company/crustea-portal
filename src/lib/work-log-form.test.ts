import { describe, expect, it } from "vitest";
import { MAX_DAY_MINUTES, parseLogForm } from "@/lib/work-log-form";

// Aturan: tanggal tidak boleh di masa depan; satu catatan dan total per tanggal maks. 24 jam (audit S-3).
const TODAY = "2026-12-04";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const base = { log_date: "2026-12-04", activity: "Rapat", hours: "1", minutes: "30", proof: "" };

describe("parseLogForm", () => {
  it("isian benar = menit total, bukti kosong jadi null", () => {
    expect(parseLogForm(form(base), TODAY)).toEqual({
      values: { log_date: "2026-12-04", activity: "Rapat", minutes: 90, proof: null },
    });
  });

  it("menolak tanggal besok", () => {
    expect(parseLogForm(form({ ...base, log_date: "2026-12-05" }), TODAY)).toEqual({
      error: "Tanggal tidak boleh di masa depan.",
    });
  });

  it("batas per tanggal = 24 jam", () => {
    expect(MAX_DAY_MINUTES).toBe(1440);
  });

  it("tepat 24 jam diterima, lebih dari 24 jam ditolak", () => {
    expect(parseLogForm(form({ ...base, hours: "24", minutes: "0" }), TODAY)).toHaveProperty("values.minutes", 1440);
    expect(parseLogForm(form({ ...base, hours: "24", minutes: "1" }), TODAY)).toHaveProperty("error");
    expect(parseLogForm(form({ ...base, hours: "99", minutes: "0" }), TODAY)).toHaveProperty("error");
  });

  it("durasi nol, jam pecahan, menit 60 ditolak", () => {
    expect(parseLogForm(form({ ...base, hours: "0", minutes: "0" }), TODAY)).toHaveProperty("error");
    expect(parseLogForm(form({ ...base, hours: "1.5" }), TODAY)).toHaveProperty("error");
    expect(parseLogForm(form({ ...base, minutes: "60" }), TODAY)).toHaveProperty("error");
  });

  it("aktivitas kosong ditolak", () => {
    expect(parseLogForm(form({ ...base, activity: "   " }), TODAY)).toEqual({ error: "Aktivitas belum diisi." });
  });
});
