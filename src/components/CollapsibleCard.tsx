"use client";

import { useEffect, useRef, useState } from "react";

export type CollapsibleCardTone =
  | "default"
  | "brand"
  | "brand-outline"
  | "amber"
  | "orange"
  | "muted"
  | "dashed";

const TONE_CLASS: Record<CollapsibleCardTone, string> = {
  default: "border border-slate-200 bg-white shadow-sm",
  brand: "border border-brand-200 bg-brand-50 shadow-sm",
  "brand-outline": "border-2 border-brand-600/40 bg-white shadow-sm",
  amber: "border border-amber-300/80 bg-amber-50/40 shadow-sm",
  orange: "border border-orange-200 bg-orange-50/40 shadow-sm",
  muted: "border border-slate-200 bg-slate-50",
  dashed: "border border-dashed border-slate-300 bg-slate-50/70",
};

const PAD_CLASS = {
  sm: { header: "px-3.5 py-2.5", body: "px-3.5 pb-3.5 pt-1", bodyRail: "pl-2.5 pr-3.5 pb-3.5 pt-1 sm:pl-3" },
  md: { header: "px-4 py-3", body: "px-4 pb-4 pt-1", bodyRail: "pl-3 pr-3.5 pb-4 pt-1 sm:pl-3.5 sm:pr-4" },
} as const;

/**
 * Kartu bagian halaman standar yang selalu bisa dibuka-tutup (expand/collapse).
 * - Dilengkapi rel/garis vertikal tutup di sisi kiri (tombol "−" + garis sepanjang kartu)
 *   seperti gaya Review F&A dan Pelanggan agar pengguna bisa langsung menutup kartu panjang
 *   dari tengah atau bawah tanpa harus menggulir kembali ke atas.
 * - Tanpa `actions`: memakai elemen `<details>` bawaan browser (mendukung Ctrl+F
 *   bawaan dan aksesibilitas standar tanpa membungkus heading di dalam `<summary>`).
 * - Dengan `actions`: tombol buka-tutup terpisah dari tombol aksi di sisi kanan
 *   supaya klik tombol/link aksi tidak ikut membuka/menutup kartu, serta memakai
 *   `hidden="until-found"` + listener `beforematch` agar pencarian Ctrl+F tetap bisa
 *   menemukan isi kartu yang sedang dilipat.
 */
export default function CollapsibleCard({
  title,
  subtitle,
  badge,
  actions,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  collapseRail = true,
  tone = "default",
  size = "md",
  id,
  className = "",
  bodyClassName = "",
  titleClassName = "text-sm font-semibold text-slate-900 sm:text-base",
  ariaLabel,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  collapseRail?: boolean;
  tone?: CollapsibleCardTone;
  size?: "sm" | "md";
  id?: string;
  className?: string;
  bodyClassName?: string;
  titleClassName?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const bodyRef = useRef<HTMLDivElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });

  function setOpen(next: boolean) {
    if (!isControlled) setInternalOpen(next);
    onOpenChangeRef.current?.(next);
  }

  // Pastikan isi yang disembunyikan dengan hidden="until-found" otomatis membuka
  // kartu saat ditemukan lewat Ctrl+F (pencarian di halaman).
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !actions) return;
    const onBeforeMatch = () => {
      if (!isControlled) setInternalOpen(true);
      onOpenChangeRef.current?.(true);
    };
    el.addEventListener("beforematch", onBeforeMatch);
    return () => el.removeEventListener("beforematch", onBeforeMatch);
  }, [actions, isControlled]);

  const pad = PAD_CLASS[size];
  const shell = `min-w-0 rounded-2xl ${TONE_CLASS[tone]} ${className}`.trim();

  const renderBody = () => {
    if (!collapseRail) {
      return <div className={`${pad.body} ${bodyClassName}`.trim()}>{children}</div>;
    }
    return (
      <div className={`flex items-stretch gap-2 ${pad.bodyRail}`}>
        <button
          type="button"
          onClick={() => setOpen(false)}
          title="Tutup bagian ini"
          aria-label="Tutup bagian ini"
          className="group/rail no-press flex w-5 shrink-0 flex-col items-center pt-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 sm:w-6"
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300 bg-white font-mono text-xs leading-none text-slate-600 transition-colors group-hover/rail:border-brand-600 group-hover/rail:bg-brand-50 group-hover/rail:text-brand-800">
            −
          </span>
          <span className="mt-1 w-0.5 flex-1 rounded-full bg-slate-200 transition-colors group-hover/rail:bg-brand-600" />
        </button>
        <div className={`min-w-0 flex-1 ${bodyClassName}`.trim()}>{children}</div>
      </div>
    );
  };

  // Mode dengan tombol/link aksi di header: tombol toggle & area aksi dibuat sejajar
  // (bukan bersarang) supaya aksesibel dan klik aksi tidak memicu collapse.
  if (actions) {
    return (
      <section id={id} aria-label={ariaLabel} className={shell}>
        <div className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-2 ${pad.header}`}>
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setOpen(!isOpen)}
            className="no-press group flex min-w-[min(12rem,100%)] flex-1 items-start gap-2 rounded-lg text-left hover:text-brand-800"
          >
            <Chevron open={isOpen} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={titleClassName}>{title}</span>
                {badge}
              </span>
              {subtitle && <span className="mt-0.5 block break-words text-xs font-normal text-slate-500">{subtitle}</span>}
            </span>
          </button>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:ml-auto">
            {actions}
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(!isOpen)}
              className="rounded-md px-1.5 py-0.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-brand-800"
            >
              {isOpen ? "Tutup" : "Buka"}
            </button>
          </div>
        </div>
        <div
          ref={bodyRef}
          hidden={isOpen ? undefined : ("until-found" as unknown as boolean)}
          className={isOpen ? "anim-page-in" : undefined}
        >
          {renderBody()}
        </div>
      </section>
    );
  }

  // Mode standar tanpa tombol aksi di header: gunakan <details> bawaan browser.
  return (
    <details
      id={id}
      aria-label={ariaLabel}
      open={isOpen}
      onToggle={(e) => {
        const next = e.currentTarget.open;
        if (next !== isOpen) setOpen(next);
      }}
      className={`group/ccard ${shell}`}
    >
      <summary
        className={`flex cursor-pointer select-none list-none items-start gap-2 rounded-2xl hover:text-brand-800 [&::-webkit-details-marker]:hidden ${pad.header}`}
      >
        <Chevron open={isOpen} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={titleClassName}>{title}</span>
            {badge}
          </span>
          {subtitle && <span className="mt-0.5 block text-xs font-normal text-slate-500">{subtitle}</span>}
        </span>
        <span className="ml-2 shrink-0 pt-0.5 text-xs font-medium text-brand-700 group-open/ccard:hidden">Buka</span>
        <span className="ml-2 hidden shrink-0 pt-0.5 text-xs font-medium text-slate-500 group-open/ccard:inline">Tutup</span>
      </summary>
      {renderBody()}
    </details>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`mt-0.5 h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 ${
        open ? "rotate-0" : "-rotate-90"
      }`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      aria-hidden
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
