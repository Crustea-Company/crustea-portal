"use client";

import { useMemo, useState, useTransition } from "react";
import type { Employee } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import type { Sprint } from "@/lib/tasks";
import { canManagePeriods, nextBiweeklyPeriod, suggestBiweeklyName } from "@/lib/task-periods";
import { deleteTaskPeriod, renameTaskPeriodsBulk, saveTaskPeriod } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export default function PeriodManagerModal({
  periods,
  today,
  me,
  onClose,
  onChanged,
}: {
  periods: Sprint[];
  today: string;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  onClose: () => void;
  onChanged: (next: Sprint[], msg?: string) => void;
}) {
  const canManage = canManagePeriods(me);
  const [editingId, setEditingId] = useState<number | "new" | null>(null);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [manualName, setManualName] = useState(false);
  const [showRenamePreview, setShowRenamePreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const sorted = useMemo(
    () =>
      [...periods].sort((a, b) =>
        (b.start_date ?? "").localeCompare(a.start_date ?? "") || b.id - a.id,
      ),
    [periods],
  );

  // Rencana ubah nama semua periode lama ke format "Des 26 · W3–W4" berdasarkan tanggalnya.
  const renamePlan = useMemo(() => {
    return sorted
      .map((p) => {
        const suggested = suggestBiweeklyName(p.start_date, p.end_date);
        return { id: p.id, from: p.name, to: suggested, start_date: p.start_date, end_date: p.end_date };
      })
      .filter((x) => x.to && x.to !== x.from);
  }, [sorted]);

  const startNew = () => {
    const next = nextBiweeklyPeriod(periods, today);
    setEditingId("new");
    setStartDate(next.start_date);
    setEndDate(next.end_date);
    setName(next.name);
    setManualName(false);
    setShowRenamePreview(false);
    setError(null);
  };

  const startEdit = (p: Sprint) => {
    setEditingId(p.id);
    setStartDate(p.start_date ?? "");
    setEndDate(p.end_date ?? "");
    setName(p.name);
    setManualName(true);
    setShowRenamePreview(false);
    setError(null);
  };

  const handleDatesChange = (nextStart: string, nextEnd: string) => {
    setStartDate(nextStart);
    setEndDate(nextEnd);
    if (!manualName) {
      const auto = suggestBiweeklyName(nextStart, nextEnd);
      if (auto) setName(auto);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveTaskPeriod({
        id: editingId === "new" ? null : editingId,
        name,
        start_date: startDate,
        end_date: endDate,
      });
      if (!res.ok) return setError(res.message);
      const saved = res.period;
      const next =
        editingId === "new"
          ? [...periods, saved]
          : periods.map((p) => (p.id === saved.id ? saved : p));
      onChanged(next, editingId === "new" ? `Periode "${saved.name}" ditambahkan.` : `Periode "${saved.name}" disimpan.`);
      setEditingId(null);
    });
  };

  const applyRenameAll = () => {
    if (renamePlan.length === 0) return;
    setError(null);
    startTransition(async () => {
      const res = await renameTaskPeriodsBulk(renamePlan.map((r) => ({ id: r.id, name: r.to })));
      if (!res.ok) return setError(res.message);
      const byId = new Map(res.updated.map((u) => [u.id, u]));
      const next = periods.map((p) => byId.get(p.id) ?? p);
      onChanged(next, `${res.updated.length} nama periode berhasil disesuaikan ke format bi-weekly.`);
      setShowRenamePreview(false);
    });
  };

  const handleDelete = (p: Sprint) => {
    if (!window.confirm(`Hapus periode "${p.name}"? Periode hanya bisa dihapus bila tidak ada tugas di dalamnya.`)) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await deleteTaskPeriod(p.id);
      if (!res.ok) return setError(res.message);
      onChanged(
        periods.filter((x) => x.id !== p.id),
        `Periode "${p.name}" dihapus.`,
      );
      if (editingId === p.id) setEditingId(null);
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
            <h2 className="text-base font-bold text-slate-900">Kelola Periode Kerja (Bi-weekly)</h2>
            <p className="text-xs text-slate-500">
              Format penamaan yang disarankan: <strong>Des 26 · W3–W4</strong> (otomatis terisi dari rentang tanggal).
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

        {/* Bilah Aksi */}
        {canManage && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startNew}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                + Tambah periode (+2 minggu)
              </button>
              {renamePlan.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowRenamePreview((v) => !v);
                    setEditingId(null);
                    setError(null);
                  }}
                  className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                >
                  {showRenamePreview
                    ? "Tutup pratinjau"
                    : `Rapikan ${renamePlan.length} nama lama ke format W1–W4`}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Isi */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {error && (
            <p className="anim-pop-in rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          {/* Pratinjau ubah semua nama lama ke format Des 26 · W3–W4 */}
          {showRenamePreview && canManage && renamePlan.length > 0 && (
            <div className="anim-page-in flex flex-col gap-2.5 rounded-xl border border-brand-200 bg-brand-50/50 p-3.5 text-xs">
              <p className="font-bold text-brand-900">
                Pratinjau perubahan nama ({renamePlan.length} periode)
              </p>
              <p className="text-slate-600">
                Tanggal dan tugas di dalamnya tidak berubah — hanya nama tampilan periode yang dirapikan.
              </p>
              <div className="max-h-48 divide-y divide-brand-100 overflow-y-auto rounded-lg border border-brand-200 bg-white">
                {renamePlan.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                    <span className="text-slate-500">
                      {r.from}{" "}
                      <span className="text-[11px] text-slate-400">
                        ({formatDate(r.start_date)} – {formatDate(r.end_date)})
                      </span>
                    </span>
                    <span className="font-semibold text-brand-800">→ {r.to}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={applyRenameAll}
                  className="rounded-lg bg-brand-700 px-3.5 py-1.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {pending ? "Menerapkan..." : `Terapkan ke ${renamePlan.length} periode`}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRenamePreview(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            </div>
          )}

          {/* Form Tambah / Ubah */}
          {editingId !== null && canManage && (
            <form
              onSubmit={handleSave}
              className="anim-page-in flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3.5 text-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-brand-900">
                  {editingId === "new" ? "Tambah periode baru" : "Ubah periode"}
                </p>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Batal
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Tanggal mulai
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => handleDatesChange(e.target.value, endDate)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                  Tanggal selesai
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => handleDatesChange(startDate, e.target.value)}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="period-name-input" className="text-xs font-semibold text-slate-700">
                    Nama periode
                  </label>
                  {startDate && endDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setName(suggestBiweeklyName(startDate, endDate));
                        setManualName(false);
                      }}
                      className="text-[11px] font-medium text-brand-700 hover:underline"
                    >
                      Isi otomatis: {suggestBiweeklyName(startDate, endDate)}
                    </button>
                  )}
                </div>
                <input
                  id="period-name-input"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setManualName(true);
                  }}
                  placeholder="Contoh: Jan 27 · W1–W2"
                  required
                  maxLength={80}
                  className={inputClass}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {pending ? "Menyimpan..." : "Simpan periode"}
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

          {/* Daftar periode */}
          {sorted.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
              Belum ada periode yang terdaftar.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {sorted.map((p) => {
                const isCurrent = Boolean(p.start_date && p.end_date && p.start_date <= today && today <= p.end_date);
                return (
                  <div
                    key={p.id}
                    className={`flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                      isCurrent ? "bg-brand-50/40" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                        {isCurrent && (
                          <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-800">
                            Berjalan sekarang
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {p.start_date || p.end_date
                          ? `${formatDate(p.start_date)} – ${formatDate(p.end_date)}`
                          : "Tanpa rentang tanggal"}
                      </p>
                    </div>

                    {canManage && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => startEdit(p)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => handleDelete(p)}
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
        </div>
      </div>
    </div>
  );
}
