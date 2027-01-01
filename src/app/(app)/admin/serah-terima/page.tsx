import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { loadHandover } from "@/lib/handover-data";
import { HANDOVER_HINT, HANDOVER_LABEL, HANDOVER_PARTS } from "@/lib/handover";
import HandoverForm from "./HandoverForm";
import CollapsibleCard from "@/components/CollapsibleCard";

export const metadata: Metadata = { title: "Serah terima - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const SHOW = 8; // contoh per bagian; sisanya hanya dihitung

// Serah terima pekerjaan karyawan yang keluar (audit I-10, migrasi 084). Khusus admin.
export default async function HandoverPage({ searchParams }: { searchParams: SearchParams }) {
  const me = (await getCurrentEmployee())!;
  if (me.app_role !== "admin") {
    return (
      <main className="mx-auto max-w-3xl px-4 py-6">
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Halaman ini khusus admin.</p>
      </main>
    );
  }
  const raw = (await searchParams).orang;
  const empId = typeof raw === "string" && /^[0-9a-f-]{36}$/i.test(raw) ? raw : null;
  const supabase = await createClient();
  const [empRes, peopleRes, handover] = await Promise.all([
    empId
      ? supabase.from("employees").select("id, full_name, dept_code, job_title, is_active, left_at").eq("id", empId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("employees").select("id, full_name, dept_code").eq("is_active", true).order("full_name"),
    empId ? loadHandover(supabase, empId) : Promise.resolve(null),
  ]);
  const emp = empRes.data;
  if (!emp || !handover) {
    return (
      <main className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-6">
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Karyawan tidak ditemukan.</p>
        <Link href="/admin" className="text-sm font-medium text-brand-700 hover:underline">
          ← Admin
        </Link>
      </main>
    );
  }
  const { data, error } = handover;
  const counts = Object.fromEntries(HANDOVER_PARTS.map((p) => [p, data[p].length])) as Record<(typeof HANDOVER_PARTS)[number], number>;
  const total = HANDOVER_PARTS.reduce((s, p) => s + counts[p], 0);
  const people = (peopleRes.data ?? []).filter((p) => p.id !== emp.id);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <Link href="/admin?bagian=karyawan" className="self-start text-sm font-medium text-brand-700 hover:underline">
        ← Kembali ke Admin
      </Link>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Admin</p>
        <h1 className="text-2xl font-bold text-slate-900">Serah terima: {emp.full_name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {emp.dept_code ?? "-"}
          {emp.job_title ? ` · ${emp.job_title}` : ""}
          {emp.is_active ? " · masih aktif" : ` · nonaktif${emp.left_at ? ` sejak ${formatDate(emp.left_at)}` : ""}`}
        </p>
        <p className="mt-1 text-sm text-slate-600">
          Pekerjaan yang masih terbuka atas nama {emp.full_name}. Pindahkan ke karyawan lain sekaligus; riwayat (tugas
          selesai, lead gagal, proyek selesai) tetap atas nama lama.
        </p>
      </div>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">Sebagian data gagal dimuat: {error}</p>
      )}

      <GuideBox code="APP-26" section="Serah terima" title="Cara serah terima pekerjaan" />
      {total === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          Tidak ada pekerjaan terbuka atas nama {emp.full_name}.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            {HANDOVER_PARTS.filter((p) => counts[p] > 0).map((p) => (
              <CollapsibleCard
                key={p}
                title={HANDOVER_LABEL[p]}
                badge={<span className="text-xs font-normal text-slate-500">({counts[p]})</span>}
                subtitle={HANDOVER_HINT[p] || undefined}
              >
                <ul className="mt-1 flex flex-col gap-1 text-sm">
                  {data[p].slice(0, SHOW).map((i) => (
                    <li key={i.id}>
                      <Link href={i.href} className="text-brand-700 hover:underline">
                        {i.label}
                      </Link>
                    </li>
                  ))}
                </ul>
                {counts[p] > SHOW && <p className="mt-1 text-xs text-slate-500">dan {counts[p] - SHOW} lainnya</p>}
              </CollapsibleCard>
            ))}
          </div>
          <HandoverForm fromId={emp.id} fromName={emp.full_name} people={people} counts={counts} />
        </>
      )}

      <Link href="/admin" className="text-sm font-medium text-brand-700 hover:underline">
        ← Admin
      </Link>
    </main>
  );
}
