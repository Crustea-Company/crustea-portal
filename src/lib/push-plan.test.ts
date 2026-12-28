import { describe, expect, it } from "vitest";
import { isQuietHour, planPushes, type PendingNotification } from "@/lib/push-plan";
import { describeNotification, notificationPath } from "@/lib/notification-view";

// 10.00 WIB = 03.00 UTC; 22.00 WIB = 15.00 UTC.
const DAY = new Date("2026-12-03T03:00:00Z");
const NIGHT = new Date("2026-12-03T15:00:00Z");

let seq = 0;
function n(over: Partial<PendingNotification> = {}): PendingNotification {
  seq += 1;
  return {
    id: seq,
    employee_id: "a",
    kind: "request",
    title: `PP-2026-00${seq} · Diterima`,
    created_at: `2026-12-03T02:00:${String(seq).padStart(2, "0")}Z`,
    read_at: null,
    task_id: null,
    request_id: `req-${seq}`,
    link: null,
    task: null,
    actor: null,
    dedupe_key: null,
    ...over,
  };
}

describe("isQuietHour", () => {
  it("21.00–06.00 WIB = jam tenang", () => {
    expect(isQuietHour(new Date("2026-12-03T13:59:00Z"))).toBe(false); // 20.59 WIB
    expect(isQuietHour(new Date("2026-12-03T14:00:00Z"))).toBe(true); // 21.00 WIB
    expect(isQuietHour(new Date("2026-12-03T22:59:00Z"))).toBe(true); // 05.59 WIB
    expect(isQuietHour(new Date("2026-12-03T23:00:00Z"))).toBe(false); // 06.00 WIB
  });
});

describe("planPushes", () => {
  it("satu pesan per notifikasi, dengan alamat tujuan", () => {
    const a = n();
    const plan = planPushes([a], DAY);
    expect(plan.messages).toEqual([
      expect.objectContaining({ employeeId: "a", ids: [a.id], title: "Pengajuan", body: a.title, url: `/pengajuan/${a.request_id}` }),
    ]);
    expect(plan.skip).toEqual([]);
    expect(plan.held).toEqual([]);
  });

  it("yang sudah dibaca tidak dikirim, hanya ditandai", () => {
    const a = n({ read_at: "2026-12-03T02:30:00Z" });
    const plan = planPushes([a], DAY);
    expect(plan.messages).toEqual([]);
    expect(plan.skip).toEqual([a.id]);
  });

  it("penerima nonaktif tidak dikirimi, hanya ditandai, juga saat jam tenang (audit P-20)", () => {
    const gone = n({ employee_id: "x", owner: { is_active: false } });
    const soon = n({ employee_id: "x", owner: { is_active: false }, kind: "event", dedupe_key: "event-soon:x:1", request_id: null });
    const active = n({ owner: { is_active: true } });
    const unknown = n({ owner: null });
    const plan = planPushes([gone, soon, active, unknown], DAY);
    expect(plan.skip).toEqual([gone.id, soon.id]);
    expect(plan.messages.flatMap((m) => m.ids)).toEqual([active.id, unknown.id]);
    expect(planPushes([gone], NIGHT)).toEqual({ messages: [], skip: [gone.id], held: [] });
  });

  it("lebih dari 3 untuk satu orang = digabung; orang lain tetap terpisah", () => {
    const mine = [n(), n(), n(), n()];
    const other = n({ employee_id: "b" });
    const plan = planPushes([...mine, other], DAY);
    expect(plan.messages).toHaveLength(2);
    const grouped = plan.messages.find((m) => m.employeeId === "a")!;
    expect(grouped.ids).toEqual(mine.map((x) => x.id));
    expect(grouped.body).toContain("4 pemberitahuan baru");
    expect(grouped.url).toBe("/");
    expect(plan.messages.find((m) => m.employeeId === "b")!.ids).toEqual([other.id]);
  });

  it("tepat 3 masih dikirim terpisah", () => {
    expect(planPushes([n(), n(), n()], DAY).messages).toHaveLength(3);
  });

  it("jam tenang: ditahan, kecuali acara mulai 30 menit lagi", () => {
    const normal = n();
    const soon = n({ kind: "event", dedupe_key: "event-soon:x:1", link: "/kalender?acara=x", request_id: null });
    const plan = planPushes([normal, soon], NIGHT);
    expect(plan.held).toEqual([normal.id]);
    expect(plan.messages).toEqual([expect.objectContaining({ ids: [soon.id], url: "/kalender?acara=x", ttl: 1800 })]);
  });
});

// Audit S-30: pengingat "Besok" yang tertahan jam tenang tidak sampai sebagai "Besok" di hari acara.
describe("planPushes pengingat acara H-1", () => {
  const MORNING = new Date("2026-12-04T23:05:00Z"); // 06.05 WIB, 5 Des
  const h1 = (startsAt: string) =>
    n({
      kind: "event",
      request_id: null,
      link: "/kalender?acara=e1",
      title: "Besok: Rapat · 14.00",
      dedupe_key: `event-h1:e1:${Date.parse(startsAt) / 1000}`,
    });

  it("dibuat malam sebelumnya, terkirim pagi hari acara = \"Hari ini: …\", berlaku sampai acara mulai", () => {
    const a = h1("2026-12-05T07:00:00Z"); // 14.00 WIB, 5 Des
    const plan = planPushes([a], MORNING);
    expect(plan.messages).toEqual([expect.objectContaining({ body: "Hari ini: Rapat · 14.00" })]);
    expect(plan.messages[0].ttl).toBe(Math.floor((Date.parse("2026-12-05T07:00:00Z") - MORNING.getTime()) / 1000));
  });

  it("acara besok tetap \"Besok: …\"", () => {
    const a = h1("2026-12-06T07:00:00Z");
    expect(planPushes([a], MORNING).messages[0].body).toBe("Besok: Rapat · 14.00");
  });

  it("acara sudah mulai = tidak dikirim, hanya ditandai", () => {
    const a = h1("2026-12-04T23:00:00Z"); // 06.00 WIB
    const plan = planPushes([a], MORNING);
    expect(plan.messages).toEqual([]);
    expect(plan.skip).toEqual([a.id]);
  });
});

describe("notificationPath", () => {
  it("tautan dalam aplikasi diutamakan; tautan ke situs lain diabaikan", () => {
    expect(notificationPath({ link: "/aset?tab=x", request_id: "r", task_id: null, task: null })).toBe("/aset?tab=x");
    expect(notificationPath({ link: "//evil.example", request_id: null, task_id: null, task: null })).toBe("/");
    expect(notificationPath({ link: "https://evil.example", request_id: "r", task_id: null, task: null })).toBe("/pengajuan/r");
  });

  it("tugas -> langsung ke /projects dengan parameter tugas", () => {
    expect(
      notificationPath({ link: null, request_id: null, task_id: "t1", task: { code: "CA-1", dept_code: "CA", deadline: null } }),
    ).toBe("/projects?proyek=semua&tab=tasks&tugas=t1");
    expect(
      notificationPath({ link: "/tugas?dept=TO&sprint=semua#task-t1", request_id: null, task_id: "t1", task: null }),
    ).toBe("/projects?proyek=semua&tab=tasks&tugas=t1");
  });
});

describe("describeNotification", () => {
  it("deadline H-2 dihitung dari tanggal dibuat (WIB)", () => {
    const d = describeNotification(
      n({
        kind: "deadline",
        title: "Laporan",
        created_at: "2026-12-02T18:00:00Z", // 3 Des 01.00 WIB
        task_id: "t",
        task: { code: "CA-7", dept_code: "CA", deadline: "2026-12-05" },
      }),
    );
    expect(d.label).toBe("Deadline H-2");
    expect(d.text).toBe("CA-7 Laporan (deadline 5 Des 2026)");
  });
});
