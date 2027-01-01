"use client";

import { useState } from "react";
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

/** Indikator status & kontrol draf lokal di dekat tombol kirim agar pengguna awam merasa aman mengisi bertahap. */
export function DraftFooterBar({
  enabled,
  lastSavedAt,
  onSaveNow,
  onDiscard,
}: {
  enabled: boolean;
  lastSavedAt: number | null;
  onSaveNow: () => boolean;
  onDiscard: () => void;
}) {
  const [justSaved, setJustSaved] = useState(false);
  const [emptyNotice, setEmptyNotice] = useState(false);

  if (!enabled) return null;

  function handleSave() {
    const ok = onSaveNow();
    if (ok) {
      setEmptyNotice(false);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2500);
    } else {
      setJustSaved(false);
      setEmptyNotice(true);
      window.setTimeout(() => setEmptyNotice(false), 2500);
    }
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
    >
      <span className="min-w-0">
        {justSaved ? (
          <span className="font-semibold text-brand-800">✓ Draf tersimpan di perangkat ini.</span>
        ) : emptyNotice ? (
          <span className="text-amber-800">Isi minimal satu kolom terlebih dahulu untuk menyimpan draf.</span>
        ) : lastSavedAt ? (
          <>
            Draf tersimpan otomatis di perangkat ini{" "}
            <span className="text-slate-500">({formatDraftTime(lastSavedAt)})</span>.
          </>
        ) : (
          "Draf tersimpan otomatis di perangkat ini saat Anda mengetik."
        )}
      </span>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={handleSave}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-800"
        >
          Simpan draf
        </button>
        {lastSavedAt && (
          <button
            type="button"
            onClick={onDiscard}
            className="rounded-lg px-2 py-1 font-medium text-slate-500 hover:bg-red-50 hover:text-red-700"
          >
            Bersihkan draf
          </button>
        )}
      </div>
    </div>
  );
}
