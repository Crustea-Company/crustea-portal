import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HANDOVER_PARTS,
  OPEN_LEAD_EXCLUDE,
  OPEN_PROGRAM_EXCLUDE,
  OPEN_PROJECT_EXCLUDE,
  OPEN_TRAVEL_STATUSES,
  handoverSummary,
  isHandoverPart,
} from "@/lib/handover";

// Audit I-10 (migrasi 084): serah terima pekerjaan karyawan yang keluar.
const sql = readFileSync(join(process.cwd(), "migrations", "084_serah_terima_karyawan.sql"), "utf8");
const list = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(", ");

describe("handover", () => {
  it("bagian di kode = bagian yang diterima handover_work", () => {
    expect(sql).toContain(`x not in (${list(HANDOVER_PARTS)})`);
    for (const p of HANDOVER_PARTS) expect(sql).toContain(`'${p}' = any(v_parts)`);
    expect(isHandoverPart("tasks")).toBe(true);
    expect(isHandoverPart("gaji")).toBe(false);
  });

  it("batas 'masih terbuka' di pemuat sama dengan di database", () => {
    expect(sql).toContain(`stage not in (${list(OPEN_LEAD_EXCLUDE)})`);
    expect(sql).toContain(`stage not in (${list(OPEN_PROJECT_EXCLUDE)})`);
    expect(sql).toContain(`status not in (${list(OPEN_PROGRAM_EXCLUDE)})`);
    expect(sql).toContain(`status in (${list(OPEN_TRAVEL_STATUSES)})`);
  });

  it("ringkasan hasil hanya menulis bagian yang dipindah", () => {
    expect(handoverSummary({ tasks: 3, leads: 0, projects: 1, events: 2 })).toBe("3 tugas, 1 proyek, 2 acara");
    expect(handoverSummary({})).toBe("tidak ada pekerjaan terbuka");
  });
});
