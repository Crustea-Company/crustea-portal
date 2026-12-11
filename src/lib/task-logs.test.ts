import { describe, expect, it } from "vitest";
import { formatCompactMinutes, groupLogsByTask, type TaskWorkLog } from "./task-logs";

describe("task-logs", () => {
  it("mengelompokkan log kerja per tugas dan menghitung total menit serta menit milik sendiri", () => {
    const logs: TaskWorkLog[] = [
      { id: "1", task_id: "t1", employee_id: "u1", log_date: "2026-12-10", activity: "A", minutes: 90, proof: null, is_correction: false },
      { id: "2", task_id: "t1", employee_id: "u2", log_date: "2026-12-11", activity: "B", minutes: 60, proof: null, is_correction: false },
      { id: "3", task_id: "t2", employee_id: "u1", log_date: "2026-12-11", activity: "C", minutes: 30, proof: null, is_correction: false },
    ];
    const map = groupLogsByTask(logs, "u1");
    expect(map.get("t1")?.totalMinutes).toBe(150);
    expect(map.get("t1")?.myMinutes).toBe(90);
    expect(map.get("t1")?.count).toBe(2);
    expect(map.get("t2")?.totalMinutes).toBe(30);
    expect(map.get("t3")).toBeUndefined();
  });

  it("memformat durasi ringkas dengan benar", () => {
    expect(formatCompactMinutes(0)).toBe("");
    expect(formatCompactMinutes(45)).toBe("45m");
    expect(formatCompactMinutes(60)).toBe("1j");
    expect(formatCompactMinutes(90)).toBe("1,5j");
    expect(formatCompactMinutes(150)).toBe("2,5j");
  });
});
