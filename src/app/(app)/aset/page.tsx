import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatNumber, todayJakarta } from "@/lib/format";
import { normalizeText, searchTerms } from "@/lib/search";
import Highlight from "@/components/Highlight";
import {
  ASSET_CATEGORIES,
  ASSET_STATUS_STYLE,
  ASSET_TABS,
  assetRowLabel,
  assetTabOf,
  bookValue,
  canManageAssets,
  toAsset,
  type AssetCategory,
  type AssetTab,
} from "@/lib/sales";
import { dataPlanAlertOf } from "@/lib/asset-iot";

import BulkAssetSheet from "./BulkAssetSheet";

export const metadata: Metadata = { title: "Aset - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const rp = (n: number) => `Rp${formatNumber(n)}`;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const FIELD = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand-600";

export default async function AsetPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab: AssetTab = one(sp.tab) in ASSET_TABS ? (one(sp.tab) as AssetTab) : "all";
  const category = one(sp.kategori) in ASSET_CATEGORIES ? (one(sp.kategori) as AssetCategory) : null;
  const location = one(sp.lokasi);
  const q = one(sp.q);
  const holderId = /^[0-9a-f-]{36}$/i.test(one(sp.pemegang)) ? one(sp.pemegang) : "";
  const kuotaSoon = one(sp.kuota) === "segera";
  const terms = searchTerms(q);
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();
  // "*" agar kolom request_id (migrasi 034) ikut terbaca bila sudah ada, tanpa error bila belum.
  const { data } = await fetchAll(() => supabase.from("assets").select("*").order("created_at", { ascending: false }));
  const all = (data as unknown as Record<string, unknown>[]).map(toAsset);
  const active = all.filter((a) => a.status !== "disposed");
  const locations = [...new Set(active.map((a) => a.location?.trim()).filter((l): l is string => !!l))].sort((x, y) =>
    x.localeCompare(y, "id"),
  );
  // Pemegang karyawan yang saat ini memegang aset (untuk filter "aset apa saja yang dipegang si A").
  const holders = [...new Map(active.flatMap((a) => (a.holder_id && a.holder ? [[a.holder_id, a.holder] as const] : []))).entries()].sort((x, y) =>
    x[1].localeCompare(y[1], "id"),
  );
  const kuotaAlerts = active.filter((a) => dataPlanAlertOf(a.data_plan_expires_on, today).needsAction);
  const inTab = (t: AssetTab) => all.filter((a) => assetTabOf(a.status).includes(t));
  const list = inTab(tab).filter(
    (a) =>
      (!kuotaSoon || (a.status !== "disposed" && dataPlanAlertOf(a.data_plan_expires_on, today).needsAction)) &&
      (!category || a.category === category) &&
      (!location || (a.location ?? "").trim() === location) &&
      (!holderId || a.holder_id === holderId) &&
      (!terms.length ||
        terms.every((t) =>
          normalizeText(`${a.code ?? ""} ${a.name} ${a.location ?? ""} ${a.holder ?? ""} ${a.reference ?? ""} ${a.device_uid ?? ""} ${a.sim_number ?? ""}`).includes(t),
        )),
  );
  const totalBook = active.reduce((s, a) => s + (bookValue(a, today) ?? a.value ?? 0), 0);
  const valued = active.filter((a) => a.value !== null).length;
  const attention = inTab("attention").length;
  const href = (patch: Record<string, string | null>) => {
    const cur: Record<string, string | null> = {
      tab: tab === "all" ? null : tab,
      kategori: category,
      lokasi: location || null,
      q: q || null,
      pemegang: holderId || null,
      kuota: kuotaSoon ? "segera" : null,
      ...patch,
    };
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/aset?${s}` : "/aset";
  };

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan & Aset</p>
          <h1 className="text-2xl font-bold text-slate-900">Aset</h1>
          <p className="mt-1 text-sm text-slate-600">Aset tetap & perangkat teknologi: dari serah terima sampai penghapusan.</p>
        </div>
        {canManageAssets(me) && (
          <Link href="/aset/baru" className="shrink-0 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">
            + Serah terima aset
          </Link>
        )}
      </div>

      <GuideBox code="APP-10" section="Aset" title="Cara memakai Aset" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Aset aktif" value={formatNumber(active.length)} />
        <Stat
          label="Nilai buku (perkiraan)"
          value={valued ? rp(totalBook) : "–"}
          hint={valued < active.length ? `${formatNumber(active.length - valued)} aset belum punya nilai` : undefined}
        />
        <Link href={href({ tab: "attention", kuota: null })}>
          <Stat label="Perlu tindakan" value={formatNumber(attention)} warn={attention > 0} />
        </Link>
        <Link href={href({ tab: null, kuota: kuotaSoon ? null : "segera" })}>
          <Stat
            label="Paket data ≤ 7 hari"
            value={formatNumber(kuotaAlerts.length)}
            warn={kuotaAlerts.length > 0}
            hint={kuotaSoon ? "Filter aktif (klik batal)" : "Pengingat H-7 & H-2"}
          />
        </Link>
      </div>

      <nav className="flex gap-4 overflow-x-auto border-b border-slate-200 text-sm" aria-label="Kelompok aset">
        {(Object.keys(ASSET_TABS) as AssetTab[]).map((t) => (
          <Link
            key={t}
            href={href({ tab: t === "all" ? null : t })}
            className={`shrink-0 border-b-2 py-2 font-medium ${
              tab === t ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {ASSET_TABS[t]} <span className="tabular-nums">{inTab(t).length}</span>
          </Link>
        ))}
      </nav>

      <form action="/aset" className="flex flex-wrap items-center gap-2">
        {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
        <select name="kategori" defaultValue={category ?? ""} className={FIELD} aria-label="Kategori">
          <option value="">Semua kategori</option>
          {(Object.keys(ASSET_CATEGORIES) as AssetCategory[]).map((c) => (
            <option key={c} value={c}>
              {ASSET_CATEGORIES[c]}
            </option>
          ))}
        </select>
        <select name="lokasi" defaultValue={location} className={FIELD} aria-label="Lokasi">
          <option value="">Semua lokasi</option>
          {locations.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        {holders.length > 0 && (
          <select name="pemegang" defaultValue={holderId} className={FIELD} aria-label="Pemegang">
            <option value="">Semua pemegang</option>
            {holders.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Cari kode, nama, penerima, PR"
          className={`${FIELD} min-w-0 flex-1 sm:max-w-64`}
        />
        <button
          type="submit"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Terapkan
        </button>
        {(category || location || q || holderId || kuotaSoon) && (
          <Link href={href({ kategori: null, lokasi: null, q: null, pemegang: null, kuota: null })} className="text-sm text-brand-700 hover:underline">
            Hapus filter
          </Link>
        )}
      </form>

      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Tidak ada aset di sini.
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_170px_120px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 sm:grid">
            <span>Aset</span>
            <span>Lokasi · penerima</span>
            <span className="text-center">Status</span>
            <span className="text-right">Nilai buku</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {list.map((a) => {
              const book = bookValue(a, today);
              const planAlert = a.status !== "disposed" ? dataPlanAlertOf(a.data_plan_expires_on, today) : null;
              return (
                <li key={a.id}>
                  <Link
                    href={`/aset/${a.id}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-slate-50 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_170px_120px]"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                        <span className="truncate">
                          <Highlight text={a.name} terms={terms} />
                        </span>
                        {planAlert?.needsAction && (
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${planAlert.badgeStyle}`}>
                            📡 {planAlert.label}
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {a.code ? (
                          <span className="font-mono">
                            <Highlight text={a.code} terms={terms} />
                          </span>
                        ) : (
                          "Belum ada kode"
                        )}
                        {" · "}
                        {ASSET_CATEGORIES[a.category]}
                        {a.request_id && a.reference ? ` · dari ${a.reference.split(" · ")[0]}` : ""}
                      </span>
                    </span>
                    <span
                      className={`justify-self-end rounded-full px-2.5 py-0.5 text-center text-xs font-semibold sm:order-3 sm:justify-self-center ${ASSET_STATUS_STYLE[a.status]}`}
                    >
                      {assetRowLabel(a.status)}
                    </span>
                    <span className="min-w-0 truncate text-xs text-slate-500 sm:order-2">
                      <Highlight text={[a.location ?? "Lokasi belum diisi", a.holder].filter(Boolean).join(" · ")} terms={terms} />
                    </span>
                    <span className="justify-self-end text-right text-xs tabular-nums text-slate-500 sm:order-4 sm:text-sm sm:font-semibold sm:text-slate-900">
                      {book !== null ? rp(book) : a.value !== null ? rp(a.value) : "–"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {canManageAssets(me) && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">Ubah banyak aset lewat Excel</summary>
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs text-slate-500">
              Ekspor aset yang sedang tampil (ikut tab, filter, dan pencarian), ubah atau tambah di Excel, lalu impor kembali.
              Status aset tidak bisa diubah lewat file. Ada pratinjau dulu; belum ada yang tersimpan sebelum Anda menekan
              Terapkan.
            </p>
            <BulkAssetSheet assets={list} exportedBy={me.full_name} today={today} />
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
