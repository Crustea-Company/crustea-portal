import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { canReviewRequests } from "@/lib/requests";
import { PRODUCT_COLUMNS, isValidOn, toProduct } from "@/lib/commission";
import { formatNumber } from "@/lib/format";
import { STOCK_ITEM_COLUMNS, STOCK_MOVE_COLUMNS, normalizeLedger, projectStockByProduct } from "@/lib/project-ledger";
import ProductEditor from "./ProductEditor";
import ProductBrowser from "./ProductBrowser";
import BulkProductSheet from "./BulkProductSheet";

export const metadata: Metadata = { title: "Produk & Komisi - Crustea Portal" };

export default async function ProdukPage() {
  const me = (await getCurrentEmployee())!;
  const canEdit = canReviewRequests(me);
  const today = todayJakarta();
  const supabase = await createClient();
  const [{ data }, projectStockRes] = await Promise.all([
    supabase.from("products").select(PRODUCT_COLUMNS).order("name").order("valid_from", { ascending: false }),
    // Stok proyek yang ditautkan ke kode produk (audit D-2, migrasi 090), beserta mutasinya.
    supabase
      .from("project_stock_items")
      .select(`${STOCK_ITEM_COLUMNS}, project_id, project:aqua_projects(number, name), moves:project_stock_moves!project_stock_moves_item_id_fkey(${STOCK_MOVE_COLUMNS})`)
      .not("product_code", "is", null),
  ]);
  const products = (data ?? []).map((r) => toProduct(r as Record<string, unknown>));
  type StockRow = Record<string, unknown> & { project_id: string; project: { number: string | null; name: string } | null; moves: unknown[] };
  const stockRows = (projectStockRes.data ?? []) as unknown as StockRow[];
  const ledger = normalizeLedger({ budget: [], transactions: [], stockItems: stockRows, stockMoves: stockRows.flatMap((r) => r.moves ?? []) });
  const projectStock = projectStockByProduct(
    ledger.stockItems.map((it, i) => ({
      ...it,
      project_id: stockRows[i].project_id,
      project: `${stockRows[i].project?.number ?? ""} ${stockRows[i].project?.name ?? ""}`.trim(),
    })),
    ledger.stockMoves,
  );
  const productNames = new Map(products.map((p) => [p.code, p.name]));

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Master data</p>
          <h1 className="text-2xl font-bold text-slate-900">Produk & komisi</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Komisi = (total penjualan − HPP) × % komisi. Profit ≤ 0 berarti komisi 0. Jual di bawah harga minimal mengurangi
            komisi. {canEdit ? "Anda (admin/F&A) bisa mengubah data ini." : "Data diubah oleh admin/F&A."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/profil" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
            Kode referral saya
          </Link>
          <Link href="/pengajuan/komisi/baru" className="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800">
            + Klaim komisi
          </Link>
        </div>
      </div>

      <GuideBox code="APP-21" title="Cara membaca & mengubah produk" />
      {canEdit && <ProductEditor product={null} today={today} />}

      {canEdit && (
      <details className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium text-slate-700">Ubah banyak produk lewat Excel</summary>
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-xs text-slate-500">Ekspor semua versi harga produk, ubah atau tambah di Excel, lalu impor kembali. Ada pratinjau dulu; belum ada yang tersimpan sebelum Anda menekan Terapkan.</p>
          <BulkProductSheet products={products} exportedBy={me.full_name} today={today} />
        </div>
      </details>
      )}

      {projectStock.size > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">Stok produk di proyek</h2>
          <p className="text-xs text-slate-500">
            Produk jadi di stok proyek (Dashboard realisasi &gt; Stok) yang ditautkan ke kode produk. Stok perusahaan ada di halaman Stok.
          </p>
          <ul className="flex flex-col divide-y divide-slate-100 text-sm">
            {[...projectStock.entries()].map(([code, rows]) =>
              rows.map((r, i) => (
                <li key={`${code}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium text-slate-900">{productNames.get(code) ?? code}</span>
                    <span className="text-slate-500"> · {r.label} · </span>
                    <Link href={`/projects/dashboard?proyek=${r.projectId}&bagian=stok`} className="text-brand-700 hover:underline">
                      {r.project}
                    </Link>
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatNumber(r.balance)} {r.unit}
                  </span>
                </li>
              )),
            )}
          </ul>
        </section>
      )}

      <ProductBrowser
        current={products.filter((p) => isValidOn(p, today))}
        others={products.filter((p) => !isValidOn(p, today))}
        canEdit={canEdit}
        today={today}
      />
    </main>
  );
}
