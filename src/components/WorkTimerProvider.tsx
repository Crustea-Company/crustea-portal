"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { formItemsToModuleAttachments } from "@/lib/module-attachments";
import {
  computeElapsedSeconds,
  formatTimerClock,
  timerToLogDuration,
  timerWarnings,
  type WorkTimerSnapshot,
} from "@/lib/work-timer";
import {
  discardWorkTimer,
  fetchActiveWorkTimer,
  finishWorkTimer,
  pauseWorkTimer,
  resumeWorkTimer,
  startWorkTimer,
} from "@/app/(app)/timer-actions";

export type StartTimerPayload = {
  activity?: string;
  taskId?: string | null;
  projectId?: string | null;
  kpiItemId?: number | null;
};

type WorkTimerContextValue = {
  timer: WorkTimerSnapshot | null;
  elapsedSeconds: number;
  busy: boolean;
  start: (payload?: StartTimerPayload) => Promise<{ ok: boolean; message?: string }>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  discard: () => Promise<void>;
  openFinish: () => void;
  refresh: () => Promise<void>;
};

const WorkTimerContext = createContext<WorkTimerContextValue | null>(null);

export function useWorkTimer(): WorkTimerContextValue {
  const ctx = useContext(WorkTimerContext);
  if (!ctx) {
    throw new Error("useWorkTimer harus dipakai di dalam WorkTimerProvider");
  }
  return ctx;
}

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export function WorkTimerProvider({
  initialTimer,
  employeeId,
  today,
  children,
}: {
  initialTimer: WorkTimerSnapshot | null;
  employeeId: string;
  today: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [timer, setTimer] = useState<WorkTimerSnapshot | null>(initialTimer);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [finishOpen, setFinishOpen] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, startTransition] = useTransition();
  const lastSyncRef = useRef<number>(Date.now());

  // Sinkron saat prop dari server berubah (mis. router.refresh()).
  useEffect(() => {
    setTimer(initialTimer);
  }, [initialTimer]);

  // Detak jam tiap 1 detik hanya saat timer benar-benar sedang berjalan.
  useEffect(() => {
    if (!timer?.running_since) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer?.running_since]);

  // Hilangkan toast otomatis setelah 4 detik.
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(async () => {
    const now = Date.now();
    if (now - lastSyncRef.current < 5000) return;
    lastSyncRef.current = now;
    const res = await fetchActiveWorkTimer();
    if (res.ok) {
      setTimer(res.timer);
      setNowMs(Date.now());
    }
  }, []);

  // Sinkron lintas perangkat otomatis saat tab/HP dibuka kembali.
  useEffect(() => {
    const onFocus = () => {
      void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const elapsedSeconds = useMemo(
    () => (timer ? computeElapsedSeconds(timer, nowMs) : 0),
    [timer, nowMs],
  );

  const start = useCallback(async (payload?: StartTimerPayload) => {
    const res = await startWorkTimer(payload);
    if (!res.ok) {
      if (res.existing) setTimer(res.existing);
      setToast({ ok: false, text: res.message });
      return { ok: false, message: res.message };
    }
    setTimer(res.timer);
    setNowMs(Date.now());
    setToast({ ok: true, text: res.message ?? "Timer dimulai." });
    return { ok: true };
  }, []);

  const pause = useCallback(async () => {
    startTransition(async () => {
      const res = await pauseWorkTimer();
      if (!res.ok) return setToast({ ok: false, text: res.message });
      setTimer(res.timer);
      setNowMs(Date.now());
    });
  }, []);

  const resume = useCallback(async () => {
    startTransition(async () => {
      const res = await resumeWorkTimer();
      if (!res.ok) return setToast({ ok: false, text: res.message });
      setTimer(res.timer);
      setNowMs(Date.now());
    });
  }, []);

  const discard = useCallback(async () => {
    if (!window.confirm("Batalkan timer yang sedang aktif tanpa menyimpan ke Log Kerja?")) return;
    startTransition(async () => {
      const res = await discardWorkTimer();
      if (!res.ok) return setToast({ ok: false, text: res.message });
      setTimer(null);
      setFinishOpen(false);
      setToast({ ok: true, text: res.message ?? "Timer dibatalkan." });
    });
  }, []);

  const openFinish = useCallback(() => {
    setNowMs(Date.now());
    setFinishOpen(true);
  }, []);

  const ctxValue = useMemo<WorkTimerContextValue>(
    () => ({
      timer,
      elapsedSeconds,
      busy,
      start,
      pause,
      resume,
      discard,
      openFinish,
      refresh,
    }),
    [timer, elapsedSeconds, busy, start, pause, resume, discard, openFinish, refresh],
  );

  return (
    <WorkTimerContext.Provider value={ctxValue}>
      {children}
      {finishOpen && timer && (
        <FinishTimerModal
          timer={timer}
          elapsedSeconds={elapsedSeconds}
          employeeId={employeeId}
          today={today}
          onClose={() => setFinishOpen(false)}
          onSaved={(msg) => {
            setTimer(null);
            setFinishOpen(false);
            setToast({ ok: true, text: msg });
            router.refresh();
          }}
        />
      )}
      {toast && (
        <div
          role="status"
          className={`anim-pop-in fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg ${
            toast.ok
              ? "border-brand-300 bg-brand-800 text-white"
              : "border-red-300 bg-red-700 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}
    </WorkTimerContext.Provider>
  );
}

/** Bar ringkas yang tampil di bawah header pada semua halaman ketika timer sedang aktif. */
export function WorkTimerBar({ today }: { today: string }) {
  const { timer, elapsedSeconds, busy, pause, resume, discard, openFinish } = useWorkTimer();
  if (!timer) return null;

  const isRunning = Boolean(timer.running_since);
  const warnings = timerWarnings(timer, Date.now(), today);
  const hasWarn = warnings.overTwelveHours || warnings.crossedMidnight;
  const label = timer.activity || timer.task_label || "Pekerjaan sedang berjalan";

  return (
    <div
      className={`border-b px-4 py-2 text-xs sm:px-6 ${
        hasWarn
          ? "border-amber-300 bg-amber-50 text-amber-950"
          : isRunning
            ? "border-brand-300 bg-brand-50 text-brand-950"
            : "border-slate-200 bg-slate-100 text-slate-800"
      }`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
              hasWarn ? "bg-amber-500" : isRunning ? "animate-pulse bg-brand-600" : "bg-slate-400"
            }`}
            aria-hidden
          />
          <span className="font-mono text-sm font-bold tabular-nums">{formatTimerClock(elapsedSeconds)}</span>
          <span className="rounded bg-white/80 px-1.5 py-0.5 text-[11px] font-semibold">
            {isRunning ? "Berjalan" : "Dijeda"}
          </span>
          <span className="min-w-0 truncate font-medium">{label}</span>
          {hasWarn && (
            <span className="hidden rounded bg-amber-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950 sm:inline">
              Perlu cek durasi
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isRunning ? (
            <button
              type="button"
              onClick={pause}
              disabled={busy}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Jeda
            </button>
          ) : (
            <button
              type="button"
              onClick={resume}
              disabled={busy}
              className="rounded-lg border border-brand-600 bg-white px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-50 disabled:opacity-50"
            >
              Lanjut
            </button>
          )}
          <button
            type="button"
            onClick={openFinish}
            disabled={busy}
            className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            Selesai &amp; Simpan
          </button>
          <button
            type="button"
            onClick={discard}
            disabled={busy}
            title="Batalkan timer tanpa menyimpan"
            className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-white/70 hover:text-red-700 disabled:opacity-50"
          >
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}

function FinishTimerModal({
  timer,
  elapsedSeconds,
  employeeId,
  today,
  onClose,
  onSaved,
}: {
  timer: WorkTimerSnapshot;
  elapsedSeconds: number;
  employeeId: string;
  today: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const initialDur = useMemo(() => timerToLogDuration(elapsedSeconds), [elapsedSeconds]);
  const warn = useMemo(() => timerWarnings(timer, Date.now(), today), [timer, today]);

  const [logDate, setLogDate] = useState(warn.suggestedDate || today);
  const [hours, setHours] = useState(initialDur.hours);
  const [minutes, setMinutes] = useState(initialDur.minutes);
  const [activity, setActivity] = useState(timer.activity || timer.task_label || "");
  const [proof, setProof] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    if (!activity.trim()) return setError("Aktivitas belum diisi.");
    setError(null);
    startSave(async () => {
      const res = await finishWorkTimer({
        logDate,
        hours,
        minutes,
        activity: activity.trim(),
        taskId: timer.task_id,
        projectId: timer.project_id,
        kpiItemId: timer.kpi_item_id,
        proof,
        attachments: formItemsToModuleAttachments(attachments),
      });
      if (!res.ok) return setError(res.message);
      onSaved(res.message ?? "Log kerja tersimpan.");
    });
  };

  return (
    <div
      className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="anim-modal flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700">Selesaikan Timer Kerja</p>
            <h2 className="mt-0.5 text-base font-bold text-slate-900">
              Total tercatat: <span className="font-mono">{formatTimerClock(elapsedSeconds)}</span>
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
          {warn.messages.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-bold">Periksa durasi sebelum menyimpan:</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {warn.messages.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}

          {(timer.task_label || timer.kpi_label || timer.project_label) && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {timer.task_label && (
                <span className="rounded-full bg-brand-50 px-2.5 py-1 font-medium text-brand-900">
                  Tugas: {timer.task_label}
                </span>
              )}
              {timer.kpi_label && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                  KPI: {timer.kpi_label}
                </span>
              )}
              {timer.project_label && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                  Proyek: {timer.project_label}
                </span>
              )}
            </div>
          )}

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
              Durasi (bisa dikoreksi)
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

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Aktivitas
            <textarea
              required
              rows={2}
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
              placeholder="Apa yang baru saja dikerjakan?"
              className={inputClass}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            <span>
              Bukti <span className="font-normal text-slate-500">(link atau keterangan singkat, opsional)</span>
            </span>
            <input
              type="text"
              value={proof}
              onChange={(e) => setProof(e.target.value)}
              placeholder="https://... atau catatan hasil kerja"
              className={inputClass}
            />
          </label>

          <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            <span>
              Lampiran file <span className="font-normal text-slate-500">(opsional · foto/dokumen ke Drive)</span>
            </span>
            <FileOrLinkInput
              compact
              items={attachments}
              onChange={setAttachments}
              onUploadingChange={setUploading}
              uploadContext={{ module: "work_log", purpose: "proof", employeeId }}
            />
          </div>

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Kembali ke timer
          </button>
          <button
            type="submit"
            disabled={saving || uploading}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {saving ? "Menyimpan..." : uploading ? "Menunggu unggahan..." : "Simpan ke Log Kerja"}
          </button>
        </div>
      </form>
    </div>
  );
}
