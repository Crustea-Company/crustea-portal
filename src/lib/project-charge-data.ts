import type { createClient } from "@/lib/supabase/server";
import { groupChargeProjects, type ChargeProject } from "./project-charge";

type Supabase = Awaited<ReturnType<typeof createClient>>;

type RawLine = { id: string; project_id: string; kind: string; grp: string; item: string; amount: number | string | null };
type RawProject = {
  id: string;
  number: string | null;
  name: string;
  dept_code: string | null;
  stage: string;
  lines: RawLine[] | null;
};

// Semua proyek + pos anggaran biaya/capex-nya, untuk "Dibebankan ke proyek" (audit I-1). Satu query (pos ikut embed).
// Saring dengan chargeOptions() sebelum ditampilkan di form.
export async function loadChargeProjects(supabase: Supabase): Promise<{ projects: ChargeProject[]; error: string | null }> {
  const { data, error } = await supabase
    .from("aqua_projects")
    .select("id, number, name, dept_code, stage, lines:project_budget_lines(id, project_id, kind, grp, item, amount, sort)")
    .order("created_at", { ascending: false })
    .order("sort", { referencedTable: "project_budget_lines" });
  if (error) return { projects: [], error: error.message };
  const rows = (data ?? []) as unknown as RawProject[];
  return { projects: groupChargeProjects(rows, rows.flatMap((p) => p.lines ?? [])), error: null };
}
