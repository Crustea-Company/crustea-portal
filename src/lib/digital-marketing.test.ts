import { describe, expect, it } from "vitest";
import {
  buildMonthCalendarGrid,
  canManageDm,
  filterDmContentItems,
  normalizePublishedLinks,
  parseFollowerCount,
  shiftMonthYm,
  type DmContentItem,
} from "./digital-marketing";

function makeItem(overrides: Partial<DmContentItem> = {}): DmContentItem {
  return {
    id: "dm-1",
    title: "Edukasi Hemat Listrik Tambak",
    content_kind: "social",
    pillar: "edukasi_alat",
    platforms: ["Instagram Feed", "Facebook Feed"],
    language: null,
    status: "scheduled",
    publish_date: "2026-12-24",
    pic_content_id: null,
    pic_content_label: "Rasya",
    pic_design_id: null,
    pic_design_label: "Alfikri",
    hook: "Listrik kolam masih boros?",
    key_points: null,
    caption: null,
    cta: null,
    design_url: null,
    published_links: {},
    notes: null,
    is_request: false,
    requested_by: null,
    requested_dept: null,
    created_by: null,
    updated_by: null,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    requester: null,
    ...overrides,
  };
}

describe("canManageDm", () => {
  it("mengizinkan tim DM, CMO (Head BDS), CEO, dan Admin", () => {
    expect(canManageDm({ id: "1", dept_code: "DM", app_role: "staff" })).toBe(true);
    expect(canManageDm({ id: "2", dept_code: "BDS", app_role: "head" })).toBe(true);
    expect(canManageDm({ id: "3", dept_code: "MGT", app_role: "ceo" })).toBe(true);
    expect(canManageDm({ id: "4", dept_code: "CA", app_role: "admin" })).toBe(true);
  });

  it("menolak staf/head departemen lain (FA, TO, CA, AQ, staf BDS)", () => {
    expect(canManageDm({ id: "5", dept_code: "BDS", app_role: "staff" })).toBe(false);
    expect(canManageDm({ id: "6", dept_code: "CA", app_role: "staff" })).toBe(false);
    expect(canManageDm({ id: "7", dept_code: "TO", app_role: "head" })).toBe(false);
    expect(canManageDm({ id: "8", dept_code: "FA", app_role: "head" })).toBe(false);
  });
});

describe("normalizePublishedLinks & filterDmContentItems", () => {
  it("hanya mempertahankan link http/https yang valid", () => {
    expect(
      normalizePublishedLinks({
        "Instagram Feed": "https://instagram.com/p/123",
        "TikTok Video": "javascript:alert(1)",
        Kosong: "",
      }),
    ).toEqual({ "Instagram Feed": "https://instagram.com/p/123" });
  });

  it("menyaring jenis, request, platform, dan kata kunci secara akurat", () => {
    const list = [
      makeItem({ id: "s1", title: "Promo Mini Aerator", platforms: ["Instagram Reels", "TikTok Video"], status: "scheduled", publish_date: "2026-12-25" }),
      makeItem({ id: "a1", title: "Apa itu Tambak Udang?", content_kind: "article", pillar: "artikel_website", platforms: ["Website / Blog"], status: "published", publish_date: null }),
      makeItem({ id: "r1", title: "Poster Lowongan Finance", is_request: true, requested_dept: "CA", status: "idea", publish_date: "2026-12-28" }),
    ];

    expect(filterDmContentItems(list, { kind: "article" }).map((x) => x.id)).toEqual(["a1"]);
    expect(filterDmContentItems(list, { onlyRequests: true }).map((x) => x.id)).toEqual(["r1"]);
    expect(filterDmContentItems(list, { platform: "TikTok Video" }).map((x) => x.id)).toEqual(["s1"]);
    expect(filterDmContentItems(list, { q: "lowongan ca" }).map((x) => x.id)).toEqual(["r1"]);
    expect(filterDmContentItems(list, { sort: "title_asc" }).map((x) => x.id)).toEqual(["a1", "r1", "s1"]);
    expect(filterDmContentItems(list, { sort: "status" }).map((x) => x.id)).toEqual(["r1", "s1", "a1"]);
    const withUpdated = list.map((x) => ({
      ...x,
      updated_at: x.id === "r1" ? "2026-12-22T15:00:00Z" : x.id === "s1" ? "2026-12-21T10:00:00Z" : "2026-12-01T08:00:00Z",
    }));
    expect(filterDmContentItems(withUpdated, { sort: "updated_desc" }).map((x) => x.id)).toEqual(["r1", "s1", "a1"]);
  });

  it("mengubah teks followers ke angka untuk sortir influencer", () => {
    expect(parseFollowerCount("303k")).toBe(303_000);
    expect(parseFollowerCount("21.6K")).toBe(21_600);
    expect(parseFollowerCount("7.480")).toBe(7_480);
    expect(parseFollowerCount("1,5M")).toBe(1_500_000);
    expect(parseFollowerCount("")).toBe(-1);
  });
});

describe("buildMonthCalendarGrid & shiftMonthYm", () => {
  it("menghasilkan grid bulanan Senin-Minggu lengkap dan pergeseran bulan akurat", () => {
    const dec2026 = buildMonthCalendarGrid("2026-12");
    expect(dec2026.length % 7).toBe(0);
    // 1 Des 2026 jatuh pada Selasa (offset 1 dari Senin -> indeks 1)
    expect(dec2026[1]).toEqual({ ymd: "2026-12-01", day: 1, inMonth: true });
    expect(dec2026[0].inMonth).toBe(false);

    expect(shiftMonthYm("2026-12", 1)).toBe("2027-01");
    expect(shiftMonthYm("2026-01", -1)).toBe("2025-12");
  });
});
