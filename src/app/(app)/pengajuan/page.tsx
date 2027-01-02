import type { Metadata } from "next";
import Link from "next/link";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { REQUEST_COLUMNS, canSeeAllRequests, isFaHead, isTechOps, type RequestRow } from "@/lib/requests";
import { createClient } from "@/lib/supabase/server";
import { friendlySupabaseError } from "@/lib/supabase-error";
import MyRequestsBrowser from "./MyRequestsBrowser";
import NewRequestMenu from "./NewRequestMenu";

export const metadata: Metadata = { title: "Pengajuan - Crustea Portal" };

export default async function PengajuanPage() {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  // Penugasan dinas yang menunggu persetujuan saya (penugas) atau nomor surat tugas (Corporate Affairs).
  const isHr = me.dept_code === "CA" || me.app_role === "admin";
  const todoQuery = supabase
    .from("requests")
    .select(REQUEST_COLUMNS)
    .eq("kind", "travel")
    .or(isHr ? `and(status.eq.submitted,assigner_id.eq.${me.id}),status.eq.assigner_approved` : `and(status.eq.submitted,assigner_id.eq.${me.id})`)
    .neq("requester_id", me.id)
    .order("status_since");
  // Pengadaan yang menunggu saya: head dept (setujui PR), TechOps (vendor, penerimaan, aset), Head F&A.
  const procStatuses = [
    ...(me.app_role === "head" ? [`and(status.eq.submitted,dept_code.eq.${me.dept_code})`] : []),
    ...(isTechOps(me) ? ["status.in.(head_approved,po_issued,returned,paid)"] : []),
    ...(isFaHead(me) ? ["status.in.(fa_verified,received)"] : []),
  ];
  const procTodoQuery = procStatuses.length
    ? supabase
        .from("requests")
        .select(REQUEST_COLUMNS)
        .eq("kind", "procurement")
        .or(procStatuses.join(","))
        .neq("requester_id", me.id)
        .order("status_since")
    : Promise.resolve({ data: [] });
  // Tiga permintaan dijalankan bersamaan (database di luar negeri: tiap permintaan ~0,2 detik).
  const [{ data, error }, { data: todo }, { data: procTodo }] = await Promise.all([
    supabase.from("requests").select(REQUEST_COLUMNS).eq("requester_id", me.id).order("created_at", { ascending: false }),
    todoQuery,
    procTodoQuery,
  ]);
  const rows = (data ?? []) as unknown as RequestRow[];
  const waiting = [...(todo ?? []), ...(procTodo ?? [])] as unknown as RequestRow[];

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengajuan</p>
          <h1 className="text-2xl font-bold text-slate-900">Pengajuan saya</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canSeeAllRequests(me) && (
            <Link
              href="/pengajuan/review"
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Review F&amp;A
            </Link>
          )}
          <NewRequestMenu />
        </div>
      </div>

      <GuideBox code="APP-03" title="Cara mengajukan" />

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat pengajuan: {friendlySupabaseError(error)}
        </p>
      )}

      <MyRequestsBrowser rows={rows} waiting={waiting} />
    </main>
  );
}
