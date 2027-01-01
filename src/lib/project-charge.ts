// Pengajuan dibebankan ke proyek + pos anggaran (audit I-1, migrasi 079).
// Aturan resmi di database: check_request_project (pilihan) dan record_request_project_cost (Dibayar -> jurnal).
// Di sini hanya bentuk data, label, dan pemeriksaan awal supaya pesan salah muncul sebelum dikirim.

import type { RequestKind } from "./requests";

// Sama dengan request_charge_kinds() di database.
export const CHARGE_KINDS: readonly RequestKind[] = ["reimburse", "payment", "procurement", "travel"];

export type ChargeLine = { id: string; kind: "capex" | "expense"; grp: string; item: string; amount: number };
// closed = Batal/Selesai: tidak bisa dipilih lagi (sama dengan check_request_project), kecuali sudah terpilih.
export type ChargeProject = {
  id: string;
  number: string;
  name: string;
  dept_code?: string | null;
  closed: boolean;
  lines: ChargeLine[];
};

// Isian form: "" = tidak dipilih.
export type ChargeInput = { project_id: string; budget_line_id: string };
export const NO_CHARGE: ChargeInput = { project_id: "", budget_line_id: "" };

export type ChargeRow = { project_id: string | null; budget_line_id: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Isian form -> kolom requests. Pos tanpa proyek ditolak; proyek kosong = bukan biaya proyek.
export function chargeRow(input: ChargeInput | null | undefined): { error: string } | ChargeRow {
  const project = (input?.project_id ?? "").trim();
  const line = (input?.budget_line_id ?? "").trim();
  if (!project) {
    if (line) return { error: "Pilih proyek dulu sebelum pos anggaran." };
    return { project_id: null, budget_line_id: null };
  }
  if (!UUID.test(project) || (line && !UUID.test(line))) return { error: "Pilihan proyek / pos anggaran tidak valid." };
  return { project_id: project, budget_line_id: line || null };
}

// Kolom requests -> isian form (saat mengubah pengajuan).
export function chargeInputOf(row: { project_id?: string | null; budget_line_id?: string | null }): ChargeInput {
  return { project_id: row.project_id ?? "", budget_line_id: row.project_id ? (row.budget_line_id ?? "") : "" };
}

// Jenis baris jurnal yang dibuat saat Dibayar (sama dengan record_request_project_cost).
export function chargeTxKind(line: Pick<ChargeLine, "kind"> | null | undefined): "capex" | "expense" {
  return line?.kind === "capex" ? "capex" : "expense";
}

// Kapan baris jurnal dibuat (sama dengan record_request_project_cost, migrasi 080).
export function chargeWhen(kind: RequestKind): string {
  return kind === "travel"
    ? "uang muka dinas dicairkan (atau dinas selesai bila tanpa uang muka)"
    : "F&A menandai pengajuan ini Dibayar";
}

export function chargeLineLabel(line: Pick<ChargeLine, "grp" | "item">): string {
  return `${line.grp} · ${line.item}`;
}

// Baris anggaran dari database -> pilihan pos (pos pendapatan tidak bisa dipilih).
export function groupChargeProjects(
  projects: { id: string; number: string | null; name: string; dept_code?: string | null; stage: string }[],
  lines: { id: string; project_id: string; kind: string; grp: string; item: string; amount: number | string | null }[],
): ChargeProject[] {
  const byProject = new Map<string, ChargeLine[]>();
  for (const l of lines) {
    if (l.kind !== "capex" && l.kind !== "expense") continue;
    const list = byProject.get(l.project_id) ?? [];
    list.push({ id: l.id, kind: l.kind, grp: l.grp, item: l.item, amount: Number(l.amount) || 0 });
    byProject.set(l.project_id, list);
  }
  return projects.map((p) => ({
    id: p.id,
    number: p.number ?? "",
    name: p.name,
    dept_code: p.dept_code ?? null,
    closed: p.stage === "cancelled" || p.stage === "completed",
    lines: byProject.get(p.id) ?? [],
  }));
}

// Pilihan di form: proyek yang masih berjalan + proyek yang sudah dipilih pengajuan ini (walau kini Selesai).
export function chargeOptions(projects: ChargeProject[], keepProjectId: string | null | undefined): ChargeProject[] {
  return projects.filter((p) => !p.closed || p.id === keepProjectId);
}
