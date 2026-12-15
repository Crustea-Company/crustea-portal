import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatNumber, todayJakarta } from "@/lib/format";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  SHIPMENT_COLUMNS,
  SHIPMENT_SORTS,
  SHIPMENT_TABS,
  canManageShipments,
  inShipmentTab,
  sortShipments,
  itemsLabel,
  toShipment,
  type ShipmentSort,
  type ShipmentTab,
} from "@/lib/shipments";
import ShipmentList from "./ShipmentList";
import BulkShipmentSheet from "./BulkShipmentSheet";

export const metadata: Metadata = { title: "Pengiriman Alat - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const rp = (n: number) => `Rp${formatNumber(n)}`;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export default async function PengirimanPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab: ShipmentTab = one(sp.tab) in SHIPMENT_TABS ? (one(sp.tab) as ShipmentTab) : "open";
  const q = one(sp.q);
  const sort: ShipmentSort = one(sp.urut) in SHIPMENT_SORTS ? (one(sp.urut) as ShipmentSort) : "terbaru";
  const terms = searchTerms(q);
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();
  const res = await fetchAll(() => supabase.from("shipments").select(SHIPMENT_COLUMNS).order("number", { ascending: false }));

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
  const count = (t: ShipmentTab) => all.filter((s) => inShipmentTab(t, s)).length;
  const yearCost = all
    .filter((s) => s.stage !== "cancelled" && (s.ship_date ?? s.created_at).startsWith(year))
    .reduce((sum, s) => sum + s.total_cost, 0);
  const receivedThisMonth = all.filter((s) => s.received_on?.startsWith(month)).length;
  const list = sortShipments(all, sort)
    .filter((s) => inShipmentTab(tab, s))
    .filter(
      (s) =>
        !terms.length ||
        terms.every((t) =>
          normalizeText(
            [s.number, s.purpose, itemsLabel(s.items), s.sender_name, s.sender_location, s.receiver_name, s.receiver_location, s.courier, s.tracking_no, s.lead?.number]
              .filter(Boolean)
              .join(" "),
          ).includes(t),
        ),
    );
  const href = (t: ShipmentTab) => {
    const p = new URLSearchParams();
    if (t !== "open") p.set("tab", t);
    if (q) p.set("q", q);
    if (sort !== "terbaru") p.set("urut", sort);
    const s = p.toString();
    return s ? `/pengiriman?${s}` : "/pengiriman";
  };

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
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Link href={href("requested")}>
          <Stat label="Menunggu ongkir / booking" value={formatNumber(count("requested"))} warn={count("requested") > 0} />
        </Link>
        <Link href={href("in_transit")}>
          <Stat label="Dalam perjalanan" value={formatNumber(count("in_transit"))} />
        </Link>
        <Link href={href("nota")}>
          <Stat label="Nota belum lengkap" value={formatNumber(count("nota"))} warn={count("nota") > 0} />
        </Link>
        <Stat label={`Ongkir ${year}`} value={rp(yearCost)} hint={`${formatNumber(receivedThisMonth)} diterima bulan ini`} />
      </div>

      <nav className="flex gap-4 overflow-x-auto border-b border-slate-200 text-sm" aria-label="Tahap pengiriman">
        {(Object.keys(SHIPMENT_TABS) as ShipmentTab[]).map((t) => (
          <Link
            key={t}
            href={href(t)}
            className={`shrink-0 border-b-2 py-2 font-medium ${
              tab === t ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {SHIPMENT_TABS[t]} <span className="tabular-nums">{count(t)}</span>
          </Link>
        ))}
      </nav>

      <form action="/pengiriman" className="flex gap-2">
        {tab !== "open" && <input type="hidden" name="tab" value={tab} />}
        {sort !== "terbaru" && <input type="hidden" name="urut" value={sort} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Cari nomor, alat, keperluan, pengirim, penerima, resi"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand-600"
        />
        <button type="submit" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
          Cari
        </button>
      </form>

      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Tidak ada pengiriman di sini.
        </p>
      ) : (
        <ShipmentList list={list} terms={terms} initialSort={sort} />
      )}

      {canManageShipments(me) && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">Catat / ubah banyak pengiriman lewat Excel</summary>
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs text-slate-500">
              Ekspor pengiriman yang sedang tampil (ikut tab dan pencarian), ubah atau tambah baris di Excel, lalu impor kembali.
              Baris baru menjadi permintaan pengiriman (Menunggu ongkir). Tahap tidak bisa diubah lewat file. Ada pratinjau
              dulu; belum ada yang tersimpan sebelum Anda menekan Terapkan.
            </p>
            <BulkShipmentSheet shipments={list} exportedBy={me.full_name} today={today} />
          </div>
        </details>
      )}
    </main>
  );
}

function Stat({ label, value, warn, hint }: { label: string; value: string; warn?: boolean; hint?: string }) {
  return (
    <div className={`h-full rounded-xl border p-3 shadow-sm ${warn ? "border-orange-200 bg-orange-50" : "border-slate-200 bg-white"}`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${warn ? "text-orange-800" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
