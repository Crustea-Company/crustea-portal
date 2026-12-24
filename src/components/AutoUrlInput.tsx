"use client";

import { useState } from "react";

type Props = {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  id?: string;
  name?: string;
  placeholder?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
};

/**
 * Normalisasi link (Postel's Law):
 * - Jika user mengetik/tempel "drive.google.com/..." tanpa "https://", otomatis dilengkapi "https://".
 * - Menampilkan hasil link langsung saat mengetik dan peringatan ringan jika formatnya tidak valid.
 */
export function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/?#].*)?$/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function isValidHttpUrl(raw: string): boolean {
  const normalized = normalizeUrlInput(raw);
  if (!normalized) return true;
  if (/\s/.test(normalized)) return false;
  try {
    const parsed = new URL(normalized);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

export default function AutoUrlInput({
  value,
  defaultValue,
  onChange,
  id,
  name,
  placeholder = "https://…",
  className = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20",
  required = false,
  disabled = false,
  ariaLabel,
}: Props) {
  const isControlled = value !== undefined;
  const [internal, setInternal] = useState(defaultValue ?? "");
  const [touched, setTouched] = useState(false);

  const current = isControlled ? value : internal;
  const trimmed = current.trim();
  const normalized = normalizeUrlInput(trimmed);
  const needsPrefix = trimmed.length > 0 && normalized !== trimmed;
  const invalid = touched && trimmed.length > 0 && !isValidHttpUrl(trimmed);

  const update = (next: string) => {
    if (!isControlled) setInternal(next);
    onChange?.(next);
  };

  return (
    <div className="flex flex-col gap-1">
      <input
        id={id}
        name={name}
        type="text"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        value={current}
        onChange={(e) => update(e.target.value)}
        onBlur={() => {
          setTouched(true);
          if (trimmed && normalized !== current) {
            update(normalized);
          }
        }}
        className={`${className}${invalid ? " border-red-400 focus:border-red-500" : ""}`}
      />
      {invalid ? (
        <span className="text-[11px] font-medium text-red-600">
          Format link belum valid (contoh: drive.google.com/...)
        </span>
      ) : needsPrefix ? (
        <span className="truncate text-[11px] text-brand-700">{normalized}</span>
      ) : null}
    </div>
  );
}
