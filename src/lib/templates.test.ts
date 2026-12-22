import { describe, expect, it } from "vitest";
import {
  TEMPLATE_CATEGORIES,
  canManageTemplates,
  detectPlatformFromUrl,
  filterTemplates,
  sortTemplates,
  type CompanyTemplate,
} from "./templates";

function makeTpl(overrides: Partial<CompanyTemplate> = {}): CompanyTemplate {
  return {
    id: "tpl-1",
    title: "Compro Indo",
    category: "pitch_compro",
    sub_label: "Company Profile",
    dept_code: "DM",
    status: "final",
    platform: "Canva",
    external_url: "https://www.canva.com/design/abc/edit",
    description: "Company profile versi Bahasa Indonesia",
    review_note: null,
    is_pinned: false,
    last_updated_on: "2026-12-15",
    updated_by_label: "Mba Ade",
    created_by: null,
    updated_by: null,
    created_at: "2026-12-15T00:00:00Z",
    updated_at: "2026-12-15T00:00:00Z",
    ...overrides,
  };
}

describe("canManageTemplates", () => {
  it("mengizinkan Admin, CEO, Kepala Departemen (Head), tim CA, dan tim DM", () => {
    expect(canManageTemplates({ id: "1", dept_code: "CA", app_role: "admin" })).toBe(true);
    expect(canManageTemplates({ id: "2", dept_code: "MGT", app_role: "ceo" })).toBe(true);
    expect(canManageTemplates({ id: "3", dept_code: "TO", app_role: "head" })).toBe(true);
    expect(canManageTemplates({ id: "4", dept_code: "CA", app_role: "staff" })).toBe(true);
    expect(canManageTemplates({ id: "5", dept_code: "DM", app_role: "staff" })).toBe(true);
  });

  it("menolak staf departemen lain (FA, TO, BDS, AQ)", () => {
    expect(canManageTemplates({ id: "6", dept_code: "FA", app_role: "staff" })).toBe(false);
    expect(canManageTemplates({ id: "7", dept_code: "TO", app_role: "staff" })).toBe(false);
    expect(canManageTemplates({ id: "8", dept_code: "BDS", app_role: "staff" })).toBe(false);
    expect(canManageTemplates({ id: "9", dept_code: "AQ", app_role: "staff" })).toBe(false);
  });
});

describe("detectPlatformFromUrl", () => {
  it("mendeteksi Canva, Google Docs/Sheets/Slides/Drive, Figma, dan Notion", () => {
    expect(detectPlatformFromUrl("https://canva.link/abc123")).toBe("Canva");
    expect(detectPlatformFromUrl("https://www.canva.com/design/DAG/edit")).toBe("Canva");
    expect(detectPlatformFromUrl("https://docs.google.com/document/d/123/edit")).toBe("Google Docs");
    expect(detectPlatformFromUrl("https://docs.google.com/spreadsheets/d/123/edit")).toBe("Google Sheets");
    expect(detectPlatformFromUrl("https://docs.google.com/presentation/d/123/edit")).toBe("Google Slides");
    expect(detectPlatformFromUrl("https://drive.google.com/file/d/123/view")).toBe("Google Drive");
    expect(detectPlatformFromUrl("https://www.figma.com/file/xyz")).toBe("Figma");
    expect(detectPlatformFromUrl("https://example.com/template")).toBe("Link Eksternal");
    expect(detectPlatformFromUrl("")).toBe("");
  });
});

describe("sortTemplates & filterTemplates", () => {
  const list: CompanyTemplate[] = [
    makeTpl({ id: "a", title: "Arsip Kop Surat", category: "branding_print", status: "archived", dept_code: "CA", last_updated_on: "2026-05-03" }),
    makeTpl({ id: "b", title: "Compro Eng", category: "pitch_compro", status: "needs_review", dept_code: "AQ", last_updated_on: "2026-11-16", review_note: "Foto EBII lama" }),
    makeTpl({ id: "c", title: "Template Cover PPT", category: "template_form", status: "final", dept_code: "DM", is_pinned: true, last_updated_on: "2026-12-15" }),
    makeTpl({ id: "d", title: "Template PKS Umum", category: "legal_contract", status: "final", dept_code: null, last_updated_on: "2026-12-20" }),
  ];

  it("menyediakan tepat 9 kategori", () => {
    expect(TEMPLATE_CATEGORIES).toHaveLength(9);
  });

  it("mengurutkan Unggulan (pin) di atas, lalu urutan status Resmi -> Diperbarui -> Review -> Arsip", () => {
    const sorted = sortTemplates(list);
    expect(sorted.map((x) => x.id)).toEqual(["c", "d", "b", "a"]);
  });

  it("tab Aktif menyembunyikan Arsip, tetapi pencarian tetap menemukan Arsip dan catatan revisi", () => {
    const activeOnly = filterTemplates(list, { view: "active" });
    expect(activeOnly.map((x) => x.id)).toEqual(["c", "d", "b"]);

    const archivedOnly = filterTemplates(list, { view: "archived" });
    expect(archivedOnly.map((x) => x.id)).toEqual(["a"]);

    const searchArchive = filterTemplates(list, { view: "active", q: "kop surat" });
    expect(searchArchive.map((x) => x.id)).toEqual(["a"]);

    const searchReviewNote = filterTemplates(list, { view: "active", q: "ebii lama" });
    expect(searchReviewNote.map((x) => x.id)).toEqual(["b"]);

    const umumOnly = filterTemplates(list, { view: "all", dept: "UMUM" });
    expect(umumOnly.map((x) => x.id)).toEqual(["d"]);

    const withNote = filterTemplates(list, { view: "all", onlyWithReviewNote: true });
    expect(withNote.map((x) => x.id)).toEqual(["b"]);

    const byTitleAsc = filterTemplates(list, { view: "all", sort: "title_asc" });
    expect(byTitleAsc.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });
});
