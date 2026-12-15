import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ProcedureEditor from "../../ProcedureEditor";

export const metadata: Metadata = { title: "Ubah Prosedur - Crustea Portal" };

export default async function UbahProsedur({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getCurrentEmployee())!;
  if (me.app_role !== "admin") {
    return <main className="mx-auto max-w-4xl px-4 py-6 text-sm text-slate-600">Halaman ini khusus admin.</main>;
  }
  const supabase = await createClient();
  const [{ data: p }, { data: departments }] = await Promise.all([
    supabase.from("procedures").select("id, sop_code, title, dept_code, sort_order, body").eq("id", id).maybeSingle(),
    supabase.from("departments").select("code, name").order("code"),
  ]);
  if (!p) notFound();

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
      <Link href={`/prosedur/${p.id}`} className="text-sm font-medium text-brand-700 hover:underline">
        ← Kembali ke detail prosedur
      </Link>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Panduan kerja</p>
        <h1 className="text-2xl font-bold text-slate-900">Ubah prosedur</h1>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <ProcedureEditor
          id={p.id}
          departments={departments ?? []}
          initial={{
            title: p.title,
            sop_code: p.sop_code ?? "",
            dept_code: p.dept_code ?? "",
            sort_order: p.sort_order,
            body: p.body,
          }}
        />
      </div>
    </main>
  );
}
