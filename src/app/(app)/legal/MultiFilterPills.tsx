"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Option = {
  value: string;
  label: string;
};

type Props = {
  label: string;
  options: Option[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
};

type MenuPos = {
  top: number;
  left: number;
  width: number;
  openUp: boolean;
  maxHeight: number;
  portalTarget: HTMLElement;
};

export function toggleMultiFilter(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

// Filter multi-pilih ringkas (Progressive Disclosure):
// - Dirender lewat portal dengan posisi terkunci saat dibuka agar popover tidak meloncat saat memilih opsi.
// - Lebar & posisi horizontal selalu dijaga di dalam layar HP agar tombol "Selesai" tidak terpotong.
export default function MultiFilterPills({ label, options, selected, onToggle, onClear }: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const computePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 6;
    const desiredWidth = Math.min(300, vw - margin * 2);
    const left = Math.min(Math.max(rect.left, margin), vw - desiredWidth - margin);

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    const availHeight = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(180, Math.min(340, availHeight));
    const portalTarget = (el.closest("dialog") as HTMLElement | null) ?? document.body;

    return {
      top: openUp ? rect.top - gap : rect.bottom + gap,
      left,
      width: desiredWidth,
      openUp,
      maxHeight,
      portalTarget,
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    // Kunci posisi popover saat pertama kali dibuka supaya tidak bergeser saat user mencentang/melepas pilihan.
    const initial = computePos();
    if (initial) setMenuPos(initial);

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onResize = () => {
      const next = computePos();
      if (next) setMenuPos(next);
    };

    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open, computePos]);

  const labelByValue = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, search]);

  const activeCount = selected.length;

  const menuNode =
    open && menuPos && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
              left: menuPos.left,
              width: menuPos.width,
            }}
            className="anim-pop-in z-[120] rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
              <span className="text-[11px] font-semibold text-slate-600">
                Pilih {label}
                {activeCount > 0 ? ` (${activeCount})` : ""}
              </span>
              {activeCount > 0 && (
                <button
                  type="button"
                  onClick={onClear}
                  className="text-[11px] font-semibold text-brand-700 hover:underline"
                >
                  Tampilkan Semua
                </button>
              )}
            </div>

            {options.length > 7 && (
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Cari ${label.toLowerCase()}…`}
                className="mb-1.5 w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-brand-600 focus:bg-white"
              />
            )}

            <div
              style={{ maxHeight: menuPos.maxHeight - (options.length > 7 ? 112 : 76) }}
              className="overflow-y-auto overscroll-contain"
            >
              {filteredOptions.length === 0 ? (
                <p className="px-2 py-3 text-center text-xs text-slate-400">Tidak ada pilihan yang cocok.</p>
              ) : (
                filteredOptions.map((opt) => {
                  const active = selected.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
                        active ? "bg-brand-50 font-semibold text-brand-900" : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => onToggle(opt.value)}
                        className="h-3.5 w-3.5 shrink-0 rounded accent-brand-700"
                      />
                      <span className="min-w-0 flex-1 break-words leading-snug">{opt.label}</span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <span className="text-[11px] text-slate-400">
                {activeCount === 0 ? "Semua ditampilkan" : `${activeCount} filter aktif`}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-800"
              >
                Selesai
              </button>
            </div>
          </div>,
          menuPos.portalTarget,
        )
      : null;

  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-1.5">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setSearch("");
        }}
        aria-expanded={open}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
          activeCount > 0
            ? "border-brand-600 bg-brand-50 text-brand-900"
            : "border-slate-300 bg-white text-slate-700 hover:border-brand-400"
        }`}
      >
        <span className="shrink-0 text-slate-500">{label}:</span>
        <span className="font-semibold">
          {activeCount === 0 ? "Semua" : `${activeCount} dipilih`}
        </span>
        <span className="shrink-0 text-[10px] text-slate-400" aria-hidden>
          {open ? "▲" : "▼"}
        </span>
      </button>

      {/* Chip filter aktif ditampilkan saat dropdown ditutup agar baris filter tidak bergeser saat sedang memilih */}
      {!open && activeCount > 0 && (
        <>
          {selected.map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => onToggle(val)}
              title={`Hapus filter ${labelByValue.get(val) ?? val}`}
              className="inline-flex max-w-[13rem] items-center gap-1 rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-brand-800"
            >
              <span className="truncate">{labelByValue.get(val) ?? val}</span>
              <span aria-hidden>×</span>
            </button>
          ))}
          {activeCount > 1 && (
            <button
              type="button"
              onClick={onClear}
              className="text-[11px] font-medium text-slate-500 hover:text-brand-700 hover:underline"
            >
              Reset
            </button>
          )}
        </>
      )}

      {menuNode}
    </div>
  );
}
