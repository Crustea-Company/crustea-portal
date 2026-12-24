import { describe, expect, it } from "vitest";
import {
  addMonthsToYmd,
  computeLegalDocStatus,
  computeLetterArchiveStatus,
  defaultDocScopeForCategory,
  formatLetterNumber,
  formatYmdForSheet,
  parseSheetDateToYmd,
  resolveLetterTypeCode,
} from "./legal-docs";

describe("Penomoran Surat helpers", () => {
  it("memformat nomor surat sesuai standar Crustea", () => {
    expect(formatLetterNumber(1, "14", "2026-01-19")).toBe("001/14/CRUSTEA/I/2026");
    expect(formatLetterNumber(389, "3", "2026-12-24")).toBe("389/03/CRUSTEA/XII/2026");
  });

  it("mengenali kode jenis surat dan status arsip", () => {
    expect(resolveLetterTypeCode("Perjanjian Kerja (PK)")).toBe("14");
    expect(resolveLetterTypeCode("Perjanjian Kerahasiaan (NDA)")).toBe("18");
    expect(resolveLetterTypeCode("MOU")).toBe("16");

    expect(computeLetterArchiveStatus({ subject: "PKWT Ica", attachmentLabel: "PKWT", attachmentUrl: null }).status).toBe(
      "Lengkap",
    );
    expect(computeLetterArchiveStatus({ subject: "PKWT Ica", attachmentLabel: "", attachmentUrl: null }).status).toBe(
      "Belum Ada Lampiran",
    );
    expect(computeLetterArchiveStatus({ subject: "", attachmentLabel: "", attachmentUrl: null }).status).toBe(
      "Data Belum Lengkap",
    );
  });
});

describe("Tracker Dokumen Legal helpers", () => {
  it("menentukan folder tujuan HR vs Legal sesuai kategori", () => {
    expect(defaultDocScopeForCategory("PKWT")).toBe("hr");
    expect(defaultDocScopeForCategory("PKWTT")).toBe("hr");
    expect(defaultDocScopeForCategory("NDA Karyawan")).toBe("hr");
    expect(defaultDocScopeForCategory("Perjanjian Kerja Sama")).toBe("legal");
    expect(defaultDocScopeForCategory("MOU")).toBe("legal");
    expect(defaultDocScopeForCategory("BAST")).toBe("legal");
  });

  it("menghitung status kontrak, sisa hari, dan durasi bulan dengan benar", () => {
    expect(addMonthsToYmd("2026-01-01", 6)).toBe("2026-06-30");

    const active = computeLegalDocStatus(
      { startDate: "2026-01-01", endDate: "2027-06-16", stage: "Efektif", signatureStatus: "Kedua Pihak" },
      "2026-12-24",
    );
    expect(active.status).toBe("Aktif");
    expect(active.actionNeeded).toBe("-");

    const warning = computeLegalDocStatus(
      { startDate: "2026-01-01", endDate: "2027-01-10", stage: "Efektif", signatureStatus: "Kedua Pihak" },
      "2026-12-24",
    );
    expect(warning.status).toBe("Warning <30 Hari");

    const expired = computeLegalDocStatus(
      { startDate: "2024-08-01", endDate: "2025-07-30", stage: "Efektif", signatureStatus: "Kedua Pihak" },
      "2026-12-24",
    );
    expect(expired.status).toBe("Expired");
    expect(expired.actionNeeded).toBe("Expired: perpanjang/tutup");
  });

  it("mem-parse tanggal Google Sheets format Indonesia & Inggris", () => {
    expect(parseSheetDateToYmd("19 Jan 2026")).toBe("2026-01-19");
    expect(parseSheetDateToYmd("1 Agu 2024")).toBe("2024-08-01");
    expect(parseSheetDateToYmd("31 Des 2024")).toBe("2024-12-31");
    expect(parseSheetDateToYmd("17 Dec 2026")).toBe("2026-12-17");
    expect(parseSheetDateToYmd("2025-10-01")).toBe("2025-10-01");
    expect(parseSheetDateToYmd("blm di tanda tangani")).toBeNull();
    expect(formatYmdForSheet("2026-12-24")).toBe("24 Des 2026");
  });
});
