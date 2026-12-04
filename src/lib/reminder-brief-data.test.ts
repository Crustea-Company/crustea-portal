import { describe, expect, it } from "vitest";
import type { Employee } from "@/lib/auth";
import { buildFlash, type FlashRows } from "@/lib/reminder-brief-data";

// Audit S-33: email pagi memuat data Reminder sekali, lalu menyaring per orang dengan buildFlash.
const emp = (id: string, dept: string, role: Employee["app_role"] = "staff"): Employee => ({
  id,
  email: `${id}@x`,
  full_name: id.toUpperCase(),
  dept_code: dept,
  job_title: null,
  emp_status: "PKWTT",
  app_role: role,
  ats_required: true,
});

const rows: FlashRows = {
  tasks: [
    {
      id: "t1",
      dept_code: "CA",
      title: "Tugas A",
      deadline: "2026-12-05",
      task_people: [{ employee_id: "a", role: "pic" }, { employee_id: "b", role: "support" }],
    },
    { id: "t2", dept_code: "FA", title: "Tugas B", deadline: "2026-12-06", task_people: [{ employee_id: "b", role: "pic" }] },
  ],
  milestones: [],
  programs: [],
  requests: [],
  shipments: [],
  employees: [
    { id: "a", full_name: "A", dept_code: "CA" },
    { id: "b", full_name: "B", dept_code: "FA" },
  ],
};

describe("buildFlash", () => {
  it("data yang sama disaring per orang: hanya tugas yang ia PIC-i", () => {
    const today = "2026-12-04";
    const forA = buildFlash(rows, { me: emp("a", "CA"), today, scope: { mine: "a" } });
    const forB = buildFlash(rows, { me: emp("b", "FA"), today, scope: { mine: "b" } });
    expect(forA.map((i) => i.id)).toEqual(["t1"]);
    expect(forB.map((i) => i.id)).toEqual(["t2"]);
  });

  it("cakupan orang lain dipaksa menjadi diri sendiri", () => {
    const items = buildFlash(rows, { me: emp("a", "CA"), today: "2026-12-04", scope: { mine: "b" } });
    expect(items.map((i) => i.id)).toEqual(["t1"]);
  });
});

describe("buildFlash: pengiriman belum berangkat", () => {
  const withShip: FlashRows = {
    ...rows,
    tasks: [],
    shipments: [
      { id: "s1", number: "K-10", stage: "booked", ship_date: "2026-12-05", requested_by: "a" },
      { id: "s2", number: "K-11", stage: "approved", ship_date: "2026-12-06", requested_by: "b" },
    ],
  };
  it("peminta diingatkan pada tanggal kirim, orang lain tidak", () => {
    const forA = buildFlash(withShip, { me: emp("a", "CA"), today: "2026-12-04", scope: { mine: "a" } });
    expect(forA.map((i) => [i.kind, i.id, i.due])).toEqual([["shipment", "ship-s1", "2026-12-05"]]);
    expect(forA[0].title).toContain("K-10");
  });
  it("cakupan departemen memuat pengiriman peminta di departemen itu", () => {
    const dept = buildFlash(withShip, { me: emp("a", "CA", "admin"), today: "2026-12-04", scope: { dept: "FA" } });
    expect(dept.map((i) => i.id)).toEqual(["ship-s2"]);
  });
});
