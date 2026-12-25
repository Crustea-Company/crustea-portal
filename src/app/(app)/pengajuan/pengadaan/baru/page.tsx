import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { Suspense } from "react";
import CopyFromPreviousPicker, { type CopyCandidate } from "@/components/requests/CopyFromPreviousPicker";
import SopLink from "@/components/SopLink";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadChargeProjects } from "@/lib/project-charge-data";
import { chargeInputOf, chargeOptions } from "@/lib/project-charge";
import { todayJakarta } from "@/lib/format";
import type { ProcurementData } from "@/lib/requests";
import ProcurementForm, { type ProcurementInitial } from "../ProcurementForm";

export const metadata: Metadata = { title: "Pengadaan Barang & Jasa - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function PengadaanBaruPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawSalin = Array.isArray(sp.salin) ? sp.salin[0] : sp.salin;
  const copyId = typeof rawSalin === "string" && UUID_RE.test(rawSalin) ? rawSalin : null;

  const supabase = await createClient();
  const me = (await getCurrentEmployee())!;
  const [charge, copyRes, historyRes] = await Promise.all([
    loadChargeProjects(supabase),
    copyId ? supabase.from("requests").select("*").eq("id", copyId).eq("kind", "procurement").maybeSingle() : null,
    supabase
      .from("requests")
      .select("id, number, title, amount, created_at")
      .eq("requester_id", me.id)
      .eq("kind", "procurement")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const src = copyRes?.data ?? null;
  const srcData = src ? (src.data as ProcurementData) : null;
  const copyCharge = src ? chargeInputOf(src as { project_id?: string | null; budget_line_id?: string | null }) : undefined;
  const copiedInitial: ProcurementInitial | undefined =
    src && srcData
      ? {
          charge: copyCharge,
          input: {
            title: String(src.title ?? ""),
            specification: srcData.specification ?? "",
            quantity: srcData.quantity ?? 1,
            unit: srcData.unit ?? "",
            estimate: srcData.estimate ?? 0,
            budgeted: Boolean(srcData.budgeted),
            needed_date: "",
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
        <h1 className="text-2xl font-bold text-slate-900">Permohonan pengadaan (PR)</h1>
        <p className="mt-1 text-sm text-slate-600">
          Untuk membeli barang atau jasa. Alur: head departemen → TechOps membandingkan minimal 3 vendor → Finance →
          Head F&A (≥ Rp5 juta: CEO) → PO terbit → barang diterima → pembayaran vendor.
        </p>
        <Suspense fallback={null}>
          <SopLink form="procurement" />
        </Suspense>
      </div>
      <CopyFromPreviousPicker
        basePath="/pengajuan/pengadaan/baru"
        candidates={candidates}
        selectedId={src ? String(src.id) : null}
      />
      {src && (
        <p className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          Disalin dari <span className="font-mono font-semibold">{String(src.number)}</span> — isi tanggal dibutuhkan baru dan periksa kembali jumlah serta estimasinya sebelum mengirim.
        </p>
      )}
      <GuideBox code="APP-07" />
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <ProcurementForm
          key={copyId ?? "new"}
          employeeId={me.id}
          fullName={me.full_name}
          deptCode={me.dept_code}
          today={todayJakarta()}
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
