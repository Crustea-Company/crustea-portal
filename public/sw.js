// Service worker Crustea Portal.
// Sengaja sederhana: TIDAK menyimpan data aplikasi (tugas, log kerja, dsb.) di HP.
// Hanya menyimpan satu halaman "Tidak ada koneksi" untuk ditampilkan saat offline,
// dan menampilkan notifikasi perangkat (web push, migrasi 043) yang dikirim server.

const CACHE = "crustea-v2";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE_URL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  // Hanya untuk membuka halaman; permintaan lain dibiarkan langsung ke internet.
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_URL)));
});

// Notifikasi dari server (src/app/api/cron/notifikasi/route.ts): { title, body, url, tag }.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const url = typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/";
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || "Crustea Portal", {
        body: data.body || "",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag: data.tag || undefined,
        data: { url },
      }),
      reportSeen(),
    ]),
  );
});

// Lapor ke server bahwa notifikasi benar-benar sampai di perangkat ini (audit S-31): email ringkasan pagi
// hanya dilewati untuk orang yang perangkatnya memang menerima notifikasi. Gagal (offline/sesi habis) = diam.
async function reportSeen() {
  try {
    const sub = await self.registration.pushManager.getSubscription();
    if (!sub) return;
    await fetch("/api/push/diterima", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
  } catch {
    // diabaikan
  }
}

// Klik notifikasi: pakai tab aplikasi yang sudah terbuka (pindah ke halamannya), atau buka tab baru.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (list) => {
      const same = list.find((c) => c.url === target);
      if (same) return same.focus();
      const mine = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (mine) {
        await mine.focus();
        return mine.navigate(target).catch(() => self.clients.openWindow(target));
      }
      return self.clients.openWindow(target);
    }),
  );
});
