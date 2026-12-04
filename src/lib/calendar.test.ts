import { describe, expect, it } from "vitest";
import {
  groupByDay,
  isOverdue,
  kindsParam,
  monthGrid,
  monthLabel,
  parseKinds,
  periodEndsBetween,
  parseMonth,
  parseScope,
  shiftMonth,
  CAL_KINDS,
  eventItem,
  eventWhen,
  jakartaParts,
  jakartaToUtc,
  parseEventId,
  type CalEvent,
  type CalItem,
} from "@/lib/calendar";

const item = (over: Partial<CalItem>): CalItem => ({
  id: "x",
  kind: "task",
  date: "2026-12-07",
  allDay: true,
  title: "Judul",
  href: "/",
  overdue: false,
  ...over,
});

describe("monthGrid", () => {
  it("mulai Senin dan selesai Minggu (Desember 2026)", () => {
    // 1 Des 2026 = Selasa; 31 Des 2026 = Kamis.
    const g = monthGrid("2026-12");
    expect(g.from).toBe("2026-11-30");
    expect(g.to).toBe("2027-01-03");
    expect(g.weeks).toHaveLength(5);
    expect(g.weeks[0][0]).toBe("2026-11-30");
    expect(g.weeks[0]).toHaveLength(7);
    expect(g.weeks[4][6]).toBe("2027-01-03");
  });

  it("bulan yang mulai Senin tidak punya hari sisa di depan (Juni 2026)", () => {
    const g = monthGrid("2026-06");
    expect(g.from).toBe("2026-06-01");
    expect(g.to).toBe("2026-07-05");
  });

  it("Februari 2027 (28 hari, mulai Senin) hanya 4 minggu", () => {
    const g = monthGrid("2027-02");
    expect(g.from).toBe("2027-02-01");
    expect(g.to).toBe("2027-02-28");
    expect(g.weeks).toHaveLength(4);
  });

  it("tanggal 29-31 ikut dalam grid bulannya, bukan periode ATS", () => {
    const flat = monthGrid("2026-10").weeks.flat();
    expect(flat).toContain("2026-10-29");
    expect(flat).toContain("2026-10-31");
  });

  it("bulan dengan 6 minggu (Agustus 2026)", () => {
    // 1 Agu 2026 = Sabtu; 31 Agu = Senin.
    const g = monthGrid("2026-08");
    expect(g.weeks).toHaveLength(6);
    expect(g.from).toBe("2026-07-27");
    expect(g.to).toBe("2026-09-06");
  });
});

describe("pergantian bulan", () => {
  it("shiftMonth melewati batas tahun", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-03", -3)).toBe("2025-12");
  });

  it("monthLabel berbahasa Indonesia", () => {
    expect(monthLabel("2026-12")).toBe("Desember 2026");
    expect(monthLabel("2026-08")).toBe("Agustus 2026");
  });

  it("parseMonth menolak nilai tidak valid", () => {
    expect(parseMonth("2026-13", "2026-12-03")).toBe("2026-12");
    expect(parseMonth("abc", "2026-12-03")).toBe("2026-12");
    expect(parseMonth(undefined, "2026-12-03")).toBe("2026-12");
    expect(parseMonth("2027-02", "2026-12-03")).toBe("2027-02");
  });
});

describe("groupByDay", () => {
  it("mengelompokkan per tanggal dan mengurutkan: libur, acara, pengajuan, tugas, milestone", () => {
    const m = groupByDay([
      item({ id: "t", kind: "task", title: "B tugas" }),
      item({ id: "ms", kind: "milestone", title: "Milestone" }),
      item({ id: "h", kind: "holiday", title: "Libur" }),
      item({ id: "r", kind: "request", title: "PP-0001" }),
      item({ id: "e", kind: "event", title: "Rapat", allDay: false, time: "09:00" }),
      item({ id: "t2", kind: "task", title: "A tugas" }),
    ]);
    expect(m.get("2026-12-07")!.map((i) => i.id)).toEqual(["h", "e", "r", "t2", "t", "ms"]);
  });

  it("dalam jenis yang sama, yang berjam diurutkan menurut jam, sepanjang hari terakhir", () => {
    const m = groupByDay([
      item({ id: "a", kind: "event", title: "Sehari", allDay: true }),
      item({ id: "b", kind: "event", title: "Siang", allDay: false, time: "13:00" }),
      item({ id: "c", kind: "event", title: "Pagi", allDay: false, time: "08:30" }),
    ]);
    expect(m.get("2026-12-07")!.map((i) => i.id)).toEqual(["c", "b", "a"]);
  });

  it("item berentang muncul di tiap harinya, terpotong pada rentang", () => {
    const m = groupByDay([item({ id: "p", date: "2026-12-30", end: "2027-01-02" })], {
      from: "2026-12-31",
      to: "2027-01-01",
    });
    expect([...m.keys()]).toEqual(["2026-12-31", "2027-01-01"]);
  });

  it("tanpa item menghasilkan peta kosong", () => {
    expect(groupByDay([]).size).toBe(0);
  });
});

describe("isOverdue", () => {
  it("lewat dan belum selesai = terlambat", () => {
    expect(isOverdue("2026-12-02", "2026-12-03")).toBe(true);
    expect(isOverdue("2026-12-03", "2026-12-03")).toBe(false);
    expect(isOverdue("2026-12-02", "2026-12-03", true)).toBe(false);
  });
});

describe("parameter alamat", () => {
  it("parseScope hanya menerima dept/semua, selain itu saya", () => {
    expect(parseScope("semua")).toBe("semua");
    expect(parseScope("dept")).toBe("dept");
    expect(parseScope("apa-saja")).toBe("saya");
    expect(parseScope(undefined)).toBe("saya");
  });

  it("parseKinds mengabaikan jenis tidak dikenal dan kembali ke semua bila kosong", () => {
    expect(parseKinds("task,request")).toEqual(["task", "request"]);
    expect(parseKinds("ngawur")).toEqual(CAL_KINDS);
    expect(parseKinds(undefined)).toEqual(CAL_KINDS);
    expect(kindsParam(CAL_KINDS)).toBe("");
    expect(kindsParam(["task"])).toBe("task");
  });
});

describe("acara", () => {
  const ev = (over: Partial<CalEvent>): CalEvent => ({
    id: "11111111-2222-3333-4444-555555555555",
    title: "Rapat",
    starts_at: "2026-12-07T02:00:00Z", // 09:00 WIB
    ends_at: "2026-12-07T03:30:00Z",
    all_day: false,
    location: null,
    meet_url: null,
    note: null,
    visibility: "company",
    dept_code: null,
    created_by: "a",
    creator_name: null,
    people: [],
    canEdit: false,
    ...over,
  });

  it("mengubah waktu UTC ke WIB dan sebaliknya", () => {
    expect(jakartaParts("2026-12-07T18:30:00Z")).toEqual({ date: "2026-12-08", time: "01:30" });
    expect(jakartaToUtc("2026-12-08", "01:30")).toBe("2026-12-07T18:30:00.000Z");
    expect(jakartaToUtc("2026-12-08")).toBe("2026-12-07T17:00:00.000Z");
  });

  it("acara berjam = satu item dengan jam mulai WIB", () => {
    const it1 = eventItem(ev({}));
    expect(it1).toMatchObject({ kind: "event", date: "2026-12-07", time: "09:00", allDay: false });
    expect(it1.end).toBeUndefined();
    expect(eventWhen(ev({}))).toBe("Senin, 7 Des 2026 · 09:00–10:30");
  });

  it("acara sepanjang hari beberapa hari muncul di setiap harinya", () => {
    const e = ev({ all_day: true, starts_at: jakartaToUtc("2026-12-29"), ends_at: jakartaToUtc("2027-01-02") });
    const it1 = eventItem(e);
    expect(it1).toMatchObject({ date: "2026-12-29", end: "2027-01-02", allDay: true });
    expect(it1.time).toBeUndefined();
    const map = groupByDay([it1], { from: "2026-12-28", to: "2026-12-31" });
    expect([...map.keys()]).toEqual(["2026-12-29", "2026-12-30", "2026-12-31"]);
    expect(eventWhen(e)).toBe("Selasa, 29 Des 2026 – Sabtu, 2 Jan 2027 (sepanjang hari)");
  });

  it("?acara= hanya menerima uuid", () => {
    expect(parseEventId("11111111-2222-3333-4444-555555555555")).toBe("11111111-2222-3333-4444-555555555555");
    expect(parseEventId("1; drop")).toBeNull();
    expect(parseEventId(undefined)).toBeNull();
  });
});

describe("periodEndsBetween (akhir periode ATS = tanggal 28)", () => {
  it("memberi tanggal 28 yang jatuh dalam rentang, lintas bulan dan tahun", () => {
    expect(periodEndsBetween("2026-11-30", "2027-01-31")).toEqual(["2026-12-28", "2027-01-28"]);
    expect(periodEndsBetween("2026-12-01", "2026-12-27")).toEqual([]);
    expect(periodEndsBetween("2026-12-28", "2026-12-28")).toEqual(["2026-12-28"]);
  });
});
