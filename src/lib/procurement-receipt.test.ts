import { describe, expect, it } from "vitest";
import { projectStockChoices, projectStockLabel, validStockQty } from "@/lib/procurement-receipt";

// Audit I-13 (migrasi 081): barang pengadaan masuk stok proyek.
const item = (id: string, project_id: string, kind: string, stage: string, number: string, sort = 0) => ({
  id,
  project_id,
  kind,
  name: `Bahan ${id}`,
  size: null,
  unit: "kg",
  sort,
  project: { number, name: `Proyek ${number}`, stage },
});

describe("projectStockChoices", () => {
  const raw = [
    item("a", "p1", "material", "execution", "AQ-2", 2),
    item("b", "p1", "material", "execution", "AQ-2", 1),
    item("c", "p2", "material", "execution", "AQ-1"),
    item("d", "p3", "material", "cancelled", "AQ-3"),
    item("e", "p2", "product", "execution", "AQ-1"),
  ];
  it("hanya bahan baku proyek yang belum batal", () => {
    expect(projectStockChoices(raw, null).map((c) => c.id)).toEqual(["c", "b", "a"]);
  });
  it("proyek pengajuan di paling atas", () => {
    expect(projectStockChoices(raw, "p1").map((c) => c.id)).toEqual(["b", "a", "c"]);
  });
  it("label memuat nomor proyek, nama, ukuran, satuan", () => {
    expect(projectStockLabel({ project_number: "PL-1", name: "Original", size: "50g", unit: "kg" })).toBe(
      "PL-1 · Original 50g (kg)",
    );
  });
});

describe("validStockQty (sama dengan round(…, 3) di database)", () => {
  it("lebih dari 0, maks. 3 desimal", () => {
    expect(validStockQty(250)).toBe(true);
    expect(validStockQty(0.125)).toBe(true);
    expect(validStockQty(0)).toBe(false);
    expect(validStockQty(-1)).toBe(false);
    expect(validStockQty(1.2345)).toBe(false);
    expect(validStockQty(Number.NaN)).toBe(false);
  });
});
