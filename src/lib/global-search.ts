// Pencarian global (audit I-11): satu kotak cari di bilah atas yang mencari ke banyak modul sekaligus.
// Hak akses tetap dari aturan database (RLS): modul/baris yang tidak boleh dilihat pengguna tidak muncul.

export const MIN_QUERY = 2;
export const MAX_QUERY = 60;
export const PER_MODULE = 8;
export const EXPANDED_PER_MODULE = 50;

/** Rapikan kata kunci: spasi diringkas, karakter khusus filter dibuang, dibatasi panjangnya. Kosong = tidak dicari. */
export function cleanQuery(raw: string | null | undefined): string {
  const q = String(raw ?? "")
    .replace(/[,()*%\\"'`;:<>_]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY)
    .trim();
  return q.length >= MIN_QUERY ? q : "";
}

/** Filter PostgREST `or` (huruf besar/kecil diabaikan) untuk beberapa kolom: "kolom.ilike.*kata*,...". */
export function orIlike(columns: string[], q: string): string {
  return columns.map((c) => `${c}.ilike.*${q}*`).join(",");
}

/** Terjemahkan label kategori bawaan "Uncategorized" ke Bahasa Indonesia. */
export function formatSearchLabel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return raw.trim().toLowerCase() === "uncategorized" ? "Belum dikategorikan" : raw;
}

/** Cuplikan kecocokan singkat bila kata kunci cocok di kolom selain judul. */
export function buildMatchSnippet(
  q: string,
  title: string,
  extraFields: (string | null | undefined)[],
  maxLen = 96,
): string | undefined {
  const needle = q.trim().toLowerCase();
  if (!needle || title.toLowerCase().includes(needle)) return undefined;
  for (const raw of extraFields) {
    if (!raw) continue;
    const text = raw.replace(/\s+/g, " ").trim();
    const idx = text.toLowerCase().indexOf(needle);
    if (idx === -1) continue;
    if (text.length <= maxLen) return text;
    const half = Math.floor((maxLen - needle.length) / 2);
    const start = Math.max(0, idx - half);
    const end = Math.min(text.length, start + maxLen);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < text.length ? "…" : "";
    return `${prefix}${text.slice(start, end).trim()}${suffix}`;
  }
  return undefined;
}

export type SearchHit = { key: string; title: string; sub: string; href: string; snippet?: string };
export type SearchGroup = { id: string; label: string; hits: SearchHit[]; failed: boolean; hasMore?: boolean };

/** Modul yang punya hasil dulu, urutan asli dipertahankan. */
export function visibleGroups(groups: SearchGroup[]): SearchGroup[] {
  return groups.filter((g) => g.hits.length > 0 || g.failed);
}
