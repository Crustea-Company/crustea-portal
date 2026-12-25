import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import CopyFromPreviousPicker, { type CopyCandidate } from "@/components/requests/CopyFromPreviousPicker";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadChargeProjects } from "@/lib/project-charge-data";
import { chargeInputOf, chargeOptions } from "@/lib/project-charge";
import { todayJakarta } from "@/lib/format";
import { SHIPMENT_CLAIM_COLUMNS, canClaimShipment, reimburseDraft, type ShipmentClaim } from "@/lib/shipment-claim";
import type { BankAccountLite } from "@/lib/bank-account";
import type { ReimburseData } from "@/lib/requests";
import ReimburseForm, { type ReimburseInitial, type ReimburseShipment } from "../ReimburseForm";

export const metadata: Metadata = { title: "Ajukan Reimburse - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const UUID_RE = /^[0-9a-f-]{36}$/i;

// ?kiriman=<id>: reimburse ongkir kiriman; ?salin=<id>: buat pengajuan baru serupa pengajuan lama.
export default async function ReimburseBaruPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawKiriman = Array.isArray(sp.kiriman) ? sp.kiriman[0] : sp.kiriman;
  const rawSalin = Array.isArray(sp.salin) ? sp.salin[0] : sp.salin;
  const shipmentId = typeof rawKiriman === "string" && UUID_RE.test(rawKiriman) ? rawKiriman : null;
  const copyId = !shipmentId && typeof rawSalin === "string" && UUID_RE.test(rawSalin) ? rawSalin : null;

  const supabase = await createClient();
  const me = (await getCurrentEmployee())!;
  const [charge, shipmentRes, copyRes, historyRes, bankRes] = await Promise.all([
    loadChargeProjects(supabase),
    shipmentId ? supabase.from("shipments").select(SHIPMENT_CLAIM_COLUMNS).eq("id", shipmentId).maybeSingle() : null,
    copyId ? supabase.from("requests").select("*").eq("id", copyId).eq("kind", "reimburse").maybeSingle() : null,
    !shipmentId
      ? supabase
          .from("requests")
          .select("id, number, title, amount, created_at")
          .eq("requester_id", me.id)
          .eq("kind", "reimburse")
          .order("created_at", { ascending: false })
          .limit(20)
      : null,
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

  const src = copyRes?.data ?? null;
  const srcData = src ? (src.data as ReimburseData) : null;
  const copyCharge = src ? chargeInputOf(src as { project_id?: string | null; budget_line_id?: string | null }) : undefined;
  const copiedInitial: ReimburseInitial | undefined =
    src && srcData
      ? {
          charge: copyCharge,
          input: {
            transaction_date: "",
            description: String(src.title ?? ""),
            details: srcData.details ?? "",
            categories: Array.isArray(srcData.categories) ? srcData.categories : [],
            category_other: srcData.category_other ?? "",
            amount: Number(src.amount ?? 0),
            mission: srcData.mission ?? null,
            no_mission_reason: srcData.no_mission_reason ?? "",
            bank_account: srcData.bank_account ?? "",
          },
          attachments: [],
          paymentItems: (src as { payment_items?: unknown }).payment_items,
        }
      : undefined;
  const candidates = ((historyRes?.data ?? []) as CopyCandidate[]).map((r) => ({
    ...r,
    amount: Number(r.amount ?? 0),
  }));

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengajuan</p>
        <h1 className="text-2xl font-bold text-slate-900">{claim ? "Reimburse ongkir kiriman" : "Klaim reimburse"}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Satu pengajuan untuk satu transaksi. Ditinjau Finance & Accounting maksimal 2 hari kerja per status.
        </p>
      </div>
      {!claim && (
        <CopyFromPreviousPicker
          basePath="/pengajuan/reimburse/baru"
          candidates={candidates}
          selectedId={src ? String(src.id) : null}
        />
      )}
      {src && (
        <p className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          Disalin dari <span className="font-mono font-semibold">{String(src.number)}</span> — isi tanggal transaksi baru dan lampirkan bukti nota sebelum mengirim.
        </p>
      )}
      {shipmentId && !claim && (
        <p className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
          Kiriman tidak ditemukan, sudah batal, belum ada ongkirnya, atau ongkirnya tidak ditalangi karyawan. Form di bawah
          adalah reimburse biasa.
        </p>
      )}
      <GuideBox code="APP-04" />
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <ReimburseForm
          key={copyId ?? "new"}
          employeeId={me.id}
          fullName={me.full_name}
          today={today}
          projects={chargeOptions(charge.projects, copyCharge?.project_id ?? null)}
          shipment={claim}
          initial={copiedInitial}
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
