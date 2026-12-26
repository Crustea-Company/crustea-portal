import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime } from "@/lib/format";
import { STATUS_LABEL, type TaskStatus } from "@/lib/tasks";
import ServerProcedureReader from "@/components/ServerProcedureReader";
import { stripGuideImages } from "@/lib/procedure-images";
import { availableGuideImages } from "@/lib/procedure-images-server";
import {
  PROCEDURE_KIND_LABELS,
  canManageProcedures,
  estimateReadMinutes,
  extractProcedureHeadings,
  procedureKindOf,
} from "@/lib/procedures";
import DeleteProcedureButton from "./DeleteProcedureButton";
import ProcedureToc from "./ProcedureToc";
import ProcedureToolbar from "./ProcedureToolbar";
import ReadAckCard from "./ReadAckCard";

export const metadata: Metadata = { title: "Prosedur - Crustea Portal" };

type ProcDetail = {
  id: string;
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  body: string;
  summary: string;
  is_pinned: boolean;
  is_mandatory: boolean;
  revision: number;
  updated_at: string;
  updated_by: string | null;
};

export default async function ProsedurDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  // Ronde 1: jalankan cek karyawan bersamaan dengan isi prosedur dan daftar gambar ilustrasi.
  const [meRes, procRes, images] = await Promise.all([
    getCurrentEmployee(),
    supabase
      .from("procedures")
      .select("id, sop_code, title, dept_code, body, summary, is_pinned, is_mandatory, revision, updated_at, updated_by")
      .eq("id", id)
      .maybeSingle(),
    availableGuideImages(),
  ]);
  const me = meRes!;
  const canManage = canManageProcedures(me);

  let p: ProcDetail | null = null;
  let migrationReady = true;

  if (procRes.error && procRes.error.code === "42703") {
    // Fallback bila migrasi 109 belum dijalankan di Supabase.
    migrationReady = false;
    const legacy = await supabase
      .from("procedures")
      .select("id, sop_code, title, dept_code, body, updated_at, updated_by")
      .eq("id", id)
      .maybeSingle();
    if (legacy.data) {
      p = {
        ...(legacy.data as Omit<ProcDetail, "summary" | "is_pinned" | "is_mandatory" | "revision">),
        summary: "",
        is_pinned: false,
        is_mandatory: false,
        revision: 1,
      };
    }
  } else if (procRes.data) {
    const raw = procRes.data as Record<string, unknown>;
    p = {
      id: String(raw.id),
      sop_code: (raw.sop_code as string | null) ?? null,
      title: String(raw.title ?? ""),
      dept_code: (raw.dept_code as string | null) ?? null,
      body: String(raw.body ?? ""),
      summary: String(raw.summary ?? ""),
      is_pinned: Boolean(raw.is_pinned),
      is_mandatory: Boolean(raw.is_mandatory),
      revision: Number(raw.revision ?? 1),
      updated_at: String(raw.updated_at ?? ""),
      updated_by: (raw.updated_by as string | null) ?? null,
    };
  }

  if (!p) notFound();

  const sopCode = p.sop_code?.trim() || null;

  // Ronde 2: muat status baca, statistik pembaca, nama editor, dan tugas terkait bersamaan.
  const [myReadRes, allReadsRes, activeEmpRes, editorRes, taskRes] = await Promise.all([
    supabase
      .from("procedure_reads")
      .select("revision, read_at")
      .eq("procedure_id", id)
      .eq("employee_id", me.id)
      .maybeSingle(),
    canManage
      ? supabase.from("procedure_reads").select("employee_id, revision").eq("procedure_id", id)
      : Promise.resolve({ data: null, error: null }),
    canManage
      ? supabase.from("employees").select("id", { count: "exact", head: true }).eq("is_active", true)
      : Promise.resolve({ count: null, error: null }),
    p.updated_by
      ? supabase.from("employees").select("full_name").eq("id", p.updated_by).maybeSingle()
      : Promise.resolve({ data: null }),
    sopCode
      ? supabase
          .from("tasks")
          .select("id, code, dept_code, title, status, deadline")
          .contains("sop_codes", [sopCode])
          .order("deadline", { ascending: true, nullsFirst: false })
          .limit(100)
      : Promise.resolve(null),
  ]);

  const editor = editorRes?.data as { full_name: string } | null;
  const sopTasks = (
    (taskRes?.data ?? []) as {
      id: string;
      code: string | null;
      dept_code: string;
      title: string;
      status: TaskStatus;
      deadline: string | null;
    }[]
  ).sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));

  const cleanBody = stripGuideImages(p.body, images);
  const headings = extractProcedureHeadings(cleanBody);
  const readMinutes = estimateReadMinutes(cleanBody, p.summary);
  const kind = procedureKindOf(p.sop_code);
  const hasToc = headings.length >= 2;

  const initialRead =
    !myReadRes.error && myReadRes.data
      ? {
          revision: Number(myReadRes.data.revision ?? 1),
          read_at: String(myReadRes.data.read_at),
        }
      : null;

  const readerStats =
    canManage && migrationReady && !allReadsRes.error && activeEmpRes.count !== null
      ? {
          readCount: (allReadsRes.data ?? []).filter((r) => Number(r.revision ?? 1) >= p!.revision).length,
          totalActive: activeEmpRes.count,
        }
      : null;

  const summaryLines = p.summary
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/prosedur" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
          ← Semua prosedur
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <ProcedureToolbar
            doc={{
              sop_code: p.sop_code,
              title: p.title,
              dept_code: p.dept_code,
              summary: p.summary,
              body: cleanBody,
              revision: p.revision,
              updated_at: p.updated_at,
            }}
          />
          {canManage && (
            <>
              <Link
                href={`/prosedur/${p.id}/ubah`}
                className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
              >
                Ubah
              </Link>
              <DeleteProcedureButton id={p.id} title={p.title} />
            </>
          )}
        </div>
      </div>

      {/* Header artikel */}
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800">
            {PROCEDURE_KIND_LABELS[kind]}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            {p.dept_code ? `Departemen ${p.dept_code}` : "Umum (Semua departemen)"}
          </span>
          {p.sop_code && (
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
              {p.sop_code}
            </span>
          )}
          {p.is_mandatory && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
              ★ Wajib dibaca
            </span>
          )}
          {p.is_pinned && !p.is_mandatory && (
            <span className="rounded-full bg-logo-lime/25 px-2.5 py-0.5 text-xs font-semibold text-brand-900">
              Unggulan
            </span>
          )}
        </div>

        <h1 className="mt-3 text-xl font-bold leading-snug text-slate-900 sm:text-2xl">{p.title}</h1>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          <span>⏱ Estimasi {readMinutes} menit baca</span>
          <span>
            Diperbarui {formatDateTime(p.updated_at)}
            {editor?.full_name ? ` oleh ${editor.full_name}` : ""}
          </span>
          {p.revision > 1 && <span>Versi {p.revision}</span>}
        </div>
      </header>

      {/* Kotak Ringkasan 30 Detik (TL;DR) */}
      {summaryLines.length > 0 && (
        <section
          aria-label="Ringkasan singkat"
          className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50/90 to-white p-4 shadow-2xs sm:p-5"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-800">
            <span aria-hidden>⚡</span>
            <span>Ringkasan 30 Detik (Inti Prosedur)</span>
          </div>
          {summaryLines.length === 1 ? (
            <p className="mt-2 text-sm leading-relaxed text-slate-800">{summaryLines[0]}</p>
          ) : (
            <ul className="mt-2.5 space-y-1.5 text-sm leading-relaxed text-slate-800">
              {summaryLines.map((line, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" aria-hidden />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Daftar isi versi HP */}
      {hasToc && <ProcedureToc headings={headings} variant="mobile" hasAck={migrationReady} />}

      {/* Tata letak utama: artikel + sidebar Daftar Isi di laptop */}
      <div className={hasToc ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_240px] lg:items-start" : "flex flex-col gap-5"}>
        <div className="flex min-w-0 flex-col gap-5">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-8">
            {cleanBody.trim() ? (
              <ServerProcedureReader body={cleanBody} canManage={canManage} />
            ) : (
              <p className="text-sm text-slate-500">Isi prosedur ini belum ditulis.</p>
            )}
          </article>

          {migrationReady && (
            <ReadAckCard
              procedureId={p.id}
              revision={p.revision}
              isMandatory={p.is_mandatory}
              initialRead={initialRead}
              readerStats={readerStats}
            />
          )}

          {sopCode && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 print:hidden">
              <h2 className="text-base font-bold text-slate-900">Tugas yang memakai SOP ini</h2>
              {taskRes?.error ? (
                <p className="mt-2 text-sm text-red-700">Daftar tugas gagal dimuat. Muat ulang halaman.</p>
              ) : sopTasks.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Belum ada tugas yang menautkan kode {sopCode}.</p>
              ) : (
                <ul className="mt-2 flex flex-col divide-y divide-slate-100">
                  {sopTasks.map((t) => (
                    <li key={t.id}>
                      <Link
                        href={`/tugas?${new URLSearchParams({ dept: t.dept_code, sprint: "semua" })}#task-${t.id}`}
                        className="-mx-2 flex flex-col gap-0.5 rounded-lg px-2 py-2 hover:bg-slate-50"
                      >
                        <span className="text-sm font-medium text-slate-800">{t.title}</span>
                        <span className="text-xs text-slate-500">
                          {[t.code, t.dept_code, STATUS_LABEL[t.status], t.deadline ? `tenggat ${formatDate(t.deadline)}` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>

        {hasToc && <ProcedureToc headings={headings} variant="desktop" hasAck={migrationReady} />}
      </div>
    </main>
  );
}
