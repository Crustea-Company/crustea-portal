"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import NavLinks, { Icon } from "./NavLinks";
import NotificationBell from "./NotificationBell";
import PushPrompt from "./PushPrompt";
import StickyHeader from "./StickyHeader";
import { WorkTimerBar } from "./WorkTimerProvider";
import { clearAllDrafts } from "@/lib/draft-storage";
import { forgetThisDevice } from "@/lib/push-client";
import { removePushSubscription } from "@/app/(app)/push-actions";

const TITLES: [string, string][] = [
  ["/tugas/riwayat", "Riwayat tugas"],
  ["/tugas", "Tugas"],
  ["/dashboard", "Dashboard"],
  ["/log-kerja", "Log Kerja"],
  ["/admin", "Admin"],
  ["/pengajuan/review", "Review F&A"],
  ["/pengajuan/reimburse", "Reimburse"],
  ["/pengajuan/pembayaran", "Permintaan Pembayaran"],
  ["/pengajuan/dinas", "Perjalanan Dinas"],
  ["/pengajuan/pengadaan", "Pengadaan"],
  ["/pengajuan/komisi", "Klaim Komisi"],
  ["/pengajuan", "Pengajuan"],
  ["/penjualan/tiket", "Tiket After Sales"],
  ["/penjualan", "Penjualan"],
  ["/prosedur", "Prosedur"],
  ["/produk", "Produk & Komisi"],
  ["/profil", "Profil saya"],
  ["/cuti-lembur", "Cuti & Lembur"],
  ["/kpi/target", "Target kuartal"],
  ["/kpi", "Monitoring KPI"],
  ["/komunitas/kirim", "Kirim Masukan"],
  ["/komunitas/masukan", "Masukan Saya"],
  ["/komunitas/tinjau", "Tinjauan Masukan"],
  ["/komunitas", "Masukan & Komunitas"],
  ["/cari", "Cari"],
];

const ROLE_LABEL: Record<string, string> = { admin: "Admin", ceo: "CEO", head: "Kepala Departemen", staff: "Staf" };

// Kerangka halaman: sidebar kiri (di HP muncul dari samping lewat tombol ☰)
// dan bilah atas berisi judul halaman serta lonceng notifikasi.
export default function AppShell({
  fullName,
  role,
  isAdmin,
  canSeeReview,
  canReviewFeedback,
  pushKey,
  today,
  children,
}: {
  fullName: string;
  role: string;
  isAdmin: boolean;
  canSeeReview: boolean;
  canReviewFeedback: boolean;
  pushKey: string | null; // kunci publik notifikasi perangkat (VAPID), null = belum diatur
  today: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false); // HP
  const [collapsed, setCollapsed] = useState(false); // layar lebar

  // Tutup laci menu di HP setiap pindah halaman.
  useEffect(() => setDrawerOpen(false), [pathname]);

  // Tutup laci menu di HP saat tombol Escape ditekan.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const title = pathname === "/" ? "Beranda" : (TITLES.find(([p]) => pathname.startsWith(p))?.[1] ?? "Crustea Portal");

  const toggle = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) setCollapsed((c) => !c);
    else setDrawerOpen((o) => !o);
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-white">
      <Link href="/" className="flex flex-col items-start gap-1 px-5 pb-6 pt-5" aria-label="Crustea Portal, ke Beranda">
        <Image src="/brand/crustea-wordmark.png" alt="Crustea" width={429} height={128} className="h-10 w-auto" priority />
        <span className="pl-0.5 text-xs font-medium text-slate-500">Portal</span>
      </Link>

      <div className="flex-1 overflow-y-auto px-3">
        <Suspense>
          <NavLinks isAdmin={isAdmin} canSeeReview={canSeeReview} canReviewFeedback={canReviewFeedback} />
        </Suspense>
      </div>

      <div className="border-t border-slate-200 px-3 py-3">
        <Link href="/profil" className="block rounded-xl px-3 pb-2 pt-1 hover:bg-slate-100">
          <p className="truncate text-sm font-semibold text-slate-900">{fullName}</p>
          <p className="text-xs text-slate-500">{ROLE_LABEL[role] ?? role} · Profil & kode referral</p>
        </Link>
        <form
          action="/auth/logout"
          method="post"
          onSubmit={(e) => {
            // Bersihkan draf sementara & matikan notifikasi perangkat ini dulu, baru keluar.
            const form = e.currentTarget;
            e.preventDefault();
            clearAllDrafts();
            forgetThisDevice(removePushSubscription).finally(() => form.submit());
          }}
        >
          <button
            type="submit"
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-red-50 hover:text-red-700"
          >
            <Icon name="logout" className="h-5 w-5 text-logo-leaf" />
            Keluar
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Sidebar layar lebar */}
      <aside
        aria-hidden={collapsed}
        className={`sticky top-0 hidden h-screen shrink-0 overflow-hidden transition-[width,opacity,visibility] duration-200 ease-out lg:block ${
          collapsed ? "pointer-events-none invisible w-0 border-r-0 opacity-0" : "w-64 border-r border-slate-200 opacity-100"
        }`}
      >
        <div className="h-full w-64">{sidebar}</div>
      </aside>

      {/* Laci menu di HP */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setDrawerOpen(false)}
            className="anim-fade-in no-press absolute inset-0 bg-slate-900/40"
          />
          <aside className="anim-drawer-left absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-xl">{sidebar}</aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <StickyHeader>
          <div className="flex items-center gap-3 px-4 py-2.5 sm:px-6">
            <button
              type="button"
              onClick={toggle}
              aria-label="Buka/tutup menu"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
            >
              <Icon name="menu" />
            </button>
            <h1 className="min-w-0 flex-1 truncate text-lg font-bold text-brand-900">{title}</h1>
            <form action="/cari" className="hidden sm:block">
              <input
                type="search"
                name="q"
                placeholder="Cari nomor / nama..."
                aria-label="Cari di semua modul"
                className="w-44 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 lg:w-60"
              />
            </form>
            <Link
              href="/cari"
              aria-label="Cari di semua modul"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50 sm:hidden"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden>
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
            </Link>
            <span className="hidden text-sm text-slate-600 md:inline">{fullName}</span>
            <NotificationBell pushKey={pushKey} />
          </div>
          <WorkTimerBar today={today} />
        </StickyHeader>
        <div key={pathname} className="anim-page-in">
          {children}
        </div>
        <PushPrompt publicKey={pushKey} />
      </div>
    </div>
  );
}
