import { describe, expect, it } from "vitest";
import type { StorageLike } from "@/lib/draft-storage";
import {
  buildVisitMetadata,
  canonicalizeVisitHref,
  clearUnpinnedVisits,
  formatVisitTime,
  loadRecentVisits,
  MAX_PINNED_VISITS,
  MAX_RECENT_VISITS,
  recordRecentVisit,
  removeRecentVisit,
  shouldRecordVisit,
  togglePinRecentVisit,
} from "@/lib/recent-visits";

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

describe("recent-visits", () => {
  it("menyaring halaman yang tidak perlu dicatat", () => {
    expect(shouldRecordVisit("/")).toBe(false);
    expect(shouldRecordVisit("/cari")).toBe(false);
    expect(shouldRecordVisit("/login")).toBe(false);
    expect(shouldRecordVisit("/auth/callback")).toBe(false);
    expect(shouldRecordVisit("/penjualan/baru")).toBe(false);
    expect(shouldRecordVisit("/pengajuan/reimburse/baru")).toBe(false);
    expect(shouldRecordVisit("/komunitas/kirim")).toBe(false);

    expect(shouldRecordVisit("/legal/dokumen")).toBe(true);
    expect(shouldRecordVisit("/projects/abc-123")).toBe(true);
    expect(shouldRecordVisit("/prosedur/sop-cuti")).toBe(true);
  });

  it("menormalkan parameter URL sementara dan mempertahankan tab bermakna", () => {
    expect(canonicalizeVisitHref("/penjualan", "status=baru&flash=ok")).toBe("/penjualan");
    expect(canonicalizeVisitHref("/admin", "bagian=karyawan&page=2")).toBe("/admin?bagian=karyawan");
    expect(canonicalizeVisitHref("/projects", "tab=tasks&pic=saya")).toBe("/projects?tab=tasks");
    expect(canonicalizeVisitHref("/projects/", "tab=other")).toBe("/projects");
    expect(canonicalizeVisitHref("/projects/dashboard", "proyek=abc-123&bagian=jurnal")).toBe(
      "/projects/dashboard?proyek=abc-123",
    );
  });

  it("membentuk judul spesifik untuk halaman detail dan label modul untuk halaman daftar", () => {
    const detail = buildVisitMetadata("/projects/proj-1", "", "Aquagrowth Subang Batch 3");
    expect(detail.label).toBe("Aquagrowth Subang Batch 3");
    expect(detail.moduleLabel).toBe("Proyek & Program");
    expect(detail.icon).toBe("folder");

    const dashboardDetail = buildVisitMetadata(
      "/projects/dashboard",
      "proyek=proj-1&bagian=anggaran",
      "Aquagrowth Subang Batch 3",
    );
    expect(dashboardDetail.href).toBe("/projects/dashboard?proyek=proj-1");
    expect(dashboardDetail.label).toBe("Aquagrowth Subang Batch 3");
    expect(dashboardDetail.moduleLabel).toBe("Dashboard Realisasi");

    const dashboardLoading = buildVisitMetadata("/projects/dashboard", "proyek=proj-1", "Dashboard realisasi");
    expect(dashboardLoading.moduleLabel).toBeUndefined();

    const legal = buildVisitMetadata("/legal/dokumen", "", "Tracker Dokumen Legal");
    expect(legal.label).toBe("Tracker Dokumen Legal");
    expect(legal.moduleLabel).toBeUndefined();

    const tasks = buildVisitMetadata("/projects", "tab=tasks", null);
    expect(tasks.label).toBe("Daftar Tugas");
    expect(tasks.icon).toBe("clipboard");
  });

  it("mencatat, mengurutkan terbaru di depan, menghindari duplikat, dan memisahkan per karyawan", () => {
    const storage = createMemoryStorage();
    recordRecentVisit("emp-1", { pathname: "/legal/surat" }, { storage, nowMs: 1000 });
    recordRecentVisit("emp-1", { pathname: "/penjualan" }, { storage, nowMs: 2000 });
    recordRecentVisit("emp-1", { pathname: "/legal/surat" }, { storage, nowMs: 3000 });
    recordRecentVisit("emp-2", { pathname: "/stok" }, { storage, nowMs: 4000 });

    const emp1 = loadRecentVisits("emp-1", { storage });
    expect(emp1.map((i) => i.href)).toEqual(["/legal/surat", "/penjualan"]);
    expect(emp1[0].visitedAt).toBe(3000);

    const emp2 = loadRecentVisits("emp-2", { storage });
    expect(emp2.map((i) => i.href)).toEqual(["/stok"]);
  });

  it("menjaga item yang disematkan (pin) tetap di depan dan tidak tergeser kunjungan baru", () => {
    const storage = createMemoryStorage();
    recordRecentVisit("emp-1", { pathname: "/legal/dokumen" }, { storage, nowMs: 1000 });
    const pinRes = togglePinRecentVisit("emp-1", "/legal/dokumen", { storage });
    expect(pinRes.limitReached).toBe(false);
    expect(pinRes.items[0].pinned).toBe(true);

    // Kunjungi lebih dari MAX_RECENT_VISITS halaman baru.
    const paths = [
      "/penjualan",
      "/pelanggan",
      "/produk",
      "/stok",
      "/aset",
      "/pengiriman",
      "/survei",
      "/prosedur",
      "/kalender",
    ];
    paths.forEach((p, idx) => {
      recordRecentVisit("emp-1", { pathname: p }, { storage, nowMs: 2000 + idx * 1000 });
    });

    const list = loadRecentVisits("emp-1", { storage });
    expect(list.length).toBe(MAX_RECENT_VISITS);
    expect(list[0].href).toBe("/legal/dokumen");
    expect(list[0].pinned).toBe(true);
  });

  it("membatasi jumlah pin maksimal dan mempertahankan pin saat Bersihkan ditekan", () => {
    const storage = createMemoryStorage();
    const paths = ["/penjualan", "/pelanggan", "/stok", "/aset", "/survei", "/prosedur"];
    paths.forEach((p, idx) => {
      recordRecentVisit("emp-1", { pathname: p }, { storage, nowMs: 1000 + idx * 1000 });
    });

    for (let i = 0; i < MAX_PINNED_VISITS; i += 1) {
      const r = togglePinRecentVisit("emp-1", paths[i], { storage });
      expect(r.limitReached).toBe(false);
    }
    const overLimit = togglePinRecentVisit("emp-1", paths[MAX_PINNED_VISITS], { storage });
    expect(overLimit.limitReached).toBe(true);

    const afterClear = clearUnpinnedVisits("emp-1", { storage });
    expect(afterClear.length).toBe(MAX_PINNED_VISITS);
    expect(afterClear.every((i) => i.pinned)).toBe(true);

    const afterRemove = removeRecentVisit("emp-1", paths[0], { storage });
    expect(afterRemove.length).toBe(MAX_PINNED_VISITS - 1);
  });

  it("memformat waktu relatif bahasa Indonesia dengan ringkas", () => {
    const now = 1_700_000_000_000;
    expect(formatVisitTime(now - 20_000, now)).toBe("Baru saja");
    expect(formatVisitTime(now - 5 * 60_000, now)).toBe("5 mnt lalu");
    expect(formatVisitTime(now - 3 * 3600_000, now)).toBe("3 jam lalu");
    expect(formatVisitTime(now - 26 * 3600_000, now)).toBe("Kemarin");
    expect(formatVisitTime(now - 4 * 24 * 3600_000, now)).toBe("4 hr lalu");
  });
});
