import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import CopyFromPreviousPicker, { type CopyCandidate } from "@/components/requests/CopyFromPreviousPicker";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadChargeProjects } from "@/lib/project-charge-data";
import { chargeInputOf, chargeOptions } from "@/lib/project-charge";
import type { PaymentData } from "@/lib/requests";
import PaymentForm, { type PaymentInitial } from "../PaymentForm";

export const metadata: Metadata = { title: "Permintaan Pembayaran - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function PembayaranBaruPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawSalin = Array.isArray(sp.salin) ? sp.salin[0] : sp.salin;
  const copyId = typeof rawSalin === "string" && UUID_RE.test(rawSalin) ? rawSalin : null;

  const supabase = await createClient();
  const me = (await getCurrentEmployee())!;
  const [charge, copyRes, historyRes] = await Promise.all([
    loadChargeProjects(supabase),
    copyId ? supabase.from("requests").select("*").eq("id", copyId).eq("kind", "payment").maybeSingle() : null,
    supabase
      .from("requests")
      .select("id, number, title, amount, created_at")
      .eq("requester_id", me.id)
      .eq("kind", "payment")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const src = copyRes?.data ?? null;
  const srcData = src ? (src.data as PaymentData) : null;
  const copyCharge = src ? chargeInputOf(src as { project_id?: string | null; budget_line_id?: string | null }) : undefined;
  const copiedInitial: PaymentInitial | undefined =
    src && srcData
      ? {
          charge: copyCharge,
          input: {
            ...srcData,
            payment_date: "",
            amount: Number(src.amount ?? 0),
          },
          attachments: [],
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
        <h1 className="text-2xl font-bold text-slate-900">Permintaan pembayaran</h1>
        <p className="mt-1 text-sm text-slate-600">
          Untuk pembayaran ke vendor/pihak lain. Ditinjau Finance & Accounting maksimal 2 hari kerja per status.
        </p>
      </div>
      <CopyFromPreviousPicker
        basePath="/pengajuan/pembayaran/baru"
        candidates={candidates}
        selectedId={src ? String(src.id) : null}
      />
      {src && (
        <p className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          Disalin dari <span className="font-mono font-semibold">{String(src.number)}</span> — isi tanggal pembayaran baru dan lampirkan invoice/dokumen terbaru sebelum mengirim.
        </p>
      )}
      <GuideBox code="APP-05" />
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <PaymentForm
          key={copyId ?? "new"}
          employeeId={me.id}
          fullName={me.full_name}
          projects={chargeOptions(charge.projects, copyCharge?.project_id ?? null)}
          initial={copiedInitial}
        />
      </div>
      <Link href="/pengajuan" className="text-sm font-medium text-brand-700 hover:underline">
        ← Pengajuan saya
      </Link>
    </main>
  );
}
