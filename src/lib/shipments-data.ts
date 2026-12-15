import type { createClient } from "@/lib/supabase/server";
import { LEAD_COLUMNS, STAGE_LABEL, itemLabel, toLead, type AssetStatus, type Lead } from "./sales";
import {
  OPEN_SHIPMENT_STAGES,
  SHIPPABLE_LEAD_STAGES,
  itemsFromLead,
  type ShipmentItem,
  type ShipmentStage,
  type ShippingRate,
} from "./shipments";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Lead closing untuk dropdown form: isian penerima & alat yang langsung dipakai saat lead dipilih.
export type LeadChoice = {
  id: string;
  number: string;
  customer: string;
  stage: string;
  stageLabel: string;
  paid: boolean; // sudah lunas (work order boleh dibuat)
  workOrderDone: boolean; // sudah masuk tahap work order / terpasang / feedback
  contact: string;
  location: string;
  productCodes: string[];
  items: ShipmentItem[];
};

export type StockChoice = {
  id: string;
  code: string;
  name: string;
  unit: string;
  product_code: string | null;
  onHand: number;
};

export type AssetChoice = {
  id: string;
  code: string | null;
  name: string;
  location: string | null;
  holder: string | null;
  status: AssetStatus;
  activeShipment: { id: string; number: string; stage: ShipmentStage } | null;
};

export function leadChoice(lead: Lead, productName: Map<string, string>, stockByProduct: Map<string, string>): LeadChoice {
  return {
    id: lead.id,
    number: lead.number,
    customer: lead.customer,
    stage: lead.stage,
    stageLabel: STAGE_LABEL[lead.stage],
    paid: lead.stage !== "won",
    workOrderDone: ["work_order", "installed", "feedback"].includes(lead.stage),
    contact: lead.contact ?? "",
    location: lead.location ?? "",
    productCodes: lead.items.map((it) => it.product_code).filter((c): c is string => !!c),
    items: itemsFromLead(lead, (it) => itemLabel(it, lead.notes, productName), stockByProduct),
  };
}

// Pilihan untuk form pengiriman: buku alamat, tarif ongkir, aset Crustea (beserta status & kiriman aktif),
// barang stok (beserta sisa stok tersedia), lead closing, proyek.
// extraLeadId: lead yang sudah tertaut (tetap muncul walau tahapnya tidak lagi closing).
// excludeShipmentId: kiriman yang sedang diubah agar asetnya tidak dianggap "sedang di kiriman lain".
export async function loadShipmentFormProps(
  supabase: Supabase,
  extraLeadId?: string | null,
  excludeShipmentId?: string | null,
) {
  const [bookRes, rateRes, assetRes, activeAssetRes, stockRes, overviewRes, leadRes, extraRes, projectRes, prodRes] =
    await Promise.all([
      supabase.from("delivery_book").select("kind, name, detail").order("name"),
      supabase.from("shipping_rates").select("*").order("origin").order("destination"),
      supabase.from("assets").select("id, code, name, location, holder, status").neq("status", "disposed").order("name"),
      supabase
        .from("shipment_items")
        .select("asset_id, shipment:shipments!inner(id, number, stage)")
        .not("asset_id", "is", null)
        .in("shipment.stage", [...OPEN_SHIPMENT_STAGES]),
      supabase.from("stock_items").select("id, code, name, unit, product_code").eq("is_active", true).order("code"),
      supabase.rpc("stock_overview"),
      supabase
        .from("sales_leads")
        .select(LEAD_COLUMNS)
        .in("stage", SHIPPABLE_LEAD_STAGES)
        .order("closed_on", { ascending: false })
        .limit(300),
      extraLeadId ? supabase.from("sales_leads").select(LEAD_COLUMNS).eq("id", extraLeadId).maybeSingle() : null,
      supabase.from("aqua_projects").select("id, number, name").neq("stage", "cancelled").order("created_at", { ascending: false }),
      supabase.from("products").select("code, name"),
    ]);
  const book = (bookRes.data ?? []) as { kind: "contact" | "location"; name: string; detail: string | null }[];
  const onHandById = new Map(
    ((overviewRes.data ?? []) as { item_id: string; on_hand: number }[]).map((o) => [o.item_id, Number(o.on_hand)]),
  );
  const rawStock = (stockRes.data ?? []) as { id: string; code: string; name: string; unit: string; product_code: string | null }[];
  const stock: StockChoice[] = rawStock.map((s) => ({
    ...s,
    onHand: onHandById.get(s.id) ?? 0,
  }));
  const stockByProduct = new Map(stock.filter((s) => s.product_code).map((s) => [s.product_code as string, s.id]));
  const productName = new Map(((prodRes.data ?? []) as { code: string; name: string }[]).map((p) => [p.code, p.name]));

  const activeByAsset = new Map<string, { id: string; number: string; stage: ShipmentStage }>();
  for (const r of (activeAssetRes.data ?? []) as unknown as {
    asset_id: string | null;
    shipment: { id: string; number: string; stage: ShipmentStage } | null;
  }[]) {
    if (!r.asset_id || !r.shipment) continue;
    if (excludeShipmentId && r.shipment.id === excludeShipmentId) continue;
    if (!activeByAsset.has(r.asset_id)) activeByAsset.set(r.asset_id, r.shipment);
  }
  const assets: AssetChoice[] = ((assetRes.data ?? []) as {
    id: string;
    code: string | null;
    name: string;
    location: string | null;
    holder: string | null;
    status: AssetStatus;
  }[]).map((a) => ({
    ...a,
    activeShipment: activeByAsset.get(a.id) ?? null,
  }));

  const leads = ((leadRes.data ?? []) as Record<string, unknown>[]).map(toLead);
  const extra = extraRes?.data ? toLead(extraRes.data as Record<string, unknown>) : null;
  if (extra && !leads.some((l) => l.id === extra.id)) leads.unshift(extra);
  return {
    contacts: book.filter((b) => b.kind === "contact"),
    locations: book.filter((b) => b.kind === "location"),
    rates: ((rateRes.data ?? []) as ShippingRate[]).map((r) => ({ ...r, price: Number(r.price), final_price: Number(r.final_price) })),
    assets,
    stockItems: stock,
    leads: leads.map((l) => leadChoice(l, productName, stockByProduct)),
    projects: (projectRes.data ?? []) as { id: string; number: string; name: string }[],
  };
}
