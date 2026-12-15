import { describe, expect, it } from "vitest";
import { isLeadLocked, leadSlaStatus, stockCondition } from "@/lib/sales";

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

describe("leadSlaStatus (SLA 3 jam Quotation Finance)", () => {
  const start = "2026-12-15T02:00:00Z";
  it("masih di bawah 3 jam = belum overdue dan tampil sisa waktu", () => {
    const s = leadSlaStatus("quotation", start, Date.parse("2026-12-15T03:30:00Z"));
    expect(s?.overdue).toBe(false);
    expect(s?.label).toBe("SLA 3 jam · sisa 1j 30m");
  });
  it("lewat 3 jam = overdue", () => {
    const s = leadSlaStatus("quotation", start, Date.parse("2026-12-15T06:15:00Z"));
    expect(s?.overdue).toBe(true);
    expect(s?.label).toBe("Lewat SLA 3 jam (+1j 15m)");
  });
  it("tahap selain quotation = null", () => {
    expect(leadSlaStatus("won", start, Date.parse("2026-12-15T10:00:00Z"))).toBeNull();
  });
});
