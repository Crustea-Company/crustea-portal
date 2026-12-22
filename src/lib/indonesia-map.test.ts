import { describe, expect, it } from "vitest";
import { INDONESIA_PROVINCES, type FieldSurveyLocation } from "./field-survey";
import { MAP_HEIGHT, MAP_WIDTH, PROVINCE_META, projectIndonesia, resolveSurveyPins } from "./indonesia-map";

function makeLoc(overrides: Partial<FieldSurveyLocation>): FieldSurveyLocation {
  return {
    id: "loc-1",
    name: "Tambak Uji",
    owner_name: null,
    owner_phone: null,
    province: "Jawa Tengah",
    regency: "Semarang",
    district_village: null,
    address: null,
    latitude: null,
    longitude: null,
    maps_url: null,
    status: "new_survey",
    primary_commodity: "Udang Vaname",
    customer_id: null,
    project_id: null,
    notes: null,
    created_by: null,
    updated_by: null,
    created_at: "2026-12-22T00:00:00Z",
    updated_at: "2026-12-22T00:00:00Z",
    ...overrides,
  };
}

describe("indonesia-map", () => {
  it("memiliki titik tengah untuk seluruh 38 provinsi Indonesia", () => {
    for (const prov of INDONESIA_PROVINCES) {
      expect(PROVINCE_META[prov]).toBeDefined();
    }
  });

  it("memproyeksikan koordinat Indonesia ke dalam batas kanvas SVG", () => {
    const semarang = projectIndonesia(-6.98, 110.41);
    const jayapura = projectIndonesia(-2.59, 140.67);
    expect(semarang.x).toBeGreaterThan(0);
    expect(semarang.x).toBeLessThan(jayapura.x);
    expect(jayapura.x).toBeLessThanOrEqual(MAP_WIDTH);
    expect(semarang.y).toBeGreaterThan(0);
    expect(semarang.y).toBeLessThanOrEqual(MAP_HEIGHT);
  });

  it("memakai koordinat presisi bila ada dan fallback provinsi bila kosong", () => {
    const pins = resolveSurveyPins([
      makeLoc({ id: "a", latitude: -6.98, longitude: 110.41 }),
      makeLoc({ id: "b", province: "Jawa Tengah" }),
      makeLoc({ id: "c", province: "Jawa Tengah" }),
    ]);
    expect(pins[0].exactCoords).toBe(true);
    expect(pins[1].exactCoords).toBe(false);
    expect(pins[2].exactCoords).toBe(false);
    // Dua lokasi fallback di provinsi yang sama tidak bertumpuk persis
    expect(pins[1].x !== pins[2].x || pins[1].y !== pins[2].y).toBe(true);
  });
});
