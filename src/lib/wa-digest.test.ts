import { describe, expect, it } from "vitest";
import {
  compactWaTitle,
  planWaBatches,
  WA_MAX_ITEMS_PER_MESSAGE,
  type WaChannelRow,
  type WaOutboxRow,
} from "./wa-digest";
import { normalizeWahaGroups } from "./waha";

const NOW = new Date("2026-12-16T07:35:00.000Z"); // 14.35 WIB

function makeChannel(dept: string, overrides: Partial<WaChannelRow> = {}): WaChannelRow {
  return {
    dept_code: dept,
    group_id: `120363000${dept}@g.us`,
    group_name: `Grup ${dept}`,
    enabled: true,
    show_amount: dept === "FA" || dept === "MGT",
    ...overrides,
  };
}

function makeRow(id: number, overrides: Partial<WaOutboxRow> = {}): WaOutboxRow {
  return {
    id,
    dept_code: "FA",
    module: "pengajuan",
    event_type: "status",
    title: `PP-2026-00${id} · Pembelian Pompa — Belum di-review`,
    actor_name: "Imam Bepe",
    amount: 4_250_000,
    note: "Mohon diproses sebelum Jumat",
    link: `/pengajuan/req-${id}`,
    attempts: 0,
    created_at: "2026-12-16T07:32:00.000Z",
    ...overrides,
  };
}

describe("compactWaTitle", () => {
  it("meringkas judul tugas panjang, memendekkan tanggal Indonesia, dan menghapus pengulangan kata", () => {
    const out = compactWaTitle(
      "tugas",
      "Komentar tugas: CA-127 Pembuatan surat permohonan ke Rektor dan persiapan seremonial MoU MSTP UNDIP (18 Desember 2026)",
    );
    expect(out).toBe("Komentar: CA-127 Pembuatan surat permohonan ke ... (18-12-2026)");
    expect(out.length).toBeLessThan(70);
  });

  it("mempertahankan status akhir setelah tanda pisah saat judul panjang dipotong", () => {
    const out = compactWaTitle(
      "pengajuan",
      "PP-2026-042 · Pembelian Pompa Aerator dan Perlengkapan Tambak Skala Besar Jepara — Menunggu Review F&A",
    );
    expect(out).toContain("...");
    expect(out.endsWith(" — Menunggu Review F&A")).toBe(true);
  });
});

describe("planWaBatches", () => {
  const deptNames = new Map([
    ["FA", "Finance & Accounting"],
    ["TO", "TechOps"],
    ["CA", "Corporate Affairs"],
  ]);

  it("menggabungkan beberapa aktivitas divisi sama menjadi satu pesan bernomor dan menampilkan rupiah di FA", () => {
    const channels = new Map([["FA", makeChannel("FA")]]);
    const rows = [
      makeRow(1),
      makeRow(2, {
        module: "penjualan",
        title: "LD-2026-014 · Tambak Rembang — Quotation (F&A)",
        actor_name: "Dian Martha",
        amount: 38_000_000,
        note: null,
        link: "/penjualan/lead-14",
      }),
    ];

    const { batches, skipIds } = planWaBatches(rows, channels, deptNames, NOW, "https://internal.crustea.id");
    expect(skipIds).toEqual([]);
    expect(batches).toHaveLength(1);
    expect(batches[0].deptCode).toBe("FA");
    expect(batches[0].ids).toEqual([1, 2]);
    expect(batches[0].text).toContain("Update Portal · Finance & Accounting");
    expect(batches[0].text).toContain("1. Imam Bepe:");
    expect(batches[0].text).toContain("- [Pengajuan]");
    expect(batches[0].text).toContain("(Rp 4.250.000)");
    expect(batches[0].text).not.toContain("*");
    expect(batches[0].text).not.toContain("_");
    expect(batches[0].text).not.toContain("· oleh");
    expect(batches[0].text).toContain("2. Dian Martha:");
    expect(batches[0].text).toContain("- [Penjualan]");
    expect(batches[0].text).toContain("(Rp 38.000.000)");
    expect(batches[0].text).toContain("https://internal.crustea.id/pengajuan/req-1");
  });

  it("tidak pernah menampilkan nominal rupiah untuk divisi dengan show_amount = false (mis. TechOps)", () => {
    const channels = new Map([["TO", makeChannel("TO", { show_amount: false })]]);
    const rows = [
      makeRow(10, {
        dept_code: "TO",
        module: "pengiriman",
        title: "K-2026-089 · EBII ke Serang — Dalam perjalanan",
        amount: 1_500_000,
        link: "/pengiriman/ship-89",
      }),
    ];

    const { batches } = planWaBatches(rows, channels, deptNames, NOW);
    expect(batches).toHaveLength(1);
    expect(batches[0].text).not.toContain("Rp");
    expect(batches[0].text).not.toContain("1.500.000");
    expect(batches[0].text).toContain("K-2026-089");
  });

  it("menyembunyikan catatan dan nama pelaku untuk modul masukan demi anonimitas", () => {
    const channels = new Map([["CA", makeChannel("CA", { show_amount: false })]]);
    const rows = [
      makeRow(20, {
        dept_code: "CA",
        module: "masukan",
        title: "Masukan baru masuk (MS-2026-009) — silakan tinjau di portal",
        actor_name: "Nama Rahasia",
        note: "Isi masukan rahasia",
        link: "/komunitas/tinjau",
      }),
    ];

    const { batches } = planWaBatches(rows, channels, deptNames, NOW);
    expect(batches[0].text).toContain("MS-2026-009");
    expect(batches[0].text).not.toContain("Nama Rahasia");
    expect(batches[0].text).not.toContain("Isi masukan rahasia");
  });

  it("melewati antrean usang (> 24 jam) dan kanal yang mati atau tanpa ID grup", () => {
    const channels = new Map([
      ["FA", makeChannel("FA", { enabled: true })],
      ["TO", makeChannel("TO", { enabled: false })],
      ["CA", makeChannel("CA", { enabled: true, group_id: null })],
    ]);
    const rows = [
      makeRow(1, { dept_code: "FA", created_at: "2026-12-15T07:00:00.000Z" }), // > 24 jam lalu
      makeRow(2, { dept_code: "TO" }), // kanal mati
      makeRow(3, { dept_code: "CA" }), // tanpa group_id
      makeRow(4, { dept_code: "FA" }), // valid
    ];

    const { batches, skipIds } = planWaBatches(rows, channels, deptNames, NOW);
    expect(skipIds).toEqual([1, 2, 3]);
    expect(batches).toHaveLength(1);
    expect(batches[0].ids).toEqual([4]);
  });

  it("merangkum kelebihan item bila lebih dari batas per pesan (anti-banjir)", () => {
    const channels = new Map([["TO", makeChannel("TO")]]);
    const rows = Array.from({ length: WA_MAX_ITEMS_PER_MESSAGE + 4 }, (_, i) =>
      makeRow(i + 1, { dept_code: "TO", module: "tugas", title: `Tugas ke-${i + 1}`, note: null }),
    );

    const { batches } = planWaBatches(rows, channels, deptNames, NOW);
    expect(batches[0].ids).toHaveLength(WA_MAX_ITEMS_PER_MESSAGE + 4);
    expect(batches[0].text).toContain(`Tugas ke-${WA_MAX_ITEMS_PER_MESSAGE}`);
    expect(batches[0].text).not.toContain(`Tugas ke-${WA_MAX_ITEMS_PER_MESSAGE + 1}`);
    expect(batches[0].text).toContain("dan 4 aktivitas lainnya");
  });

  it("menggabungkan banyak update pada 1 tugas (Baru, tambah PIC, tambah support) menjadi 1 poin bernomor meski urutan 'Baru' datang belakangan", () => {
    const channels = new Map([["FA", makeChannel("FA")]]);
    const rows = [
      makeRow(1, {
        module: "tugas",
        event_type: "create",
        title: "Tugas baru: FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP)",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(2, {
        module: "tugas",
        event_type: "update",
        title: "FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP) — tambah PIC Reza Siskana Lia",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(3, {
        module: "tugas",
        event_type: "update",
        title: "FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP) — tambah support Rafi Niffari Athar",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(4, {
        module: "tugas",
        event_type: "update",
        title: "FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP) — tambah support Roikhanatun Nafi'ah",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(5, {
        module: "tugas",
        event_type: "update",
        title: "FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP) — tambah support Silviana AlyaniAzy",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      // FA-68 sengaja urutan tambah PIC/support dulu baru 'Tugas baru' (simulasi transaksi created_at sama)
      makeRow(6, {
        module: "tugas",
        event_type: "update",
        title: "FA-68 Penyusunan strategi & mekanisme penarikan (efektif Januari 2027) — tambah support Silviana AlyaniAzy",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(7, {
        module: "tugas",
        event_type: "update",
        title: "FA-68 Penyusunan strategi & mekanisme penarikan (efektif Januari 2027) — tambah support Yuliana",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(8, {
        module: "tugas",
        event_type: "update",
        title: "FA-68 Penyusunan strategi & mekanisme penarikan (efektif Januari 2027) — tambah PIC Farhah Diva",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(9, {
        module: "tugas",
        event_type: "update",
        title: "FA-68 Penyusunan strategi & mekanisme penarikan (efektif Januari 2027) — tambah PIC Reza Siskana Lia",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
      makeRow(10, {
        module: "tugas",
        event_type: "create",
        title: "Tugas baru: FA-68 Penyusunan strategi & mekanisme penarikan (efektif Januari 2027)",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA",
      }),
    ];

    const { batches } = planWaBatches(rows, channels, deptNames, NOW, "https://internal.crustea.id");
    expect(batches).toHaveLength(1);
    expect(batches[0].ids).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const text = batches[0].text;
    expect(text).toContain("1. Rafi Niffari Athar:");
    expect(text).toContain("- [Tugas] Baru: FA-67");
    expect(text).toContain("  • Tambah PIC: Reza Siskana Lia");
    expect(text).toContain("  • Tambah support: Rafi Niffari Athar, Roikhanatun Nafi'ah, Silviana AlyaniAzy");
    expect(text).toContain("- [Tugas] Baru: FA-68");
    expect(text).toContain("  • Tambah PIC: Farhah Diva, Reza Siskana Lia");
    expect(text).toContain("  • Tambah support: Silviana AlyaniAzy, Yuliana");
    expect(text).not.toContain("2. ");
  });

  it("menggabungkan update tugas lama (PIC, status, komentar) lewat #task-id dan menampilkan nama pelaku bila berbeda", () => {
    const channels = new Map([["FA", makeChannel("FA")]]);
    const rows = [
      makeRow(11, {
        module: "tugas",
        event_type: "update",
        title: "FA-70 Rekonsiliasi rekening — tambah PIC Farhah Diva",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA&sprint=semua#task-uuid-70",
      }),
      makeRow(12, {
        module: "tugas",
        event_type: "status",
        title: "FA-70 Rekonsiliasi rekening — Berjalan",
        actor_name: "Reza Siskana Lia",
        amount: null,
        note: null,
        link: "/tugas?dept=FA&sprint=semua#task-uuid-70",
      }),
      makeRow(13, {
        module: "tugas",
        event_type: "note",
        title: "Komentar tugas: FA-70 Rekonsiliasi rekening",
        actor_name: "Reza Siskana Lia",
        amount: null,
        note: "Mutasi bank bulan Desember sudah ditarik",
        link: "/tugas?dept=FA&sprint=semua#task-uuid-70",
      }),
    ];

    const { batches } = planWaBatches(rows, channels, deptNames, NOW, "https://internal.crustea.id");
    expect(batches).toHaveLength(1);
    expect(batches[0].ids).toEqual([11, 12, 13]);

    const text = batches[0].text;
    expect(text).toContain("1. Rafi Niffari Athar:");
    expect(text).toContain("- [Tugas] FA-70 Rekonsiliasi rekening — tambah PIC Farhah Diva");
    expect(text).toContain("2. Reza Siskana Lia:");
    expect(text).toContain("- [Tugas] FA-70 Rekonsiliasi rekening");
    expect(text).toContain("  • Status: Berjalan");
    expect(text).toContain('  • Komentar: "Mutasi bank bulan Desember sudah ditarik"');
    expect(text).toContain("https://internal.crustea.id/tugas?dept=FA&sprint=semua#task-uuid-70");
  });

  it("mempertahankan format baris gabungan tugas dari migrasi 102 tanpa memotong daftar PIC & support", () => {
    const channels = new Map([["FA", makeChannel("FA")]]);
    const rows = [
      makeRow(101, {
        module: "tugas",
        event_type: "create",
        title:
          "Tugas baru: FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP) — Tambah PIC: Reza Siskana Lia; Tambah support: Rafi Niffari Athar, Roikhanatun Nafi'ah, Silviana AlyaniAzy",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: null,
        link: "/tugas?dept=FA&sprint=semua#task-uuid-67",
      }),
    ];

    const { batches } = planWaBatches(rows, channels, deptNames, NOW, "https://internal.crustea.id");
    expect(batches).toHaveLength(1);
    expect(batches[0].text).toContain("1. Rafi Niffari Athar:");
    expect(batches[0].text).toContain("- [Tugas] Baru: FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP)");
    expect(batches[0].text).toContain(
      "— Tambah PIC: Reza Siskana Lia; Tambah support: Rafi Niffari Athar, Roikhanatun Nafi'ah, Silviana AlyaniAzy",
    );
  });

  it("menggabungkan komentar tugas dan notifikasi @Mention yang sama di grup divisi yang sama menjadi 1 poin", () => {
    const channels = new Map([["CA", makeChannel("CA")]]);
    const rows = [
      makeRow(201, {
        dept_code: "CA",
        module: "tugas",
        event_type: "note",
        title: "Komentar tugas: CA-131 Penyusunan dan finalisasi SOP",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: "Sudah di-meetingkan secara internal dengan @Annisa Berliana Ramadhanti",
        link: "/tugas?dept=CA&sprint=semua#task-131",
      }),
      makeRow(202, {
        dept_code: "CA",
        module: "tugas",
        event_type: "note",
        title: "Menyebut Annisa di Tugas: CA-131 Penyusunan dan finalisasi SOP",
        actor_name: "Rafi Niffari Athar",
        amount: null,
        note: "Sudah di-meetingkan secara internal dengan @Annisa Berliana Ramadhanti",
        link: "/tugas?dept=CA&sprint=semua#task-131",
      }),
    ];

    const { batches } = planWaBatches(rows, channels, deptNames, NOW, "https://internal.crustea.id");
    expect(batches).toHaveLength(1);
    expect(batches[0].ids).toEqual([201, 202]);
    expect(batches[0].text).toContain("1. Rafi Niffari Athar:");
    expect(batches[0].text).toContain("- [Tugas] Komentar (tag Annisa): CA-131");
    expect(batches[0].text).not.toContain("2. ");
  });

  it("mengelompokkan banyak perubahan jurnal proyek yang sama oleh pelaku yang sama tanpa mengulang judul dan tautan", () => {
    const channels = new Map([["FA", makeChannel("FA")]]);
    const rows = [
      makeRow(301, {
        module: "proyek",
        title: "Jurnal/anggaran proyek PL-2026-001 · Krasty Keripik Udang",
        actor_name: "Rafi Niffari Athar",
        amount: 46_000,
        note: 'Jurnal: menghapus "Temen Yamin: Salted Egg 50gr" (10 November 2026)',
        link: "/projects",
      }),
      makeRow(302, {
        module: "proyek",
        title: "Jurnal/anggaran proyek PL-2026-001 · Krasty Keripik Udang",
        actor_name: "Rafi Niffari Athar",
        amount: 39_800,
        note: 'Jurnal: menghapus "Athar: Ori 50gr" (09 November 2026)',
        link: "/projects",
      }),
      makeRow(303, {
        module: "proyek",
        title: "Jurnal/anggaran proyek PL-2026-001 · Krasty Keripik Udang",
        actor_name: "Rafi Niffari Athar",
        amount: 87_400,
        note: 'Jurnal: mengubah "INNOFOOD Day 2 - Pembelian Athar"',
        link: "/projects",
      }),
    ];

    const { batches } = planWaBatches(rows, channels, deptNames, NOW, "https://internal.crustea.id");
    expect(batches).toHaveLength(1);
    const text = batches[0].text;
    expect(text).toContain("1. Rafi Niffari Athar:");
    expect(text).toContain("- [Proyek] Jurnal/anggaran proyek PL-2026-001 · Krasty ...");
    expect(text).toContain('  • Jurnal: menghapus "Temen Yamin: Salted Egg 50gr" (10-11-2026) (Rp 46.000)');
    expect(text).toContain('  • Jurnal: menghapus "Athar: Ori 50gr" (09-11-2026) (Rp 39.800)');
    expect(text).toContain('  • Jurnal: mengubah "INNOFOOD Day 2 - Pembelian Athar" (Rp 87.400)');
    expect(text).not.toContain("*");
    expect(text).not.toContain("_");
    // Link proyek hanya muncul 1 kali untuk ketiga perubahan tersebut.
    expect(text.match(/https:\/\/internal\.crustea\.id\/projects/g)).toHaveLength(1);
  });
});

describe("normalizeWahaGroups", () => {
  it("menormalkan bentuk respons NOWEB maupun WEBJS dan hanya mengambil grup (@g.us)", () => {
    const groups = normalizeWahaGroups([
      { id: "62812345678@c.us", name: "Chat Pribadi" },
      { id: "120363002@g.us", subject: "TechOps Crustea" },
      { id: { _serialized: "120363001@g.us" }, name: "Finance Crustea" },
      { id: "120363002@g.us", subject: "Duplikat" },
    ]);

    expect(groups).toEqual([
      { id: "120363001@g.us", name: "Finance Crustea" },
      { id: "120363002@g.us", name: "TechOps Crustea" },
    ]);
  });
});
