"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import DraftBanner from "@/components/DraftBanner";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { useFormDraft } from "@/lib/use-form-draft";
import { quickAddTaskWorkLog } from "@/app/(app)/log-kerja/actions";
import { formItemsToModuleAttachments, type ModuleAttachmentRow } from "@/lib/module-attachments";
import type { Task } from "@/lib/tasks";
import {
  QUICK_DURATION_PRESETS,
  defaultTaskLogActivity,
  type TaskWorkLog,
} from "@/lib/task-logs";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export default function QuickTaskLogModal({
  task,
  today,
  employeeId,
  onClose,
  onSaved,
}: {
  task: Task;
  today: string;
  employeeId: string;
  onClose: () => void;
  onSaved: (log: TaskWorkLog, message: string, attachments?: ModuleAttachmentRow[]) => void;
}) {
  const [logDate, setLogDate] = useState(today);
  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [activity, setActivity] = useState(() => defaultTaskLogActivity(task));
  const [proof, setProof] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const defaultActivity = useMemo(() => defaultTaskLogActivity(task), [task]);
  const draftValue = useMemo(
    () => ({ logDate, hours, minutes, activity, proof }),
    [logDate, hours, minutes, activity, proof],
  );
  const draft = useFormDraft({
    employeeId,
    formKey: `quick-log-${task.id}`,
    value: draftValue,
    hasContent: (d) =>
      Boolean(
        d.proof.trim() ||
          (d.activity.trim() && d.activity.trim() !== defaultActivity.trim()) ||
          d.hours !== 1 ||
          d.minutes !== 0 ||
          d.logDate !== today,
      ),
    onRestore: (d) => {
      if (d.logDate) setLogDate(d.logDate);
      if (typeof d.hours === "number") setHours(d.hours);
      if (typeof d.minutes === "number") setMinutes(d.minutes);
      if (typeof d.activity === "string" && d.activity.trim()) setActivity(d.activity);
      if (typeof d.proof === "string") setProof(d.proof);
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const totalSelectedMinutes = hours * 60 + minutes;

  const pickPreset = (mins: number) => {
    setHours(Math.floor(mins / 60));
    setMinutes(mins % 60);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    setError(null);
    start(async () => {
      const res = await quickAddTaskWorkLog({
        taskId: task.id,
        kpiItemId: task.kpi_item_id ?? null,
        logDate,
        hours,
        minutes,
        activity,
        proof,
        attachments: formItemsToModuleAttachments(attachments),
      });
      if (!res.ok) return setError(res.message);
      draft.clear();
      onSaved(res.log, res.message, res.attachments);
    });
  };

  return (
    <div
      className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="anim-modal flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700">Catat Log Kerja (ATS)</p>
            <h2 className="mt-0.5 truncate text-base font-bold text-slate-900">
              {task.code ? `${task.code} · ` : ""}
              {task.title}
            </h2>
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

        <div className="flex flex-col gap-3.5 overflow-y-auto px-4 py-4">
          <DraftBanner
            compact
            savedAt={draft.restoredAt}
            onDiscard={() =>
              draft.discard(() => {
                setLogDate(today);
                setHours(1);
                setMinutes(0);
                setActivity(defaultActivity);
                setProof("");
              })
            }
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Tanggal
              <input
                type="date"
                required
                max={today}
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className={inputClass}
              />
            </label>

            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Durasi
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={24}
                  step={1}
                  inputMode="numeric"
                  aria-label="Jam"
                  value={hours}
                  onChange={(e) => setHours(Math.max(0, Math.min(24, Number(e.target.value) || 0)))}
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600"
                />
                <span className="text-xs font-normal text-slate-500">jam</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  step={1}
                  inputMode="numeric"
                  aria-label="Menit"
                  value={minutes}
                  onChange={(e) => setMinutes(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600"
                />
                <span className="text-xs font-normal text-slate-500">menit</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500">Pilih cepat:</span>
            {QUICK_DURATION_PRESETS.map((p) => {
              const active = totalSelectedMinutes === p.minutes;
              return (
                <button
                  key={p.minutes}
                  type="button"
                  onClick={() => pickPreset(p.minutes)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? "border-brand-700 bg-brand-700 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-500 hover:text-brand-800"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Aktivitas yang dikerjakan
            <textarea
              required
              rows={2}
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
              placeholder="Tuliskan pekerjaan yang baru diselesaikan..."
              className={inputClass}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Bukti <span className="font-normal text-slate-500">(link atau keterangan teks, boleh kosong)</span>
            <input
              type="text"
              value={proof}
              onChange={(e) => setProof(e.target.value)}
              placeholder="https://... atau keterangan singkat"
              className={inputClass}
            />
          </label>

          <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            <span>
              Lampiran file <span className="font-normal text-slate-500">(opsional · foto/PDF/Office/video ke Drive atau link)</span>
            </span>
            <FileOrLinkInput
              compact
              items={attachments}
              onChange={setAttachments}
              onUploadingChange={setUploading}
              uploadContext={{ module: "work_log", purpose: "proof", employeeId }}
            />
          </div>

          {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={pending || uploading || totalSelectedMinutes <= 0 || !activity.trim()}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? "Menyimpan..." : uploading ? "Menunggu unggahan..." : "Simpan ke Log Kerja"}
          </button>
        </div>
      </form>
    </div>
  );
}
