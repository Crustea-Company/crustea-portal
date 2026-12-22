"use client";

import { useMemo, useState, useTransition } from "react";
import type { Employee } from "@/lib/auth";
import {
  WORKSTREAM_COLORS,
  canManageWorkstreams,
  workstreamColorStyle,
  workstreamKey,
  type TaskWorkstream,
  type WorkstreamColor,
} from "@/lib/task-workstreams";
import { deleteTaskWorkstream, saveTaskWorkstream } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export default function WorkstreamManagerModal({
  workstreams,
  departments,
  taskCountByKey,
  defaultDept,
  me,
  migrationReady,
  onClose,
  onChanged,
}: {
  workstreams: TaskWorkstream[];
  departments: { code: string; name: string }[];
  taskCountByKey: Map<string, number>; // key: `${dept_code}::${normalizedName}`
  defaultDept: string;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  migrationReady: boolean;
  onClose: () => void;
  onChanged: (next: TaskWorkstream[], renamed?: { dept: string; from: string; to: string }) => void;
}) {
  const initialDept = defaultDept || me.dept_code || departments[0]?.code || "TO";
  const [dept, setDept] = useState(initialDept);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<WorkstreamColor>("green");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState<number>(10);
  const [syncTasks, setSyncTasks] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const canManage = canManageWorkstreams(me, dept);

  const deptItems = useMemo(
    () =>
      workstreams
        .filter((w) => w.dept_code === dept)
        .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.sort_order - b.sort_order || a.name.localeCompare(b.name, "id")),
    [workstreams, dept],
  );

  const startNew = () => {
    const maxSort = deptItems.reduce((m, x) => Math.max(m, x.sort_order), 0);
    setEditingId("new");
    setName("");
    setColor("green");
    setDescription("");
    setSortOrder(maxSort + 10);
    setSyncTasks(true);
    setError(null);
  };

  const startEdit = (w: TaskWorkstream) => {
    setEditingId(w.id);
    setName(w.name);
    setColor(w.color);
    setDescription(w.description ?? "");
    setSortOrder(w.sort_order);
    setSyncTasks(true);
    setError(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const oldItem = editingId && editingId !== "new" ? workstreams.find((w) => w.id === editingId) : null;
    startTransition(async () => {
      const res = await saveTaskWorkstream({
        id: editingId === "new" ? null : editingId,
        dept_code: dept,
        name,
        color,
        description,
        sort_order: sortOrder,
        is_active: oldItem ? oldItem.is_active : true,
        sync_tasks: syncTasks,
      });
      if (!res.ok) return setError(res.message);

      const saved = res.workstream;
      const next =
        editingId === "new"
          ? [...workstreams, saved]
          : workstreams.map((w) => (w.id === saved.id ? saved : w));
      const renamed =
        oldItem && syncTasks && oldItem.name !== saved.name
          ? { dept: oldItem.dept_code, from: oldItem.name, to: saved.name }
          : undefined;
      onChanged(next, renamed);
      setEditingId(null);
    });
  };

  const toggleActive = (w: TaskWorkstream) => {
    setError(null);
    startTransition(async () => {
      const res = await saveTaskWorkstream({
        id: w.id,
        dept_code: w.dept_code,
        name: w.name,
        color: w.color,
        description: w.description,
        sort_order: w.sort_order,
        is_active: !w.is_active,
        sync_tasks: false,
      });
      if (!res.ok) return setError(res.message);
      onChanged(workstreams.map((x) => (x.id === w.id ? res.workstream : x)));
    });
  };

  const handleDelete = (w: TaskWorkstream) => {
    const count = taskCountByKey.get(`${w.dept_code}::${workstreamKey(w.name)}`) ?? 0;
    const extra = count > 0 ? ` Tugas lama (${count} tugas) tidak ikut terhapus dan teks workstream-nya tetap aman.` : "";
    if (!window.confirm(`Hapus workstream "${w.name}" dari daftar ${w.dept_code}?${extra}`)) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteTaskWorkstream(w.id);
      if (!res.ok) return setError(res.message);
      onChanged(workstreams.filter((x) => x.id !== w.id));
      if (editingId === w.id) setEditingId(null);
    });
  };

  return (
    <div
      className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="anim-modal flex max-h-[92vh] w-full flex-col overflow-hidden bg-white shadow-xl sm:max-w-2xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Arti Warna & Kelola Workstream</h2>
            <p className="text-xs text-slate-500">
              Pengelompokan tugas resmi per departemen (seperti label warna di Trello).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg px-2 py-1 text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        {/* Pilih departemen */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {departments.map((d) => {
              const active = d.code === dept;
              return (
                <button
                  key={d.code}
                  type="button"
                  onClick={() => {
                    setDept(d.code);
                    setEditingId(null);
                    setError(null);
                  }}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? "border-brand-700 bg-brand-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-brand-500 hover:text-brand-800"
                  }`}
                >
                  {d.code}
                </button>
              );
            })}
          </div>
          {canManage && migrationReady && (
            <button
              type="button"
              onClick={startNew}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              + Tambah workstream
            </button>
          )}
        </div>

        {/* Konten */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {!migrationReady && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Tabel <strong>task_workstreams</strong> belum aktif di database. Jalankan migrasi{" "}
              <code>116_workstream_tugas.sql</code> di Supabase SQL Editor untuk mengaktifkan daftar warna workstream
              resmi per departemen.
            </div>
          )}

          {error && (
            <p className="anim-pop-in rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          {/* Form Tambah / Ubah */}
          {editingId && canManage && (
            <form
              onSubmit={handleSave}
              className="anim-page-in flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3.5 text-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-brand-900">
                  {editingId === "new" ? `Tambah workstream baru (${dept})` : `Ubah workstream (${dept})`}
                </p>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Batal
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
                  Nama workstream
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Deployment & Teknologi"
                    required
                    maxLength={100}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Urutan tampil
                  <input
                    type="number"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
                    className={inputClass}
                  />
                </label>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-700">Warna label</p>
                <div className="flex flex-wrap gap-1.5">
                  {WORKSTREAM_COLORS.map((c) => {
                    const picked = color === c.key;
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => setColor(c.key)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-all ${
                          picked
                            ? `${c.badge} ring-2 ring-brand-600/40`
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <span className={`h-2.5 w-2.5 rounded-full ${c.dot}`} />
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Keterangan singkat <span className="font-normal text-slate-500">(opsional)</span>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Lingkup pekerjaan yang masuk ke workstream ini..."
                  maxLength={300}
                  className={inputClass}
                />
              </label>

              {editingId !== "new" && (
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={syncTasks}
                    onChange={(e) => setSyncTasks(e.target.checked)}
                    className="h-4 w-4 accent-brand-700"
                  />
                  Perbarui juga nama workstream pada tugas-tugas lama di departemen {dept}
                </label>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {pending ? "Menyimpan..." : "Simpan workstream"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            </form>
          )}

          {/* Daftar workstream departemen */}
          {deptItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
              Belum ada workstream resmi untuk departemen {dept}.
              {canManage && migrationReady ? ' Klik "+ Tambah workstream" di atas untuk membuatnya.' : ""}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {deptItems.map((w) => {
                const st = workstreamColorStyle(w.color);
                const count = taskCountByKey.get(`${w.dept_code}::${workstreamKey(w.name)}`) ?? 0;
                return (
                  <div
                    key={w.id}
                    className={`flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                      w.is_active ? "" : "bg-slate-50/80 opacity-65"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-block h-2.5 w-8 rounded-full ${st.bar}`} aria-hidden="true" />
                        <span className="text-sm font-semibold text-slate-900">{w.name}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                          {count} tugas
                        </span>
                        {!w.is_active && (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            Nonaktif
                          </span>
                        )}
                      </div>
                      {w.description && <p className="mt-0.5 text-xs text-slate-500">{w.description}</p>}
                    </div>

                    {canManage && migrationReady && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => startEdit(w)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => toggleActive(w)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {w.is_active ? "Arsipkan" : "Aktifkan"}
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => handleDelete(w)}
                          className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Hapus
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!canManage && (
            <p className="text-[11px] text-slate-500">
              Daftar workstream departemen {dept} dapat diubah oleh Head departemen, CEO, atau Admin.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
