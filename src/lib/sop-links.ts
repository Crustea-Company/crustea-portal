// Tautan SOP di form pengajuan (audit I-14). Prosedur dicari menurut judulnya (tabel procedures tidak punya kolom
// "jenis form"), jadi admin cukup memberi judul yang memuat salah satu kata di bawah. Tanpa migrasi.
import { normalizeText } from "@/lib/search";

export type SopForm = "travel" | "procurement";

export const SOP_KEYWORDS: Record<SopForm, string[]> = {
  travel: ["perjalanan dinas", "dinas"],
  procurement: ["pengadaan"],
};

export type ProcedureStub = { id: string; title: string; sop_code: string | null };

/** Prosedur pertama (menurut urutan daftar) yang judulnya memuat salah satu kata kunci; null bila belum ada. */
export function findProcedureFor<T extends ProcedureStub>(rows: T[], form: SopForm): T | null {
  const words = SOP_KEYWORDS[form];
  return rows.find((r) => words.some((w) => normalizeText(r.title).includes(w))) ?? null;
}
