import { describe, expect, it } from "vitest";
import {
  LOG_TASK_MODE_NEW_PROJECT_TASK,
  LOG_TASK_MODE_NEW_TASK,
  MAX_DAY_MINUTES,
  minutesByLink,
  parseLogForm,
  parseLogTaskCreate,
} from "@/lib/work-log-form";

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
      values: { log_date: "2026-12-04", activity: "Rapat", minutes: 90, proof: null, task_id: null, project_id: null, kpi_item_id: null },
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

describe("tautan tugas/proyek (audit I-4)", () => {
  const ID = "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b";

  it("tugas dan proyek opsional: kosong = null, uuid benar diterima", () => {
    expect(parseLogForm(form({ ...base, task_id: ID, project_id: "" }), TODAY)).toHaveProperty("values.task_id", ID);
    expect(parseLogForm(form({ ...base, project_id: ID.toUpperCase() }), TODAY)).toHaveProperty("values.project_id", ID);
  });

  it("pilihan bukan uuid ditolak", () => {
    expect(parseLogForm(form({ ...base, task_id: "abc" }), TODAY)).toEqual({ error: "Pilihan tugas/proyek tidak dikenali." });
  });

  it("minutesByLink menjumlah per tugas/proyek, terbanyak dulu, tanpa tautan dilewati", () => {
    const t = { code: "T-1", title: "Susun laporan" };
    const p = { number: "AQ-1", name: "Kolam A" };
    const rows = minutesByLink([
      { minutes: 30, task: t },
      { minutes: 60, task: t, project: p },
      { minutes: 45 },
    ]);
    expect(rows.map((r) => [r.label, r.minutes])).toEqual([
      ["Tugas: T-1 Susun laporan", 90],
      ["Proyek: AQ-1 Kolam A", 60],
    ]);
  });
});

describe("parseLogTaskCreate (jadikan log sebagai tugas / proyek baru)", () => {
  it("mode kosong mengembalikan none", () => {
    expect(parseLogTaskCreate(form({}), "Rapat tim")).toEqual({ action: { mode: "none" } });
  });

  it("mode Tambahkan sebagai tugas memakai teks Aktivitas bila judul kosong, default status done", () => {
    expect(
      parseLogTaskCreate(form({ task_mode: LOG_TASK_MODE_NEW_TASK }), "Review PKS Koperasi"),
    ).toEqual({
      action: { mode: "new_task", title: "Review PKS Koperasi", status: "done" },
    });

    expect(
      parseLogTaskCreate(
        form({ task_mode: LOG_TASK_MODE_NEW_TASK, new_task_title: "Draft PKS Final", new_task_status: "on_going" }),
        "Review PKS Koperasi",
      ),
    ).toEqual({
      action: { mode: "new_task", title: "Draft PKS Final", status: "on_going" },
    });
  });

  it("mode Tambahkan ke dalam proyek baru wajib mengisi nama proyek", () => {
    expect(
      parseLogTaskCreate(form({ task_mode: LOG_TASK_MODE_NEW_PROJECT_TASK, new_project_name: "   " }), "Kickoff"),
    ).toEqual({ error: "Nama proyek baru wajib diisi." });

    expect(
      parseLogTaskCreate(
        form({
          task_mode: LOG_TASK_MODE_NEW_PROJECT_TASK,
          new_project_name: "Koperasi Sumbawa",
          new_task_status: "on_going",
        }),
        "Rapat awal pengadaan aerator",
      ),
    ).toEqual({
      action: {
        mode: "new_project_task",
        projectName: "Koperasi Sumbawa",
        title: "Rapat awal pengadaan aerator",
        status: "on_going",
      },
    });
  });

  it("mode tidak dikenali ditolak", () => {
    expect(parseLogTaskCreate(form({ task_mode: "aneh" }), "Tes")).toEqual({
      error: "Pilihan mode tugas tidak dikenali.",
    });
  });
});

