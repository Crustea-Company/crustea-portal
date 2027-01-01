"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import type { Employee } from "@/lib/auth";
import {
  DEPT_DEFAULT_COLOR,
  OTHER_CATEGORIES,
  PIPELINE_PROJECT_TYPES,
  PROJECT_COLORS,
  PROJECT_COLOR_DOT,
  PROJECT_COLOR_LABEL,
  PROJECT_PRIORITY_LABEL,
  TYPE_LABEL,
  WORKSPACE_STAGES,
  WORKSPACE_STAGE_LABEL,
  canCreateProjectInDept,
  canPrioritizeProject,
  isWorkspaceType,
  type AquaProject,
  type AquaStage,
  type ProjectColor,
  type ProjectType,
} from "@/lib/aquaculture";
import type { EmployeeLite } from "@/lib/tasks";
import { deleteProjectWorkspace, saveProjectWorkspace } from "./workspace-actions";

const fieldClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-100 disabled:text-slate-500";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-slate-700";

type MemberDraft = { employee_id: string; role: string; is_lead: boolean };

export default function ProjectWorkspaceModal({
  open,
  project,
  defaultDeptCode,
  me,
  departments,
  employees,
  onClose,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  project: AquaProject | null; // null = buat baru
  defaultDeptCode?: string | null;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  departments: { code: string; name: string }[];
  employees: EmployeeLite[];
  onClose: () => void;
  onSaved: (saved: AquaProject, isNew: boolean) => void;
  onDeleted?: (deletedId: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const isNew = project === null;

  const sortedDepts = useMemo(
    () => [...departments].sort((a, b) => a.name.localeCompare(b.name, "id")),
    [departments],
  );
  const activeEmployees = useMemo(
    () => [...employees].filter((e) => e.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name, "id")),
    [employees],
  );
  const allowedDepts = useMemo(
    () => sortedDepts.filter((d) => canCreateProjectInDept(d.code, me)),
    [sortedDepts, me],
  );
  const canCrossDept = canCreateProjectInDept(null, me);

  const [mode, setMode] = useState<"workspace" | "pipeline">("workspace");
  const [type, setType] = useState<ProjectType>("workspace");
  const [name, setName] = useState("");
  const [deptCode, setDeptCode] = useState<string>(""); // "" = Lintas Divisi
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [partner, setPartner] = useState("");
  const [location, setLocation] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [picId, setPicId] = useState(me.id);
  const [priority, setPriority] = useState(2);
  const [color, setColor] = useState<ProjectColor>("brand");
  const [stage, setStage] = useState<AquaStage>("execution");
  const [members, setMembers] = useState<MemberDraft[]>([]);
  const [pickEmp, setPickEmp] = useState("");
  const [pickRole, setPickRole] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (project) {
        const isWs = isWorkspaceType(project.type);
        setMode(isWs ? "workspace" : "pipeline");
        setType(project.type);
        setName(project.name);
        setDeptCode(project.dept_code ?? "");
        setDescription(project.description ?? "");
        setCategory(project.category ?? "");
        setPartner(project.partner ?? "");
        setLocation(project.location ?? "");
        setStartDate(project.start_date ?? "");
        setEndDate(project.end_date ?? "");
        setPicId(project.pic_id);
        setPriority(project.priority ?? 2);
        setColor((project.color as ProjectColor) ?? "brand");
        setStage(project.stage);
        const existingMembers: MemberDraft[] = (project.project_members ?? []).map((m) => ({
          employee_id: m.employee_id,
          role: m.role ?? "",
          is_lead: m.is_lead,
        }));
        if (!existingMembers.some((m) => m.employee_id === project.pic_id)) {
          existingMembers.unshift({ employee_id: project.pic_id, role: "", is_lead: true });
        }
        setMembers(existingMembers);
      } else {
        setMode("workspace");
        setType("workspace");
        setName("");
        const initialDept =
          defaultDeptCode !== undefined
            ? (defaultDeptCode ?? "")
            : me.dept_code && canCreateProjectInDept(me.dept_code, me)
              ? me.dept_code
              : canCrossDept
                ? ""
                : (allowedDepts[0]?.code ?? "");
        setDeptCode(initialDept);
        setDescription("");
        setCategory("");
        setPartner("");
        setLocation("");
        setStartDate("");
        setEndDate("");
        setPicId(me.id);
        setPriority(2);
        setColor(DEPT_DEFAULT_COLOR[initialDept] ?? "brand");
        setStage("execution");
        setMembers([{ employee_id: me.id, role: "", is_lead: true }]);
      }
      setPickEmp("");
      setPickRole("");
      setErr(null);
      setConfirmDelete(false);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, project, defaultDeptCode, me, canCrossDept, allowedDepts]);

  const empName = (id: string) =>
    employees.find((e) => e.id === id)?.full_name ??
    project?.project_members?.find((m) => m.employee_id === id)?.employee?.full_name ??
    "Karyawan";

  const canChangePrio = canPrioritizeProject(deptCode || null, me);
  const canDelete =
    !isNew &&
    project !== null &&
    project.type === "workspace" &&
    (me.app_role === "admin" ||
      me.app_role === "ceo" ||
      (me.app_role === "head" && project.dept_code === me.dept_code) ||
      project.pic_id === me.id ||
      (project.project_members ?? []).some((m) => m.employee_id === me.id && m.is_lead));

  const addMember = () => {
    if (!pickEmp) return;
    if (members.some((m) => m.employee_id === pickEmp)) {
      setPickEmp("");
      setPickRole("");
      return;
    }
    setMembers((cur) => [...cur, { employee_id: pickEmp, role: pickRole.trim(), is_lead: false }]);
    setPickEmp("");
    setPickRole("");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const chosenType: ProjectType = mode === "workspace" ? "workspace" : type === "workspace" ? "grant" : type;
    start(async () => {
      const res = await saveProjectWorkspace(
        {
          type: chosenType,
          name,
          dept_code: deptCode || null,
          description,
          category: chosenType === "other" ? category : "",
          location: mode === "pipeline" ? location : "",
          partner: mode === "pipeline" ? partner : "",
          start_date: startDate,
          end_date: endDate,
          pic_id: picId,
          priority,
          color,
          stage: chosenType === "workspace" ? stage : undefined,
          members,
        },
        project?.id ?? null,
      );
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onSaved(res.project, isNew);
      onClose();
    });
  };

  const handleDelete = () => {
    if (!project) return;
    setErr(null);
    start(async () => {
      const res = await deleteProjectWorkspace(project.id);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onDeleted?.(project.id);
      onClose();
    });
  };

  const availableToAdd = activeEmployees.filter((e) => !members.some((m) => m.employee_id === e.id));

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto w-[min(94vw,40rem)] max-h-[90dvh] overflow-hidden overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-900/45 backdrop:backdrop-blur-[1px]"
    >
      <form onSubmit={handleSubmit} className="flex max-h-[90dvh] flex-col">
        <div className="sticky top-0 z-10 flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-bold text-slate-900">
              {isNew ? "Buat Ruang Kerja / Proyek Baru" : `Pengaturan · ${project.name}`}
            </h1>
            <p className="text-xs text-slate-500">
              Kelompokkan tugas tim per lini kerja agar rapi dan tidak campur aduk.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          {err && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {err}
            </p>
          )}

          {isNew && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setMode("workspace");
                  setType("workspace");
                }}
                className={`flex flex-col gap-0.5 rounded-xl border p-3 text-left transition ${
                  mode === "workspace"
                    ? "border-brand-600 bg-brand-50/70 ring-1 ring-brand-600"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <span className="text-sm font-semibold text-slate-900">Ruang Kerja / Program</span>
                <span className="text-xs text-slate-600">
                  Ringan, fokus daftar tugas, sub-tugas, milestone & laporan tim (mis. Trading, Krasty, Tech Market Dev).
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("pipeline");
                  setType("grant");
                }}
                className={`flex flex-col gap-0.5 rounded-xl border p-3 text-left transition ${
                  mode === "pipeline"
                    ? "border-brand-600 bg-brand-50/70 ring-1 ring-brand-600"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <span className="text-sm font-semibold text-slate-900">Proyek Ber-Pipeline</span>
                <span className="text-xs text-slate-600">
                  Punya alur proposal / RAB / kontrak / keuangan (Aquagrowth, Mini RAS, Grant, CSR, Workshop).
                </span>
              </button>
            </div>
          )}

          {mode === "pipeline" && isNew && (
            <div className="flex flex-col gap-1.5">
              <label className={labelClass}>
                <span>Jenis Proyek</span>
                <SearchableSelect
                  ariaLabel="Jenis Proyek"
                  searchable={false}
                  value={type}
                  onChange={(v) => setType(v as ProjectType)}
                  options={[...PIPELINE_PROJECT_TYPES]
                    .sort((a, b) => TYPE_LABEL[a].localeCompare(TYPE_LABEL[b], "id"))
                    .map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
                  className={fieldClass}
                />
              </label>
              <p className="text-[11px] text-slate-500">
                Butuh mengisi form peluang lengkap atau impor dari template Excel RAB?{" "}
                <Link href="/projects/baru" className="font-semibold text-brand-700 hover:underline">
                  Buka form lengkap →
                </Link>
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={`${labelClass} sm:col-span-2`}>
              <span>Nama Ruang Kerja / Proyek *</span>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mis. Trading, Krasty, Grants, Tech Market Development"
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              <span>Kelompok Departemen (Folder Sidebar)</span>
              <SearchableSelect
                ariaLabel="Kelompok Departemen"
                searchPlaceholder="Cari departemen…"
                value={deptCode}
                onChange={(nextDept) => {
                  setDeptCode(nextDept);
                  if (isNew) setColor(DEPT_DEFAULT_COLOR[nextDept] ?? "brand");
                }}
                options={[
                  ...(canCrossDept ? [{ value: "", label: "Lintas Divisi" }] : []),
                  ...(isNew ? allowedDepts : sortedDepts).map((d) => ({
                    value: d.code,
                    label: `${d.name} (${d.code})`,
                  })),
                ]}
                className={fieldClass}
              />
            </label>

            <label className={labelClass}>
              <span>PIC / Ketua Utama</span>
              <SearchableSelect
                ariaLabel="PIC atau Ketua Utama"
                searchPlaceholder="Cari nama PIC…"
                value={picId}
                onChange={setPicId}
                options={activeEmployees.map((e) => ({ value: e.id, label: e.full_name }))}
                className={fieldClass}
              />
            </label>

            {mode === "pipeline" && type === "other" && (
              <label className={`${labelClass} sm:col-span-2`}>
                <span>Kategori Proyek Lain</span>
                <input
                  list="ws-other-categories"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Mis. Krasty Food, Aquatour, Webinar"
                  className={fieldClass}
                />
                <datalist id="ws-other-categories">
                  {OTHER_CATEGORIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
            )}

            {mode === "pipeline" && (
              <>
                <label className={labelClass}>
                  <span>Mitra / Pemberi Dana</span>
                  <input
                    type="text"
                    value={partner}
                    onChange={(e) => setPartner(e.target.value)}
                    placeholder="Opsional"
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  <span>Lokasi</span>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Opsional"
                    className={fieldClass}
                  />
                </label>
              </>
            )}

            <label className={labelClass}>
              <span>Prioritas</span>
              <SearchableSelect
                ariaLabel="Prioritas"
                searchable={false}
                value={String(priority)}
                disabled={!canChangePrio}
                onChange={(v) => setPriority(Number(v))}
                options={[1, 2, 3].map((p) => ({ value: String(p), label: PROJECT_PRIORITY_LABEL[p] }))}
                className={fieldClass}
              />
            </label>

            {mode === "workspace" && (
              <label className={labelClass}>
                <span>Status Ruang Kerja</span>
                <SearchableSelect
                  ariaLabel="Status Ruang Kerja"
                  searchable={false}
                  value={stage}
                  onChange={(v) => setStage(v as AquaStage)}
                  options={[...WORKSPACE_STAGES, "cancelled" as const].map((s) => ({
                    value: s,
                    label: WORKSPACE_STAGE_LABEL[s],
                  }))}
                  className={fieldClass}
                />
              </label>
            )}

            <label className={labelClass}>
              <span>Tanggal Mulai (opsional)</span>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={fieldClass} />
            </label>

            <label className={labelClass}>
              <span>Tanggal Selesai / Target (opsional)</span>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={fieldClass} />
            </label>
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-xs font-medium text-slate-700">Warna Ikon di Sidebar</legend>
            <div className="flex flex-wrap gap-2">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  title={PROJECT_COLOR_LABEL[c]}
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    color === c
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${PROJECT_COLOR_DOT[c]}`} />
                  {PROJECT_COLOR_LABEL[c]}
                </button>
              ))}
            </div>
          </fieldset>

          <label className={labelClass}>
            <span>Deskripsi / Tujuan Ruang Kerja</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ringkasan ruang lingkup, target, atau catatan utama tim..."
              className={fieldClass}
            />
          </label>

          {/* Daftar Anggota Tim — semua anggota bisa langsung update tugas di dalam proyek ini */}
          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">Anggota Tim ({members.length})</p>
              <p className="text-[11px] text-slate-500">
                Semua anggota yang terdaftar di sini bisa langsung menambah & memperbarui tugas tim di ruang kerja ini.
              </p>
            </div>

            <ul className="flex flex-col gap-1.5">
              {members.map((m) => (
                <li
                  key={m.employee_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{empName(m.employee_id)}</span>
                    {m.employee_id === picId && (
                      <span className="rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800">
                        PIC Utama
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={m.role}
                      onChange={(e) =>
                        setMembers((cur) =>
                          cur.map((x) => (x.employee_id === m.employee_id ? { ...x, role: e.target.value } : x)),
                        )
                      }
                      placeholder="Peran (opsional)"
                      className="w-28 rounded border border-slate-200 px-2 py-0.5 text-xs outline-none focus:border-brand-600"
                    />
                    <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={m.is_lead || m.employee_id === picId}
                        disabled={m.employee_id === picId}
                        onChange={(e) =>
                          setMembers((cur) =>
                            cur.map((x) =>
                              x.employee_id === m.employee_id ? { ...x, is_lead: e.target.checked } : x,
                            ),
                          )
                        }
                        className="accent-brand-700"
                      />
                      Ketua
                    </label>
                    {m.employee_id !== picId && (
                      <button
                        type="button"
                        onClick={() => setMembers((cur) => cur.filter((x) => x.employee_id !== m.employee_id))}
                        className="rounded px-1.5 py-0.5 text-red-600 hover:bg-red-50"
                        title="Keluarkan anggota"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {availableToAdd.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                <SearchableSelect
                  ariaLabel="Pilih anggota tim"
                  searchPlaceholder="Cari nama anggota…"
                  value={pickEmp}
                  onChange={setPickEmp}
                  options={[
                    { value: "", label: "+ Pilih anggota tim..." },
                    ...availableToAdd.map((e) => ({
                      value: e.id,
                      label: `${e.full_name}${e.dept_code ? ` (${e.dept_code})` : ""}`,
                    })),
                  ]}
                  className="min-w-44 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 hover:border-brand-400"
                />
                <input
                  type="text"
                  value={pickRole}
                  onChange={(e) => setPickRole(e.target.value)}
                  placeholder="Peran (opsional)"
                  className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-brand-600"
                />
                <button
                  type="button"
                  onClick={addMember}
                  disabled={!pickEmp}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
                >
                  Tambah
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <div>
            {canDelete && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                Hapus ruang kerja
              </button>
            )}
            {canDelete && confirmDelete && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-700">Yakin hapus?</span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={handleDelete}
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                >
                  Ya, hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-xs text-slate-600 hover:underline"
                >
                  Batal
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Menyimpan..." : isNew ? "Buat sekarang" : "Simpan perubahan"}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
