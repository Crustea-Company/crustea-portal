// Utilitas generik untuk mengelompokkan daftar item per PIC / Pemohon / Pemegang
// agar tampilan Kartu "Per PIC" konsisten di semua modul Crustea Portal.

export const UNASSIGNED_PIC_KEY = "__unassigned__";

export type PicIdentity = {
  /** Kunci unik PIC (mis. employee_id atau nama ternormalisasi). Kosong/null dianggap belum ada PIC. */
  key: string | null | undefined;
  /** Nama tampilan PIC (mis. "Budi Santoso"). */
  name: string | null | undefined;
  /** Kode departemen opsional (mis. "BDS", "TO"). */
  deptCode?: string | null;
  /** Keterangan tambahan di bawah nama PIC (opsional). */
  subtitle?: string | null;
};

export type PicGroup<T> = {
  key: string;
  name: string;
  deptCode: string | null;
  subtitle: string | null;
  isUnassigned: boolean;
  items: T[];
};

export type GroupByPicOptions<T> = {
  /** Ambil identitas PIC untuk satu item. Boleh mengembalikan 1 PIC atau array (bila 1 item punya >1 PIC). */
  getPic: (item: T) => PicIdentity | PicIdentity[];
  /** Label grup bila item belum punya PIC (bawaan: "Belum ada PIC"). */
  unassignedLabel?: string;
  /**
   * Pengurutan grup PIC:
   * - "count_desc" (bawaan): jumlah item terbanyak di atas, lalu abjad A-Z.
   * - "name_asc": urut abjad A-Z.
   * - fungsi kustom `(a, b) => number` (mis. urut total nilai Rp terbesar).
   * Grup "Belum ada PIC" selalu diletakkan di paling bawah.
   */
  sort?: "count_desc" | "name_asc" | ((a: PicGroup<T>, b: PicGroup<T>) => number);
};

export function groupItemsByPic<T>(items: readonly T[], options: GroupByPicOptions<T>): PicGroup<T>[] {
  const unassignedLabel = options.unassignedLabel ?? "Belum ada PIC";
  const map = new Map<string, PicGroup<T>>();

  for (const item of items) {
    const raw = options.getPic(item);
    const refs = Array.isArray(raw) ? raw : [raw];
    const normalizedRefs: PicIdentity[] = refs.length > 0 ? refs : [{ key: null, name: null }];
    const seenForItem = new Set<string>();

    for (const ref of normalizedRefs) {
      const cleanName = ref.name?.trim() ?? "";
      const cleanKey = ref.key?.trim() ?? "";
      const isUnassigned = !cleanKey && !cleanName;
      const groupKey = isUnassigned ? UNASSIGNED_PIC_KEY : cleanKey || `name:${cleanName.toLowerCase()}`;

      if (seenForItem.has(groupKey)) continue;
      seenForItem.add(groupKey);

      const existing = map.get(groupKey);
      if (existing) {
        existing.items.push(item);
        if (!existing.deptCode && ref.deptCode) existing.deptCode = ref.deptCode;
        if (!existing.subtitle && ref.subtitle) existing.subtitle = ref.subtitle;
      } else {
        map.set(groupKey, {
          key: groupKey,
          name: isUnassigned ? unassignedLabel : cleanName || cleanKey,
          deptCode: ref.deptCode ?? null,
          subtitle: ref.subtitle ?? null,
          isUnassigned,
          items: [item],
        });
      }
    }
  }

  const sortOpt = options.sort ?? "count_desc";
  return [...map.values()].sort((a, b) => {
    // Kelompok tanpa PIC selalu di bagian paling bawah agar PIC aktif langsung terlihat.
    if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
    if (typeof sortOpt === "function") {
      const diff = sortOpt(a, b);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name, "id");
    }
    if (sortOpt === "name_asc") {
      return a.name.localeCompare(b.name, "id");
    }
    // count_desc
    if (b.items.length !== a.items.length) return b.items.length - a.items.length;
    return a.name.localeCompare(b.name, "id");
  });
}
