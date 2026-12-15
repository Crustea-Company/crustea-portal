import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SHIPMENT_COLUMNS, canManageShipments, toShipment } from "@/lib/shipments";
import { canManageStock } from "@/lib/sales";
import { loadShipmentFormProps } from "@/lib/shipments-data";
import ShipmentForm from "../../ShipmentForm";

export const metadata: Metadata = { title: "Ubah Pengiriman - Crustea Portal" };

export default async function PengirimanUbahPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const res = await supabase.from("shipments").select(SHIPMENT_COLUMNS).eq("id", id).maybeSingle();
  if (!res.data) notFound();
  const props = await loadShipmentFormProps(supabase, (res.data as { lead_id: string | null }).lead_id, id);
  const s = toShipment(res.data as Record<string, unknown>);
  const allowed = (s.requested_by === me.id || canManageShipments(me)) && !["done", "cancelled"].includes(s.stage);
  if (!allowed) redirect(`/pengiriman/${id}`);
  const v = (x: string | null) => x ?? "";

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengiriman · {s.number}</p>
        <h1 className="text-2xl font-bold text-slate-900">Ubah pengiriman</h1>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <ShipmentForm
          id={s.id}
          optionsLocked={s.stage !== "requested"}
          departed={["in_transit", "received"].includes(s.stage)}
          canLinkStockAssets={canManageStock(me)}
          {...props}
          initial={{
            purpose: s.purpose,
            lead_id: v(s.lead_id),
            project_id: v(s.project_id),
            ship_date: v(s.ship_date),
            weight: s.weight,
            weight_unit: s.weight_unit,
            sender_name: v(s.sender_name),
            sender_phone: v(s.sender_phone),
            sender_location: v(s.sender_location),
            sender_address: v(s.sender_address),
            receiver_name: v(s.receiver_name),
            receiver_phone: v(s.receiver_phone),
            receiver_location: v(s.receiver_location),
            receiver_address: v(s.receiver_address),
            options: s.options.map((o) => ({ courier: o.courier ?? "", service: o.service ?? "", price: Number(o.price) || 0, eta: o.eta ?? "", note: o.note ?? "" })),
            items: s.items.length ? s.items : [{ name: "", qty: 1, unit: "Unit", asset_id: null }],
            paid_by: s.paid_by ?? "",
            notes: v(s.notes),
          }}
        />
      </div>
      <Link href={`/pengiriman/${s.id}`} className="text-sm font-medium text-brand-700 hover:underline">
        ← {s.number}
      </Link>
    </main>
  );
}
