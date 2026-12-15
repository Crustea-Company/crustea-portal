// Pembantu filter dan sortir untuk daftar halaman Prosedur.

export type ProcedureKind = "all" | "faq" | "sop" | "app" | "other";
export type ProcedureSort = "default" | "updated_desc" | "code_asc" | "title_asc";

export type ProcedureFilterItem = {
  id: string;
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  sort_order: number;
  updated_at: string;
};

export const PROCEDURE_KIND_LABELS: Record<ProcedureKind, string> = {
  all: "Semua jenis",
  faq: "FAQ",
  sop: "SOP",
  app: "Panduan aplikasi",
  other: "Lainnya",
};

export const PROCEDURE_SORT_OPTIONS: { value: ProcedureSort; label: string }[] = [
  { value: "default", label: "Urutan standar" },
  { value: "updated_desc", label: "Terbaru diperbarui" },
  { value: "code_asc", label: "Kode (A–Z)" },
  { value: "title_asc", label: "Judul (A–Z)" },
];

export function procedureKindOf(sopCode: string | null): Exclude<ProcedureKind, "all"> {
  const code = (sopCode ?? "").trim().toUpperCase();
  if (code === "FAQ" || code.startsWith("FAQ-")) return "faq";
  if (code === "SOP" || code.startsWith("SOP-")) return "sop";
  if (code.startsWith("APP-")) return "app";
  return "other";
}

// deptFilter: "all" = semua, "umum" = dept_code kosong, selain itu = kode departemen (mis. "CA", "TO").
export function filterProcedures<T extends ProcedureFilterItem>(
  rows: T[],
  { dept = "all", kind = "all" }: { dept?: string; kind?: ProcedureKind },
): T[] {
  return rows.filter((r) => {
    if (dept === "umum" && r.dept_code) return false;
    if (dept !== "all" && dept !== "umum" && r.dept_code !== dept) return false;
    if (kind !== "all" && procedureKindOf(r.sop_code) !== kind) return false;
    return true;
  });
}

const naturalCompare = (a: string, b: string) =>
  a.localeCompare(b, "id", { numeric: true, sensitivity: "base" });

export function sortProcedures<T extends ProcedureFilterItem>(rows: T[], sort: ProcedureSort): T[] {
  const copy = [...rows];
  if (sort === "default") {
    return copy.sort((a, b) => a.sort_order - b.sort_order || naturalCompare(a.title, b.title));
  }
  if (sort === "updated_desc") {
    return copy.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || naturalCompare(a.title, b.title));
  }
  if (sort === "code_asc") {
    return copy.sort((a, b) => {
      const ca = (a.sop_code ?? "").trim();
      const cb = (b.sop_code ?? "").trim();
      if (ca && !cb) return -1;
      if (!ca && cb) return 1;
      return naturalCompare(ca, cb) || naturalCompare(a.title, b.title);
    });
  }
  return copy.sort((a, b) => naturalCompare(a.title, b.title));
}
