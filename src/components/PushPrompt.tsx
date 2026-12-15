"use client";

import { useEffect, useState, useTransition } from "react";
import { currentSubscription, pushSupported, subscribeThisDevice } from "@/lib/push-client";
import { isMyPushDevice, savePushSubscription } from "@/app/(app)/push-actions";

// Pop-up satu kali: memberi tahu karyawan bahwa notifikasi bisa muncul di HP/komputer (web push, migrasi 043).
// Muncul hanya bila browser mendukung, kunci server ada, izin belum ditolak, dan perangkat ini belum aktif.
// Setelah dijawab ("Nyalakan" atau "Nanti saja") tidak muncul lagi di browser ini; tombol tetap ada di lonceng & Profil.
// Ganti versi kunci bila pop-up perlu ditampilkan ulang ke semua orang.
const SEEN_KEY = "crustea-push-intro-v1";

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return true; // penyimpanan browser dimatikan: jangan mengganggu di setiap halaman
  }
}

function markSeen(value: string) {
  try {
    localStorage.setItem(SEEN_KEY, value);
  } catch {
    // abaikan
  }
}

export default function PushPrompt({ publicKey }: { publicKey: string | null }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!publicKey || !pushSupported() || seen()) return;
    if (Notification.permission === "denied") return;
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        if (Notification.permission === "granted") {
          const sub = await currentSubscription();
          if (sub && (await isMyPushDevice(sub.endpoint))) {
            markSeen("already-on");
            return;
          }
        }
        if (alive) setOpen(true);
      } catch {
        // gagal memeriksa: tidak menampilkan pop-up kali ini
      }
    }, 1500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [publicKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) later();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function later() {
    markSeen("later");
    setOpen(false);
  }

  function enable() {
    if (!publicKey) return;
    setError(null);
    start(async () => {
      try {
        const r = await subscribeThisDevice(publicKey);
        if (!r.ok) {
          if (r.denied) markSeen("denied");
          setError(
            r.denied
              ? "Izin notifikasi ditolak di browser ini. Bila berubah pikiran, buka Profil untuk cara mengizinkannya."
              : "Izin belum diberikan. Coba lagi, lalu pilih Izinkan / Allow di jendela browser.",
          );
          return;
        }
        const saved = await savePushSubscription(r.keys, navigator.userAgent);
        if (!saved.ok) {
          setError(saved.message);
          return;
        }
        markSeen("on");
        setDone(true);
      } catch (e) {
        setError(`Gagal menyalakan: ${(e as Error).message}`);
      }
    });
  }

  if (!open) return null;

  return (
    <div className="anim-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-3 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="push-intro-title"
        className="anim-modal w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
      >
        {done ? (
          <div className="flex flex-col gap-3">
            <h2 id="push-intro-title" className="text-lg font-semibold text-slate-900">
              ✓ Notifikasi sudah aktif
            </h2>
            <p className="text-sm text-slate-600">
              Mulai sekarang pemberitahuan Crustea Portal muncul di perangkat ini. Pakai HP dan laptop? Nyalakan juga di
              perangkat lainnya (tombol ada di lonceng 🔔 dan di Profil).
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="self-end rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Oke
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-2xl" aria-hidden>
              🔔
            </div>
            <h2 id="push-intro-title" className="text-lg font-semibold text-slate-900">
              Baru: notifikasi langsung di HP / komputer
            </h2>
            <p className="text-sm text-slate-600">
              Crustea Portal sekarang bisa memberi tahu Anda lewat browser, walau aplikasi sedang tidak dibuka: tugas baru
              atau mendekati deadline, pengajuan yang menunggu Anda, komentar, acara, dan pengingat lainnya.
            </p>
            <ul className="list-disc pl-5 text-sm text-slate-600">
              <li>Tidak perlu install aplikasi.</li>
              <li>Pukul 21.00–06.00 WIB pemberitahuan ditahan sampai pagi.</li>
              <li>Bisa dimatikan kapan saja dari lonceng 🔔 atau Profil.</li>
            </ul>
            <p className="text-xs text-slate-500">
              Setelah menekan tombol di bawah, browser akan bertanya. Pilih <b>Izinkan / Allow</b>.
            </p>
            {error && (
              <p className="text-sm text-red-700" role="alert">
                {error}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={later}
                disabled={pending}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Nanti saja
              </button>
              <button
                type="button"
                onClick={enable}
                disabled={pending}
                className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {pending ? "Menyalakan…" : "Nyalakan notifikasi"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
