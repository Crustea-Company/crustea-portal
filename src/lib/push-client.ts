// Pembantu notifikasi perangkat di browser (hanya dipakai komponen "use client").

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

// Kunci VAPID (base64url) -> bytes untuk pushManager.subscribe.
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameBytes(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (!existing) await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

// Minta izin (hanya dipanggil dari klik tombol) lalu berlangganan dengan kunci server.
// Langganan lama dengan kunci lain diganti.
export async function subscribeThisDevice(
  publicKey: string,
): Promise<{ ok: true; keys: { endpoint: string; p256dh: string; auth: string } } | { ok: false; denied: boolean; message: string }> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    return {
      ok: false,
      denied: perm === "denied",
      message: perm === "denied" ? "Izin notifikasi ditolak di browser ini." : "Izin notifikasi belum diberikan.",
    };
  }
  const reg = await registration();
  const key = keyBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameBytes(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, denied: false, message: "Browser tidak memberikan data langganan." };
  }
  return { ok: true, keys: { endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth } };
}

// Dipakai tombol Keluar: matikan notifikasi perangkat ini dulu (maks. ~3 detik), supaya pemberitahuan
// orang ini tidak muncul lagi di perangkat yang dipakai bersama. Gagal tidak menghalangi keluar.
export async function forgetThisDevice(remove: (endpoint: string) => Promise<unknown>): Promise<void> {
  const work = (async () => {
    const sub = await currentSubscription();
    if (!sub) return;
    await remove(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  })().catch(() => undefined);
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 3000))]);
}
