// Mesin hitung Kalkulator Budidaya, Kalkulator PLTS, dan Rekomendasi Produk Crustea.
// Mengacu pada rumus resmi:
// - https://crustea.id/layanan/kalkulator-budidaya
// - https://crustea.id/layanan/kalkulator-plts
// Aman diimpor baik di Server Component maupun Client Component.

import type { AquaBaseline, PltsSystemType, TechBaseline } from "./field-survey";

// ---------- 1. Kalkulator Budidaya ----------

export type AeratorChoice = "auto" | "mini" | "brush";

export type BudidayaCalcInput = {
  commodity: string;
  cultivation_type: "pembesaran" | "pendederan" | "pembenihan";
  pond_count: number;
  pond_area_m2: number;
  stocking_density: number; // ekor/m²
  survival_rate_pct: number; // %
  harvest_size_per_kg: number; // ekor/kg
  fcr: number;
  cycle_months: number;
  seed_price_rp: number; // Rp/ekor
  feed_price_rp: number; // Rp/kg
  monthly_electricity_rp: number; // Rp/bulan
  other_cost_rp: number; // Rp/siklus
  sell_price_rp: number; // Rp/kg
  aerator_choice: AeratorChoice;
};

export type BudidayaCalcResult = {
  total_area_m2: number;
  jumlah_tebar: number;
  jumlah_akhir: number;
  bobot_panen_kg: number;
  bobot_per_kolam_kg: number;
  jumlah_pakan_kg: number;
  biaya_benih_rp: number;
  biaya_pakan_rp: number;
  biaya_listrik_total_rp: number;
  total_pengeluaran_rp: number;
  pendapatan_kotor_rp: number;
  pendapatan_bersih_rp: number;
  rc_ratio: number;
  layak: boolean;
  kebutuhan_oksigen_kg_per_jam: number;
  recommended_aerator_kind: "mini" | "brush";
  recommended_aerator_label: string;
  aerator_capacity_kg: number;
  aerator_watt_per_unit: number;
  aerator_per_kolam: number;
  total_aerator_units: number;
  estimated_aerator_watt: number;
};

export const AERATOR_SPECS = {
  mini: {
    label: "Eco-Aerator Mini",
    capacity_kg: 357.14, // Acuan biomassa resmi crustea.id
    watt_per_unit: 180, // Estimasi daya per unit untuk jembatan ke PLTS
    description: "Cocok untuk kolam skala kecil / pembesaran nila (acuan biomassa 357,14 kg/unit).",
  },
  brush: {
    label: "Eco-Aerator Brush",
    capacity_kg: 1200, // Acuan biomassa minimum 1.200–1.300 kg/unit
    watt_per_unit: 370, // Estimasi daya per unit (~0,5 HP) untuk jembatan ke PLTS
    description: "Cocok untuk pembesaran skala menengah–besar (acuan biomassa 1.200–1.300 kg/unit).",
  },
} as const;

export const COMMODITY_PRESETS: Record<string, Partial<BudidayaCalcInput>> = {
  "Ikan Nila": {
    commodity: "Ikan Nila",
    cultivation_type: "pembesaran",
    pond_area_m2: 300,
    stocking_density: 30,
    survival_rate_pct: 80,
    harvest_size_per_kg: 4,
    fcr: 1.25,
    cycle_months: 4,
    seed_price_rp: 350,
    feed_price_rp: 13500,
    monthly_electricity_rp: 450000,
    other_cost_rp: 1500000,
    sell_price_rp: 28000,
  },
  "Udang Vaname": {
    commodity: "Udang Vaname",
    cultivation_type: "pembesaran",
    pond_area_m2: 1000,
    stocking_density: 80,
    survival_rate_pct: 80,
    harvest_size_per_kg: 50,
    fcr: 1.4,
    cycle_months: 3.5,
    seed_price_rp: 55,
    feed_price_rp: 16500,
    monthly_electricity_rp: 1800000,
    other_cost_rp: 4000000,
    sell_price_rp: 72000,
  },
  "Ikan Bandeng": {
    commodity: "Ikan Bandeng",
    cultivation_type: "pembesaran",
    pond_area_m2: 2000,
    stocking_density: 5,
    survival_rate_pct: 85,
    harvest_size_per_kg: 4,
    fcr: 1.5,
    cycle_months: 4.5,
    seed_price_rp: 250,
    feed_price_rp: 11500,
    monthly_electricity_rp: 600000,
    other_cost_rp: 1500000,
    sell_price_rp: 26000,
  },
  "Ikan Lele": {
    commodity: "Ikan Lele",
    cultivation_type: "pembesaran",
    pond_area_m2: 50,
    stocking_density: 100,
    survival_rate_pct: 85,
    harvest_size_per_kg: 8,
    fcr: 1.1,
    cycle_months: 3,
    seed_price_rp: 250,
    feed_price_rp: 12500,
    monthly_electricity_rp: 250000,
    other_cost_rp: 500000,
    sell_price_rp: 22000,
  },
};

export function defaultBudidayaInput(): BudidayaCalcInput {
  return {
    commodity: "Ikan Nila",
    cultivation_type: "pembesaran",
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
    other_cost_rp: 1500000,
    sell_price_rp: 28000,
    aerator_choice: "auto",
  };
}

export function calculateBudidaya(input: BudidayaCalcInput): BudidayaCalcResult {
  const pondCount = Math.max(1, Math.round(input.pond_count || 1));
  const pondArea = Math.max(0, input.pond_area_m2 || 0);
  const density = Math.max(0, input.stocking_density || 0);
  const sr = Math.min(100, Math.max(0, input.survival_rate_pct || 0));
  const sizePerKg = Math.max(0.01, input.harvest_size_per_kg || 1);
  const fcr = Math.max(0, input.fcr || 0);
  const months = Math.max(0, input.cycle_months || 0);

  const totalArea = pondCount * pondArea;
  const jumlahTebar = totalArea * density;
  const jumlahAkhir = jumlahTebar * (sr / 100);
  const bobotPanenKg = jumlahAkhir / sizePerKg;
  const bobotPerKolamKg = bobotPanenKg / pondCount;
  const jumlahPakanKg = fcr * bobotPanenKg;

  const biayaBenih = Math.round((input.seed_price_rp || 0) * jumlahTebar);
  const biayaPakan = Math.round((input.feed_price_rp || 0) * jumlahPakanKg);
  const biayaListrikTotal = Math.round((input.monthly_electricity_rp || 0) * months);
  const otherCost = Math.round(input.other_cost_rp || 0);
  const totalPengeluaran = biayaBenih + biayaPakan + biayaListrikTotal + otherCost;

  const pendapatanKotor = Math.round((input.sell_price_rp || 0) * bobotPanenKg);
  const pendapatanBersih = pendapatanKotor - totalPengeluaran;
  const rcRatio = totalPengeluaran > 0 ? pendapatanKotor / totalPengeluaran : 0;

  // Acuan kebutuhan oksigen resmi crustea.id: 700 mg O2 / kg biomassa / jam
  const kebutuhanOksigenKgPerJam = (bobotPanenKg * 700) / 1_000_000;

  // Pilih jenis aerator: jika 'auto', kolam kecil (biomassa per kolam <= 600 kg) pakai Mini, lebih besar pakai Brush
  const kind: "mini" | "brush" =
    input.aerator_choice === "auto"
      ? bobotPerKolamKg <= 600
        ? "mini"
        : "brush"
      : input.aerator_choice;
  const spec = AERATOR_SPECS[kind];

  const aeratorPerKolam = bobotPerKolamKg > 0 ? Math.max(1, Math.ceil(bobotPerKolamKg / spec.capacity_kg)) : 0;
  const totalAeratorUnits = aeratorPerKolam * pondCount;
  const estimatedAeratorWatt = totalAeratorUnits * spec.watt_per_unit;

  return {
    total_area_m2: Number(totalArea.toFixed(2)),
    jumlah_tebar: Math.round(jumlahTebar),
    jumlah_akhir: Math.round(jumlahAkhir),
    bobot_panen_kg: Number(bobotPanenKg.toFixed(2)),
    bobot_per_kolam_kg: Number(bobotPerKolamKg.toFixed(2)),
    jumlah_pakan_kg: Number(jumlahPakanKg.toFixed(2)),
    biaya_benih_rp: biayaBenih,
    biaya_pakan_rp: biayaPakan,
    biaya_listrik_total_rp: biayaListrikTotal,
    total_pengeluaran_rp: totalPengeluaran,
    pendapatan_kotor_rp: pendapatanKotor,
    pendapatan_bersih_rp: pendapatanBersih,
    rc_ratio: Number(rcRatio.toFixed(2)),
    layak: rcRatio >= 1,
    kebutuhan_oksigen_kg_per_jam: Number(kebutuhanOksigenKgPerJam.toFixed(3)),
    recommended_aerator_kind: kind,
    recommended_aerator_label: spec.label,
    aerator_capacity_kg: spec.capacity_kg,
    aerator_watt_per_unit: spec.watt_per_unit,
    aerator_per_kolam: aeratorPerKolam,
    total_aerator_units: totalAeratorUnits,
    estimated_aerator_watt: estimatedAeratorWatt,
  };
}

// ---------- 2. Kalkulator PLTS ----------

export type PltsCityPsh = {
  id: string;
  label: string;
  province: string;
  psh: number;
};

// Nilai PSH resmi dari https://crustea.id/layanan/kalkulator-plts + tambahan wilayah tambak utama
export const PLTS_CITIES: readonly PltsCityPsh[] = [
  { id: "jakarta", label: "DKI Jakarta — Jakarta", province: "DKI Jakarta", psh: 3.82 },
  { id: "bogor", label: "Jawa Barat — Bogor", province: "Jawa Barat", psh: 3.78 },
  { id: "bekasi", label: "Jawa Barat — Bekasi", province: "Jawa Barat", psh: 3.85 },
  { id: "tangerang", label: "Banten — Tangerang", province: "Banten", psh: 3.88 },
  { id: "bandung", label: "Jawa Barat — Bandung", province: "Jawa Barat", psh: 4.1 },
  { id: "semarang", label: "Jawa Tengah — Semarang", province: "Jawa Tengah", psh: 4.25 },
  { id: "yogyakarta", label: "DI Yogyakarta — Yogyakarta", province: "DI Yogyakarta", psh: 4.32 },
  { id: "surabaya", label: "Jawa Timur — Surabaya", province: "Jawa Timur", psh: 4.45 },
  { id: "malang", label: "Jawa Timur — Malang", province: "Jawa Timur", psh: 4.3 },
  { id: "denpasar", label: "Bali — Denpasar", province: "Bali", psh: 4.65 },
  { id: "lampung", label: "Lampung — Bandar Lampung", province: "Lampung", psh: 4.15 },
  { id: "makassar", label: "Sulawesi Selatan — Makassar", province: "Sulawesi Selatan", psh: 4.5 },
  { id: "medan", label: "Sumatera Utara — Medan", province: "Sumatera Utara", psh: 3.95 },
  { id: "banjarmasin", label: "Kalimantan Selatan — Banjarmasin", province: "Kalimantan Selatan", psh: 4.1 },
  { id: "mataram", label: "Nusa Tenggara Barat — Mataram", province: "Nusa Tenggara Barat", psh: 4.75 },
  { id: "kupang", label: "Nusa Tenggara Timur — Kupang", province: "Nusa Tenggara Timur", psh: 5.1 },
];

export const PLTS_MODULE_WP_OPTIONS = [300, 450, 550, 615, 660, 720] as const;

export const PLTS_TARIFF_RATES: Record<string, number> = {
  "R-1 900 VA RTM": 1352,
  "R-1 1.300–2.200 VA": 1444.7,
  "R-2 / R-3": 1699.53,
  "B-2": 1444.7,
  "B-3 / I-3 (LWBP)": 1114.74,
  "I-4": 996.74,
  "P-1": 1699.53,
  "Layanan khusus": 1644.52,
};

export type PltsInputMode = "tagihan" | "beban_watt";

export type PltsCalcInput = {
  system_type: PltsSystemType;
  input_mode: PltsInputMode;
  city_id: string;
  custom_psh: number | null;
  module_wp: number;
  tariff_group: string;
  pln_va: string;
  monthly_bill_rp: number;
  target_saving_pct: number;
  load_watt: number;
  operating_hours_per_day: number;
  backup_hours: number; // untuk Hybrid / Off-grid
  phase: "auto" | "1_phase" | "3_phase";
  roof_type: string;
  roof_area_m2: number | null; // batas 5,58 m²/kWp bila diisi
};

export type PltsCalcResult = {
  system_type: PltsSystemType;
  psh: number;
  pr: number;
  daily_energy_kwh: number;
  module_wp: number;
  module_count: number;
  capped_by_roof: boolean;
  system_kwp: number;
  required_area_m2: number;
  phase_label: string;
  battery_kwh: number; // 0 untuk On-grid
  monthly_production_kwh: number;
  monthly_saving_rp: number;
  estimated_cost_rp: number;
  payback_years: number | null;
  co2_avoided_kg_per_year: number;
};

const AREA_PER_KWP_M2 = 5.58; // Acuan resmi crustea.id
const CO2_KG_PER_KWH = 0.6; // Kalibrasi dengan hasil resmi crustea.id (2,46 kWp Jakarta -> ~1.751 kg/tahun)

export function defaultPltsInput(): PltsCalcInput {
  return {
    system_type: "on_grid",
    input_mode: "tagihan",
    city_id: "semarang",
    custom_psh: null,
    module_wp: 615,
    tariff_group: "R-1 1.300–2.200 VA",
    pln_va: "3.500 VA",
    monthly_bill_rp: 1000000,
    target_saving_pct: 80,
    load_watt: 740,
    operating_hours_per_day: 16,
    backup_hours: 8,
    phase: "auto",
    roof_type: "spandek",
    roof_area_m2: null,
  };
}

function parsePlnVaNumber(plnVa: string): number {
  const digits = plnVa.replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
}

export function calculatePlts(input: PltsCalcInput): PltsCalcResult {
  const city = PLTS_CITIES.find((c) => c.id === input.city_id) ?? PLTS_CITIES[5]; // default Semarang
  const psh = input.custom_psh && input.custom_psh > 0 ? input.custom_psh : city.psh;
  const pr = input.system_type === "off_grid" ? 0.75 : 0.85;
  const moduleWp = Math.max(100, input.module_wp || 615);
  const tariffRate = PLTS_TARIFF_RATES[input.tariff_group] ?? 1444.7;

  let dailyEnergyKwh = 0;
  if (input.input_mode === "beban_watt") {
    dailyEnergyKwh = (Math.max(0, input.load_watt || 0) * Math.max(0, input.operating_hours_per_day || 0)) / 1000;
  } else {
    const savingPct = Math.min(100, Math.max(5, input.target_saving_pct || 100));
    const monthlyKwhNeed = Math.max(0, input.monthly_bill_rp || 0) / tariffRate;
    dailyEnergyKwh = (monthlyKwhNeed / 30) * (savingPct / 100);
  }

  const rawKwp = psh * pr > 0 ? dailyEnergyKwh / (psh * pr) : 0;
  let moduleCount = rawKwp > 0 ? Math.max(1, Math.ceil((rawKwp * 1000) / moduleWp)) : 0;
  let cappedByRoof = false;

  if (input.roof_area_m2 && input.roof_area_m2 > 0 && moduleCount > 0) {
    const maxKwpByRoof = input.roof_area_m2 / AREA_PER_KWP_M2;
    const maxModules = Math.max(1, Math.floor((maxKwpByRoof * 1000) / moduleWp));
    if (moduleCount > maxModules) {
      moduleCount = maxModules;
      cappedByRoof = true;
    }
  }

  const systemKwp = Number(((moduleCount * moduleWp) / 1000).toFixed(2));
  const requiredAreaM2 = Number((systemKwp * AREA_PER_KWP_M2).toFixed(1));
  const monthlyProductionKwh = systemKwp * psh * pr * 30;
  const rawMonthlySaving = monthlyProductionKwh * tariffRate;
  const monthlySavingRp =
    input.input_mode === "tagihan" && input.monthly_bill_rp > 0
      ? Math.round(Math.min(rawMonthlySaving, input.monthly_bill_rp))
      : Math.round(rawMonthlySaving);

  // Kebutuhan baterai (kWh) untuk Hybrid & Off-grid (DoD 80%, efisiensi inverter 90%)
  let batteryKwh = 0;
  if (input.system_type !== "on_grid" && systemKwp > 0) {
    const backupHours = Math.max(1, input.backup_hours || (input.system_type === "off_grid" ? 12 : 6));
    const hourlyKwh =
      input.input_mode === "beban_watt" && input.load_watt > 0
        ? input.load_watt / 1000
        : dailyEnergyKwh / 24;
    batteryKwh = Number(((hourlyKwh * backupHours) / (0.8 * 0.9)).toFixed(1));
  }

  // Estimasi biaya sistem (Rp) — On-grid dikalibrasi dengan crustea.id (Rp 15,5 jt/kWp)
  const costPerKwp =
    input.system_type === "on_grid"
      ? 15_500_000
      : input.system_type === "hybrid"
        ? 19_500_000
        : 21_500_000;
  const batteryCostPerKwh = 4_500_000;
  const estimatedCostRp = Math.round(systemKwp * costPerKwp + batteryKwh * batteryCostPerKwh);

  const paybackYears =
    monthlySavingRp > 0 && estimatedCostRp > 0
      ? Number((estimatedCostRp / (monthlySavingRp * 12)).toFixed(1))
      : null;

  const co2AvoidedKgPerYear = Math.round(monthlyProductionKwh * 12 * CO2_KG_PER_KWH);

  const vaNum = parsePlnVaNumber(input.pln_va);
  const phaseLabel =
    input.phase === "1_phase"
      ? "1 Fase"
      : input.phase === "3_phase"
        ? "3 Fase"
        : systemKwp > 5 || vaNum >= 13200
          ? "3 Fase"
          : "1 Fase";

  return {
    system_type: input.system_type,
    psh,
    pr,
    daily_energy_kwh: Number(dailyEnergyKwh.toFixed(2)),
    module_wp: moduleWp,
    module_count: moduleCount,
    capped_by_roof: cappedByRoof,
    system_kwp: systemKwp,
    required_area_m2: requiredAreaM2,
    phase_label: phaseLabel,
    battery_kwh: batteryKwh,
    monthly_production_kwh: Math.round(monthlyProductionKwh),
    monthly_saving_rp: monthlySavingRp,
    estimated_cost_rp: estimatedCostRp,
    payback_years: paybackYears,
    co2_avoided_kg_per_year: co2AvoidedKgPerYear,
  };
}

// ---------- 3. Rekomendasi Produk Otomatis ----------

export type CatalogProductLite = {
  id: string;
  code: string;
  name: string;
  price: number;
};

export type ProductRecommendation = {
  category: "aerator" | "plts" | "iot";
  title: string;
  quantityLabel: string;
  reason: string;
  matchedProduct?: CatalogProductLite | null;
  estimatedSubtotalRp?: number | null;
};

function findCatalogProduct(products: CatalogProductLite[], keywords: string[]): CatalogProductLite | null {
  for (const kw of keywords) {
    const found = products.find((p) => `${p.code} ${p.name}`.toLowerCase().includes(kw));
    if (found) return found;
  }
  return null;
}

export function buildProductRecommendations(params: {
  budidaya: BudidayaCalcResult | null;
  budidayaInput?: BudidayaCalcInput | null;
  plts: PltsCalcResult | null;
  catalog: CatalogProductLite[];
  internetSignal?: string | null;
}): ProductRecommendation[] {
  const recs: ProductRecommendation[] = [];

  if (params.budidaya && params.budidaya.total_aerator_units > 0) {
    const isMini = params.budidaya.recommended_aerator_kind === "mini";
    const matched = findCatalogProduct(
      params.catalog,
      isMini ? ["mini aerator", "aerator mini", "eco-aerator mini"] : ["brush aerator", "aerator brush", "eco-aerator"],
    );
    recs.push({
      category: "aerator",
      title: params.budidaya.recommended_aerator_label,
      quantityLabel: `${params.budidaya.total_aerator_units} unit (${params.budidaya.aerator_per_kolam}/kolam)`,
      reason: `Estimasi biomassa ${params.budidaya.bobot_panen_kg.toLocaleString("id-ID")} kg (${params.budidaya.kebutuhan_oksigen_kg_per_jam} kg O₂/jam), beban listrik ±${params.budidaya.estimated_aerator_watt.toLocaleString("id-ID")} W.`,
      matchedProduct: matched,
      estimatedSubtotalRp: matched ? matched.price * params.budidaya.total_aerator_units : null,
    });
  }

  if (params.plts && params.plts.system_kwp > 0) {
    const matched = findCatalogProduct(params.catalog, ["plts", "solar", "smart energy", "panel surya"]);
    const typeLabel =
      params.plts.system_type === "on_grid"
        ? "On-grid"
        : params.plts.system_type === "hybrid"
          ? "Hybrid"
          : "Off-grid";
    const batNote = params.plts.battery_kwh > 0 ? ` + baterai ~${params.plts.battery_kwh} kWh` : "";
    recs.push({
      category: "plts",
      title: `Paket PLTS ${typeLabel} ${params.plts.system_kwp} kWp`,
      quantityLabel: `${params.plts.module_count} modul × ${params.plts.module_wp} Wp (${params.plts.phase_label})`,
      reason: `Estimasi penghematan Rp ${params.plts.monthly_saving_rp.toLocaleString("id-ID")}/bulan, butuh area ±${params.plts.required_area_m2} m²${batNote}.`,
      matchedProduct: matched,
      estimatedSubtotalRp: params.plts.estimated_cost_rp,
    });
  }

  const pondCount = params.budidayaInput?.pond_count ?? 0;
  const totalBiomass = params.budidaya?.bobot_panen_kg ?? 0;
  if (pondCount >= 2 || totalBiomass >= 1000) {
    const matched = findCatalogProduct(params.catalog, ["ebii", "iot", "monitoring", "sensor"]);
    const units = Math.max(1, Math.ceil(pondCount / 2));
    const signalWarn =
      params.internetSignal === "lemah" || params.internetSignal === "tidak_ada"
        ? " Catatan: sinyal internet lokasi lemah/belum ada, perlu penguat sinyal."
        : "";
    recs.push({
      category: "iot",
      title: "EBII IoT Water Quality Monitoring",
      quantityLabel: `${units} unit (pantau pH, DO, salinitas, suhu)`,
      reason: `Skala budidaya ${pondCount || 1} kolam (${totalBiomass.toLocaleString("id-ID")} kg) disarankan memakai pemantauan kualitas air otomatis.${signalWarn}`,
      matchedProduct: matched,
      estimatedSubtotalRp: matched ? matched.price * units : null,
    });
  }

  return recs;
}

// ---------- 4. Helper Isi Otomatis Kalkulator dari Baseline Survei ----------

export function buildInputsFromSurvey(params: {
  aqua: AquaBaseline;
  tech: TechBaseline;
  province?: string | null;
}): { budidaya: BudidayaCalcInput; plts: PltsCalcInput } {
  const baseBud = defaultBudidayaInput();
  const preset = params.aqua.commodity ? COMMODITY_PRESETS[params.aqua.commodity] : undefined;

  const budidaya: BudidayaCalcInput = {
    ...baseBud,
    ...(preset ?? {}),
    commodity: params.aqua.commodity || baseBud.commodity,
    cultivation_type: params.aqua.cultivation_type || preset?.cultivation_type || baseBud.cultivation_type,
    pond_count: params.aqua.pond_count ?? baseBud.pond_count,
    pond_area_m2: params.aqua.pond_area_m2 ?? preset?.pond_area_m2 ?? baseBud.pond_area_m2,
    stocking_density: params.aqua.stocking_density ?? preset?.stocking_density ?? baseBud.stocking_density,
    survival_rate_pct: params.aqua.survival_rate_pct ?? preset?.survival_rate_pct ?? baseBud.survival_rate_pct,
    harvest_size_per_kg: params.aqua.harvest_size_per_kg ?? preset?.harvest_size_per_kg ?? baseBud.harvest_size_per_kg,
    fcr: params.aqua.fcr ?? preset?.fcr ?? baseBud.fcr,
    cycle_months: params.aqua.cycle_months ?? preset?.cycle_months ?? baseBud.cycle_months,
    monthly_electricity_rp:
      params.tech.monthly_bill_rp ?? preset?.monthly_electricity_rp ?? baseBud.monthly_electricity_rp,
  };

  const basePlts = defaultPltsInput();
  const matchedCity = params.province
    ? PLTS_CITIES.find((c) => c.province.toLowerCase() === params.province!.toLowerCase())
    : undefined;

  const existingWatt =
    params.tech.existing_aerator_count && params.tech.existing_aerator_watt
      ? params.tech.existing_aerator_count * params.tech.existing_aerator_watt
      : null;

  const plts: PltsCalcInput = {
    ...basePlts,
    system_type: params.tech.plts_system_type || basePlts.system_type,
    input_mode: params.tech.monthly_bill_rp ? "tagihan" : existingWatt ? "beban_watt" : basePlts.input_mode,
    city_id: matchedCity?.id ?? basePlts.city_id,
    tariff_group:
      params.tech.pln_tariff_group && params.tech.pln_tariff_group in PLTS_TARIFF_RATES
        ? params.tech.pln_tariff_group
        : basePlts.tariff_group,
    pln_va: params.tech.pln_va || basePlts.pln_va,
    monthly_bill_rp: params.tech.monthly_bill_rp ?? basePlts.monthly_bill_rp,
    load_watt: existingWatt ?? basePlts.load_watt,
    operating_hours_per_day: params.tech.operating_hours_per_day ?? basePlts.operating_hours_per_day,
    phase: params.tech.pln_phase || basePlts.phase,
    roof_type: params.tech.roof_or_land_type || basePlts.roof_type,
    roof_area_m2: params.tech.available_area_m2 ?? null,
  };

  return { budidaya, plts };
}
