"use client";

import { useEffect, useState } from "react";
import type { ProcedureHeading } from "@/lib/procedures";

// Daftar Isi otomatis untuk halaman baca SOP:
// - Di HP: tombol lipat ringkas "Lompat ke bagian..." di atas artikel.
// - Di laptop: sidebar sticky yang menyorot bagian yang sedang dibaca.
export default function ProcedureToc({
  headings,
  variant,
  hasAck = true,
}: {
  headings: ProcedureHeading[];
  variant: "mobile" | "desktop";
  hasAck?: boolean;
}) {
  const [activeId, setActiveId] = useState<string>(headings[0]?.id ?? "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (variant !== "desktop" || headings.length === 0) return;
    const elements = headings
      .map((h) => document.getElementById(h.id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      { rootMargin: "-80px 0px -65% 0px", threshold: 0 },
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [headings, variant]);

  if (headings.length === 0) return null;

  if (variant === "mobile") {
    return (
      <div className="lg:hidden print:hidden">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-2xs hover:bg-slate-50"
        >
          <span className="flex items-center gap-2">
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-brand-700" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path d="M4 6h16M4 12h10M4 18h14" strokeLinecap="round" />
            </svg>
            Daftar isi ({headings.length} bagian)
          </span>
          <span className={`text-xs text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
            ▾
          </span>
        </button>
        {open && (
          <nav aria-label="Daftar isi" className="mt-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
            <ul className="flex flex-col gap-1">
              {headings.map((h) => (
                <li key={h.id}>
                  <a
                    href={`#${h.id}`}
                    onClick={() => setOpen(false)}
                    className={`block rounded-lg px-2.5 py-1.5 text-sm transition-colors hover:bg-brand-50 hover:text-brand-800 ${
                      h.level === 3 ? "pl-6 text-slate-600" : "font-medium text-slate-800"
                    }`}
                  >
                    {h.text}
                  </a>
                </li>
              ))}
              {hasAck && (
                <li className="mt-1 border-t border-slate-100 pt-1">
                  <a
                    href="#konfirmasi-baca"
                    onClick={() => setOpen(false)}
                    className="block rounded-lg px-2.5 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                  >
                    ✓ Konfirmasi sudah dibaca
                  </a>
                </li>
              )}
            </ul>
          </nav>
        )}
      </div>
    );
  }

  return (
    <aside className="hidden lg:block print:hidden">
      <nav
        aria-label="Daftar isi"
        className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
      >
        <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Daftar isi</p>
        <ul className="flex max-h-[calc(100vh-12rem)] flex-col gap-0.5 overflow-y-auto pr-1 text-xs">
          {headings.map((h) => {
            const active = activeId === h.id;
            return (
              <li key={h.id}>
                <a
                  href={`#${h.id}`}
                  onClick={() => setActiveId(h.id)}
                  className={`block rounded-lg border-l-2 py-1.5 pr-2 transition-colors ${
                    h.level === 3 ? "pl-5" : "pl-2.5"
                  } ${
                    active
                      ? "border-brand-600 bg-brand-50/80 font-semibold text-brand-900"
                      : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  {h.text}
                </a>
              </li>
            );
          })}
        </ul>
        {hasAck && (
          <div className="mt-3 border-t border-slate-100 pt-2.5">
            <a
              href="#konfirmasi-baca"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline"
            >
              <span>✓</span> Lompat ke konfirmasi baca
            </a>
          </div>
        )}
      </nav>
    </aside>
  );
}
