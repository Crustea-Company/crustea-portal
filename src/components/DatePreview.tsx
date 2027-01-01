"use client";

import { formatDateLong } from "@/lib/format";

/** Pratinjau tanggal format Indonesia di bawah <input type="date"> agar tidak salah baca format browser mm/dd/yyyy. */
export default function DatePreview({
  value,
  compact = false,
}: {
  value: string | null | undefined;
  compact?: boolean;
}) {
  const formatted = formatDateLong(value);
  if (!formatted) return null;
  return (
    <span className={`font-normal text-slate-500 ${compact ? "text-[11px]" : "text-xs"}`}>
      Terpilih: <span className="font-medium text-slate-700">{formatted}</span>
    </span>
  );
}
