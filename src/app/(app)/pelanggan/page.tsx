import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatNumber } from "@/lib/format";
import {
  CUSTOMER_LIST_COLUMNS,
  canManageCustomers,
  customerTotal,
  duplicateGroups,
  filterCustomers,
  toCustomerSummary,
} from "@/lib/customers";

export const metadata: Metadata = { title: "Pelanggan - Crustea Portal" };

export default async function PelangganPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const { data, error } = await fetchAll(() => supabase.from("customers").select(CUSTOMER_LIST_COLUMNS).order("name"));
  const all = (data as unknown as Record<string, unknown>[]).map(toCustomerSummary);
  const list = filterCustomers(all, q);
  const dupIds = new Set(duplicateGroups(all).flat());
  const manage = canManageCustomers(me);

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan & Aset</p>
        <h1 className="text-2xl font-bold text-slate-900">Pelanggan</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Satu daftar pelanggan dari lead penjualan, proyek (mitra/klien), penerima kiriman, dan pemegang aset di luar
          perusahaan. Terisi otomatis dari nama yang diketik di modul-modul itu; klik nama untuk melihat riwayatnya.
          {manage && " Nama ganda bisa digabungkan di halaman pelanggan."}
        </p>
      </div>

      <GuideBox code="APP-22" section="Mencari dan membaca" title="Cara memakai daftar pelanggan" />
      <form className="flex gap-2" action="/pelanggan">
        <input
          name="q"
          defaultValue={q}
          placeholder="Cari nama pelanggan…"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        />
        <button className="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800">Cari</button>
      </form>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Daftar pelanggan gagal dimuat: {error.message}</p>}
      {manage && dupIds.size > 0 && !q && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {formatNumber(dupIds.size)} pelanggan bertanda <span className="font-semibold">mirip</span> punya nama yang sama bila
          tanda baca dibuang. Buka salah satunya lalu pakai Gabungkan bila memang pelanggan yang sama.
        </p>
      )}

      <p className="text-xs text-slate-500">
        {formatNumber(list.length)} dari {formatNumber(all.length)} pelanggan
      </p>
      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">
          {q ? "Tidak ada pelanggan yang cocok." : "Belum ada pelanggan."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/pelanggan/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50">
                <span className="min-w-0">
                  <span className="font-medium text-slate-900">{c.name}</span>
                  {dupIds.has(c.id) && manage && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">mirip</span>
                  )}
                  {c.note && <span className="block truncate text-xs text-slate-500">{c.note}</span>}
                </span>
                <span className="text-xs text-slate-500">
                  {[
                    c.leads && `${c.leads} lead`,
                    c.projects && `${c.projects} proyek`,
                    c.shipments && `${c.shipments} kiriman`,
                    c.assets && `${c.assets} aset`,
                  ]
                    .filter(Boolean)
                    .join(" · ") || (customerTotal(c) === 0 ? "belum dipakai" : "")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
