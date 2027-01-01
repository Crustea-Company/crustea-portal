"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import NavLinks, { Icon } from "./NavLinks";
import NotificationBell from "./NotificationBell";
import PushPrompt from "./PushPrompt";
import RecentVisitTracker from "./RecentVisitTracker";
import ScrollToTopButton from "./ScrollToTopButton";
import StickyHeader from "./StickyHeader";
import ToastViewport from "./ToastViewport";
import { RolePreviewBanner, RolePreviewSidebarControl } from "./RolePreviewSwitcher";
import { WorkTimerBar } from "./WorkTimerProvider";
import { clearAllDrafts } from "@/lib/draft-storage";
import { pathMatches, resolvePageTitle, type IconName } from "@/lib/navigation";
import { forgetThisDevice } from "@/lib/push-client";
import { removePushSubscription } from "@/app/(app)/push-actions";
import type { PreviewRoleKey } from "@/lib/role-preview";

const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  ceo: "CEO",
  head: "Kepala Departemen",
  staff: "Staf",
};

type MobileTab = {
  href: string;
  label: string;
  icon: IconName;
  match: (pathname: string) => boolean;
};

// 4 menu paling sering dipakai di HP; tombol ke-5 membuka laci sidebar lengkap.
const MOBILE_TABS: MobileTab[] = [
  { href: "/", label: "Beranda", icon: "home", match: (p) => pathMatches(p, "/") },
  {
    href: "/projects?tab=tasks",
    label: "Tugas",
    icon: "clipboard",
    match: (p) => pathMatches(p, "/projects") || pathMatches(p, "/tugas") || pathMatches(p, "/tanggung-jawab"),
  },
  { href: "/log-kerja", label: "Log Kerja", icon: "clock", match: (p) => pathMatches(p, "/log-kerja") },
  { href: "/pengajuan", label: "Pengajuan", icon: "receipt", match: (p) => pathMatches(p, "/pengajuan") },
];

// Kerangka halaman: sidebar kiri (di HP muncul dari samping lewat tombol ☰ atau tombol Menu di bilah bawah),
// bilah atas berisi judul halaman serta lonceng notifikasi, dan bilah bawah khusus layar HP.
export default function AppShell({
  employeeId,
  fullName,
  role,
  isAdmin,
  isRealAdmin,
  activePreviewKey,
  canSeeReview,
  canReviewFeedback,
  pushKey,
  today,
  children,
}: {
  employeeId: string;
  fullName: string;
  role: string;
  isAdmin: boolean;
  isRealAdmin: boolean;
  activePreviewKey: PreviewRoleKey | null;
  canSeeReview: boolean;
  canReviewFeedback: boolean;
  pushKey: string | null; // kunci publik notifikasi perangkat (VAPID), null = belum diatur
  today: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const contentRef = useRef<HTMLDivElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false); // HP
  const [collapsed, setCollapsed] = useState(false); // layar lebar
  const [menuQuery, setMenuQuery] = useState("");

  // Tutup laci menu di HP & bersihkan filter menu setiap pindah halaman.
  useEffect(() => {
    setDrawerOpen(false);
    setMenuQuery("");
  }, [pathname]);

  // Tutup laci menu di HP saat tombol Escape ditekan (jika kotak cari tidak sedang diisi).
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const title = resolvePageTitle(pathname);
  const inPrimaryMobileTab = MOBILE_TABS.some((t) => t.match(pathname));

  const toggle = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) setCollapsed((c) => !c);
    else setDrawerOpen((o) => !o);
  };

  const renderSidebar = (isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-start justify-between gap-2 px-5 pb-3 pt-4">
        <Link href="/" className="flex flex-col items-start gap-0.5" aria-label="Crustea Portal, ke Beranda">
          <Image src="/brand/crustea-wordmark.png" alt="Crustea" width={429} height={128} className="h-9 w-auto" priority />
          <span className="pl-0.5 text-xs font-medium text-slate-500">Portal</span>
        </Link>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Tutup menu"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Kotak cari menu cepat + pintasan formulir */}
      <div className="px-3 pb-3">
        <div className="relative">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={menuQuery}
            onChange={(e) => setMenuQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && menuQuery) {
                e.stopPropagation();
                setMenuQuery("");
              }
            }}
            placeholder="Cari menu… (cuti, gaji)"
            aria-label="Cari menu di sidebar"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
          />
          {menuQuery && (
            <button
              type="button"
              onClick={() => setMenuQuery("")}
              aria-label="Bersihkan pencarian menu"
              className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3">
        <Suspense>
          <NavLinks
            isAdmin={isAdmin}
            isCeo={role === "ceo"}
            canSeeReview={canSeeReview}
            canReviewFeedback={canReviewFeedback}
            searchQuery={menuQuery}
            onNavigate={() => {
              setMenuQuery("");
              setDrawerOpen(false);
            }}
          />
        </Suspense>
      </div>

      <div className="border-t border-slate-200 px-3 py-3">
        {isRealAdmin && <RolePreviewSidebarControl activePreviewKey={activePreviewKey} />}
        <Link href="/profil" className="block rounded-xl px-3 pb-2 pt-1 hover:bg-slate-100">
          <p className="truncate text-sm font-semibold text-slate-900">{fullName}</p>
          <p className="text-xs text-slate-500">{ROLE_LABEL[role] ?? role} · Profil & slip gaji</p>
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
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-red-50 hover:text-red-700"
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
        className={`sticky top-0 hidden h-screen shrink-0 overflow-hidden transition-[width,opacity,visibility] duration-200 ease-out lg:block print:hidden ${
          collapsed ? "pointer-events-none invisible w-0 border-r-0 opacity-0" : "w-64 border-r border-slate-200 opacity-100"
        }`}
      >
        <div className="h-full w-64">{renderSidebar(false)}</div>
      </aside>

      {/* Laci menu di HP */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden">
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setDrawerOpen(false)}
            className="anim-fade-in no-press absolute inset-0 bg-slate-900/40"
          />
          <aside className="anim-drawer-left absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-xl">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1 pb-20 lg:pb-0">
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
            {!pathMatches(pathname, "/cari") && (
              <>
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
                  <Icon name="search" className="h-5 w-5" />
                </Link>
              </>
            )}
            <span className="hidden text-sm text-slate-600 md:inline">{fullName}</span>
            <NotificationBell pushKey={pushKey} />
          </div>
          {isRealAdmin && <RolePreviewBanner activePreviewKey={activePreviewKey} />}
          <WorkTimerBar today={today} />
        </StickyHeader>
        <div ref={contentRef} key={pathname} className="anim-page-in">
          {children}
        </div>
        <Suspense>
          <RecentVisitTracker employeeId={employeeId} contentRef={contentRef} />
        </Suspense>
        <PushPrompt publicKey={pushKey} />
        <ScrollToTopButton />
        <ToastViewport />
      </div>

      {/* Bilah navigasi bawah khusus layar HP */}
      <nav
        aria-label="Navigasi cepat HP"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden print:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center px-1">
          {MOBILE_TABS.map((tab) => {
            const active = !drawerOpen && tab.match(pathname);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-medium transition-colors ${
                  active ? "font-semibold text-brand-800" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                    active ? "bg-brand-100/90 text-brand-800" : "text-slate-500"
                  }`}
                >
                  <Icon name={tab.icon} className="h-5 w-5" />
                </span>
                <span className="truncate">{tab.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            aria-expanded={drawerOpen}
            aria-label="Buka semua menu"
            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-medium transition-colors ${
              drawerOpen || !inPrimaryMobileTab ? "font-semibold text-brand-800" : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <span
              className={`relative flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                drawerOpen ? "bg-brand-800 text-white" : !inPrimaryMobileTab ? "bg-brand-100/90 text-brand-800" : "text-slate-500"
              }`}
            >
              <Icon name="menu" className="h-5 w-5" />
              {!drawerOpen && !inPrimaryMobileTab && (
                <span className="absolute right-2 top-1 h-1.5 w-1.5 rounded-full bg-brand-700" aria-hidden />
              )}
            </span>
            <span className="truncate">Menu</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
