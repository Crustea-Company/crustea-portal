import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime } from "@/lib/format";
import { STATUS_LABEL, type TaskStatus } from "@/lib/tasks";
import Markdown from "@/components/Markdown";
import { stripGuideImages } from "@/lib/procedure-images";
import { availableGuideImages } from "@/lib/procedure-images-server";
import DeleteProcedureButton from "./DeleteProcedureButton";

export const metadata: Metadata = { title: "Prosedur - Crustea Portal" };

export default async function ProsedurDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();

  const [{ data: p }, images] = await Promise.all([
    supabase
      .from("procedures")
      .select("id, sop_code, title, dept_code, body, updated_at, updated_by")
      .eq("id", id)
      .maybeSingle(),
    availableGuideImages(),
  ]);
  if (!p) notFound();

  const { data: editor } = p.updated_by
    ? await supabase.from("employees").select("full_name").eq("id", p.updated_by).maybeSingle()
    : { data: null };

  // Tugas yang menautkan SOP ini (kolom tasks.sop_codes); yang belum selesai di atas. Gagal dimuat = pesan, bukan "kosong".
  const sopCode = (p.sop_code as string | null)?.trim() || null;
  const taskRes = sopCode
    ? await supabase
        .from("tasks")
        .select("id, code, dept_code, title, status, deadline")
        .contains("sop_codes", [sopCode])
        .order("deadline", { ascending: true, nullsFirst: false })
        .limit(100)
    : null;
  const sopTasks = ((taskRes?.data ?? []) as { id: string; code: string | null; dept_code: string; title: string; status: TaskStatus; deadline: string | null }[])
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
      <Link href="/prosedur" className="text-sm text-brand-700 hover:underline">
        ← Semua prosedur
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">
            {p.dept_code ? `Prosedur ${p.dept_code}` : "Prosedur umum"}
            {p.sop_code && ` · ${p.sop_code}`}
          </p>
          <h1 className="text-2xl font-bold text-slate-900">{p.title}</h1>
          <p className="mt-1 text-xs text-slate-500">
            Diperbarui {formatDateTime(p.updated_at)}
            {editor?.full_name && ` oleh ${editor.full_name}`}
          </p>
        </div>
        {me.app_role === "admin" && (
          <div className="flex gap-2">
            <Link
              href={`/prosedur/${p.id}/ubah`}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Ubah
            </Link>
            <DeleteProcedureButton id={p.id} title={p.title} />
          </div>
        )}
      </div>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        {p.body.trim() ? (
          // Gambar yang file-nya belum ada di panduan-gambar/ dilewati.
          <Markdown>{stripGuideImages(p.body, images)}</Markdown>
        ) : (
          <p className="text-sm text-slate-500">Isi prosedur ini belum ditulis.</p>
        )}
      </article>

      {sopCode && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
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
    </main>
  );
}
