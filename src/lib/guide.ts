// Kotak "Cara mengisi" (components/GuideBox.tsx): langkah-langkah diambil dari isi prosedur panduan (APP-xx) di database,
// jadi panduan tidak pernah ditulis dua kali. Fungsi di sini murni (tanpa database) supaya bisa diuji.
import { stripGuideImages } from "@/lib/procedure-images";
import { normalizeText } from "@/lib/search";

export const GUIDE_MAX_STEPS = 6;

// Bagian prosedur yang bukan langkah mengisi; dilewati saat memilih bagian bawaan.
const NOT_STEPS = ["tujuan", "siapa", "aturan penting", "kalau ada masalah", "kata kunci", "alur status"];

type Section = { heading: string; lines: string[] };

function sectionsOf(body: string): Section[] {
  const out: Section[] = [];
  let cur: Section | null = null;
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const h = /^#{2,3}\s+(.+?)\s*$/.exec(line);
    if (h) {
      cur = { heading: h[1], lines: [] };
      out.push(cur);
    } else if (/^Kata kunci:/i.test(line)) {
      cur = null;
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  return out;
}

/** Bagian yang dipakai: yang judulnya diawali `section` (bila diberikan), selain itu "Langkah…", selain itu bagian pertama yang bukan aturan/masalah. */
export function pickGuideSection(body: string, section?: string): Section | null {
  const all = sectionsOf(body);
  const norm = (s: string) => normalizeText(s.replace(/^\d+\.\s*/, ""));
  if (section) {
    const want = norm(section);
    return all.find((s) => norm(s.heading).startsWith(want)) ?? null;
  }
  return (
    all.find((s) => norm(s.heading).startsWith("langkah")) ??
    all.find((s) => !NOT_STEPS.some((n) => norm(s.heading).startsWith(n))) ??
    null
  );
}

const ITEM = /^(\d+\.|[-*])\s+/;

/**
 * Markdown singkat untuk kotak panduan: paling banyak `max` butir teratas dari bagian yang dipilih
 * (butir bersarang ikut), tanpa gambar. Null bila bagian tidak ditemukan atau kosong.
 */
export function guideSteps(body: string, opts: { section?: string; max?: number } = {}): { markdown: string; more: boolean } | null {
  const max = opts.max ?? GUIDE_MAX_STEPS;
  const sec = pickGuideSection(stripGuideImages(body), opts.section);
  if (!sec) return null;

  // Bagian yang langkahnya berupa tabel (mis. tahap per orang di APP-15): ambil tabelnya, paling banyak `max` baris isi.
  const firstLine = sec.lines.find((l) => l.trim() !== "");
  if (firstLine?.trimStart().startsWith("|")) {
    const start = sec.lines.indexOf(firstLine);
    const table: string[] = [];
    for (let i = start; i < sec.lines.length && sec.lines[i].trimStart().startsWith("|"); i++) table.push(sec.lines[i]);
    const rows = table.slice(2); // di luar judul kolom dan garis pemisah
    const rest = sec.lines.slice(start + table.length).some((l) => ITEM.test(l));
    return { markdown: [...table.slice(0, 2), ...rows.slice(0, max)].join("\n"), more: rows.length > max || rest };
  }

  const blocks: string[][] = [];
  let cur: string[] | null = null;
  let ended = false;
  for (const line of sec.lines) {
    if (ended) break;
    if (ITEM.test(line)) {
      cur = [line];
      blocks.push(cur);
    } else if (cur && (line.trim() === "" || /^\s/.test(line))) {
      cur.push(line);
    } else if (line.trim() !== "" && blocks.length > 0) {
      ended = true; // paragraf di bawah daftar: bukan bagian langkah
    }
  }

  if (blocks.length > 0) {
    const shown = blocks.slice(0, max).map((b) => b.join("\n").trimEnd());
    return { markdown: shown.join("\n"), more: blocks.length > max };
  }

  // Bagian tanpa daftar: ambil paragraf-paragrafnya.
  const paras = sec.lines.join("\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (paras.length === 0) return null;
  return { markdown: paras.slice(0, max).join("\n\n"), more: paras.length > max };
}
