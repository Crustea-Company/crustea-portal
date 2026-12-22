import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { guideSteps } from "@/lib/guide";

// Membaca isi panduan langsung dari skrip pengisi (scripts/isi-panduan-aplikasi.mjs), jadi tes ini menjaga
// agar setiap <GuideBox code=... section=... /> di halaman benar-benar menemukan langkahnya.
const src = readFileSync(path.join(process.cwd(), "scripts", "isi-panduan-aplikasi.mjs"), "utf8");
const start = src.indexOf("const PROCEDURES = ") + "const PROCEDURES = ".length;
const end = src.indexOf("\n];", start) + 2;
const PROCEDURES = new Function(`return ${src.slice(start, end)}`)() as { code: string; body: string }[];
const bodyOf = (code: string) => PROCEDURES.find((p) => p.code === code)?.body ?? "";

// [kode, bagian]: samakan dengan <GuideBox> di src/app. Bagian kosong = bawaan ("Langkah…" atau bagian pertama).
const USES: [string, string | undefined][] = [
  ["APP-01", undefined], ["APP-02", undefined], ["APP-03", undefined], ["APP-04", undefined], ["APP-05", undefined],
  ["APP-06", undefined], ["APP-07", undefined], ["APP-08", undefined], ["APP-09", undefined],
  ["APP-10", "Stok"], ["APP-10", "Aset"], ["APP-11", undefined], ["APP-12", "Langkah klaim"],
  ["APP-14", undefined], ["APP-15", undefined], ["APP-16", undefined], ["APP-17", "Mengaktifkan"],
  ["APP-18", undefined], ["APP-18", "Target kuartal"], ["APP-19", undefined], ["APP-19", "Mengelola satu program"],
  ["APP-20", undefined], ["APP-21", undefined], ["APP-22", "Mencari dan membaca"],
  ["APP-23", "Mengirim masukan"], ["APP-23", "Papan komunitas"], ["APP-23", "Meninjau"],
  ["APP-24", undefined], ["APP-25", undefined],
  ["APP-26", "Menambah dan mengubah"], ["APP-26", "Menutup periode"], ["APP-26", "Tarif dinas"], ["APP-26", "Serah terima"],
  ["APP-27", "1. Isi gaji"], ["APP-27", "2. Rekap gaji"],
  ["APP-28", undefined],
];

describe("panduan aplikasi untuk kotak Cara mengisi", () => {
  it("kodenya unik", () => {
    const codes = PROCEDURES.map((p) => p.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
  it.each(USES)("%s (%s) punya langkah", (code, section) => {
    const r = guideSteps(bodyOf(code), { section });
    expect(r, `${code} ${section ?? ""}`).not.toBeNull();
    expect(r!.markdown.length).toBeGreaterThan(40);
    expect(r!.markdown).not.toContain("/prosedur/gambar/");
  });
});
