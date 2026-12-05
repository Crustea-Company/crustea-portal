import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canManageCustomers, customerKey, duplicateGroups, filterCustomers, toCustomerSummary } from "./customers";

describe("customerKey", () => {
  it("merapikan spasi dan huruf besar seperti customer_key() di database", () => {
    expect(customerKey("  PT  Mina   Jaya ")).toBe("pt mina jaya");
    expect(customerKey("")).toBeNull();
    expect(customerKey("   ")).toBeNull();
    expect(customerKey(null)).toBeNull();
  });

  it("rumus SQL di migrasi 089 sama (lower + regexp_replace spasi)", () => {
    const sql = readFileSync("migrations/089_daftar_pelanggan.sql", "utf8");
    expect(sql).toContain("nullif(lower(regexp_replace(btrim(coalesce(p, '')), '\\s+', ' ', 'g')), '')");
  });
});

describe("canManageCustomers", () => {
  const me = (dept_code: string | null, app_role: string) => ({ id: "x", dept_code, app_role });
  it("CMO, CEO, admin, TechOps, F&A boleh; staf lain tidak", () => {
    expect(canManageCustomers(me("BDS", "head"))).toBe(true);
    expect(canManageCustomers(me("MGT", "ceo"))).toBe(true);
    expect(canManageCustomers(me("CA", "admin"))).toBe(true);
    expect(canManageCustomers(me("TO", "staff"))).toBe(true);
    expect(canManageCustomers(me("FA", "staff"))).toBe(true);
    expect(canManageCustomers(me("BDS", "staff"))).toBe(false);
    expect(canManageCustomers(me("AQ", "head"))).toBe(false);
  });
});

describe("toCustomerSummary / filterCustomers / duplicateGroups", () => {
  const rows = [
    { id: "1", name: "PT. Mina Jaya", note: "Tambak Lamongan", leads: [{ count: 2 }], projects: [{ count: 0 }], shipments: [{ count: 1 }], assets: [] },
    { id: "2", name: "PT Mina Jaya", note: null, leads: [{ count: 1 }] },
    { id: "3", name: "Koperasi Udang Sejahtera", note: null },
  ].map((r) => toCustomerSummary(r as Record<string, unknown>));

  it("membaca hitungan embed PostgREST", () => {
    expect(rows[0]).toMatchObject({ leads: 2, projects: 0, shipments: 1, assets: 0 });
    expect(rows[2]).toMatchObject({ leads: 0, shipments: 0 });
  });

  it("mencari semua kata di nama atau catatan", () => {
    expect(filterCustomers(rows, "mina lamongan").map((c) => c.id)).toEqual(["1"]);
    expect(filterCustomers(rows, "MINA").map((c) => c.id)).toEqual(["1", "2"]);
    expect(filterCustomers(rows, "").length).toBe(3);
  });

  it("menandai nama yang sama setelah tanda baca dibuang", () => {
    expect(duplicateGroups(rows)).toEqual([["1", "2"]]);
  });
});
