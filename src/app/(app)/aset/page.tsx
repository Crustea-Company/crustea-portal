import type { Metadata } from "next";
import Link from "next/link";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { isAssetSort, type AssetSort } from "@/lib/list-sort";
import {
  ASSET_CATEGORIES,
  ASSET_TABS,
  canManageAssets,
  toAsset,
  uniqueProducts,
  type AssetCategory,
  type AssetTab,
} from "@/lib/sales";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import AssetList from "./AssetList";

export const metadata: Metadata = { title: "Aset - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export default async function AsetPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab: AssetTab = one(sp.tab) in ASSET_TABS ? (one(sp.tab) as AssetTab) : "all";
  const category: AssetCategory | "" = one(sp.kategori) in ASSET_CATEGORIES ? (one(sp.kategori) as AssetCategory) : "";
  const productCodes = one(sp.produk)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const location = one(sp.lokasi);
  const q = one(sp.q);
  const holderId = /^[0-9a-f-]{36}$/i.test(one(sp.pemegang)) ? one(sp.pemegang) : "";
  const kuotaSoon = one(sp.kuota) === "segera";
  const garansiSoon = one(sp.garansi) === "segera";
  const rawSort = one(sp.urut);
  const sort: AssetSort = isAssetSort(rawSort)
    ? rawSort
    : garansiSoon
      ? "garansi_asc"
      : kuotaSoon
        ? "kuota_asc"
        : "terbaru";

  const supabase = await createClient();
  const [me, { data }, peopleRes, productsRes] = await Promise.all([
    getCurrentEmployee(),
    // "*" agar kolom request_id (migrasi 034), kolom IoT (migrasi 111), dan product_code (migrasi 123) ikut terbaca bila ada.
    fetchAll(() => supabase.from("assets").select("*").order("created_at", { ascending: false })),
    supabase.from("employees").select("id, full_name").eq("is_active", true).order("full_name"),
    supabase.from("products").select("code, name, valid_from").order("valid_from"),
  ]);
  const today = todayJakarta();
  const assets = (data as unknown as Record<string, unknown>[]).map(toAsset);
  const people = (peopleRes.data ?? []) as { id: string; full_name: string }[];
  const products = uniqueProducts((productsRes.data ?? []) as { code: string; name: string }[]);

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan &amp; Aset</p>
          <h1 className="text-2xl font-bold text-slate-900">Aset</h1>
          <p className="mt-1 text-sm text-slate-600">Aset tetap &amp; perangkat teknologi: dari serah terima sampai penghapusan.</p>
        </div>
        {canManageAssets(me!) && (
          <Link href="/aset/baru" className="shrink-0 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">
            + Serah terima aset
          </Link>
        )}
      </div>

      <GuideBox code="APP-10" section="Aset" title="Cara memakai Aset" />

      <AssetList
        assets={assets}
        people={people}
        products={products}
        today={today}
        canManage={canManageAssets(me!)}
        exportedBy={me!.full_name}
        initialTab={tab}
        initialCategory={category}
        initialProductCodes={productCodes}
        initialLocation={location}
        initialHolderId={holderId}
        initialKuotaSoon={kuotaSoon}
        initialGaransiSoon={garansiSoon}
        initialQ={q}
        initialSort={sort}
      />
    </main>
  );
}
