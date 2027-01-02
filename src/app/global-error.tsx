"use client";

import { useEffect } from "react";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Portal global error:", error);
  }, [error]);

  return (
    <html lang="id">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <main className="flex min-h-screen items-center justify-center px-4 py-10">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <div
              className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-700"
              aria-hidden
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2}>
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
              </svg>
            </div>
            <h1 className="text-lg font-bold text-slate-900">Portal sedang mengalami kendala</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Muat ulang halaman ini untuk mencoba lagi. Jika kendala terus berulang, hubungi Corporate Affairs atau
              TechOps.
            </p>
            {error.digest && (
              <p className="mt-2 text-xs text-slate-400">Kode referensi: {error.digest}</p>
            )}
            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={reset}
                className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
              >
                Muat ulang
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Kembali ke Beranda
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
