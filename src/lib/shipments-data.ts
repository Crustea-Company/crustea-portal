import type { createClient } from "@/lib/supabase/server";
import { LEAD_COLUMNS, STAGE_LABEL, itemLabel, toLead, type Lead } from "./sales";
import { SHIPPABLE_LEAD_STAGES, itemsFromLead, type ShipmentItem, type ShippingRate } from "./shipments";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Lead closing untuk dropdown form: isian penerima & alat yang langsung dipakai saat lead dipilih.
export type LeadChoice = {
  id: string;
  number: string;
  customer: string;
  stage: string;
  stageLabel: string;
  paid: boolean; // sudah lunas (work order boleh dibuat)
  contact: string;
  location: string;
  items: ShipmentItem[];
};

export type StockChoice = { id: string; code: string; name: string; unit: string };

export function leadChoice(lead: Lead, productName: Map<string, string>, stockByProduct: Map<string, string>): LeadChoice {
  return {
    id: lead.id,
    number: lead.number,
    customer: lead.customer,
    stage: lead.stage,
    stageLabel: STAGE_LABEL[lead.stage],
    paid: lead.stage !== "won",
    contact: lead.contact ?? "",
    location: lead.location ?? "",
    items: itemsFromLead(lead, (it) => itemLabel(it, lead.notes, productName), stockByProduct),
  };
}

// Pilihan untuk form pengiriman: buku alamat, tarif ongkir, aset Crustea, barang stok, lead closing, proyek.
// extraLeadId: lead yang sudah tertaut (tetap muncul walau tahapnya tidak lagi closing).
export async function loadShipmentFormProps(supabase: Supabase, extraLeadId?: string | null) {
  const [bookRes, rateRes, assetRes, stockRes, leadRes, extraRes, projectRes, prodRes] = await Promise.all([
    supabase.from("delivery_book").select("kind, name, detail").order("name"),
    supabase.from("shipping_rates").select("*").order("origin").order("destination"),
    supabase.from("assets").select("id, code, name, location").neq("status", "disposed").order("name"),
    supabase.from("stock_items").select("id, code, name, unit, product_code").eq("is_active", true).order("code"),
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
  const stock = (stockRes.data ?? []) as (StockChoice & { product_code: string | null })[];
  const stockByProduct = new Map(stock.filter((s) => s.product_code).map((s) => [s.product_code as string, s.id]));
  const productName = new Map(((prodRes.data ?? []) as { code: string; name: string }[]).map((p) => [p.code, p.name]));
  const leads = ((leadRes.data ?? []) as Record<string, unknown>[]).map(toLead);
  const extra = extraRes?.data ? toLead(extraRes.data as Record<string, unknown>) : null;
  if (extra && !leads.some((l) => l.id === extra.id)) leads.unshift(extra);
  return {
    contacts: book.filter((b) => b.kind === "contact"),
    locations: book.filter((b) => b.kind === "location"),
    rates: ((rateRes.data ?? []) as ShippingRate[]).map((r) => ({ ...r, price: Number(r.price), final_price: Number(r.final_price) })),
    assets: (assetRes.data ?? []) as { id: string; code: string | null; name: string; location: string | null }[],
    stockItems: stock.map(({ id, code, name, unit }) => ({ id, code, name, unit })),
    leads: leads.map((l) => leadChoice(l, productName, stockByProduct)),
    projects: (projectRes.data ?? []) as { id: string; number: string; name: string }[],
  };
}
