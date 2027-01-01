"use client";

import { useEffect, useState, useTransition } from "react";
import { createCalendarFeed, revokeCalendarFeed } from "@/app/(app)/kalender/actions";
import CollapsibleCard from "@/components/CollapsibleCard";

// Langganan kalender pribadi (.ics) untuk Google Calendar dll. (migrasi 042).
// Alamat lengkap hanya tampil sekali setelah dibuat; database hanya menyimpan sidiknya.
export type FeedView = {
  ready: boolean;
  active: { since: string; lastUsed: string | null } | null; // sudah diformat di server
};

export default function CalendarFeed({ feed, collapsible = false }: { feed: FeedView; collapsible?: boolean }) {
  const [open, setOpen] = useState(!collapsible);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => setOrigin(window.location.origin), []);

  const url = code ? `${origin}/kalender/feed/${code}.ics` : "";

  function make(replace: boolean) {
    if (replace && !confirm("Buat alamat baru? Alamat lama langsung berhenti bekerja, jadi kalender lama di Google perlu dihapus dan alamat baru ditambahkan lagi.")) return;
    setError(null);
    start(async () => {
      const r = await createCalendarFeed();
      if (r.ok) {
        setCode(r.code);
        setCopied(false);
      } else setError(r.message);
    });
  }

  function revoke() {
    if (!confirm("Cabut alamat langganan? Google Calendar tidak akan menerima jadwal baru lagi dari alamat itu.")) return;
    setError(null);
    start(async () => {
      const r = await revokeCalendarFeed();
      if (r.ok) setCode(null);
      else setError(r.message);
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Salin alamat ini:", url);
    }
  }

  const btn = "rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50";
  const primary = `${btn} bg-brand-700 text-white hover:bg-brand-800`;
  const secondary = `${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;

  const body = (
    <>
      <p className="text-sm text-slate-600">
        Jadwal Anda dari aplikasi ikut tampil di Google Calendar, Apple Calendar, atau Outlook melalui tautan langganan format{" "}
        <code>.ics</code> (hanya-baca): tenggat tugas Anda (PIC/support), milestone Anda, acara (untuk semua karyawan, departemen
        Anda, atau yang Anda buat/ikuti), dan hari libur. Tanpa nilai rupiah dan tanpa catatan.
      </p>

      {!feed.ready ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Fitur ini aktif setelah admin menjalankan migrasi 042.</p>
      ) : code ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 rounded-xl bg-brand-50 p-3">
            <label htmlFor="feed-url" className="text-xs font-semibold text-brand-900">
              Alamat langganan Anda (hanya tampil sekali)
            </label>
            <input
              id="feed-url"
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 font-mono text-xs text-slate-900"
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={copy} className={primary}>
                {copied ? "Tersalin ✓" : "Salin alamat"}
              </button>
              <a href="https://calendar.google.com/calendar/u/0/r/settings/addbyurl" target="_blank" rel="noreferrer" className={secondary}>
                Buka Google Calendar ↗
              </a>
            </div>
            <p className="text-xs text-red-700">
              Jangan bagikan alamat ini: siapa pun yang memegangnya bisa melihat jadwal Anda. Bila terlanjur tersebar, tekan
              &ldquo;Buat alamat baru&rdquo;.
            </p>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            <li>Tekan <b>Salin alamat</b>.</li>
            <li>
              Tekan <b>Buka Google Calendar</b> (sebaiknya di komputer), atau buka calendar.google.com &gt; <b>+</b> di samping{" "}
              <i>Kalender lain</i> &gt; <b>Dari URL</b>.
            </li>
            <li>Tempel alamat di kotak <i>URL kalender</i>, lalu tekan <b>Tambahkan kalender</b>.</li>
            <li>Kalender &ldquo;Crustea · nama Anda&rdquo; muncul di Google Calendar komputer dan HP (akun Google yang sama).</li>
          </ol>
          <p className="text-xs text-slate-500">
            Google mengambil ulang isinya sendiri, biasanya beberapa jam sekali, jadi perubahan di aplikasi tidak langsung tampil di Google.
          </p>
        </div>
      ) : feed.active ? (
        <p className="text-sm text-slate-700">
          Langganan aktif sejak {feed.active.since}. Terakhir diambil:{" "}
          {feed.active.lastUsed ?? "belum pernah (alamat belum ditambahkan di Google, atau Google belum mengambilnya)"}.
          Alamatnya tidak bisa ditampilkan lagi; bila hilang, buat alamat baru.
        </p>
      ) : (
        <p className="text-sm text-slate-700">Anda belum punya alamat langganan.</p>
      )}

      {feed.ready && (
        <div className="flex flex-wrap gap-2">
          {!code && !feed.active && (
            <button type="button" onClick={() => make(false)} disabled={pending} className={primary}>
              {pending ? "Membuat…" : "Buat alamat langganan"}
            </button>
          )}
          {(code || feed.active) && (
            <>
              <button type="button" onClick={() => make(true)} disabled={pending} className={secondary}>
                {pending ? "Memproses…" : "Cabut & buat alamat baru"}
              </button>
              <button type="button" onClick={revoke} disabled={pending} className={`${btn} text-red-700 hover:bg-red-50`}>
                Cabut saja
              </button>
            </>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </>
  );

  if (!collapsible) {
    return (
      <CollapsibleCard title="Langganan kalender (.ics)" defaultOpen={true} bodyClassName="flex flex-col gap-3">
        {body}
      </CollapsibleCard>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${secondary} self-start`}>
        📅 Langganan kalender (.ics)
      </button>
    );
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Langganan kalender (.ics)</h2>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-slate-500 hover:text-slate-800" aria-label="Tutup">
          ✕
        </button>
      </div>
      {body}
    </section>
  );
}
