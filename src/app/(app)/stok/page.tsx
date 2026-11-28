import type { Metadata } from "next";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatNumber, todayJakarta } from "@/lib/format";
import { canManageStock, stockCondition, type StockItem, type StockRow } from "@/lib/sales";
import { loadLeadFormProps } from "@/lib/sales-data";
import { StockItemForm, StockMoveForm } from "./StockForms";
import BulkStockSheet from "./BulkStockSheet";
import StockList, { MoveLine, type StockMoveRow } from "./StockList";

export const metadata: Metadata = { title: "Stok - Crustea Portal" };

export default async function StokPage() {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const canEdit = canManageStock(me);
  const today = todayJakarta();
  const [itemRes, overviewRes, moveRes, { products }] = await Promise.all([
    supabase.from("stock_items").select("id, code, name, product_code, unit, min_qty, notes, is_active").order("code"),
    supabase.rpc("stock_overview"),
    // "*" agar kolom request_id (migrasi 034) ikut terbaca bila sudah ada, tanpa error bila belum.
    supabase
      .from("stock_moves")
      .select("*, actor:employees!stock_moves_actor_fkey(full_name)")
      .order("created_at", { ascending: false })
      .limit(500),
    loadLeadFormProps(supabase),
  ]);
  const items = (itemRes.data ?? []) as StockItem[];
  const overview = new Map(
    ((overviewRes.data ?? []) as { item_id: string; on_hand: number; demand: number }[]).map((o) => [
      o.item_id,
      { onHand: Number(o.on_hand), demand: Number(o.demand) },
    ]),
  );
  const moves = ((moveRes.data ?? []) as unknown as StockMoveRow[]).map((m) => ({ ...m, request_id: m.request_id ?? null }));
  const rows: StockRow[] = items.map((item) => ({ item, ...(overview.get(item.id) ?? { onHand: 0, demand: 0 }) }));
  const active = rows.filter((r) => r.item.is_active);
  const attention = active.filter((r) => stockCondition(r).attention);
  const short = attention.filter((r) => r.onHand < 0 || r.onHand < r.demand).length;
  const monthStart = `${today.slice(0, 7)}-01`;
  const movesThisMonth = moves.filter((m) => m.moved_on >= monthStart).length;
  const itemById = new Map(items.map((i) => [i.id, i]));

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan & Aset</p>
          <h1 className="text-2xl font-bold text-slate-900">Stok</h1>
          <p className="mt-1 text-sm text-slate-600">
            Klik barang untuk melihat mutasinya dan mencatat masuk, keluar, atau stock opname. Kebutuhan = unit di lead
            tahap quotation sampai lunas; work order mengurangi stok otomatis.
          </p>
        </div>
        {canEdit && <StockItemForm products={products} />}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Barang aktif" value={active.length} />
        <Stat label="Kurang untuk pipeline" value={short} tone={short ? "red" : undefined} />
        <Stat label="Menipis / habis" value={attention.length - short} tone={attention.length - short ? "orange" : undefined} />
        <Stat label="Mutasi bulan ini" value={movesThisMonth} />
      </div>

      <StockList rows={rows} moves={moves} products={products} canEdit={canEdit} today={today} />

      {canEdit && active.length > 0 && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">Catat mutasi beberapa barang</summary>
          <p className="mt-1 text-sm text-slate-600">
            Pilih barangnya di sini, atau buka barang di daftar. Masuk dari pengadaan sebaiknya lewat halaman pengadaan
            (tombol Catat ke Stok / Aset) agar tertaut ke PR-nya.
          </p>
          <div className="mt-3">
            <StockMoveForm items={active.map((r) => r.item)} today={today} />
          </div>
        </details>
      )}

      {canEdit && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">Ubah barang & stok opname lewat Excel</summary>
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs text-slate-500">Ekspor semua barang beserta stok tercatat. Ubah data barang, tambah barang baru, atau isi kolom Hitung fisik untuk stok opname (selisihnya dicatat otomatis sebagai penyesuaian). Ada pratinjau dulu; belum ada yang tersimpan sebelum Anda menekan Terapkan.</p>
            <BulkStockSheet
              rows={items.map((i) => ({ item: i, onHand: overview.get(i.id)?.onHand ?? 0 }))}
              ctx={{ products }}
              exportedBy={me.full_name}
              today={today}
            />
          </div>
        </details>
      )}

      <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <summary className="cursor-pointer font-semibold text-slate-900">Riwayat mutasi semua barang</summary>
        {moves.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Belum ada mutasi.</p>
        ) : (
          <ul className="mt-2 flex flex-col divide-y divide-slate-100">
            {moves.slice(0, 50).map((m) => {
              const item = itemById.get(m.item_id);
              return <MoveLine key={m.id} m={m} itemLabel={item ? `${item.code} · ${item.name}` : "-"} />;
            })}
          </ul>
        )}
      </details>
    </main>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "red" | "orange" }) {
  const box =
    tone === "red" ? "border-red-200 bg-red-50" : tone === "orange" ? "border-orange-200 bg-orange-50" : "border-slate-200 bg-white";
  const text = tone === "red" ? "text-red-800" : tone === "orange" ? "text-orange-800" : "text-slate-900";
  return (
    <div className={`rounded-xl border p-3 shadow-sm ${box}`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${text}`}>{formatNumber(value)}</p>
    </div>
  );
}
