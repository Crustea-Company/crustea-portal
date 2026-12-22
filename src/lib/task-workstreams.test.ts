import { describe, expect, it } from "vitest";
import {
  canManageWorkstreams,
  collectWorkstreamGroups,
  findWorkstreamMeta,
  workstreamColorStyle,
  type TaskWorkstream,
} from "./task-workstreams";

const SAMPLE: TaskWorkstream[] = [
  {
    id: "w1",
    dept_code: "TO",
    name: "Deployment & Teknologi",
    color: "green",
    description: "Instalasi & maintenance",
    sort_order: 10,
    is_active: true,
  },
  {
    id: "w2",
    dept_code: "TO",
    name: "Digital & Sistem Crustea",
    color: "blue",
    description: null,
    sort_order: 20,
    is_active: true,
  },
  {
    id: "w3",
    dept_code: "TO",
    name: "Arsip Lama",
    color: "slate",
    description: null,
    sort_order: 90,
    is_active: false,
  },
  {
    id: "w4",
    dept_code: "CA",
    name: "Kontrak & Legal",
    color: "blue",
    description: null,
    sort_order: 10,
    is_active: true,
  },
];

describe("task-workstreams", () => {
  it("mencocokkan workstream secara case-insensitive dan mengutamakan departemen tugas", () => {
    const found = findWorkstreamMeta(SAMPLE, "TO", "  deployment & teknologi ");
    expect(found?.id).toBe("w1");
    expect(found?.color).toBe("green");
    expect(findWorkstreamMeta(SAMPLE, "TO", "")).toBeNull();
  });

  it("mengembalikan gaya warna bawaan slate untuk warna tidak dikenal", () => {
    expect(workstreamColorStyle("green").bar).toContain("emerald");
    expect(workstreamColorStyle("tidak-ada").key).toBe("slate");
  });

  it("menegakkan hak kelola workstream: admin/ceo semua dept, head hanya dept sendiri, staff tidak boleh", () => {
    expect(canManageWorkstreams({ app_role: "admin", dept_code: "CA" }, "TO")).toBe(true);
    expect(canManageWorkstreams({ app_role: "ceo", dept_code: "MGT" }, "TO")).toBe(true);
    expect(canManageWorkstreams({ app_role: "head", dept_code: "TO" }, "TO")).toBe(true);
    expect(canManageWorkstreams({ app_role: "head", dept_code: "TO" }, "CA")).toBe(false);
    expect(canManageWorkstreams({ app_role: "staff", dept_code: "TO" }, "TO")).toBe(false);
  });

  it("menggabungkan workstream resmi aktif dengan workstream teks lama tanpa duplikasi", () => {
    const groups = collectWorkstreamGroups(
      SAMPLE,
      [
        { dept_code: "TO", workstream: "deployment & teknologi" },
        { dept_code: "TO", workstream: "Proyek Khusus" },
        { dept_code: "CA", workstream: "Kontrak & Legal" },
      ],
      "TO",
    );
    expect(groups.map((g) => g.name)).toEqual([
      "Deployment & Teknologi",
      "Digital & Sistem Crustea",
      "Proyek Khusus",
    ]);
    expect(groups[0].official).toBe(true);
    expect(groups[2].official).toBe(false);
  });
});
