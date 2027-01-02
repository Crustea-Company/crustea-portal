"use client";

import dynamic from "next/dynamic";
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
import {
  computeElapsedSeconds,
  formatTimerClock,
  timerWarnings,
  type WorkTimerSnapshot,
} from "@/lib/work-timer";
import {
  discardWorkTimer,
  fetchActiveWorkTimer,
  pauseWorkTimer,
  resumeWorkTimer,
  startWorkTimer,
} from "@/app/(app)/timer-actions";

// Muat modal selesai timer (termasuk komponen unggah lampiran) hanya ketika pengguna benar-benar
// menekan "Selesai & Simpan", agar layout seluruh halaman tetap ringan.
const FinishTimerModal = dynamic(() => import("./FinishTimerModal"), { ssr: false });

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
          role={toast.ok ? "status" : "alert"}
          className={`anim-pop-in fixed bottom-20 left-4 right-4 z-50 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg sm:left-auto sm:max-w-sm lg:bottom-6 ${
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
  const [confirmDiscard, setConfirmDiscard] = useState(false);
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
      <div className="mx-auto flex max-w-7xl flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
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

        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:shrink-0">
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
          {confirmDiscard ? (
            <span className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2 py-0.5 text-xs">
              <span className="font-medium text-red-700">Batalkan timer?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  void discard();
                }}
                disabled={busy}
                className="rounded bg-red-600 px-1.5 py-0.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                Ya
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                disabled={busy}
                className="rounded px-1.5 py-0.5 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Tidak
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDiscard(true)}
              disabled={busy}
              title="Batalkan timer tanpa menyimpan"
              className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-white/70 hover:text-red-700 disabled:opacity-50"
            >
              Batal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
