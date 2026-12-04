// Alamat perangkat notifikasi (web push) yang boleh disimpan dan dikirimi server (audit P-19).
// Server mengirim permintaan ke alamat ini, jadi hanya layanan push resmi browser yang diterima:
// Chrome/Edge Android/Samsung/Opera (Google FCM), Firefox (Mozilla), Edge Windows (Microsoft WNS),
// Safari macOS/iOS (Apple). Tanpa port, tanpa nama pengguna, https saja.
// **Aturan yang sama ada di database** (migrasi 060: save_push_subscription + constraint
// push_subscriptions_endpoint_host): ubah daftar = ubah keduanya.

export const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "notify.windows.com",
  "push.apple.com",
] as const;

export const PUSH_ENDPOINT_MAX = 1000;

// Host persis atau subdomainnya (mis. updates.push.services.mozilla.com, wns2-sg2p.notify.windows.com),
// langsung diikuti "/".
const PUSH_ENDPOINT_RE = new RegExp(
  `^https://([a-z0-9-]+\\.)*(${PUSH_HOSTS.map((h) => h.replace(/\./g, "\\.")).join("|")})/`,
  "i",
);

export function isPushEndpoint(s: unknown): s is string {
  return typeof s === "string" && s.length <= PUSH_ENDPOINT_MAX && PUSH_ENDPOINT_RE.test(s);
}
