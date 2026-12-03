import { describe, expect, it } from "vitest";
import { buildIcs, icsEscape, icsFold, parseFeedCode } from "@/lib/ics";
import { feedEvents, type FeedData } from "@/lib/calendar-feed";

const NOW = new Date("2026-12-03T01:02:03Z");

describe("icsEscape", () => {
  it("meng-escape backslash, titik-koma, koma, dan baris baru", () => {
    expect(icsEscape("a\\b; c, d\ne")).toBe("a\\\\b\\; c\\, d\\ne");
  });
});

describe("icsFold", () => {
  it("baris pendek tidak diubah", () => {
    expect(icsFold("SUMMARY:Rapat")).toBe("SUMMARY:Rapat");
  });
  it("baris panjang dilipat <= 75 byte per baris tanpa memotong huruf multi-byte", () => {
    const line = "SUMMARY:" + "Rapat ✓ ".repeat(30);
    const folded = icsFold(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(" "))).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
  });
});

describe("parseFeedCode", () => {
  it("menerima 32 huruf/angka, dengan atau tanpa .ics", () => {
    const c = "abcdefghjkmnpqrstuvwxyz234567892";
    expect(parseFeedCode(`${c}.ics`)).toBe(c);
    expect(parseFeedCode(c.toUpperCase())).toBe(c);
  });
  it("menolak bentuk lain", () => {
    expect(parseFeedCode("pendek.ics")).toBeNull();
    expect(parseFeedCode("abcdefghjkmnpqrstuvwxyz23456789-.ics")).toBeNull();
    expect(parseFeedCode("../../etc/passwd")).toBeNull();
  });
});

describe("buildIcs", () => {
  const data: FeedData = {
    owner: "Budi",
    tasks: [
      { id: "t1", title: "Laporan, Q4; final", deadline: "2026-12-10", status: "on_going", dept_code: "CA" },
      { id: "t2", title: "Sudah", deadline: "2026-12-01", status: "done", dept_code: "CA" },
    ],
    milestones: [{ id: 7, program_id: "p1", title: "Uji coba", program: "Program A", due_date: "2026-12-15", done: false }],
    events: [
      {
        id: "e1",
        title: "Rapat bulanan",
        starts_at: "2026-12-07T02:00:00Z", // 09.00 WIB
        ends_at: "2026-12-07T03:30:00Z",
        all_day: false,
        location: null,
        meet_url: "https://meet.google.com/abc",
        updated_at: "2026-12-02T00:00:00Z",
      },
      {
        id: "e2",
        title: "Pameran",
        starts_at: "2026-12-08T17:00:00Z", // 9 Des 00.00 WIB
        ends_at: "2026-12-10T17:00:00Z", // 11 Des 00.00 WIB (hari terakhir, termasuk)
        all_day: true,
        location: "JCC",
        meet_url: null,
        updated_at: null,
      },
    ],
    holidays: [{ date: "2026-12-25", name: "Natal" }],
  };
  const ics = buildIcs({ name: "Crustea · Budi", events: feedEvents(data, "https://internal.crustea.id"), now: NOW });
  const lines = ics.split("\r\n");

  it("struktur VCALENDAR + CRLF", () => {
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(6);
    expect(lines.filter((l) => l === "END:VEVENT")).toHaveLength(6);
    expect(lines).toContain("X-WR-TIMEZONE:Asia/Jakarta");
    expect(lines).toContain("DTSTAMP:20261203T010203Z");
  });

  it("tenggat tugas = sepanjang hari, judul di-escape, UID stabil", () => {
    expect(lines).toContain("UID:task-t1@crustea-portal");
    expect(lines).toContain("DTSTART;VALUE=DATE:20261210");
    expect(lines).toContain("DTEND;VALUE=DATE:20261211");
    expect(lines).toContain("SUMMARY:Tenggat: Laporan\\, Q4\\; final");
    expect(lines).toContain("SUMMARY:✓ Sudah");
  });

  it("acara berjam memakai UTC; acara sepanjang hari memakai tanggal WIB, DTEND eksklusif", () => {
    expect(lines).toContain("DTSTART:20261207T020000Z");
    expect(lines).toContain("DTEND:20261207T033000Z");
    expect(lines).toContain("DTSTART;VALUE=DATE:20261209");
    expect(lines).toContain("DTEND;VALUE=DATE:20261212");
    expect(lines).toContain("LOCATION:JCC");
  });

  it("milestone dan libur ikut; tanpa rupiah", () => {
    expect(lines).toContain("SUMMARY:Milestone: Uji coba (Program A)");
    expect(lines).toContain("SUMMARY:Libur: Natal");
    expect(ics).not.toMatch(/Rp/);
  });

  it("item tanpa tanggal valid dilewati", () => {
    const out = buildIcs({
      name: "x",
      events: [{ uid: "a", title: "x", allDay: true, date: "bukan-tanggal" }],
      now: NOW,
    });
    expect(out).not.toContain("BEGIN:VEVENT");
  });
});
