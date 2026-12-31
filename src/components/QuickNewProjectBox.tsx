"use client";

import { useState, useTransition } from "react";
import { quickCreateProjectWorkspace, type QuickProjectCreated } from "@/app/(app)/projects/workspace-actions";

/**
 * Form mini inline untuk membuat proyek / ruang kerja baru langsung dari dropdown Proyek
 * (dipakai di halaman Tugas dan form Log Kerja).
 */
export default function QuickNewProjectBox({
  initialName = "",
  defaultDeptCode,
  departments,
  canChooseDept = false,
  canCrossDept = false,
  onCreated,
  onCancel,
}: {
  initialName?: string;
  defaultDeptCode?: string | null;
  departments?: { code: string; name: string }[];
  canChooseDept?: boolean;
  canCrossDept?: boolean;
  onCreated: (project: QuickProjectCreated) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [deptCode, setDeptCode] = useState<string>(defaultDeptCode ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    const clean = name.trim();
    if (!clean) {
      setError("Nama proyek wajib diisi.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await quickCreateProjectWorkspace({
        name: clean,
        dept_code: canChooseDept || canCrossDept ? (deptCode || null) : (defaultDeptCode ?? null),
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onCreated(res.project);
    });
  };

  return (
    <div className="anim-pop-in mt-1.5 flex flex-col gap-2 rounded-xl border border-brand-300 bg-brand-50/70 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-brand-900">+ Tambah proyek baru</span>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="text-slate-500 hover:text-slate-800"
          aria-label="Tutup tambah proyek baru"
        >
          ×
        </button>
      </div>

      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder="Nama proyek / ruang kerja baru..."
        autoFocus
        disabled={pending}
        className="w-full rounded-lg border border-brand-300 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
      />

      {canChooseDept && departments && departments.length > 0 && (
        <select
          aria-label="Departemen proyek baru"
          value={deptCode}
          onChange={(e) => setDeptCode(e.target.value)}
          disabled={pending}
          className="w-full rounded-lg border border-brand-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-brand-600"
        >
          {canCrossDept && <option value="">Lintas Divisi</option>}
          {departments.map((d) => (
            <option key={d.code} value={d.code}>
              {d.code} · {d.name}
            </option>
          ))}
        </select>
      )}

      {!canChooseDept && canCrossDept && (
        <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
          <input
            type="checkbox"
            checked={deptCode === ""}
            onChange={(e) => setDeptCode(e.target.checked ? "" : (defaultDeptCode ?? ""))}
            disabled={pending}
            className="h-3.5 w-3.5 accent-brand-700"
          />
          Jadikan proyek Lintas Divisi (semua departemen)
        </label>
      )}

      {error && <p className="text-[11px] font-medium text-red-700">{error}</p>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={pending || !name.trim()}
          className="rounded-lg bg-brand-700 px-3 py-1.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {pending ? "Membuat..." : "Buat & Pilih"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-50"
        >
          Batal
        </button>
      </div>
    </div>
  );
}
