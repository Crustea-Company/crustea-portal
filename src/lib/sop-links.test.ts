import { describe, expect, it } from "vitest";
import { findProcedureFor } from "@/lib/sop-links";

const rows = [
  { id: "1", title: "Monitoring KPI", sop_code: null },
  { id: "2", title: "Permohonan pengadaan", sop_code: "SOP-TO-01" },
  { id: "3", title: "Penugasan Perjalanan Dinas", sop_code: null },
];

describe("findProcedureFor", () => {
  it("mencari menurut judul, tanpa peduli huruf besar", () => {
    expect(findProcedureFor(rows, "procurement")?.id).toBe("2");
    expect(findProcedureFor(rows, "travel")?.id).toBe("3");
  });
  it("null bila belum ada prosedurnya", () => {
    expect(findProcedureFor(rows.slice(0, 1), "travel")).toBeNull();
  });
  it("tidak salah menangkap kata 'koordinasi' sebagai SOP dinas", () => {
    const withWfa = [
      { id: "wfa", title: "SOP Aturan Koordinasi, Eskalasi & Komunikasi WFA", sop_code: "SOP-CA-01" },
      { id: "dinas", title: "SOP Perjalanan Dinas Karyawan", sop_code: "SOP-CA-05" },
    ];
    expect(findProcedureFor(withWfa, "travel")?.id).toBe("dinas");
    expect(findProcedureFor([withWfa[0]], "travel")).toBeNull();
  });
  it("memprioritaskan frasa 'perjalanan dinas' dibanding kata 'dinas' saja", () => {
    const mixed = [
      { id: "a", title: "Tata Tertib Pakaian Dinas Harian", sop_code: null },
      { id: "b", title: "Prosedur Perjalanan Dinas", sop_code: "SOP-CA-05" },
    ];
    expect(findProcedureFor(mixed, "travel")?.id).toBe("b");
  });
});
