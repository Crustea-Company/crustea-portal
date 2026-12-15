import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { canManageStock } from "@/lib/sales";
import { createClient } from "@/lib/supabase/server";
import { loadShipmentFormProps } from "@/lib/shipments-data";
import ShipmentForm from "../ShipmentForm";
import type { ShipmentInput } from "../actions";

export const metadata: Metadata = { title: "Minta Pengiriman - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PengirimanBaruPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const uuid = (v: string | string[] | undefined) =>
    typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
  const leadId = uuid(sp.lead);
  const assetId = uuid(sp.aset);
  const stockId = uuid(sp.stok);
  const me = (await getCurrentEmployee())!;
  const canLink = canManageStock(me);
  const supabase = await createClient();
  const props = await loadShipmentFormProps(supabase, leadId);
  const lead = leadId ? (props.leads.find((l) => l.id === leadId) ?? null) : null;
  const asset = !lead && assetId ? (props.assets.find((a) => a.id === assetId) ?? null) : null;
  const stock = !lead && !asset && stockId ? (props.stockItems.find((x) => x.id === stockId) ?? null) : null;

  // Dari halaman lead (?lead=), detail aset (?aset=), atau halaman stok (?stok=): isi awal otomatis.
  const initial: ShipmentInput = {
    purpose: lead
      ? `${lead.number} · ${lead.customer}`
      : asset
        ? `Pengiriman aset ${asset.code ? `${asset.code} · ` : ""}${asset.name}`
        : stock
          ? `Pengiriman ${stock.name}`
          : "",
    lead_id: lead?.id ?? "",
    project_id: "",
    ship_date: "",
    weight: null,
    weight_unit: "kg",
    sender_name: asset?.holder ?? "",
    sender_phone: "",
    sender_location: asset?.location ?? "",
    sender_address: "",
    receiver_name: lead?.customer ?? "",
    receiver_phone: lead?.contact ?? "",
    receiver_location: lead?.location ?? "",
    receiver_address: "",
    options: [],
    items: lead?.items.length
      ? lead.items
      : asset
        ? [{ name: asset.name, qty: 1, unit: "Unit", asset_id: canLink ? asset.id : null }]
        : stock
          ? [
              {
                name: stock.name,
                qty: 1,
                unit: stock.unit || "Unit",
                asset_id: null,
                stock_item_id: stock.id,
                deduct_stock: canLink,
              },
            ]
          : [{ name: "", qty: 1, unit: "Unit", asset_id: null }],
    paid_by: "finance",
    notes: "",
  };

  const backHref = lead ? `/penjualan/${lead.id}` : asset ? `/aset/${asset.id}` : stock ? "/stok" : "/pengiriman";
  const backLabel = lead ? lead.number : asset ? (asset.code ?? asset.name) : stock ? "Stok" : "Pengiriman alat";

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengiriman alat</p>
        <h1 className="text-2xl font-bold text-slate-900">Minta pengiriman</h1>
        <p className="mt-1 text-sm text-slate-600">
          Pastikan berat/volume dan alamat (termasuk alamat workshop vendor bila kirim langsung) benar, lalu pilih
          penanggung ongkir. Bila ditanggung perusahaan, ajukan opsi ongkir ke F&amp;A; bila ditanggung customer, bisa
          langsung booking (target SLA 1×24 jam).
        </p>
      </div>
      <GuideBox code="APP-15" />
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <ShipmentForm initial={initial} canLinkStockAssets={canLink} {...props} />
      </div>
      <Link href={backHref} className="text-sm font-medium text-brand-700 hover:underline">
        ← {backLabel}
      </Link>
    </main>
  );
}
