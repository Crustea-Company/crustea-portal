// Tipe data, konstanta, panduan pertanyaan lapangan, dan helper murni
// untuk modul Survei & Lapangan (Aquaculture & Tech/Ops).
// Aman diimpor baik di Server Component maupun Client Component.

export const SURVEY_LOCATION_STATUSES = {
  new_survey: "Baru Survei",
  potential: "Potensial",
  follow_up: "Perlu Follow-up",
  converted: "Jadi Proyek / Klien",
  inactive: "Belum Cocok / Arsip",
} as const;

export type SurveyLocationStatus = keyof typeof SURVEY_LOCATION_STATUSES;

export const SURVEY_LOCATION_STATUS_COLORS: Record<SurveyLocationStatus, string> = {
  new_survey: "bg-slate-100 text-slate-700 border-slate-200",
  potential: "bg-brand-50 text-brand-800 border-brand-200",
  follow_up: "bg-amber-50 text-amber-800 border-amber-200",
  converted: "bg-emerald-50 text-emerald-800 border-emerald-200",
  inactive: "bg-slate-100 text-slate-500 border-slate-200",
};

export const SURVEY_PURPOSES = {
  initial_survey: "Survei Awal / Baseline",
  technical_audit: "Audit Teknis & Listrik",
  follow_up: "Kunjungan Follow-up",
  installation_check: "Cek Pra-Instalasi",
  other: "Kunjungan Lainnya",
} as const;

export type SurveyPurpose = keyof typeof SURVEY_PURPOSES;

export const SURVEY_COMMODITIES = [
  "Udang Vaname",
  "Udang Windu",
  "Ikan Nila",
  "Ikan Bandeng",
  "Ikan Lele",
  "Ikan Patin",
  "Ikan Gurame",
  "Ikan Kakap / Kerapu",
  "Polikultur / Campuran",
  "Lainnya",
] as const;

export const CULTIVATION_TYPES = {
  pembesaran: "Pembesaran",
  pendederan: "Pendederan",
  pembenihan: "Pembenihan",
} as const;

export type CultivationType = keyof typeof CULTIVATION_TYPES;

export const CULTIVATION_SYSTEMS = {
  tradisional: "Tradisional",
  tradisional_plus: "Tradisional Plus",
  semi_intensif: "Semi-Intensif",
  intensif: "Intensif",
  super_intensif: "Super Intensif",
  bioflok_ras: "Bioflok / RAS",
} as const;

export type CultivationSystem = keyof typeof CULTIVATION_SYSTEMS;

export const POWER_SOURCES = {
  pln: "PLN",
  genset: "Genset",
  pln_genset: "PLN + Genset",
  plts: "Sudah ada PLTS",
  belum_ada: "Belum ada listrik",
} as const;

export type PowerSource = keyof typeof POWER_SOURCES;

export const PLN_VA_OPTIONS = [
  "900 VA",
  "1.300 VA",
  "2.200 VA",
  "3.500 VA",
  "4.400 VA",
  "5.500 VA",
  "6.600 VA",
  "7.700 VA",
  "10.600 VA",
  "11.000 VA",
  "13.200 VA",
  "23.000 VA",
  "33.000 VA",
  "41.500 VA",
  "53.000 VA",
  "Lainnya",
] as const;

export const PLN_TARIFF_GROUPS = [
  "R-1 900 VA RTM",
  "R-1 1.300–2.200 VA",
  "R-2 / R-3",
  "B-2",
  "B-3 / I-3 (LWBP)",
  "I-4",
  "P-1",
  "Layanan khusus",
] as const;

export const PLN_PHASES = {
  auto: "Otomatis / Belum cek",
  "1_phase": "1 Fase",
  "3_phase": "3 Fase",
} as const;

export type PlnPhase = keyof typeof PLN_PHASES;

export const ROOF_OR_LAND_TYPES = {
  genteng: "Atap Genteng",
  metal: "Atap Metal",
  beton: "Atap Beton / Dak",
  spandek: "Atap Spandek",
  lahan_terbuka: "Lahan Terbuka (Ground Mount)",
} as const;

export type RoofOrLandType = keyof typeof ROOF_OR_LAND_TYPES;

export const INTERNET_SIGNALS = {
  kuat: "Kuat (4G/WiFi stabil)",
  sedang: "Sedang (kadang putus)",
  lemah: "Lemah (hanya titik tertentu)",
  tidak_ada: "Tidak ada sinyal",
} as const;

export type InternetSignal = keyof typeof INTERNET_SIGNALS;

export const PLTS_SYSTEM_TYPES = {
  on_grid: "On-grid (terhubung PLN, tanpa baterai)",
  hybrid: "Hybrid (PLN + baterai cadangan)",
  off_grid: "Off-grid (mandiri baterai, tanpa PLN)",
} as const;

export type PltsSystemType = keyof typeof PLTS_SYSTEM_TYPES;

// 38 Provinsi Indonesia (dipakai untuk filter wilayah & peta di Tahap 3)
export const INDONESIA_PROVINCES = [
  "Aceh",
  "Sumatera Utara",
  "Sumatera Barat",
  "Riau",
  "Kepulauan Riau",
  "Jambi",
  "Sumatera Selatan",
  "Kepulauan Bangka Belitung",
  "Bengkulu",
  "Lampung",
  "DKI Jakarta",
  "Banten",
  "Jawa Barat",
  "Jawa Tengah",
  "DI Yogyakarta",
  "Jawa Timur",
  "Bali",
  "Nusa Tenggara Barat",
  "Nusa Tenggara Timur",
  "Kalimantan Barat",
  "Kalimantan Tengah",
  "Kalimantan Selatan",
  "Kalimantan Timur",
  "Kalimantan Utara",
  "Sulawesi Utara",
  "Gorontalo",
  "Sulawesi Tengah",
  "Sulawesi Barat",
  "Sulawesi Selatan",
  "Sulawesi Tenggara",
  "Maluku",
  "Maluku Utara",
  "Papua Barat",
  "Papua Barat Daya",
  "Papua",
  "Papua Tengah",
  "Papua Pegunungan",
  "Papua Selatan",
] as const;

// Panduan pertanyaan terstruktur untuk tim lintas divisi saat turun ke tambak:
// - Tim Tech/Ops (mis. Yuli) membaca panduan Aqua agar tidak lupa mencatat data budidaya.
// - Tim Aquaculture (mis. Silvi) membaca panduan Tech agar siap saat ditanya kebutuhan watt & PLTS.
export const AQUA_FIELD_GUIDE: readonly string[] = [
  "Komoditas apa yang dibudidayakan saat ini, dan apakah pembesaran, pendederan, atau pembenihan?",
  "Berapa jumlah kolam aktif, luas rata-rata per kolam (m²), dan kedalaman airnya?",
  "Berapa padat tebar (ekor/m²), target size panen (ekor/kg), SR (%), FCR, dan lama 1 siklus (bulan)?",
  "Dari mana sumber airnya (laut, payau, sungai, sumur) dan berapa pH, DO, salinitas, serta suhu saat dicek?",
  "Apa kendala paling sering dialami petambak (DO drop malam hari, kematian mendadak, biaya listrik/pakan tinggi)?",
];

export const TECH_FIELD_GUIDE: readonly string[] = [
  "Sumber listrik tambak saat ini apa (PLN, genset, atau belum ada)? Berapa daya terpasang (VA) dan 1 fase atau 3 fase?",
  "Berapa rata-rata tagihan listrik (atau biaya BBM genset) per bulan saat siklus berjalan?",
  "Saat ini memakai kincir/aerator jenis apa, berapa unit, daya berapa watt per unit, dan nyala berapa jam per hari?",
  "Apakah tersedia atap (genteng/spandek/beton) atau lahan terbuka tanpa bayangan pohon untuk panel surya? Kira-kira berapa m²?",
  "Bagaimana sinyal internet/seluler di area kolam (penting jika akan dipasang EBII IoT monitoring)?",
];

export type AquaBaseline = {
  commodity?: string | null;
  cultivation_type?: CultivationType | null;
  cultivation_system?: CultivationSystem | null;
  pond_count?: number | null;
  pond_area_m2?: number | null;
  pond_depth_m?: number | null;
  stocking_density?: number | null;
  survival_rate_pct?: number | null;
  harvest_size_per_kg?: number | null;
  fcr?: number | null;
  cycle_months?: number | null;
  water_source?: string | null;
  water_ph?: number | null;
  water_do_mg_l?: number | null;
  water_salinity_ppt?: number | null;
  water_temp_c?: number | null;
  main_challenges?: string | null;
  aqua_notes?: string | null;
};

export type TechBaseline = {
  power_source?: PowerSource | null;
  pln_va?: string | null;
  pln_tariff_group?: string | null;
  pln_phase?: PlnPhase | null;
  monthly_bill_rp?: number | null;
  existing_aerator_type?: string | null;
  existing_aerator_count?: number | null;
  existing_aerator_watt?: number | null;
  operating_hours_per_day?: number | null;
  roof_or_land_type?: RoofOrLandType | null;
  available_area_m2?: number | null;
  internet_signal?: InternetSignal | null;
  plts_system_type?: PltsSystemType | null;
  tech_notes?: string | null;
};

export type FieldSurveyLocation = {
  id: string;
  name: string;
  owner_name: string | null;
  owner_phone: string | null;
  province: string;
  regency: string | null;
  district_village: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  maps_url: string | null;
  status: SurveyLocationStatus;
  primary_commodity: string | null;
  customer_id: string | null;
  project_id: string | null;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type FieldSurveyRecord = {
  id: string;
  location_id: string;
  survey_date: string;
  surveyor_id: string | null;
  surveyor_names: string | null;
  purpose: SurveyPurpose;
  summary: string | null;
  aqua_baseline: AquaBaseline;
  tech_baseline: TechBaseline;
  calc_result: Record<string, unknown>;
  follow_up_action: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  surveyor?: { full_name: string } | null;
};

export type SurveyLocationInput = {
  name: string;
  owner_name: string;
  owner_phone: string;
  province: string;
  regency: string;
  district_village: string;
  address: string;
  latitude: string;
  longitude: string;
  maps_url: string;
  status: SurveyLocationStatus;
  primary_commodity: string;
  customer_id?: string;
  project_id?: string;
  notes: string;
};

export type FieldSurveyInput = {
  location_id: string;
  survey_date: string;
  surveyor_id: string;
  surveyor_names: string;
  purpose: SurveyPurpose;
  summary: string;
  follow_up_action: string;
  aqua_baseline: AquaBaseline;
  tech_baseline: TechBaseline;
};

export function isSurveyLocationStatus(v: string): v is SurveyLocationStatus {
  return Object.prototype.hasOwnProperty.call(SURVEY_LOCATION_STATUSES, v);
}

export function isSurveyPurpose(v: string): v is SurveyPurpose {
  return Object.prototype.hasOwnProperty.call(SURVEY_PURPOSES, v);
}

function toFiniteNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.trim().replace(",", ".");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toCleanText(v: unknown, maxLen: number): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export function normalizeAquaBaseline(raw: unknown): AquaBaseline {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const cType = typeof obj.cultivation_type === "string" && obj.cultivation_type in CULTIVATION_TYPES
    ? (obj.cultivation_type as CultivationType)
    : null;
  const cSys = typeof obj.cultivation_system === "string" && obj.cultivation_system in CULTIVATION_SYSTEMS
    ? (obj.cultivation_system as CultivationSystem)
    : null;
  return {
    commodity: toCleanText(obj.commodity, 80),
    cultivation_type: cType,
    cultivation_system: cSys,
    pond_count: toFiniteNumber(obj.pond_count),
    pond_area_m2: toFiniteNumber(obj.pond_area_m2),
    pond_depth_m: toFiniteNumber(obj.pond_depth_m),
    stocking_density: toFiniteNumber(obj.stocking_density),
    survival_rate_pct: toFiniteNumber(obj.survival_rate_pct),
    harvest_size_per_kg: toFiniteNumber(obj.harvest_size_per_kg),
    fcr: toFiniteNumber(obj.fcr),
    cycle_months: toFiniteNumber(obj.cycle_months),
    water_source: toCleanText(obj.water_source, 120),
    water_ph: toFiniteNumber(obj.water_ph),
    water_do_mg_l: toFiniteNumber(obj.water_do_mg_l),
    water_salinity_ppt: toFiniteNumber(obj.water_salinity_ppt),
    water_temp_c: toFiniteNumber(obj.water_temp_c),
    main_challenges: toCleanText(obj.main_challenges, 1200),
    aqua_notes: toCleanText(obj.aqua_notes, 1500),
  };
}

export function normalizeTechBaseline(raw: unknown): TechBaseline {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const pSrc = typeof obj.power_source === "string" && obj.power_source in POWER_SOURCES
    ? (obj.power_source as PowerSource)
    : null;
  const phase = typeof obj.pln_phase === "string" && obj.pln_phase in PLN_PHASES
    ? (obj.pln_phase as PlnPhase)
    : null;
  const roof = typeof obj.roof_or_land_type === "string" && obj.roof_or_land_type in ROOF_OR_LAND_TYPES
    ? (obj.roof_or_land_type as RoofOrLandType)
    : null;
  const sig = typeof obj.internet_signal === "string" && obj.internet_signal in INTERNET_SIGNALS
    ? (obj.internet_signal as InternetSignal)
    : null;
  const plts = typeof obj.plts_system_type === "string" && obj.plts_system_type in PLTS_SYSTEM_TYPES
    ? (obj.plts_system_type as PltsSystemType)
    : null;
  return {
    power_source: pSrc,
    pln_va: toCleanText(obj.pln_va, 40),
    pln_tariff_group: toCleanText(obj.pln_tariff_group, 60),
    pln_phase: phase,
    monthly_bill_rp: toFiniteNumber(obj.monthly_bill_rp),
    existing_aerator_type: toCleanText(obj.existing_aerator_type, 120),
    existing_aerator_count: toFiniteNumber(obj.existing_aerator_count),
    existing_aerator_watt: toFiniteNumber(obj.existing_aerator_watt),
    operating_hours_per_day: toFiniteNumber(obj.operating_hours_per_day),
    roof_or_land_type: roof,
    available_area_m2: toFiniteNumber(obj.available_area_m2),
    internet_signal: sig,
    plts_system_type: plts,
    tech_notes: toCleanText(obj.tech_notes, 1500),
  };
}

// Ekstrak koordinat lintang/bujur dari tautan Google Maps standar
// (mis. https://www.google.com/maps/@-6.9821,110.4091,15z atau ?q=-6.9821,110.4091).
export function extractCoordsFromMapsUrl(url: string): { lat: number; lng: number } | null {
  const clean = url.trim();
  if (!clean) return null;
  const patterns = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|query)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  ];
  for (const re of patterns) {
    const m = clean.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -11.5 && lat <= 6.5 && lng >= 94.5 && lng <= 141.5) {
        return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      }
    }
  }
  return null;
}

export function isValidIndonesiaCoords(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -11.5 && lat <= 6.5 && lng >= 94.5 && lng <= 141.5;
}

export function buildGoogleMapsLink(loc: Pick<FieldSurveyLocation, "maps_url" | "latitude" | "longitude" | "name" | "regency" | "province">): string | null {
  if (loc.maps_url) return loc.maps_url;
  if (loc.latitude != null && loc.longitude != null) {
    return `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`;
  }
  const q = [loc.name, loc.regency, loc.province].filter(Boolean).join(", ");
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

export function summarizeExistingPowerWatt(tech: TechBaseline): number | null {
  const count = tech.existing_aerator_count ?? 0;
  const watt = tech.existing_aerator_watt ?? 0;
  if (count > 0 && watt > 0) return Math.round(count * watt);
  return null;
}
