"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { BannerTheme, HomeBannerConfig } from "@/lib/procedures";

const THEME_STYLES: Record<BannerTheme, { bg: string; cta: string; badge: string }> = {
  brand: {
    bg: "from-brand-800 via-brand-700 to-brand-900 text-white",
    cta: "bg-white text-brand-900 hover:bg-brand-50",
    badge: "bg-white/15 text-brand-50 ring-1 ring-white/20",
  },
  lime: {
    bg: "from-logo-leaf via-brand-700 to-brand-800 text-white",
    cta: "bg-white text-brand-900 hover:bg-brand-50",
    badge: "bg-logo-lime/30 text-white ring-1 ring-white/25",
  },
  amber: {
    bg: "from-amber-500 via-amber-600 to-orange-600 text-white",
    cta: "bg-white text-amber-950 hover:bg-amber-50",
    badge: "bg-white/20 text-white ring-1 ring-white/25",
  },
};

// Banner eye-catching di halaman Beranda untuk mengajak karyawan membaca SOP & panduan kerja.
export default function HomeProcedureBanner({
  banner,
  unreadMandatoryCount,
  canManage,
}: {
  banner: HomeBannerConfig;
  unreadMandatoryCount: number;
  canManage: boolean;
}) {
  const [hidden, setHidden] = useState(false);

  const storageKey = `crustea_banner_dismissed:${banner.updated_at}`;
  const sessionKey = `crustea_banner_snoozed:${banner.updated_at}`;

  useEffect(() => {
    try {
      if (unreadMandatoryCount > 0) {
        if (window.sessionStorage.getItem(sessionKey) === "1") setHidden(true);
      } else {
        if (window.localStorage.getItem(storageKey) === "1") setHidden(true);
      }
    } catch {
      // Abaikan jika browser membatasi storage.
    }
  }, [unreadMandatoryCount, storageKey, sessionKey]);

  // Jangan tampilkan bila banner dimatikan pengelola dan tidak ada SOP wajib belum dibaca.
  if (!banner.is_active && unreadMandatoryCount === 0) return null;
  if (hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      if (unreadMandatoryCount > 0) window.sessionStorage.setItem(sessionKey, "1");
      else window.localStorage.setItem(storageKey, "1");
    } catch {
      // Abaikan jika browser membatasi storage.
    }
  };

  const theme = THEME_STYLES[banner.theme] ?? THEME_STYLES.brand;
  const isExternal = /^https?:\/\//i.test(banner.cta_href);
  const effectiveHref = !banner.is_active && unreadMandatoryCount > 0 ? "/prosedur?belum-dibaca=1" : banner.cta_href;
  const effectiveTitle = !banner.is_active && unreadMandatoryCount > 0
    ? `Ada ${unreadMandatoryCount} SOP wajib yang belum Anda baca`
    : banner.title;
  const effectiveMessage = !banner.is_active && unreadMandatoryCount > 0
    ? "Yuk luangkan beberapa menit untuk membaca dan mengonfirmasi SOP wajib terbaru."
    : banner.message;
  const effectiveCta = !banner.is_active && unreadMandatoryCount > 0 ? "Baca SOP wajib" : banner.cta_label;

  return (
    <section
      aria-label="Pengumuman SOP dan Prosedur"
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-r p-4 shadow-md sm:p-5 ${theme.bg}`}
    >
      {/* Aksen dekoratif halus di sudut kanan */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-logo-lime/20 blur-2xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-12 right-16 h-32 w-32 rounded-full bg-white/10 blur-xl"
      />

      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          {/* Ikon buku */}
          <div
            aria-hidden
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25 sm:flex"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
              <path d="M8 7h8M8 11h6" />
            </svg>
          </div>

          <div className="min-w-0 flex-1 pr-6 sm:pr-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${theme.badge}`}>
                <span aria-hidden>✨</span>
                <span>{banner.badge || "Panduan Kerja"}</span>
              </span>
              {unreadMandatoryCount > 0 && (
                <Link
                  href="/prosedur?belum-dibaca=1"
                  className="inline-flex items-center gap-1 rounded-full bg-amber-300 px-2.5 py-0.5 text-[11px] font-bold text-amber-950 shadow-2xs hover:bg-amber-200"
                >
                  <span aria-hidden>🔔</span>
                  <span>{unreadMandatoryCount} SOP wajib belum dibaca</span>
                </Link>
              )}
            </div>

            <h2 className="mt-1.5 text-base font-bold leading-snug sm:text-lg">{effectiveTitle}</h2>
            {effectiveMessage && (
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-white/90 sm:text-sm">{effectiveMessage}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0 sm:flex-col sm:items-end">
          {isExternal ? (
            <a
              href={effectiveHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold shadow-sm transition-colors ${theme.cta}`}
            >
              <span>{effectiveCta || "Buka Prosedur"}</span>
              <span aria-hidden>→</span>
            </a>
          ) : (
            <Link
              href={effectiveHref}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold shadow-sm transition-colors ${theme.cta}`}
            >
              <span>{effectiveCta || "Buka Prosedur"}</span>
              <span aria-hidden>→</span>
            </Link>
          )}

          {canManage && (
            <Link
              href="/prosedur?atur-banner=1"
              className="text-[11px] font-medium text-white/80 underline-offset-2 hover:text-white hover:underline"
            >
              Atur banner
            </Link>
          )}
        </div>
      </div>

      {/* Tombol tutup sopan */}
      <button
        type="button"
        onClick={dismiss}
        aria-label={unreadMandatoryCount > 0 ? "Ingatkan nanti" : "Sembunyikan sementara"}
        title={unreadMandatoryCount > 0 ? "Ingatkan nanti" : "Sembunyikan sementara"}
        className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-lg text-xs text-white/75 hover:bg-white/15 hover:text-white"
      >
        ✕
      </button>
    </section>
  );
}
