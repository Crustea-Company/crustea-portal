import { describe, expect, it } from "vitest";
import { UNASSIGNED_PIC_KEY, groupItemsByPic } from "./group-by-pic";

type SampleItem = {
  id: string;
  picId: string | null;
  picName: string | null;
  dept?: string | null;
  amount: number;
};

describe("groupItemsByPic", () => {
  it("mengelompokkan item per PIC, mengurutkan terbanyak dulu, dan menaruh tanpa PIC di bawah", () => {
    const items: SampleItem[] = [
      { id: "1", picId: null, picName: null, amount: 500 },
      { id: "2", picId: "u2", picName: "Budi", dept: "BDS", amount: 100 },
      { id: "3", picId: "u1", picName: "Ani", dept: "TO", amount: 200 },
      { id: "4", picId: "u2", picName: "Budi", dept: "BDS", amount: 300 },
      { id: "5", picId: null, picName: "", amount: 400 },
    ];

    const groups = groupItemsByPic(items, {
      getPic: (x) => ({ key: x.picId, name: x.picName, deptCode: x.dept }),
      unassignedLabel: "Tanpa PIC",
    });

    expect(groups.map((g) => ({ key: g.key, name: g.name, count: g.items.length }))).toEqual([
      { key: "u2", name: "Budi", count: 2 },
      { key: "u1", name: "Ani", count: 1 },
      { key: UNASSIGNED_PIC_KEY, name: "Tanpa PIC", count: 2 },
    ]);
    expect(groups[0].deptCode).toBe("BDS");
    expect(groups[2].isUnassigned).toBe(true);
  });

  it("mendukung pengurutan kustom (mis. total nominal terbesar) sambil tetap menaruh tanpa PIC di bawah", () => {
    const items: SampleItem[] = [
      { id: "1", picId: null, picName: null, amount: 9999 },
      { id: "2", picId: "u1", picName: "Ani", amount: 100 },
      { id: "3", picId: "u2", picName: "Budi", amount: 800 },
    ];

    const groups = groupItemsByPic(items, {
      getPic: (x) => ({ key: x.picId, name: x.picName }),
      sort: (a, b) =>
        b.items.reduce((s, x) => s + x.amount, 0) - a.items.reduce((s, x) => s + x.amount, 0),
    });

    expect(groups.map((g) => g.name)).toEqual(["Budi", "Ani", "Belum ada PIC"]);
  });

  it("mendukung multi-PIC per item tanpa duplikasi jika PIC sama", () => {
    const items = [
      { id: "c1", pics: [{ key: "u1", name: "Ani" }, { key: "u1", name: "Ani" }, { key: "u2", name: "Budi" }] },
      { id: "c2", pics: [] as { key: string; name: string }[] },
    ];

    const groups = groupItemsByPic(items, {
      getPic: (x) => x.pics,
      sort: "name_asc",
    });

    expect(groups.map((g) => ({ name: g.name, ids: g.items.map((i) => i.id) }))).toEqual([
      { name: "Ani", ids: ["c1"] },
      { name: "Budi", ids: ["c1"] },
      { name: "Belum ada PIC", ids: ["c2"] },
    ]);
  });
});
