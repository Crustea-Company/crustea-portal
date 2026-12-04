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
});
