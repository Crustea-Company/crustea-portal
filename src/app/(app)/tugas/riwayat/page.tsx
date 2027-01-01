import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime } from "@/lib/format";
import { STATUS_LABEL, taskPath, type TaskStatus } from "@/lib/tasks";
import DeptFilter from "./DeptFilter";

export const metadata: Metadata = { title: "Riwayat Tugas - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type HistoryRow = {
  id: number;
  task_id: string | null;
  task_code: string | null;
  task_title: string | null;
  dept_code: string | null;
  action: string;
  changes: Record<string, unknown> | null;
  actor: string | null;
  at: string;
};

const LIMIT = 200;

const FIELD_LABEL: Record<string, string> = {
  title: "Judul",
  status: "Status",
  deadline: "Deadline",
  start_date: "Mulai",
  is_priority: "Prioritas",
  sprint_id: "Periode",
  project_id: "Proyek / Ruang Kerja",
  checklist: "Sub-tugas",
  kpi_item_id: "KPI Terkait",
  workstream: "Workstream",
  output: "Target Output",
  notes: "Keterangan",
  dept_code: "Departemen",
  code: "Kode",
  source: "Sumber",
  sop_codes: "SOP",
};

const ACTION_LABEL: Record<string, string> = {
  create: "Menambah tugas",
  update: "Mengubah tugas",
  delete: "Menghapus tugas",
  add_person: "Menambah orang",
  remove_person: "Melepas orang",
};

const ACTION_BADGE: Record<string, string> = {
  create: "bg-brand-50 text-brand-800 border-brand-200",
  update: "bg-sky-50 text-sky-800 border-sky-200",
  delete: "bg-red-50 text-red-700 border-red-200",
  add_person: "bg-emerald-50 text-emerald-800 border-emerald-200",
  remove_person: "bg-amber-50 text-amber-800 border-amber-200",
};

function summarizeChecklist(value: unknown): string {
  if (!Array.isArray(value)) return "-";
  if (value.length === 0) return "0 sub-tugas";
  const done = value.filter((item) => typeof item === "object" && item !== null && Boolean((item as { done?: unknown }).done)).length;
  return `${done}/${value.length} selesai`;
}

export default async function RiwayatTugasPage({ searchParams }: { searchParams: SearchParams }) {
  const supabase = await createClient();
  const params = await searchParams;
  const dept = typeof params.dept === "string" ? params.dept : "";
  const action = typeof params.aksi === "string" && params.aksi in ACTION_LABEL ? params.aksi : "";
  const q = typeof params.q === "string" ? params.q.trim() : "";

  let query = supabase
    .from("task_history")
    .select("id, task_id, task_code, task_title, dept_code, action, changes, actor, at")
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .limit(LIMIT);
  if (dept) query = query.eq("dept_code", dept);
  if (action) query = query.eq("action", action);

  const [historyRes, employeesRes, sprintsRes, departmentsRes, projectsRes, kpisRes] = await Promise.all([
    query,
    supabase.from("employees").select("id, full_name"),
    supabase.from("sprints").select("id, name"),
    supabase.from("departments").select("code, name").order("name"),
    supabase.from("aqua_projects").select("id, number, name"),
    supabase.from("kpi_items").select("id, objective_code, item"),
  ]);

  const error =
    historyRes.error ??
    employeesRes.error ??
    sprintsRes.error ??
    departmentsRes.error ??
    projectsRes.error ??
    kpisRes.error;
  if (error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat riwayat: {error.message}
        </p>
      </main>
    );
  }

  const nameOf = new Map((employeesRes.data ?? []).map((e) => [e.id as string, e.full_name as string]));
  const sprintOf = new Map((sprintsRes.data ?? []).map((s) => [String(s.id), s.name as string]));
  const projectOf = new Map(
    (projectsRes.data ?? []).map((p) => [
      String(p.id),
      `${p.number ? `${p.number as string} · ` : ""}${p.name as string}`,
    ]),
  );
  const kpiOf = new Map(
    (kpisRes.data ?? []).map((k) => [
      String(k.id),
      `${k.objective_code ? `${k.objective_code as string} · ` : ""}${k.item as string}`,
    ]),
  );

  const allRows = (historyRes.data ?? []) as HistoryRow[];
  const deletedIds = new Set(allRows.filter((h) => h.action === "delete").map((h) => h.task_id));

  const show = (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === "") return "-";
    if (field === "status") return STATUS_LABEL[value as TaskStatus] ?? String(value);
    if (field === "deadline" || field === "start_date") return formatDate(String(value));
    if (field === "is_priority") return value ? "Ya" : "Tidak";
    if (field === "sprint_id") return sprintOf.get(String(value)) ?? "Periode terhapus";
    if (field === "project_id") return projectOf.get(String(value)) ?? "Proyek terhapus";
    if (field === "kpi_item_id") return kpiOf.get(String(value)) ?? "KPI terhapus";
    if (field === "checklist") return summarizeChecklist(value);
    if (Array.isArray(value)) return value.join(", ");
    return String(value);
  };

  const qLower = q.toLowerCase();
  const rows = qLower
    ? allRows.filter((h) => {
        const actorName = h.actor ? (nameOf.get(h.actor) ?? "") : "sistem";
        const hay = `${h.task_code ?? ""} ${h.task_title ?? ""} ${ACTION_LABEL[h.action] ?? h.action} ${actorName}`.toLowerCase();
        return hay.includes(qLower);
      })
    : allRows;

  const renderDetails = (h: HistoryRow) => {
    const c = h.changes ?? {};
    if (h.action === "update") {
      const entries = Object.entries(c);
      if (entries.length === 0) return <span className="text-slate-400">-</span>;
      return (
        <ul className="space-y-0.5 text-xs text-slate-600">
          {entries.map(([field, pair]) => {
            const [oldV, newV] = Array.isArray(pair) ? pair : [null, pair];
            return (
              <li key={field}>
                <span className="font-semibold text-slate-700">{FIELD_LABEL[field] ?? field}:</span>{" "}
                {show(field, oldV)} → {show(field, newV)}
              </li>
            );
          })}
        </ul>
      );
    }
    if (h.action === "add_person" || h.action === "remove_person") {
      return (
        <span className="text-xs text-slate-600">
          {nameOf.get(String(c.employee_id)) ?? "?"} sebagai {c.role === "pic" ? "PIC" : "support"}
        </span>
      );
    }
    if (h.action === "create") {
      return (
        <span className="text-xs text-slate-600">
          Status {show("status", c.status)} · Deadline {show("deadline", c.deadline)}
        </span>
      );
    }
    return <span className="text-xs text-slate-400">-</span>;
  };

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-col gap-3">
        <div>
          <Link href="/projects?tab=tasks" className="text-sm text-brand-700 hover:underline">
            ← Kembali ke Tugas
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">Riwayat perubahan tugas</h1>
          <p className="text-sm text-slate-600">
            Menampilkan {rows.length} perubahan (maks. {LIMIT} terbaru).
          </p>
        </div>
        <DeptFilter
          value={dept}
          action={action}
          query={q}
          departments={(departmentsRes.data ?? []) as { code: string; name: string }[]}
        />
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Belum ada perubahan yang cocok dengan filter ini.
        </p>
      ) : (
        <>
          {/* Tampilan Desktop: tabel ringkas */}
          <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th scope="col" className="whitespace-nowrap px-3.5 py-2.5">Waktu</th>
                  <th scope="col" className="whitespace-nowrap px-3.5 py-2.5">Aksi</th>
                  <th scope="col" className="min-w-[200px] px-3.5 py-2.5">Tugas</th>
                  <th scope="col" className="min-w-[240px] px-3.5 py-2.5">Rincian Perubahan</th>
                  <th scope="col" className="whitespace-nowrap px-3.5 py-2.5">Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((h) => {
                  const canLink = h.task_id && !deletedIds.has(h.task_id);
                  const taskLabel = `${h.task_code ?? ""} ${h.task_title ?? ""}`.trim() || "(Tanpa judul)";
                  const actorName = h.actor ? (nameOf.get(h.actor) ?? "?") : "sistem";
                  return (
                    <tr key={h.id} className="align-top hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-xs tabular-nums text-slate-500">
                        {formatDateTime(h.at)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            ACTION_BADGE[h.action] ?? "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          {ACTION_LABEL[h.action] ?? h.action}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-sm text-slate-800">
                        {canLink ? (
                          <Link
                            href={taskPath(h.task_id!)}
                            className="font-medium text-brand-700 hover:text-brand-900 hover:underline"
                          >
                            {taskLabel}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-700">{taskLabel}</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">{renderDetails(h)}</td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-xs text-slate-600">{actorName}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Tampilan Mobile: daftar ringkas */}
          <ul className="flex flex-col divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:hidden">
            {rows.map((h) => {
              const canLink = h.task_id && !deletedIds.has(h.task_id);
              const taskLabel = `${h.task_code ?? ""} ${h.task_title ?? ""}`.trim() || "(Tanpa judul)";
              const actorName = h.actor ? (nameOf.get(h.actor) ?? "?") : "sistem";
              return (
                <li key={h.id} className="flex flex-col gap-1.5 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        ACTION_BADGE[h.action] ?? "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      {ACTION_LABEL[h.action] ?? h.action}
                    </span>
                    <span className="text-[11px] tabular-nums text-slate-500">{formatDateTime(h.at)}</span>
                  </div>
                  <p className="text-slate-800">
                    {canLink ? (
                      <Link
                        href={taskPath(h.task_id!)}
                        className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
                      >
                        {taskLabel}
                      </Link>
                    ) : (
                      <span className="font-medium">{taskLabel}</span>
                    )}
                  </p>
                  <div>{renderDetails(h)}</div>
                  <p className="text-[11px] text-slate-500">Oleh: {actorName}</p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
