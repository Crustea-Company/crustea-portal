// Tautan SOP di form pengajuan (audit I-14). Prosedur dicari menurut judulnya (tabel procedures tidak punya kolom
// "jenis form"), jadi admin cukup memberi judul yang memuat salah satu kata di bawah. Tanpa migrasi.
import { normalizeText } from "@/lib/search";

export type SopForm = "travel" | "procurement";

export const SOP_KEYWORDS: Record<SopForm, string[]> = {
  travel: ["perjalanan dinas", "dinas"],
  procurement: ["pengadaan"],
};

export type ProcedureStub = { id: string; title: string; sop_code: string | null };

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesKeyword(normalizedTitle: string, keyword: string): boolean {
  const re = new RegExp(`\\b${escapeRegExp(keyword)}\\b`, "i");
  return re.test(normalizedTitle);
}

/**
 * Prosedur pertama yang judulnya memuat kata kunci (prioritas sesuai urutan SOP_KEYWORDS,
 * menggunakan batas kata agar "koordinasi" tidak tertangkap sebagai "dinas").
 */
export function findProcedureFor<T extends ProcedureStub>(rows: T[], form: SopForm): T | null {
  const words = SOP_KEYWORDS[form];
  for (const w of words) {
    const hit = rows.find((r) => matchesKeyword(normalizeText(r.title), w));
    if (hit) return hit;
  }
  return null;
}
