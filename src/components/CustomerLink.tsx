import Link from "next/link";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type CustomerRef = { id: string; name: string } | null;

/** Pelanggan tertaut satu baris (migrasi 089). Dipanggil di dalam Promise.all halaman detail. */
export async function loadCustomerOf(
  supabase: Supabase,
  table: "sales_leads" | "shipments" | "aqua_projects" | "assets",
  id: string,
): Promise<CustomerRef> {
  const { data } = await supabase.from(table).select("customer:customers(id, name)").eq("id", id).maybeSingle();
  return ((data as { customer?: CustomerRef } | null)?.customer ?? null) as CustomerRef;
}

export default function CustomerLink({ customer, label = "Pelanggan" }: { customer: CustomerRef; label?: string }) {
  if (!customer) return null;
  return (
    <p className="text-sm text-slate-600">
      {label}:{" "}
      <Link href={`/pelanggan/${customer.id}`} className="font-medium text-brand-700 hover:underline">
        {customer.name}
      </Link>{" "}
      <span className="text-xs text-slate-500">(lihat riwayat)</span>
    </p>
  );
}
