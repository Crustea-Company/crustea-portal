import { describe, expect, it } from "vitest";
import { computeRab, emptyRab, type RabData } from "@/lib/aquaculture";

// Audit S-22: bonus & zakat hanya dari laba; saat rugi = 0 (sama dengan dashboard realisasi, profitReport).
function rab(revenue: number, opex: number): RabData {
  const d = emptyRab("p", "workshop", "Uji", "Lokasi");
  d.params = { bonus_pct: 10, zakat_pct: 2.5, investor_pct: 0, bep_unit: "" };
  d.opex = [{ desc: "Biaya", qty: 1, uom: "paket", volume: 1, price: opex, note: "" }];
  d.revenue = [{ commodity: "", desc: "Peserta", qty: 1, uom: "paket", price: revenue, note: "" }];
  return d;
}

describe("computeRab bonus & zakat", () => {
  it("laba: bonus 10% dan zakat 2,5% dari laba kotor", () => {
    const r = computeRab(rab(10_000_000, 6_000_000));
    expect(r.grossProfit).toBe(4_000_000);
    expect(r.bonus).toBe(400_000);
    expect(r.zakat).toBe(100_000);
    expect(r.netProfit).toBe(3_500_000);
  });

  it("rugi: bonus & zakat 0, rugi bersih = rugi kotor (tidak tampak lebih kecil)", () => {
    const r = computeRab(rab(6_000_000, 10_000_000));
    expect(r.grossProfit).toBe(-4_000_000);
    expect(r.bonus).toBe(0);
    expect(r.zakat).toBe(0);
    expect(r.netProfit).toBe(-4_000_000);
  });
});
