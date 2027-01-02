"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SelectOption } from "./SearchableSelect";

type Props = {
  options: SelectOption[];
  values: string[];
  onChange: (values: string[]) => void;
  id?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  emptyText?: string;
  selectedLabel?: (count: number) => string;
};

type MenuPos = {
  top: number;
  left: number;
  width: number;
  openUp: boolean;
  maxHeight: number;
  portalTarget: HTMLElement;
};

/**
 * Dropdown multi-pilih standar Crustea Portal:
 * - Tampilan seragam di Android, iOS, dan desktop (segaris dengan SearchableSelect).
 * - Menu tetap terbuka saat memilih beberapa opsi, dilengkapi tombol "Hapus semua" dan "Selesai".
 * - Kotak pencarian otomatis muncul jika opsi > 7 (bisa diatur via prop `searchable`).
 */
export default function SearchableMultiSelect({
  options,
  values,
  onChange,
  id,
  placeholder = "Semua pilihan",
  searchPlaceholder = "Cari pilihan…",
  searchable,
  disabled = false,
  className = "",
  menuClassName = "",
  ariaLabel,
  emptyText = "Tidak ada pilihan yang cocok.",
  selectedLabel = (n) => `${n} dipilih`,
}: Props) {
  const autoId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable ?? options.length > 7;
  const selectedSet = useMemo(() => new Set(values), [values]);

  const selectedOptions = useMemo(
    () => options.filter((o) => selectedSet.has(o.value)),
    [options, selectedSet],
  );

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.group && o.group.toLowerCase().includes(q)) ||
        (o.hint && o.hint.toLowerCase().includes(q)),
    );
  }, [options, search]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;
    const desiredWidth = Math.min(Math.max(rect.width, 240), vw - margin * 2);
    const left = Math.min(Math.max(rect.left, margin), vw - desiredWidth - margin);

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    const availHeight = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(160, Math.min(340, availHeight));

    const portalTarget = (el.closest("dialog") as HTMLElement | null) ?? document.body;

    setMenuPos({
      top: openUp ? rect.top - gap : rect.bottom + gap,
      left,
      width: desiredWidth,
      openUp,
      maxHeight,
      portalTarget,
    });
  }, []);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setSearch("");
    setActiveIndex(-1);
  }, []);

  const toggleValue = useCallback(
    (val: string) => {
      if (selectedSet.has(val)) {
        onChange(values.filter((v) => v !== val));
      } else {
        onChange([...values, val]);
      }
    },
    [selectedSet, values, onChange],
  );

  useEffect(() => {
    if (!open) return;
    updatePosition();

    if (showSearch && typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
        triggerRef.current?.focus();
      }
    };
    const onScrollOrResize = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      updatePosition();
    };

    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, showSearch, updatePosition, closeMenu]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        if (!disabled) {
          e.preventDefault();
          setOpen(true);
        }
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => {
        for (let i = prev + 1; i < filteredOptions.length; i++) {
          if (!filteredOptions[i].disabled) return i;
        }
        return prev;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => {
        for (let i = prev - 1; i >= 0; i--) {
          if (!filteredOptions[i].disabled) return i;
        }
        return prev;
      });
    } else if (e.key === "Enter" && activeIndex >= 0 && filteredOptions[activeIndex]) {
      const opt = filteredOptions[activeIndex];
      if (!opt.disabled) {
        e.preventDefault();
        toggleValue(opt.value);
      }
    }
  };

  const groupedSections = useMemo(() => {
    const hasGroups = filteredOptions.some((o) => o.group);
    if (!hasGroups) return [{ group: null as string | null, items: filteredOptions }];
    const map = new Map<string, SelectOption[]>();
    for (const opt of filteredOptions) {
      const key = opt.group ?? "";
      const list = map.get(key) ?? [];
      list.push(opt);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([group, items]) => ({
      group: group || null,
      items,
    }));
  }, [filteredOptions]);

  const displayLabel =
    selectedOptions.length === 0
      ? placeholder
      : selectedOptions.length === 1
        ? selectedOptions[0].label
        : selectedLabel(selectedOptions.length);

  const menuNode =
    open && menuPos && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-multiselectable="true"
            aria-label={ariaLabel}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            style={{
              position: "fixed",
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
              left: menuPos.left,
              width: menuPos.width,
            }}
            className={`anim-pop-in z-[120] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ${menuClassName}`}
          >
            {showSearch && (
              <div className="mb-1.5">
                <input
                  ref={searchInputRef}
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-base text-slate-800 outline-none focus:border-brand-600 focus:bg-white sm:text-xs"
                />
              </div>
            )}

            <div
              style={{ maxHeight: menuPos.maxHeight - (showSearch ? 86 : 52) }}
              className="overflow-y-auto overscroll-contain"
            >
              {filteredOptions.length === 0 ? (
                <p className="px-2.5 py-3 text-center text-xs text-slate-400">{emptyText}</p>
              ) : (
                groupedSections.map((sec, secIdx) => (
                  <div
                    key={sec.group ?? `ungrouped-${secIdx}`}
                    className={secIdx > 0 ? "mt-1 border-t border-slate-100 pt-1" : ""}
                  >
                    {sec.group && (
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        {sec.group}
                      </div>
                    )}
                    {sec.items.map((opt) => {
                      const isSelected = selectedSet.has(opt.value);
                      const flatIdx = filteredOptions.indexOf(opt);
                      const isHighlighted = flatIdx === activeIndex;
                      return (
                        <button
                          key={`${opt.value}-${flatIdx}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onMouseEnter={() => setActiveIndex(flatIdx)}
                          onClick={() => !opt.disabled && toggleValue(opt.value)}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                            opt.disabled
                              ? "cursor-not-allowed text-slate-300"
                              : isSelected
                                ? "bg-brand-50 font-semibold text-brand-900"
                                : isHighlighted
                                  ? "bg-slate-100 text-slate-900"
                                  : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold transition ${
                              isSelected
                                ? "border-brand-700 bg-brand-700 text-white"
                                : "border-slate-300 bg-white text-transparent"
                            }`}
                          >
                            ✓
                          </span>
                          <span className="min-w-0 flex-1 break-words leading-snug">
                            {opt.label}
                            {opt.hint && (
                              <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                {opt.hint}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-100 px-1.5 pt-1.5 text-[11px]">
              {values.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="font-medium text-slate-500 hover:text-red-600"
                >
                  Hapus semua ({values.length})
                </button>
              ) : (
                <span className="text-slate-400">Pilih satu atau lebih</span>
              )}
              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  triggerRef.current?.focus();
                }}
                className="rounded-md bg-brand-700 px-2.5 py-1 font-semibold text-white hover:bg-brand-800"
              >
                Selesai
              </button>
            </div>
          </div>,
          menuPos.portalTarget,
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id ?? autoId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
          setSearch("");
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        className={`flex items-center justify-between gap-2 text-left transition ${
          open ? "border-brand-600 ring-2 ring-brand-600/20" : ""
        } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${className}`}
      >
        <span className="min-w-0 flex-1 truncate">{displayLabel}</span>
        <span className="shrink-0 text-[10px] text-slate-400" aria-hidden>
          {open ? "▲" : "▼"}
        </span>
      </button>
      {menuNode}
    </>
  );
}
