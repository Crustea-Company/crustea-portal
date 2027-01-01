"use client";

import { useState, useTransition } from "react";
import { EVENT_VISIBILITY, eventWhen, type CalEvent } from "@/lib/calendar";
import { deleteEvent } from "./actions";

// Detail acara: waktu, tempat, link meeting, siapa yang melihat, peserta, catatan.
// Tombol Ubah/Hapus hanya untuk pembuat, admin, CEO (database tetap memeriksa).
export default function EventPanel({
  event,
  onClose,
  onEdit,
  onDeleted,
}: {
  event: CalEvent;
  onClose: () => void;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const remove = () => {
    if (!window.confirm(`Hapus acara "${event.title}"? Peserta tidak lagi melihatnya di kalender.`)) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteEvent(event.id);
      if (!res.ok) return setError(res.message);
      onDeleted();
    });
  };

  const vis = EVENT_VISIBILITY[event.visibility].label + (event.visibility === "dept" && event.dept_code ? ` (${event.dept_code})` : "");
  const row = "grid grid-cols-[6.5rem_1fr] gap-2";
  const key = "text-slate-500";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Acara: ${event.title}`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full flex-col overflow-hidden bg-white shadow-xl sm:max-h-[90vh] sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">Acara</span>
            <h2 className="mt-1 break-words font-semibold text-slate-900">{event.title}</h2>
          </div>
          <button type="button" onClick={onClose} className="text-xl leading-none text-slate-500" aria-label="Tutup">
            ×
          </button>
        </div>

        <div className="flex flex-col gap-2 overflow-y-auto px-4 py-4 text-[15px] md:text-sm">
          <div className={row}>
            <span className={key}>Waktu</span>
            <span className="text-slate-900">{eventWhen(event)}</span>
          </div>
          {event.location && (
            <div className={row}>
              <span className={key}>Tempat</span>
              <span className="break-words text-slate-900">
                {event.location.trim().toUpperCase() === "TBA" ? "Akan diumumkan" : event.location}
              </span>
            </div>
          )}
          {event.meet_url && (
            <div className={row}>
              <span className={key}>Link meeting</span>
              <a href={event.meet_url} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-brand-700 hover:underline">
                {event.meet_url}
              </a>
            </div>
          )}
          <div className={row}>
            <span className={key}>Dilihat oleh</span>
            <span className="text-slate-900">{vis}</span>
          </div>
          <div className={row}>
            <span className={key}>Dibuat oleh</span>
            <span className="text-slate-900">{event.creator_name ?? "-"}</span>
          </div>
          <div className={row}>
            <span className={key}>Peserta</span>
            {event.people.length === 0 ? (
              <span className="text-slate-500">Belum ada</span>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {event.people.map((p) => (
                  <li key={p.id} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[13px] text-slate-800 md:text-xs">
                    {p.full_name}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {event.note && (
            <div className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-slate-800">{event.note}</div>
          )}
        </div>

        {event.canEdit && (
          <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3">
            {error && <p className="text-sm text-red-700">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onEdit}
                disabled={pending}
                className="flex-1 rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                Ubah
              </button>
              <button
                type="button"
                onClick={remove}
                disabled={pending}
                className="rounded-lg border border-red-300 px-4 py-2.5 font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
              >
                {pending ? "Menghapus..." : "Hapus"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
