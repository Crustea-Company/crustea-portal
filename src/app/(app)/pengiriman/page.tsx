import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { todayJakarta } from "@/lib/format";
import {
  SHIPMENT_COLUMNS,
  SHIPMENT_SORTS,
  SHIPMENT_TABS,
  canManageShipments,
  toShipment,
  type ShipmentSort,
  type ShipmentTab,
} from "@/lib/shipments";
import ShipmentList from "./ShipmentList";

export const metadata: Metadata = { title: "Pengiriman Alat - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export default async function PengirimanPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab: ShipmentTab = one(sp.tab) in SHIPMENT_TABS ? (one(sp.tab) as ShipmentTab) : "open";
  const q = one(sp.q);
  const sort: ShipmentSort = one(sp.urut) in SHIPMENT_SORTS ? (one(sp.urut) as ShipmentSort) : "terbaru";
  const supabase = await createClient();
  const today = todayJakarta();
  const [meRes, res] = await Promise.all([
    getCurrentEmployee(),
    fetchAll(() => supabase.from("shipments").select(SHIPMENT_COLUMNS).order("number", { ascending: false })),
  ]);
  const me = meRes!;

  if (res.error) {
    return (
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <h1 className="text-2xl font-bold text-slate-900">Pengiriman alat</h1>
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Halaman ini aktif setelah migrasi 036 (Pengiriman) dijalankan di Supabase.
        </p>
      </main>
    );
  }

  const all = (res.data as Record<string, unknown>[]).map(toShipment);
  const year = today.slice(0, 4);
  const month = today.slice(0, 7);
  const yearCost = all
    .filter((s) => s.stage !== "cancelled" && (s.ship_date ?? s.created_at).startsWith(year))
    .reduce((sum, s) => sum + s.total_cost, 0);
  const receivedThisMonth = all.filter((s) => s.received_on?.startsWith(month)).length;

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan & Aset</p>
          <h1 className="text-2xl font-bold text-slate-900">Pengiriman alat</h1>
          <p className="mt-1 text-sm text-slate-600">
            Dari permintaan kirim (gudang atau workshop vendor), ongkir F&amp;A / karyawan / customer, booking maks. 1×24 jam, sampai barang diterima.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link
            href="/pengiriman/ongkir"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cek ongkir
          </Link>
          <Link href="/pengiriman/baru" className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">
            + Minta pengiriman
          </Link>
        </div>
      </div>

      <GuideBox code="APP-15" title="Cara meminta pengiriman" />

      <ShipmentList
        shipments={all}
        initialTab={tab}
        initialQ={q}
        initialSort={sort}
        year={year}
        yearCost={yearCost}
        receivedThisMonth={receivedThisMonth}
        canManage={canManageShipments(me)}
        exportedBy={me.full_name}
        today={today}
      />
    </main>
  );
}
