import { describe, expect, it } from "vitest";
import { jobdescPayload, jobdescTerms, matchesJobdesc } from "@/lib/jobdesc";

describe("jobdescPayload (isian editor -> RPC save_jobdesc)", () => {
  it("uraian kosong dibuang, spasi dirapikan, kata kunci kosong = null, urutan tetap", () => {
    expect(
      jobdescPayload([
        { item: "  Mengurus paten ", keywords: " paten, HKI " },
        { item: "   ", keywords: "dibuang" },
        { item: "Rekrutmen", keywords: "  " },
      ]),
    ).toEqual([
      { item: "Mengurus paten", keywords: "paten, HKI" },
      { item: "Rekrutmen", keywords: null },
    ]);
  });

  it("daftar kosong = kosong (semua jobdesc dihapus)", () => {
    expect(jobdescPayload([])).toEqual([]);
  });
});

describe("jobdescTerms & matchesJobdesc", () => {
  it("kata kunci dipakai bila diisi; bila kosong, kata >= 5 huruf dari uraian", () => {
    const terms = jobdescTerms([
      { item: "Mengurus paten", keywords: "paten, HKI" },
      { item: "Rekrutmen karyawan", keywords: null },
    ]);
    expect(terms).toEqual(["paten", "hki", "rekrutmen", "karyawan"]);
    expect(matchesJobdesc("Daftar HKI merek baru", terms)).toBe(true);
    expect(matchesJobdesc("Laporan pajak", terms)).toBe(false);
  });
});
