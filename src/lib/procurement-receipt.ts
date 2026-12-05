// Penerimaan pengadaan ke stok proyek (audit I-13, migrasi 081). Aturan resmi: record_procurement_receipt.

export type ProjectStockChoice = {
  id: string;
  project_id: string;
  project_number: string;
  project_name: string;
  name: string;
  size: string | null;
  unit: string;
};

type RawItem = {
  id: string;
  project_id: string;
  kind: string;
  name: string;
  size: string | null;
  unit: string;
  sort?: number | null;
  project: { number: string | null; name: string; stage: string } | null;
};

// Pilihan "Stok proyek": hanya bahan baku proyek yang belum Batal (sama dengan record_procurement_receipt);
// proyek yang dipilih di pengajuan ini (bila ada) di paling atas.
export function projectStockChoices(items: RawItem[], requestProjectId: string | null): ProjectStockChoice[] {
  return items
    .filter((i) => i.kind === "material" && i.project && i.project.stage !== "cancelled")
    .map((i) => ({
      id: i.id,
      project_id: i.project_id,
      project_number: i.project?.number ?? "",
      project_name: i.project?.name ?? "",
      name: i.name,
      size: i.size,
      unit: i.unit,
      sort: i.sort ?? 0,
    }))
    .sort(
      (a, b) =>
        Number(b.project_id === requestProjectId) - Number(a.project_id === requestProjectId) ||
        a.project_number.localeCompare(b.project_number) ||
        a.sort - b.sort,
    )
    .map((c) => ({
      id: c.id,
      project_id: c.project_id,
      project_number: c.project_number,
      project_name: c.project_name,
      name: c.name,
      size: c.size,
      unit: c.unit,
    }));
}

export function projectStockLabel(c: Pick<ProjectStockChoice, "project_number" | "name" | "size" | "unit">): string {
  return `${c.project_number ? `${c.project_number} · ` : ""}${c.name}${c.size ? ` ${c.size}` : ""} (${c.unit})`;
}

// Jumlah di satuan stok proyek: angka > 0, maks. 3 desimal (sama dengan round(…, 3) di database).
export function validStockQty(n: number): boolean {
  return Number.isFinite(n) && n > 0 && n <= 99_999_999_999 && Math.abs(Math.round(n * 1000) - n * 1000) < 1e-6;
}
