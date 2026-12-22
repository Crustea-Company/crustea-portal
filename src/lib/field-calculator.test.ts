import { describe, expect, it } from "vitest";
import {
  buildProductRecommendations,
  calculateBudidaya,
  calculatePlts,
  defaultBudidayaInput,
  defaultPltsInput,
} from "./field-calculator";

describe("field-calculator", () => {
  it("menghitung simulasi budidaya sesuai rumus resmi crustea.id", () => {
    const res = calculateBudidaya({
      ...defaultBudidayaInput(),
      pond_count: 1,
      pond_area_m2: 300,
      stocking_density: 30,
      survival_rate_pct: 80,
      harvest_size_per_kg: 4,
      fcr: 1.25,
      cycle_months: 4,
      seed_price_rp: 350,
      feed_price_rp: 13500,
      monthly_electricity_rp: 450000,
      other_cost_rp: 0,
      sell_price_rp: 28000,
      aerator_choice: "brush",
    });

    expect(res.jumlah_tebar).toBe(9000);
    expect(res.jumlah_akhir).toBe(7200);
    expect(res.bobot_panen_kg).toBe(1800);
    expect(res.jumlah_pakan_kg).toBe(2250);
    expect(res.biaya_benih_rp).toBe(3150000);
    expect(res.biaya_pakan_rp).toBe(30375000);
    expect(res.biaya_listrik_total_rp).toBe(1800000);
    expect(res.total_pengeluaran_rp).toBe(35325000);
    expect(res.pendapatan_kotor_rp).toBe(50400000);
    expect(res.layak).toBe(true);
    // 1.800 kg / 1.200 kg per Brush Aerator -> pembulatan ke atas = 2 unit
    expect(res.total_aerator_units).toBe(2);
    expect(res.kebutuhan_oksigen_kg_per_jam).toBe(1.26);
  });

  it("menghitung simulasi PLTS on-grid dan membatasi modul berdasarkan luas atap", () => {
    const onGrid = calculatePlts({
      ...defaultPltsInput(),
      system_type: "on_grid",
      input_mode: "beban_watt",
      city_id: "jakarta",
      module_wp: 615,
      load_watt: 500,
      operating_hours_per_day: 16, // 8 kWh/hari -> 8 / (3.82 * 0.85) = 2.464 kWp -> 5 modul (3.075 kWp)
      roof_area_m2: null,
    });
    expect(onGrid.module_count).toBe(5);
    expect(onGrid.system_kwp).toBe(3.08);
    expect(onGrid.battery_kwh).toBe(0);
    expect(onGrid.capped_by_roof).toBe(false);

    // Luas atap terbatas 12 m² -> maks 12 / 5.58 = 2.15 kWp -> maks 3 modul 615 Wp
    const capped = calculatePlts({
      ...defaultPltsInput(),
      system_type: "on_grid",
      input_mode: "beban_watt",
      city_id: "jakarta",
      module_wp: 615,
      load_watt: 500,
      operating_hours_per_day: 16,
      roof_area_m2: 12,
    });
    expect(capped.capped_by_roof).toBe(true);
    expect(capped.module_count).toBe(3);
  });

  it("menghitung kebutuhan baterai untuk sistem PLTS hybrid/off-grid", () => {
    const hybrid = calculatePlts({
      ...defaultPltsInput(),
      system_type: "hybrid",
      input_mode: "beban_watt",
      load_watt: 1000,
      operating_hours_per_day: 12,
      backup_hours: 6,
    });
    expect(hybrid.battery_kwh).toBeGreaterThan(0);
    expect(hybrid.estimated_cost_rp).toBeGreaterThan(0);
  });

  it("menghasilkan rekomendasi produk otomatis termasuk aerator, PLTS, dan EBII IoT", () => {
    const budIn = { ...defaultBudidayaInput(), pond_count: 3, pond_area_m2: 500 };
    const bud = calculateBudidaya(budIn);
    const plts = calculatePlts({
      ...defaultPltsInput(),
      input_mode: "beban_watt",
      load_watt: bud.estimated_aerator_watt,
      operating_hours_per_day: 16,
    });
    const recs = buildProductRecommendations({
      budidaya: bud,
      budidayaInput: budIn,
      plts,
      catalog: [
        { id: "1", code: "EA-BRUSH", name: "Eco-Aerator Brush", price: 8500000 },
        { id: "2", code: "EBII-IOT", name: "EBII IoT Monitoring", price: 12000000 },
      ],
    });
    expect(recs.map((r) => r.category)).toEqual(["aerator", "plts", "iot"]);
    expect(recs[0].matchedProduct?.code).toBe("EA-BRUSH");
    expect(recs[2].matchedProduct?.code).toBe("EBII-IOT");
  });
});
