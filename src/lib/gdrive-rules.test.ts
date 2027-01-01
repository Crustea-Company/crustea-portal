import { describe, expect, it } from "vitest";
import {
  DRIVE_MAX_FILE_BYTES,
  buildDriveFileName,
  buildFolderSegments,
  canDisplayInline,
  formatBytesId,
  quotaAlertLevel,
  validateDriveFile,
} from "./gdrive-rules";

describe("validateDriveFile", () => {
  it("menerima foto, PDF, dokumen Office, dan video pendek hingga 25 MB", () => {
    expect(validateDriveFile({ name: "nota.jpg", size: 250_000, type: "image/jpeg" })).toEqual({
      ok: true,
      mimeType: "image/jpeg",
    });
    expect(validateDriveFile({ name: "invoice.pdf", size: 2_000_000, type: "application/pdf" })).toEqual({
      ok: true,
      mimeType: "application/pdf",
    });
    expect(
      validateDriveFile({ name: "laporan.xlsx", size: 500_000, type: "" }), // fallback ekstensi bila browser tidak isi MIME
    ).toEqual({
      ok: true,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    expect(validateDriveFile({ name: "serah-terima.mp4", size: DRIVE_MAX_FILE_BYTES, type: "video/mp4" })).toEqual({
      ok: true,
      mimeType: "video/mp4",
    });
  });

  it("menolak file di atas 25 MB, 0 byte, atau tipe berbahaya", () => {
    const tooBig = validateDriveFile({ name: "video.mp4", size: DRIVE_MAX_FILE_BYTES + 1, type: "video/mp4" });
    expect(tooBig.ok).toBe(false);

    const empty = validateDriveFile({ name: "kosong.pdf", size: 0, type: "application/pdf" });
    expect(empty.ok).toBe(false);

    const exe = validateDriveFile({ name: "setup.exe", size: 1024, type: "application/x-msdownload" });
    expect(exe.ok).toBe(false);

    const html = validateDriveFile({ name: "page.html", size: 512, type: "text/html" });
    expect(html.ok).toBe(false);
  });
});

describe("buildFolderSegments & buildDriveFileName", () => {
  it("menyusun folder otomatis sesuai modul dan tanggal WIB", () => {
    expect(buildFolderSegments({ module: "request", dateYmd: "2026-12-21", sublabel: "reimburse" })).toEqual([
      "Pengajuan",
      "2026",
      "Reimburse",
    ]);
    expect(
      buildFolderSegments({ module: "request", dateYmd: "2026-12-21", sublabel: "reimburse", purpose: "transfer" }),
    ).toEqual(["Pengajuan", "2026", "Bukti Transfer"]);
    expect(buildFolderSegments({ module: "shipment", dateYmd: "2026-12-21" })).toEqual([
      "Pengiriman",
      "2026",
      "12-Des",
    ]);
    expect(
      buildFolderSegments({ module: "project_journal", dateYmd: "2026-12-21", sublabel: "Aquagrowth Serang" }),
    ).toEqual(["Project Management", "2026", "Aquagrowth Serang"]);
    expect(buildFolderSegments({ module: "work_log", dateYmd: "2026-01-05" })).toEqual(["Log Kerja", "2026", "01-Jan"]);
    expect(buildFolderSegments({ module: "asset", dateYmd: "2026-12-21" })).toEqual(["Aset", "2026"]);
    expect(buildFolderSegments({ module: "kpi", dateYmd: "2026-12-21" })).toEqual(["KPI", "2026"]);
    expect(
      buildFolderSegments({
        module: "sales_lead",
        dateYmd: "2026-12-22",
        sublabel: "LD-2026-001 - Tambak Pak Budi",
        purpose: "quotation",
      }),
    ).toEqual(["Penjualan", "2026", "LD-2026-001 - Tambak Pak Budi", "05-Quotation"]);
    expect(
      buildFolderSegments({
        module: "sales_lead",
        dateYmd: "2026-12-22",
        sublabel: "LD-2026-002 - CV: Laut/Jaya?",
        purpose: "installed",
      }),
    ).toEqual(["Penjualan", "2026", "LD-2026-002 - CV Laut Jaya", "12-Instalasi-BAST"]);
    expect(
      buildFolderSegments({
        module: "sales_lead",
        dateYmd: "2027-01-01",
        sublabel: "LD-2026-041 - Tambak Pak Budi",
        purpose: "paid",
      }),
    ).toEqual(["Penjualan", "2026", "LD-2026-041 - Tambak Pak Budi", "10-Pembayaran-Invoice"]);
    expect(
      buildFolderSegments({
        module: "template",
        dateYmd: "2026-12-22",
        sublabel: "legal_contract",
      }),
    ).toEqual(["Template", "Surat, Kontrak & Legal"]);
    expect(
      buildFolderSegments({
        module: "template",
        dateYmd: "2026-12-22",
        sublabel: "pitch_compro",
      }),
    ).toEqual(["Template", "Pitch Deck & Company Profile"]);
    expect(buildFolderSegments({ module: "dm_content", dateYmd: "2026-12-22" })).toEqual([
      "Digital Marketing",
      "2026",
      "12-Des",
    ]);
    expect(
      buildFolderSegments({
        module: "after_sales_ticket",
        dateYmd: "2026-12-25",
        sublabel: "TK-2026-0001",
      }),
    ).toEqual(["Tiket After Sales", "2026", "TK-2026-0001"]);
  });

  it("membersihkan nama file dan menambahkan awalan tanggal", () => {
    expect(buildDriveFileName("Nota BBM: SPBU/Semarang?.jpg", "2026-12-21")).toBe(
      "2026-12-21_Nota-BBM-SPBU-Semarang.jpg",
    );
  });
});

describe("formatBytesId, canDisplayInline & quotaAlertLevel", () => {
  it("memformat ukuran byte dalam gaya Indonesia", () => {
    expect(formatBytesId(512)).toBe("512 B");
    expect(formatBytesId(2048)).toBe("2 KB");
    expect(formatBytesId(2.5 * 1024 * 1024)).toBe("2,5 MB");
    expect(formatBytesId(15 * 1024 * 1024 * 1024)).toBe("15,00 GB");
    expect(formatBytesId(2048 * 1024 * 1024 * 1024)).toBe("2.048,00 GB");
  });

  it("menentukan level peringatan kuota (80% kuning, 90% merah)", () => {
    expect(quotaAlertLevel(5_000, 10_000)).toEqual({ percent: 50, level: "ok" });
    expect(quotaAlertLevel(8_000, 10_000)).toEqual({ percent: 80, level: "warn" });
    expect(quotaAlertLevel(9_250, 10_000)).toEqual({ percent: 92.5, level: "critical" });
    expect(quotaAlertLevel(null, null)).toEqual({ percent: null, level: "unknown" });
  });

  it("hanya mengizinkan tampilan inline untuk gambar, PDF, dan video", () => {
    expect(canDisplayInline("image/jpeg")).toBe(true);
    expect(canDisplayInline("application/pdf")).toBe(true);
    expect(canDisplayInline("video/mp4")).toBe(true);
    expect(canDisplayInline("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe(false);
    expect(canDisplayInline("text/html")).toBe(false);
  });
});
