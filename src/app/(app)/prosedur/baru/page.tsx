import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { canManageProcedures } from "@/lib/procedures";
import { createClient } from "@/lib/supabase/server";
import ProcedureEditor from "../ProcedureEditor";

export const metadata: Metadata = { title: "Tambah Prosedur - Crustea Portal" };

export default async function ProsedurBaru() {
  const me = (await getCurrentEmployee())!;
  if (!canManageProcedures(me)) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-6 text-sm text-slate-600">
        Halaman ini khusus Admin, CEO, dan tim Corporate Affairs.
      </main>
    );
  }
  const supabase = await createClient();
  const { data: departments } = await supabase.from("departments").select("code, name").order("code");

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
      <Link href="/prosedur" className="text-sm font-medium text-brand-700 hover:underline">
        ← Semua prosedur
      </Link>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Panduan kerja</p>
        <h1 className="text-2xl font-bold text-slate-900">Tambah prosedur</h1>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <ProcedureEditor
          id={null}
          departments={departments ?? []}
          initial={{
            title: "",
            sop_code: "",
            dept_code: "",
            sort_order: 100,
            summary: "",
            is_pinned: false,
            is_mandatory: false,
            body: "",
          }}
        />
      </div>
    </main>
  );
}
