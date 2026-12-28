"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  buildNavSections,
  buildQuickShortcuts,
  findActiveExpandableId,
  isChildActive,
  isItemActive,
  searchNavigation,
  type IconName,
  type NavItemConfig,
  type NavSectionConfig,
} from "@/lib/navigation";

export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  const p = {
    viewBox: "0 0 24 24",
    className,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "home":
      return (
        <svg {...p}>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V21h14V9.5" />
          <path d="M10 21v-6h4v6" />
        </svg>
      );
    case "grid":
      return (
        <svg {...p}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "clipboard":
      return (
        <svg {...p}>
          <rect x="5" y="4" width="14" height="17" rx="2" />
          <path d="M9 4V3h6v1" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "clock":
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "receipt":
      return (
        <svg {...p}>
          <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
          <path d="M9 8h6M9 12h6M9 16h3" />
        </svg>
      );
    case "review":
      return (
        <svg {...p}>
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="m9 14 2 2 4-4" />
        </svg>
      );
    case "leave":
      return (
        <svg {...p}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
          <path d="m9.5 15.5 2 2 3.5-3.5" />
        </svg>
      );
    case "box":
      return (
        <svg {...p}>
          <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z" />
          <path d="m3 7.5 9 4.5 9-4.5" />
          <path d="M12 12v9" />
        </svg>
      );
    case "truck":
      return (
        <svg {...p}>
          <path d="M3 7h11v9H3z" />
          <path d="M14 10h4l3 3v3h-7z" />
          <circle cx="7.5" cy="17.5" r="1.8" />
          <circle cx="17.5" cy="17.5" r="1.8" />
        </svg>
      );
    case "chart":
      return (
        <svg {...p}>
          <path d="M4 20h16" />
          <path d="M6 16v-4M11 16V8M16 16v-6" />
          <path d="m5 9 5-4 4 3 5-4" />
        </svg>
      );
    case "target":
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="5" />
          <circle cx="12" cy="12" r="1" />
        </svg>
      );
    case "fish":
      return (
        <svg {...p}>
          <path d="M3 12c3-4.5 7-6 11-6 3 0 5.5 2 7 6-1.5 4-4 6-7 6-4 0-8-1.5-11-6z" />
          <path d="M3 12 1 9M3 12l-2 3" />
          <circle cx="16" cy="11" r="1" />
        </svg>
      );
    case "org":
      return (
        <svg {...p}>
          <rect x="9" y="3" width="6" height="5" rx="1" />
          <rect x="2" y="16" width="6" height="5" rx="1" />
          <rect x="9" y="16" width="6" height="5" rx="1" />
          <rect x="16" y="16" width="6" height="5" rx="1" />
          <path d="M12 8v4M5 16v-4h14v4M12 12v4" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...p}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
          <path d="M8 14h2M14 14h2M8 17.5h2" />
        </svg>
      );
    case "chat":
      return (
        <svg {...p}>
          <path d="M4 5h16v11H9l-5 4z" />
          <path d="M8 9h8M8 12h5" />
        </svg>
      );
    case "book":
      return (
        <svg {...p}>
          <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
          <path d="M4 19V5" />
          <path d="M8 7h7M8 11h7" />
        </svg>
      );
    case "folder":
      return (
        <svg {...p}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case "megaphone":
      return (
        <svg {...p}>
          <path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" />
          <path d="M15 9.5a4 4 0 0 1 0 5" />
          <path d="M18 7a7.5 7.5 0 0 1 0 10" />
        </svg>
      );
    case "shield":
      return (
        <svg {...p}>
          <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...p}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      );
    case "search":
      return (
        <svg {...p}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case "close":
      return (
        <svg {...p}>
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      );
    case "logout":
      return (
        <svg {...p}>
          <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
          <path d="M10 17l5-5-5-5" />
          <path d="M15 12H3" />
        </svg>
      );
    case "menu":
      return (
        <svg {...p}>
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      );
    case "map-pin":
      return (
        <svg {...p}>
          <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" />
          <circle cx="12" cy="11" r="2.2" />
        </svg>
      );
  }
}

export default function NavLinks({
  isAdmin,
  isCeo = false,
  canSeeReview,
  canReviewFeedback,
  searchQuery = "",
  onNavigate,
}: {
  isAdmin: boolean;
  isCeo?: boolean;
  canSeeReview: boolean;
  canReviewFeedback: boolean;
  searchQuery?: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const flags = useMemo(
    () => ({ isAdmin, isCeo, canSeeReview, canReviewFeedback }),
    [isAdmin, isCeo, canSeeReview, canReviewFeedback],
  );
  const sections = useMemo(() => buildNavSections(flags), [flags]);
  const shortcuts = useMemo(() => buildQuickShortcuts(flags), [flags]);

  // Buka-tutup sub-menu; mendukung buka/lipat satu per satu maupun semua sekaligus.
  const activeExpandableId = findActiveExpandableId(sections, pathname);
  const allExpandableIds = useMemo(
    () => sections.flatMap((s) => s.items.filter((i) => i.children && i.children.length > 0).map((i) => i.id)),
    [sections],
  );
  const [manualState, setManualState] = useState<{ path: string; ids: string[] } | null>(null);
  const openIds = useMemo(() => {
    if (manualState && manualState.path === pathname) return new Set(manualState.ids);
    return activeExpandableId ? new Set([activeExpandableId]) : new Set<string>();
  }, [manualState, pathname, activeExpandableId]);

  const allExpanded = allExpandableIds.length > 0 && allExpandableIds.every((id) => openIds.has(id));

  const toggleItem = (id: string) => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setManualState({ path: pathname, ids: [...next] });
  };

  const toggleAll = () => {
    setManualState({ path: pathname, ids: allExpanded ? [] : allExpandableIds });
  };

  const trimmedQuery = searchQuery.trim();
  const searchResults = useMemo(
    () => (trimmedQuery ? searchNavigation(sections, shortcuts, trimmedQuery) : null),
    [sections, shortcuts, trimmedQuery],
  );

  if (searchResults) {
    const empty = searchResults.shortcuts.length === 0 && searchResults.items.length === 0;
    return (
      <nav aria-label="Hasil pencarian menu" className="flex flex-col gap-4 pb-4">
        {searchResults.shortcuts.length > 0 && (
          <div>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Pintasan cepat
            </p>
            <ul className="flex flex-col gap-1">
              {searchResults.shortcuts.map((s) => (
                <li key={s.href}>
                  <Link
                    href={s.href}
                    onClick={onNavigate}
                    className="flex items-center justify-between gap-2 rounded-xl bg-brand-50/70 px-3 py-2 text-sm text-brand-900 hover:bg-brand-100/80"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{s.label}</span>
                      <span className="block truncate text-xs text-brand-700/80">{s.hint}</span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-brand-700" aria-hidden>
                      →
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {searchResults.items.length > 0 && (
          <div>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Menu
            </p>
            <ul className="flex flex-col gap-1">
              {searchResults.items.map((m) => (
                <li key={m.href}>
                  <Link
                    href={m.href}
                    onClick={onNavigate}
                    className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
                  >
                    <Icon name={m.icon} className="h-4 w-4 shrink-0 text-logo-leaf" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-900">{m.label}</span>
                      <span className="block truncate text-xs text-slate-500">{m.context}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {empty && (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-4 text-center">
            <p className="text-sm font-medium text-slate-700">Menu tidak ditemukan</p>
            <p className="mt-1 text-xs text-slate-500">
              Coba kata lain, atau cari &ldquo;{trimmedQuery}&rdquo; di seluruh data portal.
            </p>
            <Link
              href={`/cari?q=${encodeURIComponent(trimmedQuery)}`}
              onClick={onNavigate}
              className="mt-3 inline-flex items-center gap-1 rounded-lg bg-brand-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-900"
            >
              Cari di data portal →
            </Link>
          </div>
        )}
      </nav>
    );
  }

  return (
    <nav aria-label="Navigasi utama" className="flex flex-col gap-4 pb-4">
      {allExpandableIds.length > 0 && (
        <div className="-mb-2 flex justify-end px-2">
          <button
            type="button"
            onClick={toggleAll}
            className="rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-400 transition-colors hover:bg-slate-100 hover:text-brand-800"
          >
            {allExpanded ? "Lipat semua" : "Buka semua"}
          </button>
        </div>
      )}
      {sections.map((section) => (
        <Section
          key={section.id}
          section={section}
          pathname={pathname}
          searchParams={searchParams}
          openIds={openIds}
          onToggle={toggleItem}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  );
}

function Section({
  section,
  pathname,
  searchParams,
  openIds,
  onToggle,
  onNavigate,
}: {
  section: NavSectionConfig;
  pathname: string;
  searchParams: { get: (name: string) => string | null };
  openIds: Set<string>;
  onToggle: (id: string) => void;
  onNavigate?: () => void;
}) {
  return (
    <div>
      <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
        {section.title}
      </p>
      <ul className="flex flex-col gap-0.5">
        {section.items.map((item) => (
          <NavItem
            key={item.id}
            item={item}
            pathname={pathname}
            searchParams={searchParams}
            open={openIds.has(item.id)}
            onToggle={() => onToggle(item.id)}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </div>
  );
}

function NavItem({
  item,
  pathname,
  searchParams,
  open,
  onToggle,
  onNavigate,
}: {
  item: NavItemConfig;
  pathname: string;
  searchParams: { get: (name: string) => string | null };
  open: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
}) {
  const inSection = isItemActive(item, pathname);

  if (!item.children) {
    return (
      <li>
        <Link
          href={item.href}
          onClick={onNavigate}
          aria-current={inSection ? "page" : undefined}
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
            inSection ? "bg-brand-800 text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Icon name={item.icon} className={`h-5 w-5 shrink-0 ${inSection ? "text-logo-lime" : "text-logo-leaf"}`} />
          <span className="truncate">{item.label}</span>
        </Link>
      </li>
    );
  }

  const panelId = `nav-group-${item.id}`;
  const parentButtonClass = inSection
    ? open
      ? "bg-slate-100/90 font-semibold text-brand-900"
      : "bg-brand-50 font-semibold text-brand-900 ring-1 ring-brand-200/80"
    : "text-slate-700 hover:bg-slate-100";

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${parentButtonClass}`}
      >
        <Icon name={item.icon} className={`h-5 w-5 shrink-0 ${inSection ? "text-brand-700" : "text-logo-leaf"}`} />
        <span className="flex-1 truncate text-left">{item.label}</span>
        {inSection && !open && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-hidden />}
        <Icon
          name="chevron"
          className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
            inSection ? "text-brand-700" : "text-logo-leaf"
          } ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div
        id={panelId}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          open ? "grid-rows-[1fr] opacity-100" : "pointer-events-none grid-rows-[0fr] opacity-0"
        }`}
        aria-hidden={!open}
      >
        <div className="overflow-hidden">
          <ul className="ml-5 mt-1 flex flex-col gap-0.5 border-l border-slate-200 pl-3">
            {item.children.map((c) => {
              const active = isChildActive(c, item.children!, pathname, searchParams);
              return (
                <li key={c.href}>
                  <Link
                    href={c.href}
                    onClick={onNavigate}
                    tabIndex={open ? undefined : -1}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm ${
                      active ? "bg-brand-800 font-semibold text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                        active ? "bg-logo-lime" : "bg-slate-400"
                      }`}
                    />
                    <span className="truncate">{c.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </li>
  );
}
