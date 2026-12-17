import { describe, expect, it } from "vitest";
import {
  checklistProgress,
  formatChecklistForSheet,
  normalizeChecklist,
  parseChecklistFromNotes,
  parseChecklistFromSheet,
} from "./task-checklist";

describe("task-checklist", () => {
  it("menormalkan daftar sub-tugas dan membuang item kosong", () => {
    const items = normalizeChecklist([
      { id: "a", text: "  Buat TOR  ", done: true, done_at: "2026-12-17" },
      { id: "b", text: "   ", done: false },
      { id: "a", text: "Kirim ke vendor", done: false, done_at: "2026-12-17" },
    ]);
    expect(items).toEqual([
      { id: "a", text: "Buat TOR", done: true, done_at: "2026-12-17" },
      { id: "a-2", text: "Kirim ke vendor", done: false, done_at: null },
    ]);
  });

  it("menghitung progres checklist dengan benar", () => {
    expect(checklistProgress([])).toEqual({ total: 0, done: 0, pct: 0 });
    expect(
      checklistProgress([
        { id: "1", text: "A", done: true, done_at: null },
        { id: "2", text: "B", done: false, done_at: null },
        { id: "3", text: "C", done: true, done_at: null },
      ]),
    ).toEqual({ total: 3, done: 2, pct: 67 });
  });

  it("mengimpor poin [v]/[ ] dari catatan hasil migrasi Trello", () => {
    const note =
      "Migrasi Trello (11/12): Checklist (2/4): [v] WA Pak Andre; [v] Kirim Tutorial; [ ] Kirim barang; [ ] Serah terima.";
    const parsed = parseChecklistFromNotes(note);
    expect(parsed.map((p) => ({ text: p.text, done: p.done }))).toEqual([
      { text: "WA Pak Andre", done: true },
      { text: "Kirim Tutorial", done: true },
      { text: "Kirim barang", done: false },
      { text: "Serah terima", done: false },
    ]);
  });

  it("format dan urai Sub-tugas untuk Ekspor-Impor Excel", () => {
    const formatted = formatChecklistForSheet([
      { id: "1", text: "Buat TOR", done: true, done_at: "2026-12-17" },
      { id: "2", text: "Perakitan", done: false, done_at: null },
    ]);
    expect(formatted).toBe("[v] Buat TOR; [ ] Perakitan");
    const parsed = parseChecklistFromSheet(formatted);
    expect(parsed.map((p) => ({ text: p.text, done: p.done }))).toEqual([
      { text: "Buat TOR", done: true },
      { text: "Perakitan", done: false },
    ]);
  });
});
