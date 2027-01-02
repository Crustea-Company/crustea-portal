"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/NavLinks";
import CollapsibleCard from "@/components/CollapsibleCard";
import {
  clearUnpinnedVisits,
  formatVisitTime,
  loadRecentVisits,
  MAX_PINNED_VISITS,
  RECENT_VISITS_EVENT,
  recentVisitsKey,
  removeRecentVisit,
  togglePinRecentVisit,
  type RecentVisit,
} from "@/lib/recent-visits";
import { showToast } from "@/lib/toast";

function PinIcon({ filled, className = "h-3.5 w-3.5" }: { filled: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

const MAX_VISIBLE_ON_HOME = 6;

export default function RecentVisitsStrip({ employeeId }: { employeeId: string }) {
  const [items, setItems] = useState<RecentVisit[]>([]);
  const [ready, setReady] = useState(false);
  const [pinLimitNotice, setPinLimitNotice] = useState(false);

  useEffect(() => {
    const sync = () => {
      setItems(loadRecentVisits(employeeId));
      setReady(true);
    };
    sync();

    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === recentVisitsKey(employeeId)) sync();
    };
    window.addEventListener(RECENT_VISITS_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(RECENT_VISITS_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, [employeeId]);

  useEffect(() => {
    if (!pinLimitNotice) return;
    const t = window.setTimeout(() => setPinLimitNotice(false), 3200);
    return () => window.clearTimeout(t);
  }, [pinLimitNotice]);

  if (!ready || items.length === 0) return null;

  const visible = items.slice(0, MAX_VISIBLE_ON_HOME);
  const hasUnpinned = items.some((i) => !i.pinned);

  const handleTogglePin = (href: string) => {
    const wasPinned = items.find((i) => i.href === href)?.pinned ?? false;
    const res = togglePinRecentVisit(employeeId, href);
    setItems(res.items);
    if (res.limitReached) {
      setPinLimitNotice(true);
      showToast(`Maksimal ${MAX_PINNED_VISITS} halaman yang bisa disematkan`, { variant: "info" });
    } else {
      setPinLimitNotice(false);
      showToast(wasPinned ? "Sematan dilepas" : "Disematkan ke depan");
    }
  };

  const handleRemove = (href: string) => {
    setItems(removeRecentVisit(employeeId, href));
    setPinLimitNotice(false);
    showToast("Dihapus dari terakhir dibuka", { variant: "info" });
  };

  const handleClearUnpinned = () => {
    setItems(clearUnpinnedVisits(employeeId));
    setPinLimitNotice(false);
    showToast("Riwayat dibersihkan", { variant: "info" });
  };

  return (
    <CollapsibleCard
      ariaLabel="Terakhir dibuka"
      size="sm"
      collapseRail={false}
      title={
        <span className="inline-flex items-center gap-1.5">
          <Icon name="clock" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>Terakhir dibuka</span>
        </span>
      }
      titleClassName="text-xs font-semibold uppercase tracking-wide text-slate-500"
      badge={
        pinLimitNotice ? (
          <span className="truncate text-xs font-medium text-brand-700" role="status">
            · Maks. {MAX_PINNED_VISITS} sematan
          </span>
        ) : undefined
      }
      actions={
        hasUnpinned ? (
          <button
            type="button"
            onClick={handleClearUnpinned}
            className="shrink-0 text-xs font-medium text-slate-400 transition-colors hover:text-slate-700"
          >
            Bersihkan
          </button>
        ) : undefined
      }
      className="min-w-0"
    >
      <div className="-mx-3.5 flex snap-x gap-2 overflow-x-auto px-3.5 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
        {visible.map((item) => {
          const timeText = formatVisitTime(item.visitedAt);
          const subtitle = item.moduleLabel ? `${item.moduleLabel} · ${timeText}` : timeText;
          return (
            <div
              key={item.href}
              className={`group flex shrink-0 snap-start items-center rounded-xl border transition-colors ${
                item.pinned
                  ? "border-brand-200 bg-brand-50/50 hover:border-brand-300 hover:bg-brand-50"
                  : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/70"
              }`}
            >
              <Link
                href={item.href}
                className="flex min-w-0 items-center gap-2.5 py-2 pl-2.5 pr-1.5 focus-visible:outline-none"
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    item.pinned ? "bg-brand-100 text-brand-800" : "bg-slate-100 text-slate-600 group-hover:bg-brand-50 group-hover:text-brand-700"
                  }`}
                >
                  <Icon name={item.icon} className="h-4 w-4" />
                </span>
                <span className="flex min-w-0 max-w-[175px] flex-col sm:max-w-[210px]">
                  <span className="truncate text-sm font-semibold leading-tight text-slate-800 group-hover:text-brand-800">
                    {item.label}
                  </span>
                  <span className="truncate text-[11px] leading-tight text-slate-500">
                    {item.pinned ? `Disematkan · ${subtitle}` : subtitle}
                  </span>
                </span>
              </Link>

              <div className="flex shrink-0 items-center pr-1.5">
                <button
                  type="button"
                  onClick={() => handleTogglePin(item.href)}
                  aria-label={item.pinned ? `Lepas sematan ${item.label}` : `Sematkan ${item.label}`}
                  title={item.pinned ? "Lepas sematan" : "Sematkan agar tetap di depan"}
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                    item.pinned
                      ? "text-brand-700 hover:bg-brand-100"
                      : "text-slate-400 hover:bg-slate-100 hover:text-brand-700"
                  }`}
                >
                  <PinIcon filled={item.pinned} />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemove(item.href)}
                  aria-label={`Hapus ${item.label} dari terakhir dibuka`}
                  title="Hapus"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </CollapsibleCard>
  );
}
