import { describe, expect, it } from "vitest";
import { isLeadLocked, stockCondition } from "@/lib/sales";

// Audit S-15: kunci produk/nilai berlaku setelah closing, juga setelah Gagal lalu Buka lagi (closed_on tetap ada).
describe("isLeadLocked", () => {
  it("sebelum closing dan belum pernah closing = tidak terkunci", () => {
    expect(isLeadLocked({ stage: "negotiation", closed_on: null })).toBe(false);
    expect(isLeadLocked({ stage: "lost", closed_on: null })).toBe(false);
  });

  it("Closing ke atas = terkunci", () => {
    expect(isLeadLocked({ stage: "won", closed_on: "2026-11-01" })).toBe(true);
    expect(isLeadLocked({ stage: "paid", closed_on: "2026-11-01" })).toBe(true);
  });

  it("pernah closing lalu Gagal / dibuka lagi = tetap terkunci", () => {
    expect(isLeadLocked({ stage: "lost", closed_on: "2026-11-01" })).toBe(true);
    expect(isLeadLocked({ stage: "lead", closed_on: "2026-11-01" })).toBe(true);
  });
});

// Audit S-13: stok minus tetap ditandai di daftar Stok.
describe("stockCondition", () => {
  const item = { min_qty: 2 } as Parameters<typeof stockCondition>[0]["item"];
  it("stok minus = label Minus, perlu perhatian", () => {
    expect(stockCondition({ item, onHand: -3, demand: 0 } as Parameters<typeof stockCondition>[0])).toMatchObject({
      label: "Minus",
      attention: true,
    });
  });
});
