"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { loadNotifications, markAllNotificationsRead, markNotificationRead } from "@/app/(app)/notifications";
import { describeNotification as describe, notificationPath, type NotificationItem } from "@/lib/notification-view";
import PushToggle from "./PushToggle";

// Interval polling saat tab aktif (2 menit). Saat tab tersembunyi/HP dikunci, polling berhenti
// sepenuhnya dan langsung menyegarkan begitu tab kembali dibuka.
const REFRESH_MS = 120_000;
// Sinkronisasi pengingat jatuh tempo (RPC tulis) cukup maks. tiap 5 menit, bukan tiap polling.
const SYNC_INTERVAL_MS = 5 * 60_000;
// Hindari permintaan ganda saat user baru saja menyegarkan (< 5 detik).
const MIN_MANUAL_GAP_MS = 5_000;
// Jeda minimal sebelum menyegarkan otomatis ketika tab kembali dibuka.
const VISIBILITY_REFRESH_GAP_MS = 30_000;

const LABEL_STYLE: Record<NotificationItem["kind"], string> = {
  reminder: "bg-violet-100 text-violet-800",
  delegation: "bg-brand-100 text-brand-800",
  deadline: "bg-red-100 text-red-700",
  request: "bg-amber-100 text-amber-800",
  sla: "bg-red-600 text-white",
  sales: "bg-brand-100 text-brand-800",
  asset: "bg-slate-200 text-slate-800",
  aqua: "bg-brand-100 text-brand-800",
  feedback: "bg-violet-100 text-violet-800",
  comment: "bg-amber-100 text-amber-800",
  program: "bg-brand-100 text-brand-800",
  delivery: "bg-indigo-100 text-indigo-800",
  event: "bg-emerald-100 text-emerald-800",
  leave: "bg-sky-100 text-sky-800",
  mention: "bg-brand-100 text-brand-900",
  dm: "bg-sky-100 text-sky-900",
};

export default function NotificationBell({ pushKey }: { pushKey: string | null }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const lastFetchRef = useRef<number>(0);
  const lastSyncRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);

  const refresh = useCallback(async (opts?: { force?: boolean }) => {
    if (inFlightRef.current) return;
    const now = Date.now();
    if (!opts?.force && now - lastFetchRef.current < MIN_MANUAL_GAP_MS) return;

    const shouldSync = lastSyncRef.current === 0 || now - lastSyncRef.current >= SYNC_INTERVAL_MS;
    inFlightRef.current = true;
    if (opts?.force) setRetrying(true);
    try {
      const res = await loadNotifications({ sync: shouldSync });
      lastFetchRef.current = Date.now();
      if (shouldSync) lastSyncRef.current = lastFetchRef.current;
      setItems(res.items);
      setUnread(res.unread);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      inFlightRef.current = false;
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    void refresh({ force: true });

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh({ force: true });
      }
    }, REFRESH_MS);

    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastFetchRef.current >= VISIBILITY_REFRESH_GAP_MS
      ) {
        void refresh({ force: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  // Tutup panel saat mengklik di luar atau menekan tombol Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function openItem(n: NotificationItem) {
    const prevItems = items;
    const prevUnread = unread;
    const path = notificationPath(n);

    if (!n.read_at) {
      const nowIso = new Date().toISOString();
      setItems((curr) => curr.map((item) => (item.id === n.id ? { ...item, read_at: nowIso } : item)));
      setUnread((u) => Math.max(0, u - 1));
    }

    if (path === "/") {
      if (!n.read_at) {
        try {
          await markNotificationRead(n.id);
        } catch {
          setItems(prevItems);
          setUnread(prevUnread);
          return;
        }
      }
      void refresh({ force: true });
      return;
    }

    // Kirim penandaan dibaca di latar belakang agar perpindahan halaman tidak tertahan.
    if (!n.read_at) {
      void markNotificationRead(n.id).catch(() => {
        setItems(prevItems);
        setUnread(prevUnread);
      });
    }

    const [target, hash] = path.split("#");
    // Tugas: muat ulang penuh supaya halaman Tugas langsung menggulir ke tugasnya.
    // (Kalau alamatnya sama persis, mengganti # saja tidak memuat ulang halaman.)
    if (hash && window.location.pathname + window.location.search === target) {
      window.location.hash = hash;
      window.location.reload();
    } else {
      window.location.assign(path);
    }
  }

  async function readAll() {
    const prevItems = items;
    const prevUnread = unread;
    const nowIso = new Date().toISOString();
    setUnread(0);
    setItems((curr) => curr.map((item) => (item.read_at ? item : { ...item, read_at: nowIso })));
    try {
      await markAllNotificationsRead();
    } catch {
      setItems(prevItems);
      setUnread(prevUnread);
    }
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) void refresh();
        }}
        aria-label={`Notifikasi${unread ? `, ${unread} belum dibaca` : ""}`}
        className="relative rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-5 text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="anim-pop-in fixed inset-x-2 top-[calc(var(--app-header-h,64px)+0.5rem)] z-40 max-h-[75vh] origin-top-right overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-3 py-2">
            <p className="font-semibold text-slate-900">Notifikasi</p>
            {unread > 0 && (
              <button type="button" onClick={readAll} className="text-xs font-medium text-brand-700 hover:underline">
                Tandai semua dibaca
              </button>
            )}
          </div>
          {loadError && items.length === 0 ? (
            <div role="alert" className="flex flex-col items-center gap-2 p-6 text-center text-sm text-red-700">
              <p>Gagal memuat notifikasi. Periksa koneksi internet Anda lalu coba lagi.</p>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void refresh({ force: true })}
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60"
              >
                {retrying ? "Memuat..." : "Coba lagi"}
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">Belum ada notifikasi.</p>
          ) : (
            <>
              {loadError && (
                <div role="alert" className="flex items-center justify-between gap-2 border-b border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800">
                  <span>Gagal memperbarui notifikasi terbaru.</span>
                  <button
                    type="button"
                    disabled={retrying}
                    onClick={() => void refresh({ force: true })}
                    className="shrink-0 font-semibold underline underline-offset-2 disabled:opacity-60"
                  >
                    {retrying ? "Memuat..." : "Coba lagi"}
                  </button>
                </div>
              )}
              <ul>
                {items.map((n) => {
                  const d = describe(n);
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => openItem(n)}
                        className={`flex w-full flex-col gap-0.5 border-b border-slate-100 px-3 py-2.5 text-left text-sm hover:bg-slate-50 ${
                          n.read_at ? "" : "bg-brand-50/60"
                        }`}
                      >
                        <span className="flex items-center gap-2 text-xs">
                          <span className={`rounded px-1.5 py-0.5 font-semibold ${LABEL_STYLE[n.kind]}`}>{d.label}</span>
                          <span className="text-slate-500">{formatDateTime(n.created_at)}</span>
                          {!n.read_at && <span className="ml-auto h-2 w-2 rounded-full bg-brand-600" aria-label="Belum dibaca" />}
                        </span>
                        <span className="text-slate-800">{d.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <div className="sticky bottom-0">
            <PushToggle publicKey={pushKey} compact />
          </div>
        </div>
      )}
    </div>
  );
}
