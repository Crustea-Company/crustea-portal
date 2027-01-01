import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import type { PaymentData, ProcurementData, ReimburseData, RequestFile } from "@/lib/requests";
import type { AttachmentItem } from "@/components/requests/FileOrLinkInput";
import ReimburseForm from "../../reimburse/ReimburseForm";
import PaymentForm from "../../pembayaran/PaymentForm";
import TravelForm from "../../dinas/TravelForm";
import ProcurementForm from "../../pengadaan/ProcurementForm";
import { loadTravelFormProps } from "@/lib/travel-data";
import type { TravelData } from "@/lib/travel";
import CommissionForm from "../../komisi/CommissionForm";
import { loadCommissionFormProps } from "@/lib/commission-data";
import { loadClaimableLeads } from "@/lib/sales-data";
import type { CommissionData } from "@/lib/commission";
import { loadChargeProjects } from "@/lib/project-charge-data";
import { CHARGE_KINDS, chargeInputOf, chargeOptions } from "@/lib/project-charge";
import type { RequestKind } from "@/lib/requests";
import type { BankAccountLite } from "@/lib/bank-account";

export const metadata: Metadata = { title: "Ubah Pengajuan - Crustea Portal" };

type Params = Promise<{ id: string }>;

// Ubah pengajuan milik sendiri yang berstatus Draf / Perlu perbaikan, lalu kirim ulang.
export default async function UbahPengajuanPage({ params }: { params: Params }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  // Ronde 1: jalankan cek karyawan bersamaan dengan data pengajuan, lampiran, dan daftar proyek.
  const [meRes, reqRes, fileRes, chargeRes] = await Promise.all([
    getCurrentEmployee(),
    // "*" agar project_id/budget_line_id (migrasi 079) ikut terbaca bila sudah ada, tanpa error bila belum.
    supabase.from("requests").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("request_files")
      .select("id, kind, purpose, path, url, name, size_bytes, drive_upload_id")
      .eq("request_id", id)
      .eq("purpose", "proof")
      .order("created_at"),
    loadChargeProjects(supabase),
  ]);
  const me = meRes!;
  const req = reqRes.data;
  if (!req) notFound();
  if (req.requester_id !== me.id || !["draft", "needs_revision"].includes(req.status) || !["reimburse", "payment", "travel", "procurement", "commission"].includes(req.kind)) {
    redirect(`/pengajuan/${id}`);
  }

  const attachments: AttachmentItem[] = ((fileRes.data ?? []) as RequestFile[]).map((f) =>
    f.kind === "file"
      ? {
          key: f.id,
          kind: "file",
          id: f.id,
          path: f.path ?? "",
          name: f.name,
          size_bytes: f.size_bytes ?? 0,
          drive_upload_id: f.drive_upload_id ?? null,
        }
      : { key: f.id, kind: "link", id: f.id, url: f.url ?? "", name: f.name },
  );

  // Dibebankan ke proyek (audit I-1): reimburse, pembayaran, pengadaan.
  const charge = chargeInputOf(req as { project_id?: string | null; budget_line_id?: string | null });
  const projects = CHARGE_KINDS.includes(req.kind as RequestKind) ? chargeOptions(chargeRes.projects, charge.project_id) : [];
  // Reimburse ongkir kiriman (audit I-3, migrasi 082): tautannya tetap, tanpa pilihan proyek.
  const shipmentId = (req as { shipment_id?: string | null }).shipment_id ?? null;

  // Ronde 2: semua kebutuhan lanjutan per jenis pengajuan dijalankan paralel sekaligus.
  const [bankRes, shipmentRes, travelProps, commissionBase, claimableLeads] = await Promise.all([
    req.kind === "reimburse"
      ? supabase
          .from("employee_bank_accounts")
          .select("bank_name, account_number, account_holder")
          .eq("employee_id", me.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    shipmentId
      ? supabase.from("shipments").select("number, purpose, total_cost, payer_name").eq("id", shipmentId).maybeSingle()
      : Promise.resolve(null),
    req.kind === "travel" ? loadTravelFormProps(supabase, me.id, todayJakarta()) : Promise.resolve(null),
    req.kind === "commission" ? loadCommissionFormProps(supabase, me.id) : Promise.resolve(null),
    req.kind === "commission" ? loadClaimableLeads(supabase, me.id, req.id as string) : Promise.resolve(null),
  ]);
  const profileBank = (!bankRes.error ? bankRes.data : null) as BankAccountLite | null;
  const sh = (shipmentRes?.data ?? null) as
    | { number: string | null; purpose: string; total_cost: number | null; payer_name: string | null }
    | null;
  const reimburseShipment = sh
    ? { id: null, number: sh.number, purpose: sh.purpose, total_cost: sh.total_cost ?? 0, payer_name: sh.payer_name }
    : undefined;

  const travel = req.data as TravelData;
  const procurement = req.data as ProcurementData;
  const commissionProps = commissionBase ? { ...commissionBase, leads: claimableLeads ?? [] } : null;

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengajuan</p>
        <h1 className="text-2xl font-bold text-slate-900">
          {req.kind === "payment"
            ? "Perbaiki permintaan pembayaran"
            : req.kind === "travel"
              ? "Perbaiki penugasan dinas"
              : req.kind === "procurement"
                ? "Perbaiki permohonan pengadaan"
              : req.kind === "commission"
                ? "Perbaiki klaim komisi"
              : "Perbaiki klaim reimburse"}
        </h1>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        {travelProps ? (
          <TravelForm
            meId={me.id}
            fullName={me.full_name}
            {...travelProps}
            projects={projects}
            initial={{
              id: req.id as string,
              charge,
              attachments,
              input: {
                assigner_id: (req.assigner_id as string | null) ?? "",
                destination: travel.destination,
                target: travel.target,
                depart_date: travel.depart_date,
                return_date: travel.return_date,
                distance_km: travel.distance_km,
                province_factor: travel.province_factor,
                ticket: travel.ticket,
                private_km: travel.private_km,
                representation: travel.representation,
                advance: travel.advance,
                emergency_reason: travel.emergency_reason,
              },
            }}
          />
        ) : commissionProps ? (
          <CommissionForm
            employeeId={me.id}
            fullName={me.full_name}
            today={todayJakarta()}
            {...commissionProps}
            initial={{
              id: req.id as string,
              attachments,
              lines: ((req.data as CommissionData).lines ?? []).map((l) => ({
                customer: l.customer,
                invoice: l.invoice,
                closing_date: l.closing_date,
                product_code: l.product_code,
                units: l.units,
                sales_total: l.sales_total,
                justification: l.justification,
                referral_code: l.referral_code ?? "",
                lead_id: l.lead_id ?? null,
              })),
            }}
          />
        ) : req.kind === "procurement" ? (
          <ProcurementForm
            employeeId={me.id}
            fullName={me.full_name}
            deptCode={me.dept_code}
            today={todayJakarta()}
            projects={projects}
            initial={{
              id: req.id as string,
              charge,
              input: {
                title: req.title as string,
                specification: procurement.specification,
                quantity: procurement.quantity,
                unit: procurement.unit,
                estimate: procurement.estimate,
                budgeted: procurement.budgeted,
                needed_date: procurement.needed_date,
              },
              attachments,
            }}
          />
        ) : req.kind === "payment" ? (
          <PaymentForm
            employeeId={me.id}
            fullName={me.full_name}
            projects={projects}
            initial={{
              id: req.id as string,
              charge,
              input: { ...(req.data as PaymentData), amount: Number(req.amount) },
              attachments,
            }}
          />
        ) : (
          <ReimburseForm
            employeeId={me.id}
            fullName={me.full_name}
            today={todayJakarta()}
            projects={projects}
            shipment={reimburseShipment}
            profileBank={profileBank}
            initial={{
              id: req.id as string,
              charge,
              input: { ...(req.data as ReimburseData), description: req.title as string, amount: Number(req.amount) },
              attachments,
              paymentItems: (req as { payment_items?: unknown }).payment_items,
            }}
          />
        )}
      </div>
      <Link href={`/pengajuan/${id}`} className="text-sm font-medium text-brand-700 hover:underline">
        ← Kembali ke detail
      </Link>
    </main>
  );
}
