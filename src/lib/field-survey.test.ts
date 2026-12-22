import { describe, expect, it } from "vitest";
import {
  buildGoogleMapsLink,
  extractCoordsFromMapsUrl,
  isValidIndonesiaCoords,
  normalizeAquaBaseline,
  normalizeTechBaseline,
  summarizeExistingPowerWatt,
} from "./field-survey";

describe("field-survey helpers", () => {
  it("mengekstrak koordinat Indonesia dari format link peta", () => {
    expect(extractCoordsFromMapsUrl("https://example.test/maps/@-6.982145,110.409123,15z")).toEqual({
      lat: -6.982145,
      lng: 110.409123,
    });
    expect(extractCoordsFromMapsUrl("https://example.test/maps?q=-7.257472,112.752090")).toEqual({
      lat: -7.257472,
      lng: 112.75209,
    });
    expect(extractCoordsFromMapsUrl("https://example.test/maps/place/Tambak/data=!3d-6.5123!4d108.3456")).toEqual({
      lat: -6.5123,
      lng: 108.3456,
    });
    // Di luar wilayah Indonesia ditolak
    expect(extractCoordsFromMapsUrl("https://example.test/maps/@35.6762,139.6503,12z")).toBeNull();
  });

  it("memvalidasi koordinat wilayah Indonesia", () => {
    expect(isValidIndonesiaCoords(-6.98, 110.41)).toBe(true);
    expect(isValidIndonesiaCoords(5.55, 95.32)).toBe(true);
    expect(isValidIndonesiaCoords(-12.5, 110.41)).toBe(false);
    expect(isValidIndonesiaCoords(-6.98, 150.0)).toBe(false);
  });

  it("menormalisasi baseline budidaya dan listrik dengan aman", () => {
    const aqua = normalizeAquaBaseline({
      commodity: "  Udang Vaname ",
      cultivation_type: "pembesaran",
      cultivation_system: "intensif",
      pond_count: "4",
      pond_area_m2: "1000",
      stocking_density: "100",
      water_ph: "7,8",
    });
    expect(aqua.commodity).toBe("Udang Vaname");
    expect(aqua.cultivation_type).toBe("pembesaran");
    expect(aqua.pond_count).toBe(4);
    expect(aqua.water_ph).toBe(7.8);

    const tech = normalizeTechBaseline({
      power_source: "pln",
      pln_va: "10.600 VA",
      existing_aerator_count: 6,
      existing_aerator_watt: 750,
      operating_hours_per_day: 16,
    });
    expect(tech.power_source).toBe("pln");
    expect(summarizeExistingPowerWatt(tech)).toBe(4500);
  });

  it("membangun link peta dari link asli atau koordinat", () => {
    expect(
      buildGoogleMapsLink({
        maps_url: "https://example.test/pin-tambak",
        latitude: null,
        longitude: null,
        name: "Tambak A",
        regency: "Demak",
        province: "Jawa Tengah",
      }),
    ).toBe("https://example.test/pin-tambak");

    const fromCoords = buildGoogleMapsLink({
      maps_url: null,
      latitude: -6.89,
      longitude: 110.64,
      name: "Tambak A",
      regency: "Demak",
      province: "Jawa Tengah",
    });
    expect(fromCoords).toContain("-6.89,110.64");
  });
});
