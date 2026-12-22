import { describe, expect, it } from "vitest";
import {
  buildActivitySuggestions,
  computeElapsedSeconds,
  formatTimerClock,
  jakartaDateOf,
  shortcutKeyOf,
  timerToLogDuration,
  timerWarnings,
} from "./work-timer";

describe("work-timer", () => {
  it("menghitung durasi saat berjalan dan saat dijeda", () => {
    const startMs = Date.parse("2026-12-21T02:00:00Z"); // 09:00 WIB
    const nowMs = Date.parse("2026-12-21T02:15:30Z"); // +15m 30s = 930s

    expect(
      computeElapsedSeconds({ accumulated_seconds: 120, running_since: new Date(startMs).toISOString() }, nowMs),
    ).toBe(1050);

    // Dijeda: tidak bertambah seiring waktu
    expect(computeElapsedSeconds({ accumulated_seconds: 120, running_since: null }, nowMs)).toBe(120);
  });

  it("memformat jam JJ:MM:DD dengan benar", () => {
    expect(formatTimerClock(0)).toBe("00:00:00");
    expect(formatTimerClock(65)).toBe("00:01:05");
    expect(formatTimerClock(3661)).toBe("01:01:01");
    expect(formatTimerClock(45000)).toBe("12:30:00");
  });

  it("mengonversi detik ke jam dan menit log kerja dengan batas aman", () => {
    // 10 detik -> minimal 1 menit
    expect(timerToLogDuration(10)).toEqual({ hours: 0, minutes: 1, totalMinutes: 1, clampedToMax: false });
    // 90 menit = 1 jam 30 menit
    expect(timerToLogDuration(90 * 60)).toEqual({ hours: 1, minutes: 30, totalMinutes: 90, clampedToMax: false });
    // 26 jam -> dibatasi 24 jam
    expect(timerToLogDuration(26 * 3600)).toEqual({
      hours: 24,
      minutes: 0,
      totalMinutes: 1440,
      clampedToMax: true,
    });
  });

  it("mendeteksi peringatan > 12 jam dan lewat tengah malam WIB", () => {
    // Mulai 20 Des 2026 22:00 WIB (15:00 UTC)
    const startedAt = "2026-12-20T15:00:00Z";
    expect(jakartaDateOf(startedAt)).toBe("2026-12-20");

    // Cek pada 21 Des 2026 11:00 WIB (04:00 UTC) -> 13 jam & lewat tengah malam
    const nowMs = Date.parse("2026-12-21T04:00:00Z");
    const warn = timerWarnings(
      { started_at: startedAt, accumulated_seconds: 0, running_since: startedAt },
      nowMs,
      "2026-12-21",
    );
    expect(warn.overTwelveHours).toBe(true);
    expect(warn.crossedMidnight).toBe(true);
    expect(warn.overMaxDay).toBe(false);
    expect(warn.messages.length).toBe(2);
    expect(warn.suggestedDate).toBe("2026-12-20");
  });

  it("menggabungkan pintasan favorit di atas riwayat tanpa duplikasi", () => {
    const pinned = [
      {
        id: "pin-1",
        activity: "Daily Standup Tim",
        default_minutes: 30,
        task_id: null,
        project_id: null,
        kpi_item_id: null,
      },
    ];
    const recent = [
      {
        activity: "  daily   standup tim ",
        minutes: 25,
        task_id: null,
        project_id: null,
        kpi_item_id: null,
      },
      {
        activity: "Review kontrak vendor",
        minutes: 60,
        task_id: "t-1",
        project_id: null,
        kpi_item_id: 5,
        task: { code: "CA-01", title: "Review Kontrak" },
      },
      {
        activity: "Review kontrak vendor",
        minutes: 45,
        task_id: "t-1",
        project_id: null,
        kpi_item_id: 5,
        task: { code: "CA-01", title: "Review Kontrak" },
      },
    ];

    const list = buildActivitySuggestions(pinned, recent, 6);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ source: "pinned", pinnedId: "pin-1", activity: "Daily Standup Tim" });
    expect(list[1]).toMatchObject({
      source: "recent",
      pinnedId: null,
      activity: "Review kontrak vendor",
      task_label: "CA-01 · Review Kontrak",
    });
    expect(shortcutKeyOf(list[0])).not.toBe(shortcutKeyOf(list[1]));
  });
});
