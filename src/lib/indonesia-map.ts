// Proyeksi geografis sederhana & data pulau/provinsi Indonesia untuk Peta Sebaran Survei.
// Menggunakan koordinat asli (lintang, bujur) agar pin lokasi dari Google Maps mendarat akurat di peta.

import type { FieldSurveyLocation } from "./field-survey";

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 390;

const LON_MIN = 94.5;
const LON_MAX = 141.5;
const LAT_MAX = 6.5;
const LAT_MIN = -11.5;

export type IslandRegion =
  | "sumatera"
  | "jawa"
  | "bali_nusra"
  | "kalimantan"
  | "sulawesi"
  | "maluku_papua";

export const ISLAND_REGIONS: Record<IslandRegion, string> = {
  sumatera: "Sumatera",
  jawa: "Jawa",
  bali_nusra: "Bali & Nusra",
  kalimantan: "Kalimantan",
  sulawesi: "Sulawesi",
  maluku_papua: "Maluku & Papua",
};

export function projectIndonesia(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng - LON_MIN) / (LON_MAX - LON_MIN)) * MAP_WIDTH;
  const y = ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * MAP_HEIGHT;
  return {
    x: Number(Math.max(8, Math.min(MAP_WIDTH - 8, x)).toFixed(1)),
    y: Number(Math.max(8, Math.min(MAP_HEIGHT - 8, y)).toFixed(1)),
  };
}

export function polygonPointsToSvg(coords: readonly (readonly [number, number])[]): string {
  return coords
    .map(([lat, lng]) => {
      const { x, y } = projectIndonesia(lat, lng);
      return `${x},${y}`;
    })
    .join(" ");
}

// Koordinat titik tengah & wilayah pulau untuk seluruh 38 provinsi Indonesia
export const PROVINCE_META: Record<string, { lat: number; lng: number; region: IslandRegion }> = {
  Aceh: { lat: 4.69, lng: 96.75, region: "sumatera" },
  "Sumatera Utara": { lat: 2.11, lng: 99.54, region: "sumatera" },
  "Sumatera Barat": { lat: -0.74, lng: 100.8, region: "sumatera" },
  Riau: { lat: 0.29, lng: 101.71, region: "sumatera" },
  "Kepulauan Riau": { lat: 0.92, lng: 104.45, region: "sumatera" },
  Jambi: { lat: -1.61, lng: 103.61, region: "sumatera" },
  "Sumatera Selatan": { lat: -3.32, lng: 104.91, region: "sumatera" },
  "Kepulauan Bangka Belitung": { lat: -2.44, lng: 106.44, region: "sumatera" },
  Bengkulu: { lat: -3.58, lng: 102.35, region: "sumatera" },
  Lampung: { lat: -4.85, lng: 105.03, region: "sumatera" },
  "DKI Jakarta": { lat: -6.21, lng: 106.85, region: "jawa" },
  Banten: { lat: -6.4, lng: 106.06, region: "jawa" },
  "Jawa Barat": { lat: -6.91, lng: 107.61, region: "jawa" },
  "Jawa Tengah": { lat: -7.15, lng: 110.14, region: "jawa" },
  "DI Yogyakarta": { lat: -7.8, lng: 110.37, region: "jawa" },
  "Jawa Timur": { lat: -7.54, lng: 112.23, region: "jawa" },
  Bali: { lat: -8.41, lng: 115.19, region: "bali_nusra" },
  "Nusa Tenggara Barat": { lat: -8.65, lng: 117.36, region: "bali_nusra" },
  "Nusa Tenggara Timur": { lat: -8.66, lng: 121.08, region: "bali_nusra" },
  "Kalimantan Barat": { lat: -0.28, lng: 111.47, region: "kalimantan" },
  "Kalimantan Tengah": { lat: -1.68, lng: 113.38, region: "kalimantan" },
  "Kalimantan Selatan": { lat: -3.09, lng: 115.28, region: "kalimantan" },
  "Kalimantan Timur": { lat: 0.54, lng: 116.42, region: "kalimantan" },
  "Kalimantan Utara": { lat: 3.07, lng: 116.04, region: "kalimantan" },
  "Sulawesi Utara": { lat: 1.47, lng: 124.84, region: "sulawesi" },
  Gorontalo: { lat: 0.54, lng: 123.06, region: "sulawesi" },
  "Sulawesi Tengah": { lat: -1.43, lng: 121.45, region: "sulawesi" },
  "Sulawesi Barat": { lat: -2.84, lng: 119.23, region: "sulawesi" },
  "Sulawesi Selatan": { lat: -4.14, lng: 119.95, region: "sulawesi" },
  "Sulawesi Tenggara": { lat: -4.14, lng: 122.17, region: "sulawesi" },
  Maluku: { lat: -3.24, lng: 130.15, region: "maluku_papua" },
  "Maluku Utara": { lat: 1.57, lng: 127.81, region: "maluku_papua" },
  "Papua Barat": { lat: -1.34, lng: 133.17, region: "maluku_papua" },
  "Papua Barat Daya": { lat: -1.0, lng: 131.5, region: "maluku_papua" },
  Papua: { lat: -2.59, lng: 138.08, region: "maluku_papua" },
  "Papua Tengah": { lat: -3.7, lng: 136.3, region: "maluku_papua" },
  "Papua Pegunungan": { lat: -4.1, lng: 139.0, region: "maluku_papua" },
  "Papua Selatan": { lat: -7.5, lng: 139.6, region: "maluku_papua" },
};

// Garis besar pulau-pulau utama Indonesia dalam koordinat geografis [lat, lng]
export const INDONESIA_ISLANDS: readonly {
  id: string;
  label: string;
  region: IslandRegion;
  coords: readonly (readonly [number, number])[];
}[] = [
  {
    id: "sumatera",
    label: "Sumatera",
    region: "sumatera",
    coords: [
      [5.55, 95.32],
      [5.18, 97.14],
      [3.6, 98.8],
      [2.05, 100.2],
      [1.1, 102.4],
      [-0.8, 103.8],
      [-2.3, 105.0],
      [-4.2, 105.9],
      [-5.9, 105.7],
      [-5.4, 104.2],
      [-3.8, 102.2],
      [-1.5, 100.4],
      [0.6, 99.1],
      [2.6, 97.7],
      [4.2, 96.1],
    ],
  },
  {
    id: "bangka",
    label: "Bangka",
    region: "sumatera",
    coords: [
      [-1.5, 105.7],
      [-1.8, 106.2],
      [-3.0, 106.6],
      [-2.8, 105.9],
      [-2.1, 105.2],
    ],
  },
  {
    id: "belitung",
    label: "Belitung",
    region: "sumatera",
    coords: [
      [-2.55, 107.65],
      [-2.8, 108.25],
      [-3.25, 108.05],
      [-3.05, 107.55],
    ],
  },
  {
    id: "jawa",
    label: "Jawa",
    region: "jawa",
    coords: [
      [-6.1, 105.85],
      [-6.05, 106.8],
      [-6.3, 108.4],
      [-6.85, 109.6],
      [-6.7, 110.9],
      [-6.9, 112.6],
      [-7.7, 114.4],
      [-8.6, 114.3],
      [-8.35, 112.4],
      [-8.05, 110.4],
      [-7.75, 108.6],
      [-7.3, 106.4],
      [-6.8, 105.3],
    ],
  },
  {
    id: "madura",
    label: "Madura",
    region: "jawa",
    coords: [
      [-6.9, 112.75],
      [-6.95, 114.05],
      [-7.25, 113.85],
      [-7.2, 112.75],
    ],
  },
  {
    id: "bali",
    label: "Bali",
    region: "bali_nusra",
    coords: [
      [-8.1, 114.5],
      [-8.2, 115.6],
      [-8.75, 115.5],
      [-8.6, 114.6],
    ],
  },
  {
    id: "lombok",
    label: "Lombok",
    region: "bali_nusra",
    coords: [
      [-8.25, 116.1],
      [-8.35, 116.7],
      [-8.9, 116.5],
      [-8.8, 115.95],
    ],
  },
  {
    id: "sumbawa",
    label: "Sumbawa",
    region: "bali_nusra",
    coords: [
      [-8.3, 116.9],
      [-8.25, 119.0],
      [-9.0, 118.8],
      [-9.05, 116.85],
    ],
  },
  {
    id: "flores",
    label: "Flores",
    region: "bali_nusra",
    coords: [
      [-8.35, 119.9],
      [-8.2, 122.9],
      [-8.8, 122.7],
      [-8.85, 120.1],
    ],
  },
  {
    id: "sumba",
    label: "Sumba",
    region: "bali_nusra",
    coords: [
      [-9.35, 119.0],
      [-9.6, 120.7],
      [-10.2, 120.4],
      [-9.85, 119.1],
    ],
  },
  {
    id: "timor",
    label: "Timor",
    region: "bali_nusra",
    coords: [
      [-9.1, 124.2],
      [-8.9, 125.0],
      [-9.7, 124.8],
      [-10.35, 123.5],
      [-9.9, 123.5],
    ],
  },
  {
    id: "kalimantan",
    label: "Kalimantan",
    region: "kalimantan",
    coords: [
      [1.8, 109.2],
      [1.4, 111.5],
      [3.2, 115.2],
      [4.2, 117.7],
      [1.1, 118.9],
      [-1.0, 117.2],
      [-3.4, 116.2],
      [-4.1, 114.6],
      [-3.1, 111.5],
      [-2.9, 110.2],
      [-0.8, 109.2],
    ],
  },
  {
    id: "sulawesi",
    label: "Sulawesi",
    region: "sulawesi",
    coords: [
      [1.55, 125.1],
      [0.5, 123.2],
      [0.7, 120.8],
      [-1.2, 120.1],
      [-1.5, 121.8],
      [-0.8, 123.4],
      [-1.9, 121.6],
      [-3.7, 122.6],
      [-4.9, 122.4],
      [-4.6, 121.4],
      [-3.1, 120.4],
      [-5.6, 120.3],
      [-5.6, 119.4],
      [-3.5, 118.8],
      [-0.6, 119.6],
      [1.2, 120.9],
      [1.2, 123.7],
    ],
  },
  {
    id: "halmahera",
    label: "Halmahera",
    region: "maluku_papua",
    coords: [
      [2.1, 127.8],
      [1.3, 128.7],
      [0.3, 128.0],
      [-0.8, 128.1],
      [0.3, 127.4],
    ],
  },
  {
    id: "seram",
    label: "Seram",
    region: "maluku_papua",
    coords: [
      [-2.85, 128.0],
      [-3.05, 130.8],
      [-3.65, 130.6],
      [-3.45, 128.1],
    ],
  },
  {
    id: "buru",
    label: "Buru",
    region: "maluku_papua",
    coords: [
      [-3.1, 126.1],
      [-3.25, 127.1],
      [-3.8, 126.9],
      [-3.6, 126.0],
    ],
  },
  {
    id: "papua",
    label: "Papua",
    region: "maluku_papua",
    coords: [
      [-0.8, 131.1],
      [-0.9, 133.9],
      [-2.5, 134.5],
      [-1.8, 136.5],
      [-2.6, 140.9],
      [-9.1, 141.0],
      [-8.2, 138.8],
      [-6.5, 138.2],
      [-4.6, 135.2],
      [-3.3, 132.5],
      [-2.3, 132.0],
      [-1.7, 131.0],
    ],
  },
];

export type ResolvedLocationPin = {
  location: FieldSurveyLocation;
  x: number;
  y: number;
  exactCoords: boolean;
  region: IslandRegion;
};

export function regionOfProvince(province: string): IslandRegion {
  return PROVINCE_META[province]?.region ?? "jawa";
}

// Konversi daftar lokasi menjadi titik pin SVG.
// Jika lokasi belum punya lat/lng, otomatis jatuh ke titik tengah provinsinya (dengan sedikit geseran agar tidak bertumpuk).
export function resolveSurveyPins(locations: FieldSurveyLocation[]): ResolvedLocationPin[] {
  const provinceFallbackCount = new Map<string, number>();

  return locations.map((loc) => {
    const meta = PROVINCE_META[loc.province] ?? { lat: -7.15, lng: 110.14, region: "jawa" as IslandRegion };
    if (loc.latitude != null && loc.longitude != null) {
      const { x, y } = projectIndonesia(loc.latitude, loc.longitude);
      return { location: loc, x, y, exactCoords: true, region: meta.region };
    }

    const idx = provinceFallbackCount.get(loc.province) ?? 0;
    provinceFallbackCount.set(loc.province, idx + 1);
    const angle = idx * 2.39996; // sudut emas agar pin tersebar rapi melingkar
    const radius = idx === 0 ? 0 : Math.min(18, 6 + idx * 3);
    const base = projectIndonesia(meta.lat, meta.lng);
    return {
      location: loc,
      x: Number(Math.max(12, Math.min(MAP_WIDTH - 12, base.x + Math.cos(angle) * radius)).toFixed(1)),
      y: Number(Math.max(12, Math.min(MAP_HEIGHT - 12, base.y + Math.sin(angle) * radius)).toFixed(1)),
      exactCoords: false,
      region: meta.region,
    };
  });
}
