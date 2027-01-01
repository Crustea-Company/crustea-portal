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
  const expand = typeof sp.semua === "string" ? sp.semua : undefined;
  const q = cleanQuery(raw);
  const groups = q ? visibleGroups(await globalSearch(await createClient(), q, { expandModule: expand })) : [];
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
                {g.hasMore ? "+" : ""})
              </span>
            ) : undefined
          }
        >
          {g.failed ? (
            <p className="text-sm text-red-700">Gagal memuat hasil bagian ini.</p>
          ) : (
            <>
              <ul className="flex flex-col divide-y divide-slate-100">
                {g.hits.map((h) => (
                  <li key={h.key}>
                    <Link href={h.href} className="flex flex-col gap-0.5 py-2 hover:bg-slate-50">
                      <span className="text-sm text-slate-900">{h.title}</span>
                      {h.snippet && (
                        <span className="line-clamp-1 text-xs italic text-slate-600">
                          Cocok pada keterangan: {h.snippet}
                        </span>
                      )}
                      <span className="text-xs text-slate-500">{h.sub}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {g.hasMore && expand !== g.id && (
                <div className="mt-2 border-t border-slate-100 pt-2">
                  <Link
                    href={`/cari?q=${encodeURIComponent(raw)}&semua=${encodeURIComponent(g.id)}`}
                    className="inline-flex items-center text-xs font-medium text-brand-700 hover:underline"
                  >
                    Lihat semua hasil {g.label} →
                  </Link>
                </div>
              )}
              {expand === g.id && (
                <div className="mt-2 border-t border-slate-100 pt-2">
                  <Link
                    href={`/cari?q=${encodeURIComponent(raw)}`}
                    className="inline-flex items-center text-xs font-medium text-slate-500 hover:underline"
                  >
                    ← Ringkas kembali
                  </Link>
                </div>
              )}
            </>
          )}
        </CollapsibleCard>
      ))}
    </main>
  );
}
