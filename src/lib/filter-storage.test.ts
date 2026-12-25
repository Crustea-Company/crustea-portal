import { describe, expect, it } from "vitest";
import type { StorageLike } from "@/lib/draft-storage";
import { clearPageFilters, filterStorageKey, loadPageFilters, savePageFilters } from "@/lib/filter-storage";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(i: number) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

describe("filter-storage", () => {
  it("menyimpan, memuat ulang, dan menghapus filter per halaman", () => {
    const storage = createMemoryStorage();
    expect(loadPageFilters("pengajuan-saya", { storage })).toBeNull();

    savePageFilters(
      "pengajuan-saya",
      { kindFilters: ["reimburse"], statusFilters: ["submitted"], sort: "nominal_tinggi" },
      { storage, nowMs: 1234 },
    );

    const loaded = loadPageFilters<{ kindFilters: string[]; statusFilters: string[]; sort: string }>(
      "pengajuan-saya",
      { storage },
    );
    expect(loaded).toEqual({
      kindFilters: ["reimburse"],
      statusFilters: ["submitted"],
      sort: "nominal_tinggi",
    });

    clearPageFilters("pengajuan-saya", { storage });
    expect(loadPageFilters("pengajuan-saya", { storage })).toBeNull();
  });

  it("membersihkan data rusak secara aman tanpa error", () => {
    const storage = createMemoryStorage();
    storage.setItem(filterStorageKey("legal-dokumen"), "{rusak");
    expect(loadPageFilters("legal-dokumen", { storage })).toBeNull();
    expect(storage.getItem(filterStorageKey("legal-dokumen"))).toBeNull();
  });
});
