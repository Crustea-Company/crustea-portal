import type { Metadata } from "next";
import Link from "next/link";
import GuideBox from "@/components/GuideBox";
import {
  PROJECT_COLUMNS,
  PROJECT_TYPES,
  STAGE_LABEL,
  isAquaEditor,
  type AquaProject,
  type AquaStage,
  type ProjectType,
} from "@/lib/aquaculture";
import { getCurrentEmployee } from "@/lib/auth";
import { isProjectSort, type ProjectSort } from "@/lib/list-sort";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import ProjectList, { PROJECT_VIEWS, type ProjectView } from "./ProjectList";

export const metadata: Metadata = { title: "Project berjalan - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

// Daftar proyek per jenis (Aquagrowth, Mini RAS, Workshop, Pelatihan, Grant, CSR, Proyek lain).
export default async function ProjectsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawType = one(sp.jenis);
  const type: ProjectType | "" = (PROJECT_TYPES as readonly string[]).includes(rawType) ? (rawType as ProjectType) : "";
  const rawView = one(sp.lihat);
  const view: ProjectView = rawView in PROJECT_VIEWS ? (rawView as ProjectView) : "aktif";
  const rawStage = one(sp.tahap);
  const stage: AquaStage | "" = rawStage in STAGE_LABEL ? (rawStage as AquaStage) : "";
  const picId = /^[0-9a-f-]{36}$/i.test(one(sp.pic)) ? one(sp.pic) : "";
  const q = one(sp.q);
  const rawSort = one(sp.urut);
  const sort: ProjectSort = isProjectSort(rawSort) ? rawSort : "tahap";

  const supabase = await createClient();
  const [me, projectRes, incomeRes, capitalRes] = await Promise.all([
    getCurrentEmployee(),
    fetchAll(() => supabase.from("aqua_projects").select(PROJECT_COLUMNS).order("created_at", { ascending: false })),
    fetchAll(() => supabase.from("revenues").select("aqua_project_id, amount").not("aqua_project_id", "is", null).eq("status", "paid")),
    // Aquagrowth: dana masuk = modal investor Lunas di jurnal proyek (audit D-1, migrasi 077).
    fetchAll(() => supabase.from("project_transactions").select("project_id, amount").eq("kind", "capital_in").eq("status", "paid")),
  ]);

  const all = projectRes.data as unknown as AquaProject[];
  const aquagrowth = new Set(all.filter((p) => p.type === "aquagrowth").map((p) => p.id));
  const incomeByProject: Record<string, number> = {};
  const addIncome = (id: string, amount: number) => {
    incomeByProject[id] = (incomeByProject[id] ?? 0) + amount;
  };
  for (const r of incomeRes.data as { aqua_project_id: string; amount: number }[]) {
    if (!aquagrowth.has(r.aqua_project_id)) addIncome(r.aqua_project_id, r.amount);
  }
  for (const t of capitalRes.data as { project_id: string; amount: number }[]) {
    if (aquagrowth.has(t.project_id)) addIncome(t.project_id, t.amount);
  }

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Project Management</p>
          <h1 className="text-2xl font-bold text-slate-900">Project berjalan</h1>
          <p className="mt-1 text-sm text-slate-600">
            Dari identifikasi peluang, kelayakan finansial &amp; RAB, kontrak, sampai eksekusi dan panen. Grant &amp; CSR: proposal sampai laporan.
          </p>
        </div>
        {isAquaEditor(me!) && (
          <Link
            href={type ? `/projects/baru?jenis=${type}` : "/projects/baru"}
            className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
          >
            + Catat peluang
          </Link>
        )}
      </div>

      <GuideBox code="APP-11" title="Cara memakai Project Management" />

      <ProjectList
        projects={all}
        incomeByProject={incomeByProject}
        nowMs={Date.now()}
        initialType={type}
        initialView={view}
        initialStage={stage}
        initialPicId={picId}
        initialQ={q}
        initialSort={sort}
      />
    </main>
  );
}
