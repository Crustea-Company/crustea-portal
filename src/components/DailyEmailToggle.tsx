"use client";

import { useState, useTransition } from "react";
import { setDailyEmail } from "@/app/(app)/email-actions";

// Sakelar "Email ringkasan pagi" (Langkah 5). Email hanya dikirim bila ada pekerjaan/acara dan
// perangkat Anda belum mengaktifkan notifikasi (jadi tidak dobel).
export default function DailyEmailToggle({ initial, email }: { initial: boolean; email: string }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function toggle() {
    const next = !on;
    setError(null);
    setOn(next);
    start(async () => {
      const r = await setDailyEmail(next);
      if (!r.ok) {
        setOn(!next);
        setError(r.message);
      }
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-semibold text-slate-900">Email ringkasan pagi</h2>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Email ringkasan pagi"
          onClick={toggle}
          disabled={pending}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60 ${on ? "bg-brand-600" : "bg-slate-300"}`}
        >
          <span
            className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`}
          />
        </button>
      </div>
      <p className="text-sm text-slate-600">
        Setiap hari kerja pukul 07.00 WIB, satu email ke <b className="break-all">{email}</b> berisi pekerjaan yang bertenggat
        sampai 3 hari ke depan dan acara hari ini. Tidak dikirim bila tidak ada isinya, atau bila Anda sudah mengaktifkan
        notifikasi di HP/komputer.
      </p>
      <p className="text-xs font-medium text-slate-500" role="status">
        {on ? "Aktif" : "Dimatikan"}
      </p>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </section>
  );
}
