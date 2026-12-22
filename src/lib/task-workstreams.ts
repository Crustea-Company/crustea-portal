import type { Employee } from "@/lib/auth";
import { normalizeText } from "@/lib/search";

export type WorkstreamColor =
  | "green"
  | "blue"
  | "red"
  | "purple"
  | "yellow"
  | "pink"
  | "orange"
  | "teal"
  | "slate";

export const WORKSTREAM_COLORS: {
  key: WorkstreamColor;
  label: string;
  bar: string; // garis warna di atas kartu / kolom (ala label Trello)
  dot: string; // titik warna kecil
  badge: string; // lencana warna di daftar & kartu
  border: string; // tepi kolom papan Per Workstream
}[] = [
  {
    key: "green",
    label: "Hijau",
    bar: "bg-emerald-500",
    dot: "bg-emerald-500",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    border: "border-t-emerald-500",
  },
  {
    key: "blue",
    label: "Biru",
    bar: "bg-blue-500",
    dot: "bg-blue-500",
    badge: "bg-blue-50 text-blue-800 border-blue-200",
    border: "border-t-blue-500",
  },
  {
    key: "red",
    label: "Merah",
    bar: "bg-rose-500",
    dot: "bg-rose-500",
    badge: "bg-rose-50 text-rose-800 border-rose-200",
    border: "border-t-rose-500",
  },
  {
    key: "purple",
    label: "Ungu",
    bar: "bg-violet-500",
    dot: "bg-violet-500",
    badge: "bg-violet-50 text-violet-800 border-violet-200",
    border: "border-t-violet-500",
  },
  {
    key: "yellow",
    label: "Kuning",
    bar: "bg-amber-400",
    dot: "bg-amber-400",
    badge: "bg-amber-50 text-amber-900 border-amber-200",
    border: "border-t-amber-400",
  },
  {
    key: "pink",
    label: "Pink",
    bar: "bg-pink-500",
    dot: "bg-pink-500",
    badge: "bg-pink-50 text-pink-800 border-pink-200",
    border: "border-t-pink-500",
  },
  {
    key: "orange",
    label: "Oranye",
    bar: "bg-orange-500",
    dot: "bg-orange-500",
    badge: "bg-orange-50 text-orange-800 border-orange-200",
    border: "border-t-orange-500",
  },
  {
    key: "teal",
    label: "Toska",
    bar: "bg-brand-600",
    dot: "bg-brand-600",
    badge: "bg-brand-50 text-brand-800 border-brand-200",
    border: "border-t-brand-600",
  },
  {
    key: "slate",
    label: "Abu-abu",
    bar: "bg-slate-400",
    dot: "bg-slate-400",
    badge: "bg-slate-100 text-slate-700 border-slate-300",
    border: "border-t-slate-400",
  },
];

export type TaskWorkstream = {
  id: string;
  dept_code: string;
  name: string;
  color: WorkstreamColor;
  description: string | null;
  sort_order: number;
  is_active: boolean;
};

export const WORKSTREAM_COLOR_KEYS: WorkstreamColor[] = WORKSTREAM_COLORS.map((c) => c.key);

const COLOR_MAP = new Map(WORKSTREAM_COLORS.map((c) => [c.key, c]));

export function workstreamColorStyle(color?: string | null) {
  return COLOR_MAP.get((color as WorkstreamColor) ?? "slate") ?? COLOR_MAP.get("slate")!;
}

export function workstreamKey(name?: string | null): string {
  return normalizeText(name ?? "").trim().replace(/\s+/g, " ");
}

// Cari definisi workstream resmi berdasarkan departemen + nama (tidak peka huruf besar/kecil).
export function findWorkstreamMeta(
  workstreams: TaskWorkstream[],
  deptCode: string,
  name: string | null | undefined,
): TaskWorkstream | null {
  const key = workstreamKey(name);
  if (!key) return null;
  const exactDept = workstreams.find(
    (w) => w.dept_code === deptCode && workstreamKey(w.name) === key,
  );
  if (exactDept) return exactDept;
  return workstreams.find((w) => workstreamKey(w.name) === key) ?? null;
}

// Hak kelola daftar workstream (selaras dengan kebijakan RLS migrasi 116):
// Admin & CEO untuk semua departemen; Head hanya untuk departemennya sendiri.
export function canManageWorkstreams(
  me: Pick<Employee, "app_role" | "dept_code">,
  deptCode?: string,
): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (me.app_role === "head") {
    return deptCode ? deptCode === me.dept_code : Boolean(me.dept_code);
  }
  return false;
}

// Gabungkan workstream resmi departemen + teks workstream lama yang sudah terlanjur dipakai di tugas.
export type WorkstreamGroupOption = {
  key: string; // normalized name, "" = tanpa workstream
  name: string;
  color: WorkstreamColor;
  description: string | null;
  dept_code: string | null;
  official: boolean;
  sortOrder: number;
};

export function collectWorkstreamGroups(
  workstreams: TaskWorkstream[],
  tasks: { dept_code: string; workstream: string | null }[],
  deptFilter: string,
): WorkstreamGroupOption[] {
  const map = new Map<string, WorkstreamGroupOption>();

  const scopedOfficial = workstreams
    .filter((w) => w.is_active && (!deptFilter || w.dept_code === deptFilter))
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "id"));

  for (const w of scopedOfficial) {
    const key = workstreamKey(w.name);
    if (!key || map.has(key)) continue;
    map.set(key, {
      key,
      name: w.name,
      color: w.color,
      description: w.description,
      dept_code: w.dept_code,
      official: true,
      sortOrder: w.sort_order,
    });
  }

  for (const t of tasks) {
    if (deptFilter && t.dept_code !== deptFilter) continue;
    const raw = (t.workstream ?? "").trim();
    const key = workstreamKey(raw);
    if (!key || map.has(key)) continue;
    const meta = findWorkstreamMeta(workstreams, t.dept_code, raw);
    map.set(key, {
      key,
      name: meta?.name ?? raw,
      color: meta?.color ?? "slate",
      description: meta?.description ?? null,
      dept_code: meta?.dept_code ?? t.dept_code,
      official: Boolean(meta),
      sortOrder: meta ? meta.sort_order : 9999,
    });
  }

  return [...map.values()].sort(
    (a, b) =>
      Number(b.official) - Number(a.official) ||
      a.sortOrder - b.sortOrder ||
      a.name.localeCompare(b.name, "id"),
  );
}
