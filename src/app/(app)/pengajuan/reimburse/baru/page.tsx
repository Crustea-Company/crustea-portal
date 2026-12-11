import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadChargeProjects } from "@/lib/project-charge-data";
import { chargeOptions } from "@/lib/project-charge";
import { todayJakarta } from "@/lib/format";
import { SHIPMENT_CLAIM_COLUMNS, canClaimShipment, reimburseDraft, type ShipmentClaim } from "@/lib/shipment-claim";
import type { BankAccountLite } from "@/lib/bank-account";
import ReimburseForm, { type ReimburseShipment } from "../ReimburseForm";

export const metadata: Metadata = { title: "Ajukan Reimburse - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// ?kiriman=<id>: reimburse ongkir yang ditalangi untuk kiriman itu (audit I-3, migrasi 082).
export default async function ReimburseBaruPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).kiriman;
  const shipmentId = typeof raw === "string" && /^[0-9a-f-]{36}$/i.test(raw) ? raw : null;
  const supabase = await createClient();
  const me = (await getCurrentEmployee())!;
  const [charge, shipmentRes, bankRes] = await Promise.all([
    loadChargeProjects(supabase),
    shipmentId ? supabase.from("shipments").select(SHIPMENT_CLAIM_COLUMNS).eq("id", shipmentId).maybeSingle() : null,
    supabase
      .from("employee_bank_accounts")
      .select("bank_name, account_number, account_holder")
      .eq("employee_id", me.id)
      .maybeSingle(),
  ]);
  const profileBank = (!bankRes.error ? bankRes.data : null) as BankAccountLite | null;
  const today = todayJakarta();
  const s = (shipmentRes?.data ?? null) as ShipmentClaim | null;
  const claim: ReimburseShipment | undefined =
    s && canClaimShipment(s)
      ? {
          id: s.id,
          number: s.number,
          purpose: s.purpose,
          total_cost: s.total_cost ?? 0,
          payer_name: s.payer_name,
          draft: reimburseDraft(s, today),
          nota_url: s.nota_url,
        }
      : undefined;
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengajuan</p>
        <h1 className="text-2xl font-bold text-slate-900">{claim ? "Reimburse ongkir kiriman" : "Klaim reimburse"}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Satu pengajuan untuk satu transaksi. Ditinjau Finance & Accounting maksimal 2 hari kerja per status.
        </p>
      </div>
      {shipmentId && !claim && (
        <p className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
          Kiriman tidak ditemukan, sudah batal, belum ada ongkirnya, atau ongkirnya tidak ditalangi karyawan. Form di bawah
          adalah reimburse biasa.
        </p>
      )}
      <GuideBox code="APP-04" />
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <ReimburseForm
          employeeId={me.id}
          fullName={me.full_name}
          today={today}
          projects={chargeOptions(charge.projects, null)}
          shipment={claim}
          profileBank={profileBank}
        />
      </div>
      <Link
        href={claim ? `/pengiriman/${claim.id}` : "/pengajuan"}
        className="text-sm font-medium text-brand-700 hover:underline"
      >
        {claim ? "← Kembali ke kiriman" : "← Pengajuan saya"}
      </Link>
    </main>
  );
}
