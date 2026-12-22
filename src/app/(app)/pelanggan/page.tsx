import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { todayJakarta } from "@/lib/format";
import { canManageCustomers, duplicateGroups } from "@/lib/customers";
import {
  buildCustomerRows,
  type CustAsset,
  type CustLead,
  type CustProject,
  type CustShipment,
} from "@/lib/customer-board";
import CustomerBoard from "./CustomerBoard";

export const metadata: Metadata = { title: "Pelanggan - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PelangganPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  // Semua riwayat diambil sekaligus (paralel) supaya rincian tiap pelanggan bisa dibuka langsung di daftar.
  const [custRes, leadRes, projectRes, shipRes, assetRes] = await Promise.all([
    fetchAll(() => supabase.from("customers").select("id, name, note, created_at, updated_at").order("name")),
    fetchAll(() =>
      supabase
        .from("sales_leads")
        .select(
          "id, number, customer, customer_id, stage, lead_date, contact, location, value, closed_on, paid_on, lost_reason, sales_id, updated_at, sales:employees!sales_leads_sales_id_fkey(full_name)",
        )
        .not("customer_id", "is", null)
        .order("id"),
    ),
    fetchAll(() =>
      supabase
        .from("aqua_projects")
        .select("id, number, name, type, stage, partner, customer_id, created_at, updated_at")
        .not("customer_id", "is", null)
        .order("id"),
    ),
    fetchAll(() =>
      supabase
        .from("shipments")
        .select("id, number, purpose, stage, ship_date, receiver_name, receiver_location, customer_id, created_at, updated_at")
        .not("customer_id", "is", null)
        .order("id"),
    ),
    fetchAll(() =>
      supabase.from("assets").select("id, code, name, status, location, holder, customer_id, created_at, updated_at").not("customer_id", "is", null).order("id"),
    ),
  ]);

  const customers = custRes.data as unknown as { id: string; name: string; note: string | null; created_at: string; updated_at?: string }[];
  const leads: CustLead[] = (leadRes.data as unknown as Record<string, unknown>[]).map((r) => {
    const sales = (Array.isArray(r.sales) ? r.sales[0] : r.sales) as { full_name?: string } | null;
    return { ...(r as unknown as CustLead), value: Number(r.value) || 0, sales_name: sales?.full_name ?? null };
  });
  const manage = canManageCustomers(me);
  const dupIds = manage ? new Set(duplicateGroups(customers).flat()) : new Set<string>();
  const rows = buildCustomerRows(
    customers,
    leads,
    projectRes.data as unknown as CustProject[],
    shipRes.data as unknown as CustShipment[],
    assetRes.data as unknown as CustAsset[],
    dupIds,
  );
  const historyFailed = [leadRes, projectRes, shipRes, assetRes].some((r) => r.error);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 pb-16">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan &amp; Aset</p>
        <h1 className="text-2xl font-bold text-slate-900">Pelanggan</h1>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-600">
          Satu daftar pelanggan dari lead penjualan, proyek (mitra/klien), penerima kiriman, dan pemegang aset. Terisi otomatis
          dari nama yang diketik di modul-modul itu. Klik baris untuk melihat kontak, lokasi, dan seluruh riwayatnya langsung di sini.
          {manage && " Ganti nama & gabungkan nama ganda lewat tombol Kelola."}
        </p>
      </div>

      <GuideBox code="APP-22" section="Mencari dan membaca" title="Cara memakai daftar pelanggan" />

      {custRes.error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Daftar pelanggan gagal dimuat: {custRes.error.message}</p>
      )}
      {historyFailed && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Sebagian riwayat pelanggan gagal dimuat. Muat ulang halaman.</p>
      )}

      <CustomerBoard
        rows={rows}
        manage={manage}
        today={todayJakarta()}
        initial={{
          tab: str("tab"),
          q: str("q"),
          sales: str("pic"),
          leadStage: str("tahap"),
          activity: str("aktif"),
          duplicateOnly: str("mirip") === "1",
          sort: str("urut"),
        }}
      />
    </main>
  );
}
