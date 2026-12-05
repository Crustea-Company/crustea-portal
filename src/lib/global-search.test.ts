import { describe, expect, it } from "vitest";
import { cleanQuery, orIlike, visibleGroups } from "./global-search";

describe("pencarian global (audit I-11)", () => {
  it("cleanQuery: rapikan spasi, buang karakter khusus filter, minimal 2 huruf", () => {
    expect(cleanQuery("  PP-2026-0012 ")).toBe("PP-2026-0012");
    expect(cleanQuery("a,b)(*%")).toBe("a b");
    expect(cleanQuery("x")).toBe("");
    expect(cleanQuery(null)).toBe("");
    expect(cleanQuery("a".repeat(200)).length).toBe(60);
  });

  it("orIlike menyusun filter beberapa kolom", () => {
    expect(orIlike(["number", "title"], "abc")).toBe("number.ilike.*abc*,title.ilike.*abc*");
  });

  it("visibleGroups menyembunyikan modul kosong tetapi menampilkan yang gagal", () => {
    const g = (id: string, n: number, failed = false) => ({ id, label: id, hits: Array.from({ length: n }, (_, i) => ({ key: `${i}`, title: "", sub: "", href: "/" })), failed });
    expect(visibleGroups([g("a", 0), g("b", 2), g("c", 0, true)]).map((x) => x.id)).toEqual(["b", "c"]);
  });
});
