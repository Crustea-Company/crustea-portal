import { describe, expect, it } from "vitest";
import { matchBudgetLine, type BudgetRef } from "./project-ledger-xlsx";

const budget: BudgetRef[] = [
  { id: "a", kind: "expense", grp: "Modal kerja", item: "Pakan" },
  { id: "b", kind: "capex", grp: "Capex", item: "Mini aerator" },
  { id: "c", kind: "expense", grp: "Modal kerja", item: "Listrik" },
  { id: "d", kind: "expense", grp: "Opex", item: "Listrik" }, // nama sama di dua kelompok
  { id: "e", kind: "income", grp: "Pendapatan", item: "Udang" },
];

describe("matchBudgetLine", () => {
  it("cocok dengan format Export 'Kelompok · Item' (abaikan huruf besar/spasi)", () => {
    expect(matchBudgetLine("Modal kerja · Pakan", "expense", budget).id).toBe("a");
    expect(matchBudgetLine("modal kerja · pakan", "expense", budget).id).toBe("a");
  });
  it("cocok dengan nama item saja bila hanya satu pos", () => {
    expect(matchBudgetLine("Mini Aerator", "capex", budget).id).toBe("b");
  });
  it("nama item ganda tanpa kelompok tidak ditebak", () => {
    expect(matchBudgetLine("Listrik", "expense", budget)).toEqual({ id: null, reason: "unknown" });
    expect(matchBudgetLine("Opex · Listrik", "expense", budget).id).toBe("d");
  });
  it("jenis berbeda tidak ditautkan (biaya ke pos capex)", () => {
    expect(matchBudgetLine("Capex · Mini aerator", "expense", budget)).toEqual({ id: null, reason: "kind" });
  });
  it("kosong / 'Di luar anggaran' / modal masuk = tanpa pos, tanpa peringatan", () => {
    expect(matchBudgetLine("", "expense", budget)).toEqual({ id: null });
    expect(matchBudgetLine("Di luar anggaran", "expense", budget)).toEqual({ id: null });
    expect(matchBudgetLine("Modal kerja · Pakan", "capital_in", budget)).toEqual({ id: null, reason: "kind" });
  });
  it("nama tidak dikenal", () => {
    expect(matchBudgetLine("Pos yang tidak ada", "expense", budget)).toEqual({ id: null, reason: "unknown" });
  });
});
