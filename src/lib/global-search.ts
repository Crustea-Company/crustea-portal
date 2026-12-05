// Pencarian global (audit I-11): satu kotak cari di bilah atas yang mencari ke banyak modul sekaligus.
// Hak akses tetap dari aturan database (RLS): modul/baris yang tidak boleh dilihat pengguna tidak muncul.

export const MIN_QUERY = 2;
export const MAX_QUERY = 60;
export const PER_MODULE = 8;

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

export type SearchHit = { key: string; title: string; sub: string; href: string };
export type SearchGroup = { id: string; label: string; hits: SearchHit[]; failed: boolean };

/** Modul yang punya hasil dulu, urutan asli dipertahankan. */
export function visibleGroups(groups: SearchGroup[]): SearchGroup[] {
  return groups.filter((g) => g.hits.length > 0 || g.failed);
}
