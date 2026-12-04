import { describe, expect, it } from "vitest";
import { programPeoplePayload, sortPrograms } from "@/lib/programs";

describe("programPeoplePayload (isian anggota -> RPC save_program)", () => {
  it("satu baris per karyawan (yang terakhir dipakai), peran dirapikan, kosong = null", () => {
    expect(
      programPeoplePayload([
        { employee_id: "a", role: " WE ", is_lead: true },
        { employee_id: "b", role: "", is_lead: false },
        { employee_id: "a", role: "CB", is_lead: false },
      ]),
    ).toEqual([
      { employee_id: "a", role: "CB", is_lead: false },
      { employee_id: "b", role: null, is_lead: false },
    ]);
  });
});

describe("sortPrograms", () => {
  it("prioritas dulu, lalu urutan, lalu nama", () => {
    const list = [
      { name: "C", priority: 2, sort: 1 },
      { name: "B", priority: 1, sort: 2 },
      { name: "A", priority: 1, sort: 2 },
      { name: "D", priority: 1, sort: 1 },
    ];
    expect(sortPrograms(list).map((p) => p.name)).toEqual(["D", "A", "B", "C"]);
  });
});
