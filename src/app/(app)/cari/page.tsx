import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cleanQuery, visibleGroups, MIN_QUERY } from "@/lib/global-search";
import { globalSearch } from "@/lib/global-search-data";
import CollapsibleCard from "@/components/CollapsibleCard";

export const metadata: Metadata = { title: "Cari - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function CariPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const raw = typeof sp.q === "string" ? sp.q : "";
  const q = cleanQuery(raw);
  const groups = q ? visibleGroups(await globalSearch(await createClient(), q)) : [];
  const total = groups.reduce((t, g) => t + g.hits.length, 0);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <form action="/cari" className="flex gap-2">
        <input
          type="search"
          name="q"
          defaultValue={raw}
          placeholder="Nomor pengajuan, nama pelanggan, kode tugas, nama aset..."
          aria-label="Kata kunci"
          autoFocus
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
        />
        <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white hover:bg-brand-800">
          Cari
        </button>
      </form>

      {!raw.trim() && <p className="text-sm text-slate-500">Ketik nomor atau nama apa saja. Pencarian mencakup pengajuan, tugas, penjualan, pengiriman, aset, stok, proyek, program, dan prosedur.</p>}
      {raw.trim() && !q && <p className="text-sm text-slate-500">Ketik minimal {MIN_QUERY} huruf.</p>}
      {q && total === 0 && groups.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Tidak ada hasil untuk &ldquo;{q}&rdquo;.</p>
      )}

      {groups.map((g) => (
        <CollapsibleCard
          key={g.id}
          title={g.label}
          badge={
            g.hits.length > 0 ? (
              <span className="text-xs font-normal text-slate-500">
                ({g.hits.length}
                {g.hits.length >= 8 ? "+" : ""})
              </span>
            ) : undefined
          }
        >
          {g.failed ? (
            <p className="text-sm text-red-700">Gagal memuat hasil bagian ini.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-slate-100">
              {g.hits.map((h) => (
                <li key={h.key}>
                  <Link href={h.href} className="flex flex-col gap-0.5 py-2 hover:bg-slate-50">
                    <span className="text-sm text-slate-900">{h.title}</span>
                    <span className="text-xs text-slate-500">{h.sub}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleCard>
      ))}
    </main>
  );
}
