import { describe, expect, it } from "vitest";
import {
  buildDigest,
  escapeHtml,
  eventRelevantTo,
  eventsOnDay,
  hasActivePush,
  isWorkday,
  jakartaDay,
  type DigestEvent,
} from "./daily-email";
import { groupFlash, type FlashItem } from "./reminder-brief";

const ev = (o: Partial<DigestEvent> = {}): DigestEvent => ({
  id: "e1",
  title: "Rapat tim",
  starts_at: "2026-12-04T02:00:00Z", // 09.00 WIB
  ends_at: "2026-12-04T03:00:00Z",
  all_day: false,
  location: null,
  visibility: "company",
  dept_code: null,
  created_by: "x",
  people: [],
  ...o,
});

const item = (o: Partial<FlashItem> = {}): FlashItem => ({
  kind: "task",
  id: "t1",
  code: "",
  title: "Susun <laporan> & kirim",
  dept_code: "FA",
  people: ["Sari Dewi"],
  due: "2026-12-04",
  href: "/tugas",
  ...o,
});

describe("hari kerja", () => {
  it("jakartaDay memakai tanggal Jakarta", () => {
    expect(jakartaDay(new Date("2026-12-03T17:30:00Z"))).toBe("2026-12-04");
  });
  it("Sabtu, Minggu, dan libur bukan hari kerja", () => {
    const h = new Set(["2026-12-25"]);
    expect(isWorkday("2026-12-04", h)).toBe(true); // Jumat
    expect(isWorkday("2026-12-05", h)).toBe(false); // Sabtu
    expect(isWorkday("2026-12-06", h)).toBe(false); // Minggu
    expect(isWorkday("2026-12-25", h)).toBe(false); // libur
  });
});

describe("hasActivePush", () => {
  const now = new Date("2026-12-04T00:00:00Z");
  it("notifikasi terakhir sampai di perangkat <= 14 hari = aktif", () => {
    expect(hasActivePush([{ created_at: "2026-01-01T00:00:00Z", last_seen_at: "2026-11-25T00:00:00Z" }], now)).toBe(true);
  });
  it("terakhir sampai > 14 hari = tidak aktif", () => {
    expect(hasActivePush([{ created_at: "2026-01-01T00:00:00Z", last_seen_at: "2026-11-01T00:00:00Z" }], now)).toBe(false);
  });
  it("laptop yang tidak pernah dinyalakan (belum pernah melapor, didaftarkan lama) = tidak aktif (audit S-31)", () => {
    expect(hasActivePush([{ created_at: "2026-10-01T00:00:00Z", last_seen_at: null }], now)).toBe(false);
  });
  it("baru didaftarkan (belum pernah dikirimi) dihitung aktif", () => {
    expect(hasActivePush([{ created_at: "2026-12-02T00:00:00Z", last_seen_at: null }], now)).toBe(true);
  });
  it("tanpa perangkat = tidak aktif", () => {
    expect(hasActivePush([], now)).toBe(false);
  });
});

describe("acara", () => {
  it("relevan: company semua, dept hanya departemennya, private hanya pembuat/peserta", () => {
    const me = { id: "me", dept_code: "FA" };
    expect(eventRelevantTo(ev({ visibility: "company" }), me)).toBe(true);
    expect(eventRelevantTo(ev({ visibility: "dept", dept_code: "FA" }), me)).toBe(true);
    expect(eventRelevantTo(ev({ visibility: "dept", dept_code: "TO" }), me)).toBe(false);
    expect(eventRelevantTo(ev({ visibility: "private" }), me)).toBe(false);
    expect(eventRelevantTo(ev({ visibility: "private", people: ["me"] }), me)).toBe(true);
    expect(eventRelevantTo(ev({ visibility: "private", created_by: "me" }), me)).toBe(true);
  });
  it("eventsOnDay: hanya hari itu; sepanjang hari lebih dulu", () => {
    const allDay = ev({ id: "a", all_day: true, starts_at: "2026-12-03T17:00:00Z", ends_at: null }); // 4 Des sepanjang hari
    const timed = ev({ id: "b" });
    const other = ev({ id: "c", starts_at: "2026-12-10T02:00:00Z", ends_at: null });
    const r = eventsOnDay([timed, allDay, other], "2026-12-04");
    expect(r.map((e) => e.id)).toEqual(["a", "b"]);
    expect(eventsOnDay([allDay], "2026-12-05")).toEqual([]);
  });
  it("eventsOnDay: sepanjang hari beberapa hari tetap tampil di hari terakhirnya (ends_at = tanggal terakhir)", () => {
    const multi = ev({ all_day: true, starts_at: "2026-12-03T17:00:00Z", ends_at: "2026-12-04T17:00:00Z" }); // 4-5 Des WIB
    expect(eventsOnDay([multi], "2026-12-04")).toHaveLength(1);
    expect(eventsOnDay([multi], "2026-12-05")).toHaveLength(1);
    expect(eventsOnDay([multi], "2026-12-06")).toHaveLength(0);
  });
  it("eventsOnDay: acara berjam yang berakhir tepat 00.00 tidak bocor ke hari berikutnya", () => {
    const late = ev({ starts_at: "2026-12-04T13:00:00Z", ends_at: "2026-12-04T17:00:00Z" }); // 4 Des 20.00 - 5 Des 00.00 WIB
    expect(eventsOnDay([late], "2026-12-04")).toHaveLength(1);
    expect(eventsOnDay([late], "2026-12-05")).toHaveLength(0);
  });
});

describe("buildDigest", () => {
  const today = "2026-12-04";
  it("kosong = null, kecuali force", () => {
    const args = { name: "Budi Santoso", today, groups: [], events: [], baseUrl: "https://x.id" };
    expect(buildDigest(args)).toBeNull();
    const forced = buildDigest({ ...args, force: true });
    expect(forced?.text).toContain("Tidak ada acara atau tenggat");
  });
  it("memuat pekerjaan, acara, tombol, dan menyapa nama depan", () => {
    const d = buildDigest({
      name: "Budi Santoso",
      today,
      groups: groupFlash([item()], today),
      events: [ev()],
      baseUrl: "https://x.id/",
    })!;
    expect(d.subject).toContain("Jum");
    expect(d.text).toContain("Selamat pagi, Budi!");
    expect(d.text).toContain("09:00–10:00 — Rapat tim");
    expect(d.text).toContain("Susun <laporan> & kirim");
    expect(d.text).not.toContain("Sari"); // nama PIC tidak ditulis di email pribadi
    expect(d.text).toContain("Hari ini");
    expect(d.text).not.toContain("🟠");
    expect(d.text).toContain("Buka Crustea Portal: https://x.id");
    expect(d.html).toContain('Buka Crustea Portal: <a href="https://x.id">');
    expect(d.html).not.toContain("background:");
  });
  it("HTML meloloskan karakter khusus", () => {
    const d = buildDigest({ name: "A", today, groups: groupFlash([item()], today), events: [], baseUrl: "https://x.id" })!;
    expect(d.html).toContain("Susun &lt;laporan&gt; &amp; kirim");
    expect(d.html).not.toContain("<laporan>");
    expect(escapeHtml(`"a"'`)).toBe("&quot;a&quot;&#39;");
  });
  it("hanya terlambat > 7 hari tetap dianggap ada isi", () => {
    const d = buildDigest({
      name: "A",
      today,
      groups: groupFlash([item({ due: "2026-11-01" })], today),
      events: [],
      baseUrl: "https://x.id",
    });
    expect(d?.text).toContain("+1 pekerjaan terlambat lebih dari 7 hari");
  });
});
