"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type QuickApplyLink = {
  href: string;
  label: string;
};

export default function HomeQuickApplyMenu({ links }: { links: readonly QuickApplyLink[] }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded-lg border border-brand-300 bg-white px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-50"
      >
        <span>+ Ajukan</span>
        <svg
          viewBox="0 0 24 24"
          className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <ul
          role="menu"
          aria-label="Pilih jenis pengajuan"
          className="anim-pop-in absolute right-0 top-full z-20 mt-1.5 w-56 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white text-sm shadow-lg"
        >
          {links.map((l) => (
            <li key={l.href} role="none" className="border-b border-slate-100 last:border-0">
              <Link
                href={l.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="block px-3 py-2 text-xs font-medium text-slate-700 hover:bg-brand-50 hover:text-brand-800"
              >
                {l.label}
              </Link>
            </li>
          ))}
          <li role="none" className="bg-slate-50/70">
            <Link
              href="/pengajuan"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="block px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              Lihat pengajuan saya →
            </Link>
          </li>
        </ul>
      )}
    </div>
  );
}
