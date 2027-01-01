import { createClient } from "@/lib/supabase/server";
import {
  EXPANDED_PER_MODULE,
  PER_MODULE,
  buildMatchSnippet,
  formatSearchLabel,
  orIlike,
  type SearchGroup,
  type SearchHit,
} from "@/lib/global-search";
import { taskPath } from "@/lib/tasks";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Row = Record<string, string | null>;

type ModuleDef = {
  id: string;
  label: string;
  table: string;
  select: string;
  columns: string[]; // kolom yang dicari
  order?: string;
  hit: (r: Row, q: string) => SearchHit;
};

const sub = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

const MODULES: ModuleDef[] = [
  {
    id: "pengajuan", label: "Pengajuan", table: "requests", select: "id, number, title, status",
    columns: ["number", "title"], order: "created_at",
    hit: (r) => ({ key: r.id!, title: `${r.number ?? ""} ${r.title ?? ""}`.trim(), sub: "Pengajuan", href: `/pengajuan/${r.id}` }),
  },
  {
    id: "tugas", label: "Tugas", table: "tasks", select: "id, code, title, dept_code, project_id",
    columns: ["code", "title"], order: "created_at",
    hit: (r) => ({ key: r.id!, title: `${r.code ?? ""} ${r.title ?? ""}`.trim(), sub: sub("Tugas", r.dept_code), href: taskPath(r.id!, r.project_id) }),
  },
  {
    id: "penjualan", label: "Lead penjualan", table: "sales_leads", select: "id, number, customer",
    columns: ["number", "customer"], order: "created_at",
    hit: (r) => ({ key: r.id!, title: `${r.number ?? ""} ${r.customer ?? ""}`.trim(), sub: "Lead penjualan", href: `/penjualan/${r.id}` }),
  },
  {
    id: "pelanggan", label: "Pelanggan", table: "customers", select: "id, name",
    columns: ["name"],
    hit: (r) => ({ key: r.id!, title: r.name ?? "", sub: "Pelanggan", href: `/pelanggan/${r.id}` }),
  },
  {
    id: "pengiriman", label: "Pengiriman", table: "shipments", select: "id, number, purpose, receiver_name",
    columns: ["number", "purpose", "receiver_name"], order: "created_at",
    hit: (r, q) => {
      const title = `${r.number ?? ""} ${r.purpose ?? ""}`.trim();
      return {
        key: r.id!,
        title,
        sub: sub("Pengiriman", r.receiver_name),
        href: `/pengiriman/${r.id}`,
        snippet: buildMatchSnippet(q, title, [r.receiver_name]),
      };
    },
  },
  {
    id: "aset", label: "Aset", table: "assets", select: "id, code, name",
    columns: ["code", "name"], order: "created_at",
    hit: (r) => ({ key: r.id!, title: `${r.code ?? ""} ${r.name ?? ""}`.trim(), sub: "Aset", href: `/aset/${r.id}` }),
  },
  {
    id: "stok", label: "Stok", table: "stock_items", select: "id, code, name",
    columns: ["code", "name"],
    hit: (r) => ({ key: r.id!, title: `${r.code ?? ""} ${r.name ?? ""}`.trim(), sub: "Barang stok", href: "/stok" }),
  },
  {
    id: "proyek", label: "Proyek & Program", table: "aqua_projects", select: "id, number, name, dept_code",
    columns: ["number", "name"], order: "created_at",
    hit: (r) => ({
      key: r.id!,
      title: `${r.number ?? ""} ${r.name ?? ""}`.trim(),
      sub: sub("Proyek & Program", r.dept_code ?? "Lintas Divisi"),
      href: `/projects?proyek=${r.id}`,
    }),
  },
  {
    id: "prosedur", label: "Prosedur", table: "procedures", select: "id, sop_code, title",
    columns: ["sop_code", "title"],
    hit: (r) => ({ key: r.id!, title: `${r.sop_code ?? ""} ${r.title ?? ""}`.trim(), sub: "Prosedur", href: r.sop_code ? `/prosedur?sop=${encodeURIComponent(r.sop_code)}` : "/prosedur" }),
  },
  {
    id: "template", label: "Template & Materi", table: "company_templates", select: "id, title, sub_label, dept_code, description",
    columns: ["title", "sub_label", "description"], order: "last_updated_on",
    hit: (r, q) => {
      const title = r.title ?? "";
      const subLabel = formatSearchLabel(r.sub_label);
      return {
        key: r.id!,
        title,
        sub: sub("Template & Materi", subLabel, r.dept_code),
        href: `/template?q=${encodeURIComponent(title)}`,
        snippet: buildMatchSnippet(q, title, [subLabel, r.description]),
      };
    },
  },
  {
    id: "dm_content", label: "Content Planning (DM)", table: "dm_content_items", select: "id, title, content_kind, status, hook, notes",
    columns: ["title", "hook", "notes"], order: "publish_date",
    hit: (r, q) => {
      const title = r.title ?? "";
      return {
        key: r.id!,
        title,
        sub: r.content_kind === "article" ? "Artikel Website" : "Content Planning",
        href: `/digital-marketing?item=${r.id}`,
        snippet: buildMatchSnippet(q, title, [r.hook, r.notes]),
      };
    },
  },
  {
    id: "field_survey", label: "Survei & Lapangan", table: "field_survey_locations", select: "id, name, owner_name, province, regency, primary_commodity, notes",
    columns: ["name", "owner_name", "province", "regency", "primary_commodity", "notes"], order: "updated_at",
    hit: (r, q) => {
      const title = r.name ?? "";
      return {
        key: r.id!,
        title,
        sub: sub("Survei Lapangan", r.regency, r.province, r.primary_commodity),
        href: `/survei?lokasi=${r.id}`,
        snippet: buildMatchSnippet(q, title, [r.owner_name, r.regency, r.province, r.primary_commodity, r.notes]),
      };
    },
  },
];

/** Cari kata kunci (sudah dibersihkan `cleanQuery`) di semua modul, bersamaan; hak akses dari RLS. */
export async function globalSearch(
  supabase: Supabase,
  q: string,
  options?: { expandModule?: string },
): Promise<SearchGroup[]> {
  return Promise.all(
    MODULES.map(async (m): Promise<SearchGroup> => {
      const limit = options?.expandModule === m.id ? EXPANDED_PER_MODULE : PER_MODULE;
      let query = supabase.from(m.table).select(m.select).or(orIlike(m.columns, q)).limit(limit + 1);
      if (m.order) query = query.order(m.order, { ascending: false });
      const { data, error } = await query;
      if (error) return { id: m.id, label: m.label, hits: [], failed: true, hasMore: false };
      const rows = (data ?? []) as unknown as Row[];
      const hasMore = rows.length > limit;
      return {
        id: m.id,
        label: m.label,
        hits: rows.slice(0, limit).map((r) => m.hit(r, q)),
        failed: false,
        hasMore,
      };
    }),
  );
}
