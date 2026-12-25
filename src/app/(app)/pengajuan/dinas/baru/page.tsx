import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { Suspense } from "react";
import CopyFromPreviousPicker, { type CopyCandidate } from "@/components/requests/CopyFromPreviousPicker";
import SopLink from "@/components/SopLink";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { loadTravelFormProps } from "@/lib/travel-data";
import type { TravelData } from "@/lib/travel";
import TravelForm, { type TravelInitial } from "../TravelForm";
import { loadChargeProjects } from "@/lib/project-charge-data";
import { chargeInputOf, chargeOptions } from "@/lib/project-charge";

export const metadata: Metadata = { title: "Penugasan Dinas - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function DinasBaruPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawSalin = Array.isArray(sp.salin) ? sp.salin[0] : sp.salin;
  const copyId = typeof rawSalin === "string" && UUID_RE.test(rawSalin) ? rawSalin : null;

  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const [props, charge, copyRes, historyRes] = await Promise.all([
    loadTravelFormProps(supabase, me.id, todayJakarta()),
    loadChargeProjects(supabase),
    copyId ? supabase.from("requests").select("*").eq("id", copyId).eq("kind", "travel").maybeSingle() : null,
    supabase
      .from("requests")
      .select("id, number, title, amount, created_at")
      .eq("requester_id", me.id)
      .eq("kind", "travel")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const src = copyRes?.data ?? null;
  const srcData = src ? (src.data as TravelData) : null;
  const copyCharge = src ? chargeInputOf(src as { project_id?: string | null; budget_line_id?: string | null }) : undefined;
  const copiedInitial: TravelInitial | undefined =
    src && srcData
      ? {
          charge: copyCharge,
          input: {
            assigner_id: (src.assigner_id as string | null) ?? "",
            destination: srcData.destination ?? "",
            target: srcData.target ?? "",
            depart_date: "",
            return_date: "",
            distance_km: srcData.distance_km ?? 0,
            province_factor: srcData.province_factor ?? 100,
            ticket: srcData.ticket ?? 0,
            private_km: srcData.private_km ?? 0,
            representation: srcData.representation ?? 0,
            advance: Boolean(srcData.advance),
            emergency_reason: "",
          },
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
        <h1 className="text-2xl font-bold text-slate-900">Penugasan perjalanan dinas</h1>
        <p className="mt-1 text-sm text-slate-600">
          Ajukan minimal {props.params.min_notice_days} hari kerja sebelum berangkat. Alur: penugas → surat tugas
          (Corporate Affairs) → verifikasi Finance.
        </p>
        <Suspense fallback={null}>
          <SopLink form="travel" />
        </Suspense>
      </div>
      <CopyFromPreviousPicker
        basePath="/pengajuan/dinas/baru"
        candidates={candidates}
        selectedId={src ? String(src.id) : null}
      />
      {src && (
        <p className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          Disalin dari <span className="font-mono font-semibold">{String(src.number)}</span> — isi tanggal berangkat & pulang yang baru sebelum mengirim.
        </p>
      )}
      <GuideBox code="APP-06" />
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <TravelForm
          key={copyId ?? "new"}
          meId={me.id}
          fullName={me.full_name}
          {...props}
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
