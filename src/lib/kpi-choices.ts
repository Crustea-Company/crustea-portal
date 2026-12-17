// Pilihan item KPI untuk form Tugas dan Log Kerja (migrasi 098).
export type KpiChoice = {
  id: number;
  dept_code: string;
  objective_code: string;
  objective: string;
  item: string;
};

export function kpiChoiceLabel(k: Pick<KpiChoice, "objective_code" | "item">): string {
  return `${k.objective_code} · ${k.item}`;
}

export type KpiGroup = {
  dept: string;
  isPrimary: boolean;
  items: KpiChoice[];
};

/**
 * Kelompokkan pilihan KPI per departemen: departemen utama (departemen tugas/karyawan)
 * di urutan paling atas, diikuti departemen lain sesuai abjad agar kerja lintas divisi tetap mudah dipilih.
 */
export function groupKpiChoices(
  kpis: KpiChoice[],
  primaryDept: string | null | undefined,
): KpiGroup[] {
  const byDept = new Map<string, KpiChoice[]>();
  for (const k of kpis) {
    const list = byDept.get(k.dept_code) ?? [];
    list.push(k);
    byDept.set(k.dept_code, list);
  }
  const depts = [...byDept.keys()].sort((a, b) => {
    if (primaryDept && a === primaryDept) return -1;
    if (primaryDept && b === primaryDept) return 1;
    return a.localeCompare(b, "id");
  });
  return depts.map((dept) => ({
    dept,
    isPrimary: Boolean(primaryDept && dept === primaryDept),
    items: (byDept.get(dept) ?? []).sort(
      (a, b) =>
        a.objective_code.localeCompare(b.objective_code, "id", { numeric: true }) ||
        a.item.localeCompare(b.item, "id"),
    ),
  }));
}
