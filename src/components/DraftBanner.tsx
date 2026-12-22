"use client";

import { formatDraftTime } from "@/lib/draft-storage";

/** Pita pemberitahuan saat isian draf sementara dipulihkan dari browser. */
export default function DraftBanner({
  savedAt,
  onDiscard,
  compact = false,
}: {
  savedAt: number | null;
  onDiscard: () => void;
  compact?: boolean;
}) {
  if (!savedAt) return null;
  return (
    <div
      role="status"
      className={`anim-fade-in flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 text-amber-950 ${
        compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-xs sm:text-sm"
      }`}
    >
      <span>
        Draf terakhir dipulihkan otomatis{" "}
        <span className="text-amber-800/90">({formatDraftTime(savedAt)})</span>.
      </span>
      <button
        type="button"
        onClick={onDiscard}
        className="shrink-0 font-semibold text-amber-900 underline decoration-amber-400 underline-offset-2 hover:text-red-700"
      >
        Buang draf
      </button>
    </div>
  );
}
