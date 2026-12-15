import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatNumber, todayJakarta } from "@/lib/format";
import { canManageStock, stockCondition, type StockItem, type StockRow } from "@/lib/sales";
import { OPEN_SHIPMENT_STAGES, type ShipmentStage } from "@/lib/shipments";
import { loadLeadFormProps } from "@/lib/sales-data";
import { StockItemForm, StockMoveForm } from "./StockForms";
import BulkStockSheet from "./BulkStockSheet";
import StockList, { MoveLine, type ActiveStockShipment, type StockMoveRow } from "./StockList";

export const metadata: Metadata = { title: "Stok - Crustea Portal" };

export default async function StokPage() {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const canEdit = canManageStock(me);
  const today = todayJakarta();
  const monthStart = `${today.slice(0, 7)}-01`;
  const MOVE_COLUMNS = "*, actor:employees!stock_moves_actor_fkey(full_name), lead:sales_leads(number)";
  const [itemRes, overviewRes, moveRes, monthRes, activeShipRes, { products }] = await Promise.all([
    // Tiap barang membawa 5 mutasi terakhirnya sendiri (audit S-19: dulu diambil dari 500 mutasi terbaru semua
    // barang, sehingga barang yang jarang bergerak tampil "Belum ada mutasi").
    supabase
      .from("stock_items")
      .select(`id, code, name, product_code, unit, min_qty, notes, is_active, stock_moves(${MOVE_COLUMNS})`)
      .order("code")
      .order("created_at", { referencedTable: "stock_moves", ascending: false })
      .limit(5, { referencedTable: "stock_moves" }),
    supabase.rpc("stock_overview"),
    // "*" agar kolom request_id (migrasi 034) ikut terbaca bila sudah ada, tanpa error bila belum.
    supabase.from("stock_moves").select(MOVE_COLUMNS).order("created_at", { ascending: false }).limit(50),
    supabase.from("stock_moves").select("id", { count: "exact", head: true }).gte("moved_on", monthStart),
    supabase
      .from("shipment_items")
      .select(
        "id, stock_item_id, qty, unit, deduct_stock, stock_move_id, shipment:shipments!inner(id, number, stage, purpose, receiver_location, lead_id)",
      )
      .not("stock_item_id", "is", null)
      .in("shipment.stage", [...OPEN_SHIPMENT_STAGES]),
    loadLeadFormProps(supabase),
  ]);
  // Gagal memuat = pesan, bukan stok 0 (audit S-19).
  const loadError = itemRes.error ?? overviewRes.error ?? moveRes.error ?? monthRes.error;
  if (loadError) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat stok: {loadError.message}. Muat ulang halaman.
        </p>
      </main>
    );
  }
  const toMove = (m: StockMoveRow) => ({ ...m, request_id: m.request_id ?? null });
  const itemRows = (itemRes.data ?? []) as unknown as (StockItem & { stock_moves: StockMoveRow[] })[];
  const items: StockItem[] = itemRows.map((r) => {
    const item: StockItem & { stock_moves?: unknown } = { ...r };
    delete item.stock_moves;
    return item;
  });
  const itemMoves = itemRows.flatMap((i) => i.stock_moves.map(toMove));
  const overview = new Map(
    ((overviewRes.data ?? []) as { item_id: string; on_hand: number; demand: number }[]).map((o) => [
      o.item_id,
      { onHand: Number(o.on_hand), demand: Number(o.demand) },
    ]),
  );
  const activeShipments: ActiveStockShipment[] = (
    (activeShipRes.data ?? []) as unknown as {
      id: number;
      stock_item_id: string | null;
      qty: number | null;
      unit: string | null;
      deduct_stock: boolean;
      stock_move_id: number | null;
      shipment: {
        id: string;
        number: string;
        stage: ShipmentStage;
        purpose: string;
        receiver_location: string | null;
        lead_id: string | null;
      } | null;
    }[]
  )
    .filter((r): r is typeof r & { stock_item_id: string; shipment: NonNullable<typeof r.shipment> } =>
      Boolean(r.stock_item_id && r.shipment),
    )
    .map((r) => ({
      id: r.id,
      stock_item_id: r.stock_item_id,
      qty: r.qty === null ? null : Number(r.qty),
      unit: r.unit,
      deduct_stock: Boolean(r.deduct_stock),
      stock_move_id: r.stock_move_id,
      shipment: r.shipment,
    }));

  const moves = ((moveRes.data ?? []) as unknown as StockMoveRow[]).map(toMove);
  const rows: StockRow[] = items.map((item) => ({ item, ...(overview.get(item.id) ?? { onHand: 0, demand: 0 }) }));
  const active = rows.filter((r) => r.item.is_active);
  const attention = active.filter((r) => stockCondition(r).attention);
  const short = attention.filter((r) => r.onHand < 0 || r.onHand < r.demand).length;
  const movesThisMonth = monthRes.count ?? 0;
  const itemById = new Map(items.map((i) => [i.id, i]));

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Penjualan & Aset</p>
          <h1 className="text-2xl font-bold text-slate-900">Stok</h1>
          <p className="mt-1 text-sm text-slate-600">
            Klik barang untuk melihat mutasinya, pengiriman aktif, dan mencatat masuk, keluar, atau stock opname.
            Kebutuhan = sisa unit di lead tahap quotation sampai lunas yang belum dikirim; stok berkurang otomatis saat
            kiriman berangkat atau work order (tidak dobel).
          </p>
        </div>
        {canEdit && <StockItemForm products={products} />}
      </div>

      <GuideBox code="APP-10" section="Stok" title="Cara memakai Stok" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Barang aktif" value={active.length} />
        <Stat label="Kurang untuk pipeline" value={short} tone={short ? "red" : undefined} />
        <Stat label="Menipis / habis" value={attention.length - short} tone={attention.length - short ? "orange" : undefined} />
        <Stat label="Mutasi bulan ini" value={movesThisMonth} />
      </div>

      <StockList
        rows={rows}
        moves={itemMoves}
        activeShipments={activeShipments}
        products={products}
        canEdit={canEdit}
        today={today}
      />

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
            {moves.map((m) => {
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
