import { describe, expect, it } from "vitest";
import {
  DRAFT_TTL_MS,
  clearAllDrafts,
  clearDraft,
  formatDraftTime,
  loadDraft,
  saveDraft,
  type StorageLike,
} from "./draft-storage";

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

describe("draft-storage", () => {
  it("menyimpan, memulihkan, dan menghapus draf per karyawan", () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    expect(saveDraft("emp-1", "log-kerja", { activity: "Cek tambak" }, { storage, nowMs: now })).toBe(true);
    expect(loadDraft<{ activity: string }>("emp-1", "log-kerja", { storage, nowMs: now + 5000 })).toEqual({
      data: { activity: "Cek tambak" },
      savedAt: now,
    });
    // Karyawan lain tidak melihat draf emp-1
    expect(loadDraft("emp-2", "log-kerja", { storage, nowMs: now + 5000 })).toBeNull();

    clearDraft("emp-1", "log-kerja", { storage });
    expect(loadDraft("emp-1", "log-kerja", { storage, nowMs: now + 5000 })).toBeNull();
  });

  it("menghapus otomatis draf yang kedaluwarsa > 7 hari", () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    saveDraft("emp-1", "reimburse", { description: "Bensin" }, { storage, nowMs: now });
    expect(loadDraft("emp-1", "reimburse", { storage, nowMs: now + DRAFT_TTL_MS + 1000 })).toBeNull();
    expect(storage.length).toBe(0);
  });

  it("membersihkan seluruh draf Crustea saat logout tanpa menyentuh kunci lain", () => {
    const storage = createMemoryStorage();
    storage.setItem("other-app-key", "keep");
    saveDraft("emp-1", "log-kerja", { a: 1 }, { storage });
    saveDraft("emp-1", "task-new", { b: 2 }, { storage });

    expect(clearAllDrafts({ storage })).toBe(2);
    expect(storage.getItem("other-app-key")).toBe("keep");
    expect(storage.length).toBe(1);
  });

  it("memformat waktu simpan draf dengan bahasa Indonesia", () => {
    const now = 1_700_000_000_000;
    expect(formatDraftTime(now - 20_000, now)).toBe("baru saja");
    expect(formatDraftTime(now - 5 * 60_000, now)).toBe("5 menit lalu");
    expect(formatDraftTime(now - 3 * 3600_000, now)).toBe("3 jam lalu");
    expect(formatDraftTime(now - 2 * 86400_000, now)).toBe("2 hari lalu");
  });
});
