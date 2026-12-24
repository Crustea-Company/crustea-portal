"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import type { Employee } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  PROJECT_HEALTH_LABEL,
  PROJECT_HEALTH_STYLE,
  PROJECT_PRIORITY_LABEL,
  PROJECT_PRIORITY_STYLE,
  canManageProject,
  canPrioritizeProject,
  isProjectMember,
  type AquaProject,
  type ProjectHealth,
  type ProjectMilestone,
  type ProjectUpdate,
} from "@/lib/aquaculture";
import type { EmployeeLite } from "@/lib/tasks";
import BulkProjectMilestoneSheet from "./BulkProjectMilestoneSheet";
import {
  addProjectMilestone,
  addProjectUpdate,
  deleteProjectMilestone,
  loadProjectUpdatesAndKpis,
  setProjectPriority,
  toggleProjectMilestone,
} from "./workspace-actions";

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export default function ProjectOverviewTab({
  project,
  employees,
  me,
  today,
  onProjectUpdated,
  onOpenSettings,
}: {
  project: AquaProject;
  employees: EmployeeLite[];
  me: Pick<Employee, "id" | "app_role" | "dept_code" | "full_name">;
  today: string;
  onProjectUpdated: (updated: AquaProject) => void;
  onOpenSettings: () => void;
}) {
  const [updates, setUpdates] = useState<ProjectUpdate[]>([]);
  const [kpis, setKpis] = useState<{ id: number; dept_code: string; item: string; is_done: boolean }[]>([]);
  const [loadingExtra, setLoadingExtra] = useState(true);

  const [msTitle, setMsTitle] = useState("");
  const [msDue, setMsDue] = useState("");
  const [msPic, setMsPic] = useState("");
  const [updHealth, setUpdHealth] = useState<ProjectHealth>(project.health ?? "on_track");
  const [updBody, setUpdBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let active = true;
    setLoadingExtra(true);
    setUpdHealth(project.health ?? "on_track");
    loadProjectUpdatesAndKpis(project.id).then((res) => {
      if (!active) return;
      if (res.ok) {
        setUpdates(res.updates);
        setKpis(res.kpis);
      }
      setLoadingExtra(false);
    });
    return () => {
      active = false;
    };
  }, [project.id, project.health]);

  const activeEmployees = useMemo(
    () => [...employees].filter((e) => e.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name, "id")),
    [employees],
  );

  const canManage = canManageProject(project, me);
  const canEditMemberContent = isProjectMember(project, me) || canManage;
  const canPrio = canPrioritizeProject(project.dept_code, me);

  const milestones = useMemo(
    () =>
      [...(project.project_milestones ?? [])].sort((a, b) =>
        (a.due_date ?? "9999-12-31").localeCompare(b.due_date ?? "9999-12-31"),
      ),
    [project.project_milestones],
  );
  const members = useMemo(
    () => [...(project.project_members ?? [])].sort((a, b) => Number(b.is_lead) - Number(a.is_lead)),
    [project.project_members],
  );

  const span =
    project.start_date && project.end_date ? Math.max(1, daysBetween(project.start_date, project.end_date)) : null;
  const elapsed = span
    ? Math.min(100, Math.max(0, Math.round((daysBetween(project.start_date!, today) / span) * 100)))
    : null;

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!msTitle.trim()) return;
    setErr(null);
    start(async () => {
      const res = await addProjectMilestone(project.id, { title: msTitle, due_date: msDue, pic_id: msPic });
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      setMsTitle("");
      setMsDue("");
      setMsPic("");
      onProjectUpdated({
        ...project,
        project_milestones: [...(project.project_milestones ?? []), res.milestone],
      });
    });
  };

  const handleToggleMilestone = (m: ProjectMilestone) => {
    setErr(null);
    const nextDone = !m.done_at;
    start(async () => {
      const res = await toggleProjectMilestone(project.id, m.id, nextDone);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onProjectUpdated({
        ...project,
        project_milestones: (project.project_milestones ?? []).map((x) =>
          x.id === m.id ? { ...x, done_at: res.done_at } : x,
        ),
      });
    });
  };

  const handleDeleteMilestone = (m: ProjectMilestone) => {
    setErr(null);
    start(async () => {
      const res = await deleteProjectMilestone(project.id, m.id);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onProjectUpdated({
        ...project,
        project_milestones: (project.project_milestones ?? []).filter((x) => x.id !== m.id),
      });
    });
  };

  const handleAddUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!updBody.trim()) return;
    setErr(null);
    start(async () => {
      const res = await addProjectUpdate(project.id, updHealth, updBody);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      setUpdBody("");
      setUpdates((cur) => [res.update, ...cur]);
      onProjectUpdated({ ...project, health: updHealth });
    });
  };

  const handlePriorityChange = (nextPrio: number) => {
    setErr(null);
    start(async () => {
      const res = await setProjectPriority(project.id, nextPrio);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onProjectUpdated({ ...project, priority: nextPrio });
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {err && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {err}
        </p>
      )}

      {/* Deskripsi, Jadwal & Prioritas */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full px-2.5 py-0.5 font-semibold ${PROJECT_PRIORITY_STYLE[project.priority ?? 2]}`}>
              Prioritas {PROJECT_PRIORITY_LABEL[project.priority ?? 2]}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 font-semibold ${PROJECT_HEALTH_STYLE[project.health ?? "on_track"]}`}>
              {PROJECT_HEALTH_LABEL[project.health ?? "on_track"]}
            </span>
            {(project.start_date || project.end_date) && (
              <span className="text-slate-500">
                {formatDate(project.start_date)} – {formatDate(project.end_date)}
              </span>
            )}
          </div>
          {canPrio && (
            <SearchableSelect
              ariaLabel="Ubah prioritas proyek"
              searchable={false}
              value={String(project.priority ?? 2)}
              disabled={pending}
              onChange={(v) => handlePriorityChange(Number(v))}
              options={[1, 2, 3].map((p) => ({
                value: String(p),
                label: `Ubah prioritas: ${PROJECT_PRIORITY_LABEL[p]}`,
              }))}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-300"
            />
          )}
        </div>

        {project.description ? (
          <p className="whitespace-pre-wrap rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
            {project.description}
          </p>
        ) : (
          <p className="text-xs text-slate-400">Belum ada deskripsi ruang kerja.</p>
        )}

        {elapsed !== null && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>{formatDate(project.start_date)}</span>
            <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-100" title={`${elapsed}% waktu berjalan`}>
              <div className="h-full rounded-full bg-brand-400" style={{ width: `${elapsed}%` }} />
            </div>
            <span>{formatDate(project.end_date)}</span>
          </div>
        )}
      </section>

      {/* Anggota Tim */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Tim & Anggota ({members.length})</h2>
            <p className="text-xs text-slate-500">
              Seluruh anggota yang terdaftar di sini bisa langsung memperbarui tugas tim di proyek ini.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Kelola anggota
            </button>
          )}
        </div>
        {members.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada anggota tambahan selain PIC utama.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {members.map((m) => (
              <li
                key={m.employee_id}
                className={`rounded-full px-3 py-1 text-xs ${
                  m.is_lead ? "bg-brand-100 font-semibold text-brand-800" : "bg-slate-100 text-slate-700"
                }`}
              >
                {m.employee?.full_name ?? "Karyawan"}
                {m.role && <span className="font-normal"> · {m.role}</span>}
                {m.is_lead && <span className="font-normal"> · Ketua</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Timeline & Milestone */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">
            Milestone ({milestones.filter((m) => m.done_at).length}/{milestones.length} selesai)
          </h2>
        </div>

        {milestones.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada milestone untuk proyek ini.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100">
            {milestones.map((m) => {
              const late = !m.done_at && m.due_date && m.due_date < today;
              return (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={Boolean(m.done_at)}
                      disabled={!canEditMemberContent || pending}
                      onChange={() => handleToggleMilestone(m)}
                      className="mt-1 h-4 w-4 accent-brand-700"
                    />
                    <span className={m.done_at ? "text-slate-400 line-through" : "text-slate-900"}>
                      {m.title}
                      <span className="block text-xs text-slate-500">
                        {m.due_date ? (
                          <span className={late ? "font-semibold text-red-700" : ""}>
                            {formatDate(m.due_date)}
                            {late ? " (terlambat)" : ""}
                          </span>
                        ) : (
                          "Tanpa tenggat"
                        )}
                        {m.pic?.full_name ? ` · PIC ${m.pic.full_name}` : ""}
                      </span>
                    </span>
                  </label>
                  {canEditMemberContent && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => handleDeleteMilestone(m)}
                      className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-red-50 hover:text-red-700"
                      title="Hapus milestone"
                    >
                      ✕
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canEditMemberContent && (
          <form onSubmit={handleAddMilestone} className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={msTitle}
              onChange={(e) => setMsTitle(e.target.value)}
              placeholder="Tambah milestone baru..."
              className="min-w-48 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-brand-600"
            />
            <input
              type="date"
              aria-label="Tenggat milestone"
              value={msDue}
              onChange={(e) => setMsDue(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-brand-600"
            />
            <SearchableSelect
              ariaLabel="PIC milestone"
              searchPlaceholder="Cari nama PIC…"
              value={msPic}
              onChange={setMsPic}
              options={[
                { value: "", label: "Tanpa PIC" },
                ...activeEmployees.map((e) => ({ value: e.id, label: e.full_name })),
              ]}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 hover:border-brand-400"
            />
            <button
              type="submit"
              disabled={pending || !msTitle.trim()}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
            >
              + Tambah
            </button>
          </form>
        )}

        <details className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-slate-700">Ubah milestone lewat Excel</summary>
          <div className="mt-2">
            <BulkProjectMilestoneSheet
              rows={milestones.map((m) => ({ m, programId: project.id, programName: project.name }))}
              ctx={{ programs: [{ id: project.id, name: project.name }], employees: activeEmployees }}
              exportedBy={me.full_name}
              fileName={`milestone-${project.name.slice(0, 30).replace(/[^a-zA-Z0-9-]+/g, "-")}.xlsx`}
            />
          </div>
        </details>
      </section>

      {/* KPI Terkait */}
      {kpis.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900">KPI Terkait ({kpis.length})</h2>
          <ul className="flex flex-col gap-1.5 text-xs">
            {kpis.map((k) => (
              <li key={k.id} className="flex items-start gap-2">
                <span className="mt-0.5 rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                  {k.dept_code}
                </span>
                <Link
                  href={`/kpi?dept=${k.dept_code}`}
                  className={`hover:underline ${k.is_done ? "text-slate-400 line-through" : "text-slate-800"}`}
                >
                  {k.item}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Laporan Status */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <h2 className="text-sm font-bold text-slate-900">Laporan Status Berkala</h2>

        {canEditMemberContent && (
          <form onSubmit={handleAddUpdate} className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600">Kondisi saat ini:</span>
              {(["on_track", "at_risk", "off_track"] as ProjectHealth[]).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setUpdHealth(h)}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                    updHealth === h
                      ? `${PROJECT_HEALTH_STYLE[h]} ring-2 ring-slate-400/50`
                      : "bg-white text-slate-500 border border-slate-200"
                  }`}
                >
                  {PROJECT_HEALTH_LABEL[h]}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={updBody}
              onChange={(e) => setUpdBody(e.target.value)}
              placeholder="Tulis perkembangan terbaru, kendala, atau langkah berikutnya..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-brand-600"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={pending || !updBody.trim()}
                className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
              >
                Kirim laporan
              </button>
            </div>
          </form>
        )}

        {loadingExtra ? (
          <p className="text-xs text-slate-400">Memuat riwayat laporan...</p>
        ) : updates.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada laporan status.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {updates.map((u) => (
              <li key={u.id} className="border-l-2 border-slate-200 pl-3">
                <p className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-900">{u.author?.full_name ?? "-"}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${PROJECT_HEALTH_STYLE[u.health]}`}>
                    {PROJECT_HEALTH_LABEL[u.health]}
                  </span>
                  <span className="text-slate-400">{formatDateTime(u.created_at)}</span>
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{u.body}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
