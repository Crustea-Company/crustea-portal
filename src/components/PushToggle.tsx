"use client";

import { useEffect, useState, useTransition } from "react";
import { currentSubscription, pushSupported, subscribeThisDevice } from "@/lib/push-client";
import { isMyPushDevice, removePushSubscription, savePushSubscription, sendTestPush } from "@/app/(app)/push-actions";

// Tombol "Aktifkan notifikasi di perangkat ini" (migrasi 043). Izin browser hanya diminta saat tombol diklik.
// compact = baris kecil di bawah panel lonceng; tanpa compact = kartu lengkap di Profil (dengan tombol uji).
type State = "loading" | "unsupported" | "nokey" | "denied" | "off" | "on";

export default function PushToggle({ publicKey, compact = false }: { publicKey: string | null; compact?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    (async () => {
      let next: State;
      if (!pushSupported()) next = "unsupported";
      else if (!publicKey) next = "nokey";
      else if (Notification.permission === "denied") next = "denied";
      else {
        const sub = Notification.permission === "granted" ? await currentSubscription() : null;
        next = sub && (await isMyPushDevice(sub.endpoint)) ? "on" : "off";
      }
      if (alive) setState(next);
    })().catch(() => alive && setState("off"));
    return () => {
      alive = false;
    };
  }, [publicKey]);

  function enable() {
    if (!publicKey) return;
    setMessage(null);
    start(async () => {
      try {
        const r = await subscribeThisDevice(publicKey);
        if (!r.ok) {
          if (r.denied) setState("denied");
          setMessage({ ok: false, text: r.message });
          return;
        }
        const saved = await savePushSubscription(r.keys, navigator.userAgent);
        if (!saved.ok) {
          setMessage({ ok: false, text: saved.message });
          return;
        }
        setState("on");
        setMessage({ ok: true, text: "Notifikasi aktif di perangkat ini." });
      } catch (e) {
        setMessage({ ok: false, text: `Gagal mengaktifkan: ${(e as Error).message}` });
      }
    });
  }

  function disable() {
    setMessage(null);
    start(async () => {
      try {
        const sub = await currentSubscription();
        if (sub) {
          await removePushSubscription(sub.endpoint);
          await sub.unsubscribe();
        }
        setState("off");
        setMessage({ ok: true, text: "Notifikasi di perangkat ini dimatikan." });
      } catch (e) {
        setMessage({ ok: false, text: `Gagal mematikan: ${(e as Error).message}` });
      }
    });
  }

  function test() {
    setMessage(null);
    start(async () => {
      const r = await sendTestPush();
      setMessage(
        r.ok
          ? { ok: true, text: `Notifikasi uji dikirim ke ${r.sent} perangkat. Bila tidak muncul dalam 1 menit, cek pengaturan notifikasi HP/komputer.` }
          : { ok: false, text: r.message },
      );
    });
  }

  const btn = "rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-50";
  const primary = `${btn} bg-brand-700 text-white hover:bg-brand-800`;
  const secondary = `${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
  const note = message && (
    <p className={`text-xs ${message.ok ? "text-brand-800" : "text-red-700"}`} role="status">
      {message.text}
    </p>
  );

  if (compact) {
    // Di panel lonceng hanya tampil bila ada yang bisa dilakukan.
    if (state === "loading" || state === "unsupported" || state === "nokey") return null;
    return (
      <div className="flex flex-col gap-1 border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        {state === "on" && (
          <div className="flex items-center justify-between gap-2">
            <span>🔔 Notifikasi aktif di perangkat ini</span>
            <button type="button" onClick={disable} disabled={pending} className="font-medium text-slate-500 hover:underline">
              Matikan
            </button>
          </div>
        )}
        {state === "off" && (
          <button type="button" onClick={enable} disabled={pending} className={`${primary} w-full`}>
            {pending ? "Mengaktifkan…" : "🔔 Aktifkan notifikasi di perangkat ini"}
          </button>
        )}
        {state === "denied" && <span>Notifikasi diblokir di browser ini. Lihat Profil untuk cara membukanya.</span>}
        {note}
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold text-slate-900">Notifikasi di HP / komputer</h2>
      <p className="text-sm text-slate-600">
        Pemberitahuan (pengingat, deadline, pengajuan, acara, dll.) muncul di layar HP atau komputer walau aplikasi sedang
        tidak dibuka. Aktifkan di setiap perangkat yang Anda pakai. Tidak perlu install aplikasi. Pukul 21.00–06.00 WIB
        pemberitahuan ditahan sampai pagi, kecuali acara yang mulai 30 menit lagi.
      </p>

      {state === "loading" && <p className="text-sm text-slate-500">Memeriksa perangkat ini…</p>}
      {state === "unsupported" && (
        <p className="text-sm text-slate-600">
          Browser ini belum mendukung notifikasi. Di <b>iPhone/iPad</b>: buka alamat ini di Safari, tekan <b>Bagikan</b> →{" "}
          <b>Tambah ke Layar Utama</b>, lalu buka aplikasi dari ikon itu dan aktifkan di sini.
        </p>
      )}
      {state === "nokey" && <p className="text-sm text-slate-600">Notifikasi perangkat belum diaktifkan di server. Hubungi admin.</p>}
      {state === "denied" && (
        <p className="text-sm text-slate-600">
          Notifikasi <b>diblokir</b> di browser ini. Buka ikon gembok/pengaturan di samping alamat situs → <b>Notifikasi</b> →{" "}
          <b>Izinkan</b>, lalu muat ulang halaman ini.
        </p>
      )}
      {state === "off" && (
        <div>
          <button type="button" onClick={enable} disabled={pending} className={primary}>
            {pending ? "Mengaktifkan…" : "Aktifkan notifikasi di perangkat ini"}
          </button>
        </div>
      )}
      {state === "on" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-brand-50 px-3 py-1.5 text-sm font-semibold text-brand-800">✓ Aktif di perangkat ini</span>
          <button type="button" onClick={test} disabled={pending} className={secondary}>
            Kirim notifikasi uji
          </button>
          <button type="button" onClick={disable} disabled={pending} className={secondary}>
            Matikan
          </button>
        </div>
      )}
      {note}
    </section>
  );
}
