import type { Employee } from "@/lib/auth";

// Cookie pratinjau peran khusus Admin ("Lihat sebagai").
// Hanya berpengaruh bila akun asli yang login adalah admin (app_role === "admin").
export const PREVIEW_ROLE_COOKIE = "crustea_preview_role";

export type PreviewRoleKey =
  | "to_staff"
  | "to_head"
  | "bds_staff"
  | "bds_head"
  | "aq_staff"
  | "aq_head"
  | "fa_staff"
  | "fa_head"
  | "mgt_ceo";

export type PreviewRoleConfig = {
  key: PreviewRoleKey;
  group: "TechOps" | "BDS" | "Aquaculture" | "Finance" | "Management";
  label: string;
  shortLabel: string;
  dept_code: "TO" | "BDS" | "AQ" | "FA" | "MGT";
  app_role: "staff" | "head" | "ceo";
};

export const PREVIEW_ROLES: readonly PreviewRoleConfig[] = [
  {
    key: "to_staff",
    group: "TechOps",
    label: "TechOps — Staf",
    shortLabel: "TechOps (Staf)",
    dept_code: "TO",
    app_role: "staff",
  },
  {
    key: "to_head",
    group: "TechOps",
    label: "TechOps — Head",
    shortLabel: "TechOps (Head)",
    dept_code: "TO",
    app_role: "head",
  },
  {
    key: "bds_staff",
    group: "BDS",
    label: "BDS — Staf",
    shortLabel: "BDS (Staf)",
    dept_code: "BDS",
    app_role: "staff",
  },
  {
    key: "bds_head",
    group: "BDS",
    label: "BDS — Head / CMO",
    shortLabel: "BDS (Head)",
    dept_code: "BDS",
    app_role: "head",
  },
  {
    key: "aq_staff",
    group: "Aquaculture",
    label: "Aquaculture — Staf",
    shortLabel: "Aquaculture (Staf)",
    dept_code: "AQ",
    app_role: "staff",
  },
  {
    key: "aq_head",
    group: "Aquaculture",
    label: "Aquaculture — Head",
    shortLabel: "Aquaculture (Head)",
    dept_code: "AQ",
    app_role: "head",
  },
  {
    key: "fa_staff",
    group: "Finance",
    label: "Finance — Staf",
    shortLabel: "Finance (Staf)",
    dept_code: "FA",
    app_role: "staff",
  },
  {
    key: "fa_head",
    group: "Finance",
    label: "Finance — Head",
    shortLabel: "Finance (Head)",
    dept_code: "FA",
    app_role: "head",
  },
  {
    key: "mgt_ceo",
    group: "Management",
    label: "Management — CEO",
    shortLabel: "Management (CEO)",
    dept_code: "MGT",
    app_role: "ceo",
  },
] as const;

export const PREVIEW_ROLE_GROUPS = ["TechOps", "BDS", "Aquaculture", "Finance", "Management"] as const;

export function parsePreviewRole(raw: string | undefined | null): PreviewRoleConfig | null {
  if (!raw) return null;
  return PREVIEW_ROLES.find((r) => r.key === raw) ?? null;
}

// Terapkan pratinjau peran ke objek Employee.
// Pengaman utama: hanya berlaku bila akun asli benar-benar admin.
export function applyPreviewRole(real: Employee, rawKey: string | undefined | null): Employee {
  if (real.app_role !== "admin") return real;
  const preset = parsePreviewRole(rawKey);
  if (!preset) return real;
  return {
    ...real,
    dept_code: preset.dept_code,
    app_role: preset.app_role,
  };
}
