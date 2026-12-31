import { describe, expect, it } from "vitest";
import {
  buildNavSections,
  buildQuickShortcuts,
  findActiveExpandableId,
  isChildActive,
  isItemActive,
  pathMatches,
  resolvePageTitle,
  searchNavigation,
} from "./navigation";

const STAFF_FLAGS = { isAdmin: false, canSeeReview: false, canReviewFeedback: false };
const ADMIN_FLAGS = { isAdmin: true, canSeeReview: true, canReviewFeedback: true };

describe("buildNavSections", () => {
  it("mengelompokkan menu staf menjadi 4 kategori tanpa Sistem & tanpa Review F&A", () => {
    const sections = buildNavSections(STAFF_FLAGS);
    expect(sections.map((s) => s.title)).toEqual([
      "Kerja Harian",
      "Pengajuan & Izin",
      "Bisnis & Kinerja",
      "Perusahaan & Panduan",
    ]);
    const pengajuanGroup = sections.find((s) => s.id === "pengajuan-izin")!;
    expect(pengajuanGroup.items.map((i) => i.label)).toEqual(["Pengajuan", "Cuti & Lembur"]);
  });

  it("menampilkan Review F&A dan kategori Sistem (tombol langsung Admin tanpa submenu) untuk admin", () => {
    const sections = buildNavSections(ADMIN_FLAGS);
    expect(sections.map((s) => s.title)).toContain("Sistem");
    const sistemGroup = sections.find((s) => s.id === "sistem")!;
    const adminItem = sistemGroup.items.find((i) => i.id === "admin")!;
    expect(adminItem.href).toBe("/admin");
    expect(adminItem.children).toBeUndefined();
    expect(isItemActive(adminItem, "/admin")).toBe(true);
    expect(isItemActive(adminItem, "/admin/serah-terima")).toBe(true);
    expect(findActiveExpandableId(sections, "/admin")).toBeNull();
    const pengajuanGroup = sections.find((s) => s.id === "pengajuan-izin")!;
    expect(pengajuanGroup.items.map((i) => i.label)).toEqual(["Pengajuan", "Review F&A", "Cuti & Lembur"]);
  });

  it("menyatukan Proyek & Tugas di Kerja Harian serta merapikan Bisnis & Kinerja", () => {
    const sections = buildNavSections(STAFF_FLAGS);
    const harian = sections.find((s) => s.id === "harian")!;
    expect(harian.items.map((i) => i.label)).toEqual([
      "Beranda",
      "Proyek & Tugas",
      "Log Kerja",
      "Kalender",
    ]);
    const bisnis = sections.find((s) => s.id === "bisnis-kinerja")!;
    expect(bisnis.items.map((i) => i.label)).toEqual([
      "Penjualan",
      "Gudang & Logistik",
      "Survei & Lapangan",
      "Digital Marketing",
      "Kinerja & Tim",
      "Legal & Persuratan",
    ]);
    const dm = bisnis.items.find((i) => i.id === "digital-marketing")!;
    expect(dm.children?.map((c) => c.label)).toEqual([
      "Content Planning",
      "Influencer & Komunitas",
      "Template & Materi",
    ]);
  });
});

describe("deteksi halaman aktif & accordion", () => {
  const sections = buildNavSections(ADMIN_FLAGS);

  it("tidak menyorot Pengajuan saat berada di Review F&A", () => {
    const pengajuanGroup = sections.find((s) => s.id === "pengajuan-izin")!;
    const pengajuan = pengajuanGroup.items.find((i) => i.id === "pengajuan")!;
    const review = pengajuanGroup.items.find((i) => i.id === "review-fa")!;

    expect(isItemActive(pengajuan, "/pengajuan/review")).toBe(false);
    expect(isItemActive(review, "/pengajuan/review")).toBe(true);
    expect(isItemActive(pengajuan, "/pengajuan/reimburse/baru")).toBe(true);
  });

  it("memilih sub-menu yang tepat untuk Proyek & Tugas serta Penjualan", () => {
    const gabungan = sections[0].items.find((i) => i.id === "proyek-tugas")!;
    const emptyParams = new URLSearchParams();

    expect(gabungan.children!.map((c) => c.label)).toEqual([
      "Ruang kerja & proyek",
      "Riwayat tugas",
      "Tanggung jawab",
    ]);
    expect(isChildActive(gabungan.children![0], gabungan.children!, "/projects", emptyParams)).toBe(true);
    expect(isChildActive(gabungan.children![0], gabungan.children!, "/projects/abc", emptyParams)).toBe(true);
    expect(isChildActive(gabungan.children![0], gabungan.children!, "/projects/dashboard", emptyParams)).toBe(true);
    expect(isChildActive(gabungan.children![0], gabungan.children!, "/projects", new URLSearchParams("tab=tasks"))).toBe(true);
    expect(isChildActive(gabungan.children![1], gabungan.children!, "/tugas/riwayat", emptyParams)).toBe(true);
    expect(isChildActive(gabungan.children![2], gabungan.children!, "/tanggung-jawab", emptyParams)).toBe(true);

    const bisnis = sections.find((s) => s.id === "bisnis-kinerja")!;
    const penjualan = bisnis.items.find((i) => i.id === "penjualan")!;
    expect(isChildActive(penjualan.children![0], penjualan.children!, "/penjualan/tiket", emptyParams)).toBe(false);
    expect(isChildActive(penjualan.children![2], penjualan.children!, "/penjualan/tiket", emptyParams)).toBe(true);
    expect(isChildActive(penjualan.children![0], penjualan.children!, "/penjualan/baru", emptyParams)).toBe(true);
  });

  it("membuka otomatis grup sub-menu sesuai halaman aktif", () => {
    expect(findActiveExpandableId(sections, "/")).toBeNull();
    expect(findActiveExpandableId(sections, "/cuti-lembur")).toBeNull();
    expect(findActiveExpandableId(sections, "/stok")).toBe("gudang-logistik");
    expect(findActiveExpandableId(sections, "/pengiriman/baru")).toBe("gudang-logistik");
    expect(findActiveExpandableId(sections, "/kpi/target")).toBe("kinerja-tim");
    expect(findActiveExpandableId(sections, "/dashboard")).toBe("kinerja-tim");
    expect(findActiveExpandableId(sections, "/produk")).toBe("penjualan");
    expect(findActiveExpandableId(sections, "/tanggung-jawab")).toBe("proyek-tugas");
    expect(findActiveExpandableId(sections, "/projects")).toBe("proyek-tugas");
  });

  it("pathMatches menghormati batas segmen URL", () => {
    expect(pathMatches("/prosedur", "/prosedur")).toBe(true);
    expect(pathMatches("/prosedur/123", "/prosedur")).toBe(true);
    expect(pathMatches("/prosedur-lain", "/prosedur")).toBe(false);
    expect(pathMatches("/tugas", "/")).toBe(false);
  });
});

describe("searchNavigation", () => {
  const staffSections = buildNavSections(STAFF_FLAGS);
  const staffShortcuts = buildQuickShortcuts(STAFF_FLAGS);

  it("memunculkan pintasan langsung & menu terkait saat mencari reimburse atau dinas", () => {
    const resReimburse = searchNavigation(staffSections, staffShortcuts, "reimburse");
    expect(resReimburse.shortcuts.map((s) => s.href)).toContain("/pengajuan/reimburse/baru");
    expect(resReimburse.items.map((i) => i.href)).toContain("/pengajuan");

    const resDinas = searchNavigation(staffSections, staffShortcuts, "dinas");
    expect(resDinas.shortcuts.map((s) => s.href)).toContain("/pengajuan/dinas/baru");
    expect(resDinas.items.map((i) => i.href)).toContain("/pengajuan");
  });

  it("menemukan Profil & Slip Gaji, SOP, dan hasil spesifik tanpa melebar ke saudara lain", () => {
    const resSlip = searchNavigation(staffSections, staffShortcuts, "slip gaji");
    expect(resSlip.shortcuts.map((s) => s.href)).toContain("/profil");

    const resSop = searchNavigation(staffSections, staffShortcuts, "SOP");
    expect(resSop.items.map((i) => i.href)).toContain("/prosedur");

    const resJobdesc = searchNavigation(staffSections, staffShortcuts, "jobdesc");
    expect(resJobdesc.items.map((i) => i.href)).toEqual(["/tanggung-jawab"]);

    const resKpi = searchNavigation(staffSections, staffShortcuts, "kpi");
    expect(resKpi.shortcuts.map((s) => s.href)).toContain("/kpi/target");
    expect(resKpi.items.map((i) => i.href)).toEqual(["/kpi"]);
  });

  it("menyembunyikan pintasan admin & Tinjauan CA untuk staf biasa, menampilkannya untuk admin", () => {
    expect(searchNavigation(staffSections, staffShortcuts, "whatsapp").shortcuts).toHaveLength(0);
    expect(searchNavigation(staffSections, staffShortcuts, "tinjauan ca").shortcuts).toHaveLength(0);

    const adminSections = buildNavSections(ADMIN_FLAGS);
    const adminShortcuts = buildQuickShortcuts(ADMIN_FLAGS);
    expect(searchNavigation(adminSections, adminShortcuts, "whatsapp").shortcuts.map((s) => s.href)).toContain(
      "/admin?bagian=whatsapp",
    );
    expect(searchNavigation(adminSections, adminShortcuts, "tarif dinas").shortcuts.map((s) => s.href)).toContain(
      "/admin?bagian=dinas",
    );
    expect(searchNavigation(adminSections, adminShortcuts, "tinjauan ca").shortcuts.map((s) => s.href)).toContain(
      "/komunitas/tinjau",
    );
  });

  it("mengembalikan kosong jika kata kunci tidak cocok", () => {
    const res = searchNavigation(staffSections, staffShortcuts, "xyznonexistent");
    expect(res.shortcuts).toHaveLength(0);
    expect(res.items).toHaveLength(0);
  });
});

describe("resolvePageTitle", () => {
  it("mengembalikan judul halaman yang tepat termasuk rute yang sebelumnya belum terdaftar", () => {
    expect(resolvePageTitle("/")).toBe("Beranda");
    expect(resolvePageTitle("/dashboard")).toBe("Dashboard Tim");
    expect(resolvePageTitle("/kalender")).toBe("Kalender");
    expect(resolvePageTitle("/stok")).toBe("Stok");
    expect(resolvePageTitle("/aset/123")).toBe("Aset");
    expect(resolvePageTitle("/pengiriman")).toBe("Pengiriman Alat");
    expect(resolvePageTitle("/projects/dashboard")).toBe("Dashboard Realisasi Proyek");
    expect(resolvePageTitle("/projects/abc")).toBe("Proyek & Program");
    expect(resolvePageTitle("/struktur-organisasi")).toBe("Struktur Organisasi");
    expect(resolvePageTitle("/template")).toBe("Template & Materi");
    expect(resolvePageTitle("/tanggung-jawab")).toBe("Tanggung Jawab");
    expect(resolvePageTitle("/pengajuan/review")).toBe("Review F&A");
  });
});
