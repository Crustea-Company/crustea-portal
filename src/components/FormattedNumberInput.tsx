"use client";

import { useMemo } from "react";

type Props = {
  value: string | number;
  onChange: (rawValue: string) => void;
  id?: string;
  name?: string;
  placeholder?: string;
  className?: string;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  maxDecimals?: number;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  prefix?: string;
};

/**
 * Format angka mentah (mis. "450000" atau "1250.5") menjadi format ribuan Indonesia ("450.000" atau "1.250,5").
 * Nilai yang dikirim ke `onChange` tetap string numerik standar ("450000" / "1250.5") agar semua perhitungan tetap akurat.
 */
export function formatIndonesianNumberInput(raw: string | number, allowDecimal = false): string {
  const str = String(raw ?? "").trim();
  if (!str) return "";
  const neg = str.startsWith("-") ? "-" : "";
  const unsigned = neg ? str.slice(1) : str;

  if (!allowDecimal) {
    const intDigits = unsigned.replace(/\D/g, "");
    if (!intDigits) return neg;
    return neg + intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  const dotIdx = unsigned.indexOf(".");
  const hasDot = dotIdx >= 0;
  const intPartRaw = (hasDot ? unsigned.slice(0, dotIdx) : unsigned).replace(/\D/g, "");
  const decPartRaw = hasDot ? unsigned.slice(dotIdx + 1).replace(/\D/g, "") : "";
  const formattedInt = intPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (hasDot) return `${neg}${formattedInt || "0"},${decPartRaw}`;
  return `${neg}${formattedInt}`;
}

export function parseIndonesianNumberInput(
  display: string,
  options: { allowDecimal?: boolean; allowNegative?: boolean; maxDecimals?: number } = {},
): string {
  const { allowDecimal = false, allowNegative = false, maxDecimals = 4 } = options;
  const trimmed = display.trim();
  if (!trimmed) return "";
  const neg = allowNegative && trimmed.startsWith("-") ? "-" : "";
  const body = trimmed.replace(/^-/, "");

  if (!allowDecimal) {
    const digits = body.replace(/\D/g, "").slice(0, 15);
    return digits ? neg + digits : neg;
  }

  // Izinkan user mengetik koma (",") sebagai desimal (format Indonesia) atau titik tunggal bila belum ada koma.
  let normalized = body;
  if (normalized.includes(",")) {
    // Titik adalah pemisah ribuan, koma adalah desimal.
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else {
    // Jika hanya ada 1 titik dan di belakangnya 1-2 digit (mis. user mengetik "1.25"), anggap desimal.
    // Jika di belakangnya 3 digit (mis. "13.500") atau ada banyak titik, anggap pemisah ribuan.
    const dotMatches = normalized.match(/\./g) ?? [];
    if (dotMatches.length === 1) {
      const [, after] = normalized.split(".");
      if (after && after.length === 3 && /^\d+$/.test(after)) {
        normalized = normalized.replace(/\./g, "");
      }
    } else if (dotMatches.length > 1) {
      normalized = normalized.replace(/\./g, "");
    }
  }

  const cleaned = normalized.replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot < 0) {
    const digits = cleaned.slice(0, 15);
    return digits ? neg + digits : neg;
  }
  const intPart = cleaned.slice(0, firstDot).slice(0, 15);
  const decPart = cleaned
    .slice(firstDot + 1)
    .replace(/\./g, "")
    .slice(0, maxDecimals);
  return `${neg}${intPart || "0"}.${decPart}`;
}

export default function FormattedNumberInput({
  value,
  onChange,
  id,
  name,
  placeholder,
  className = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20",
  allowDecimal = false,
  allowNegative = false,
  maxDecimals = 4,
  required = false,
  disabled = false,
  ariaLabel,
  prefix,
}: Props) {
  const displayValue = useMemo(
    () => formatIndonesianNumberInput(value, allowDecimal),
    [value, allowDecimal],
  );

  const inputEl = (
    <input
      id={id}
      type="text"
      inputMode={allowDecimal ? "decimal" : "numeric"}
      autoComplete="off"
      required={required}
      disabled={disabled}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={displayValue}
      onChange={(e) => {
        const next = parseIndonesianNumberInput(e.target.value, {
          allowDecimal,
          allowNegative,
          maxDecimals,
        });
        onChange(next);
      }}
      className={prefix ? `${className} pl-10` : className}
    />
  );

  return (
    <>
      {name && <input type="hidden" name={name} value={String(value ?? "")} readOnly />}
      {prefix ? (
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500">
            {prefix}
          </span>
          {inputEl}
        </div>
      ) : (
        inputEl
      )}
    </>
  );
}
