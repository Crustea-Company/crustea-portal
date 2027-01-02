"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type SelectOption = {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
  hint?: string;
};

type Props = {
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  id?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  required?: boolean;
  requiredMessage?: string;
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  emptyText?: string;
  prefix?: string;
  /** Aksi khusus yang selalu tampil di bagian bawah menu dropdown (mis. "+ Tambah proyek baru"). */
  footerAction?: {
    label: string | ((search: string) => string);
    onClick: (search: string) => void;
  };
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
 * Dropdown standar Crustea Portal:
 * - Tampilan seragam di Android, iOS, dan desktop (menggantikan popup bawaan browser).
 * - Kotak pencarian otomatis muncul jika opsi > 7 (bisa diatur via prop `searchable`).
 * - Dirender via portal agar tidak pernah terpotong oleh modal, kartu, atau tabel overflow.
 * - Mendukung form HTML biasa (`name` + `defaultValue`) maupun controlled state (`value` + `onChange`).
 */
export default function SearchableSelect({
  options,
  value,
  defaultValue,
  onChange,
  name,
  id,
  placeholder = "Pilih…",
  searchPlaceholder = "Cari pilihan…",
  searchable,
  disabled = false,
  required = false,
  requiredMessage,
  className = "",
  menuClassName = "",
  ariaLabel,
  emptyText = "Tidak ada pilihan yang cocok.",
  prefix,
  footerAction,
}: Props) {
  const autoId = useId();
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(defaultValue ?? "");
  const currentValue = isControlled ? value : internalValue;

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const errorId = `${autoId}-error`;
  const activeError = required && !disabled && !currentValue ? validationError : null;

  const showSearch = searchable ?? options.length > 7;

  const selectedOption = useMemo(
    () => options.find((o) => o.value === currentValue) ?? null,
    [options, currentValue],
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
    const desiredWidth = Math.min(Math.max(rect.width, 224), vw - margin * 2);
    const left = Math.min(Math.max(rect.left, margin), vw - desiredWidth - margin);

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const availHeight = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(140, Math.min(300, availHeight));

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

  const selectValue = useCallback(
    (nextVal: string) => {
      if (!isControlled) setInternalValue(nextVal);
      if (nextVal) setValidationError(null);
      onChange?.(nextVal);
      closeMenu();
      triggerRef.current?.focus();
    },
    [isControlled, onChange, closeMenu],
  );

  useEffect(() => {
    if (!open) return;
    updatePosition();

    // Auto-focus search input hanya di desktop (pointer: fine) agar keyboard HP tidak langsung melompat.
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
      // Jangan tutup atau loncat jika user sedang scroll daftar di dalam menu.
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
        selectValue(opt.value);
      }
    }
  };

  // Kelompokkan opsi jika ada properti `group` sambil menjaga urutan asli.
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

  const displayLabel = selectedOption ? selectedOption.label : placeholder;
  const isPlaceholder = !selectedOption;

  const menuNode =
    open && menuPos && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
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
              style={{ maxHeight: menuPos.maxHeight - (showSearch ? 46 : 12) - (footerAction ? 42 : 0) }}
              className="overflow-y-auto overscroll-contain"
            >
              {filteredOptions.length === 0 ? (
                <p className="px-2.5 py-3 text-center text-xs text-slate-400">{emptyText}</p>
              ) : (
                groupedSections.map((sec, secIdx) => (
                  <div key={sec.group ?? `ungrouped-${secIdx}`} className={secIdx > 0 ? "mt-1 border-t border-slate-100 pt-1" : ""}>
                    {sec.group && (
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        {sec.group}
                      </div>
                    )}
                    {sec.items.map((opt) => {
                      const isSelected = opt.value === currentValue;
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
                          onClick={() => !opt.disabled && selectValue(opt.value)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                            opt.disabled
                              ? "cursor-not-allowed text-slate-300"
                              : isSelected
                                ? "bg-brand-50 font-semibold text-brand-900"
                                : isHighlighted
                                  ? "bg-slate-100 text-slate-900"
                                  : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="min-w-0 flex-1 break-words leading-snug">
                            {opt.label}
                            {opt.hint && (
                              <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                {opt.hint}
                              </span>
                            )}
                          </span>
                          {isSelected && (
                            <span className="shrink-0 text-xs font-bold text-brand-700" aria-hidden>
                              ✓
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            {footerAction && (
              <div className="mt-1 border-t border-slate-100 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const q = search.trim();
                    closeMenu();
                    footerAction.onClick(q);
                  }}
                  className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-brand-700 transition hover:bg-brand-50 hover:text-brand-900"
                >
                  {typeof footerAction.label === "function" ? footerAction.label(search.trim()) : footerAction.label}
                </button>
              </div>
            )}
          </div>,
          menuPos.portalTarget,
        )
      : null;

  const handleInvalid = (e: React.InvalidEvent<HTMLInputElement>) => {
    e.preventDefault();
    const fallbackLabel = ariaLabel ? `Pilih ${ariaLabel.toLowerCase()} terlebih dahulu.` : "Pilihan ini wajib diisi.";
    setValidationError(requiredMessage ?? fallbackLabel);

    const form = e.currentTarget.form;
    const firstInvalid = form?.querySelector(":invalid");
    if (!firstInvalid || firstInvalid === e.currentTarget) {
      triggerRef.current?.focus();
      triggerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const triggerButton = (
    <button
      ref={triggerRef}
      id={id ?? autoId}
      type="button"
      disabled={disabled}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={ariaLabel}
      aria-describedby={activeError ? errorId : undefined}
      onClick={() => {
        if (disabled) return;
        setOpen((v) => !v);
        setSearch("");
        setActiveIndex(-1);
      }}
      onKeyDown={handleKeyDown}
      className={`inline-flex items-center justify-between gap-2 text-left transition outline-none focus:border-brand-600 disabled:cursor-not-allowed disabled:opacity-55 ${
        className ||
        "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 hover:border-brand-400"
      } ${activeError ? "!border-red-500 ring-2 ring-red-500/20" : ""}`}
    >
      <span className="min-w-0 flex-1 truncate">
        {prefix && <span className="mr-1 font-normal text-slate-500">{prefix}</span>}
        <span className={isPlaceholder ? "text-slate-400" : ""}>{displayLabel}</span>
      </span>
      <span className="shrink-0 text-[10px] text-slate-400" aria-hidden>
        {open ? "▲" : "▼"}
      </span>
    </button>
  );

  if (required) {
    return (
      <div className="relative flex w-full min-w-0 flex-col">
        {name && <input type="hidden" name={name} value={currentValue} readOnly />}
        {triggerButton}
        {!disabled && (
          <input
            type="text"
            tabIndex={-1}
            aria-hidden="true"
            required
            value={currentValue}
            onChange={() => {}}
            onFocus={() => triggerRef.current?.focus()}
            onInvalid={handleInvalid}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
          />
        )}
        {activeError && (
          <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-700">
            {activeError}
          </p>
        )}
        {menuNode}
      </div>
    );
  }

  return (
    <>
      {name && <input type="hidden" name={name} value={currentValue} readOnly />}
      {triggerButton}
      {menuNode}
    </>
  );
}
