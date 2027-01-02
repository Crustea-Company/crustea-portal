"use client";

import { useEffect, useState } from "react";
import { TOAST_EVENT, type ToastPayload } from "@/lib/toast";

const MAX_TOASTS = 3;

export default function ToastViewport() {
  const [toasts, setToasts] = useState<ToastPayload[]>([]);

  useEffect(() => {
    const timers = new Map<string, number>();

    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<ToastPayload>).detail;
      if (!detail?.message) return;

      setToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), detail]);

      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== detail.id));
        timers.delete(detail.id);
      }, detail.durationMs);
      timers.set(detail.id, timer);
    };

    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex flex-col items-center gap-2 lg:bottom-6 print:hidden"
    >
      {toasts.map((t) => {
        const tone =
          t.variant === "error"
            ? "border-red-200 bg-red-900 text-white"
            : t.variant === "info"
              ? "border-slate-700 bg-slate-900 text-white"
              : "border-brand-700 bg-brand-900 text-white";
        return (
          <button
            key={t.id}
            type="button"
            role={t.variant === "error" ? "alert" : "status"}
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
            className={`anim-fade-in pointer-events-auto flex w-full max-w-md items-start gap-2 rounded-2xl border px-4 py-2.5 text-left text-sm font-medium shadow-lg sm:w-auto ${tone}`}
          >
            {t.variant === "success" && (
              <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-logo-lime" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
                <path d="m4.5 10.5 3.5 3.5 7.5-7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            {t.variant === "error" && (
              <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-red-200" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                <circle cx="10" cy="10" r="7.5" />
                <path d="M10 6.5v4M10 13.5h.01" strokeLinecap="round" />
              </svg>
            )}
            <span className="min-w-0 break-words leading-snug">{t.message}</span>
          </button>
        );
      })}
    </div>
  );
}
