import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHARGE_KINDS,
  chargeInputOf,
  chargeOptions,
  chargeRow,
  chargeTxKind,
  chargeWhen,
  groupChargeProjects,
} from "@/lib/project-charge";

// Audit I-1 (migrasi 079): pengajuan dibebankan ke proyek + pos anggaran.
const P = "11111111-1111-4111-8111-111111111111";
const L = "22222222-2222-4222-8222-222222222222";

describe("chargeRow", () => {
  it("kosong = bukan biaya proyek", () => {
    expect(chargeRow(null)).toEqual({ project_id: null, budget_line_id: null });
    expect(chargeRow({ project_id: "", budget_line_id: "" })).toEqual({ project_id: null, budget_line_id: null });
  });
  it("pos tanpa proyek ditolak", () => {
    expect(chargeRow({ project_id: "", budget_line_id: L })).toHaveProperty("error");
  });
  it("proyek saja = di luar anggaran", () => {
    expect(chargeRow({ project_id: P, budget_line_id: "" })).toEqual({ project_id: P, budget_line_id: null });
  });
  it("proyek + pos", () => {
    expect(chargeRow({ project_id: P, budget_line_id: L })).toEqual({ project_id: P, budget_line_id: L });
  });
  it("id bukan uuid ditolak", () => {
    expect(chargeRow({ project_id: "x", budget_line_id: "" })).toHaveProperty("error");
    expect(chargeRow({ project_id: P, budget_line_id: "1; drop" })).toHaveProperty("error");
  });
});

describe("chargeInputOf", () => {
  it("mengembalikan isian form dari kolom", () => {
    expect(chargeInputOf({})).toEqual({ project_id: "", budget_line_id: "" });
    expect(chargeInputOf({ project_id: P, budget_line_id: L })).toEqual({ project_id: P, budget_line_id: L });
    expect(chargeInputOf({ project_id: null, budget_line_id: L })).toEqual({ project_id: "", budget_line_id: "" });
  });
});

describe("chargeTxKind (sama dengan record_request_project_cost)", () => {
  it("pos Capex = capex, selain itu biaya", () => {
    expect(chargeTxKind({ kind: "capex" })).toBe("capex");
    expect(chargeTxKind({ kind: "expense" })).toBe("expense");
    expect(chargeTxKind(null)).toBe("expense");
  });
});

describe("chargeWhen (audit I-9, migrasi 080)", () => {
  it("dinas masuk jurnal saat uang muka dicairkan / selesai, lainnya saat Dibayar", () => {
    expect(CHARGE_KINDS).toContain("travel");
    expect(chargeWhen("travel")).toContain("uang muka");
    expect(chargeWhen("payment")).toContain("Dibayar");
  });
});

describe("groupChargeProjects + chargeOptions", () => {
  const projects = groupChargeProjects(
    [
      { id: "a", number: "AQ-1", name: "Satu", stage: "execution" },
      { id: "b", number: null, name: "Dua", stage: "completed" },
      { id: "c", number: "GR-1", name: "Tiga", stage: "cancelled" },
    ],
    [
      { id: "l1", project_id: "a", kind: "expense", grp: "Opex", item: "Pakan", amount: "1500000" },
      { id: "l2", project_id: "a", kind: "income", grp: "Pendapatan", item: "Panen", amount: 9 },
      { id: "l3", project_id: "a", kind: "capex", grp: "Capex", item: "Kolam", amount: 2 },
    ],
  );
  it("pos pendapatan tidak bisa dipilih; angka teks jadi angka", () => {
    expect(projects[0].lines.map((l) => l.id)).toEqual(["l1", "l3"]);
    expect(projects[0].lines[0].amount).toBe(1500000);
    expect(projects[1]).toMatchObject({ number: "", closed: true, lines: [] });
  });
  it("proyek Selesai/Batal disembunyikan kecuali sudah dipilih", () => {
    expect(chargeOptions(projects, null).map((p) => p.id)).toEqual(["a"]);
    expect(chargeOptions(projects, "b").map((p) => p.id)).toEqual(["a", "b"]);
  });
});

describe("CHARGE_KINDS sama dengan request_charge_kinds() di migrasi terbaru", () => {
  it("daftar jenis sama", () => {
    const dir = join(process.cwd(), "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    let latest = "";
    for (const f of files) {
      const sql = readFileSync(join(dir, f), "utf8");
      if (sql.includes("function request_charge_kinds()")) latest = sql;
    }
    const m = /function request_charge_kinds\(\)[\s\S]*?select array\[([^\]]*)\]/.exec(latest);
    expect(m).not.toBeNull();
    const kinds = m![1].split(",").map((s) => s.trim().replace(/'/g, ""));
    expect([...kinds].sort()).toEqual([...CHARGE_KINDS].sort());
  });
});
