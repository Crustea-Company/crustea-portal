// Daftar pelanggan (migrasi 089, audit D-3). Pelanggan dibuat otomatis oleh database dari nama di lead, proyek
// (mitra), penerima kiriman, dan pemegang aset; di sini aturan tampilan, hak, dan pencarian.

import { isSalesManager } from "./sales";
import { canManageShipments } from "./shipments";
import { normalizeText, searchTerms } from "./search";

type Me = { id: string; dept_code: string | null; app_role: string };

/** Sama dengan customer_key() di database: huruf kecil, spasi dirapikan; kosong = null. */
export function customerKey(name: string | null | undefined): string | null {
  const k = (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return k || null;
}

/** Sama dengan can_manage_customers() di database: CMO/CEO/admin atau TechOps/F&A. */
export const canManageCustomers = (me: Me) => isSalesManager(me) || canManageShipments(me);

export type CustomerSummary = {
  id: string;
  name: string;
  note: string | null;
  leads: number;
  projects: number;
  shipments: number;
  assets: number;
};

export const CUSTOMER_LIST_COLUMNS =
  "id, name, note, leads:sales_leads(count), projects:aqua_projects(count), shipments:shipments(count), assets:assets(count)";

const countOf = (v: unknown) => (Array.isArray(v) && v[0] ? Number((v[0] as { count?: number }).count) || 0 : 0);

export function toCustomerSummary(r: Record<string, unknown>): CustomerSummary {
  return {
    id: String(r.id),
    name: String(r.name ?? ""),
    note: (r.note as string | null) ?? null,
    leads: countOf(r.leads),
    projects: countOf(r.projects),
    shipments: countOf(r.shipments),
    assets: countOf(r.assets),
  };
}

export const customerTotal = (c: CustomerSummary) => c.leads + c.projects + c.shipments + c.assets;

/** Pencarian di halaman Pelanggan: semua kata harus ada di nama atau catatan (huruf besar/aksen diabaikan). */
export function filterCustomers(list: CustomerSummary[], q: string): CustomerSummary[] {
  const terms = searchTerms(q);
  if (!terms.length) return list;
  return list.filter((c) => {
    const text = normalizeText(`${c.name} ${c.note ?? ""}`);
    return terms.every((t) => text.includes(t));
  });
}

/** Calon nama ganda: sama setelah tanda baca & spasi dibuang (mis. "PT. Mina Jaya" dan "PT Mina Jaya"). */
export function duplicateGroups(list: Pick<CustomerSummary, "id" | "name">[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const c of list) {
    const k = normalizeText(c.name).replace(/[^a-z0-9]/g, "");
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), c.id]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}
