// Kirim notifikasi perangkat (web push). HANYA untuk kode server: memakai kunci VAPID_PRIVATE_KEY.
// Kunci dibuat sekali (lihat .env.example); perangkat yang sudah berlangganan terikat pada VAPID_PUBLIC_KEY,
// jadi mengganti kunci = semua orang perlu mengaktifkan ulang notifikasi.
import webpush from "web-push";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { siteBaseUrl } from "@/lib/reminder-brief";

export type PushDevice = { id: string; endpoint: string; p256dh: string; auth: string };
export type PushPayload = { title: string; body: string; url: string; tag: string };
export type PushResult = "ok" | "gone" | "error";

let configuredFor: string | null = null;

// Kunci publik untuk browser (boleh dilihat siapa pun); null = notifikasi perangkat belum diaktifkan di server.
export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

function configure(): boolean {
  const pub = pushPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return false;
  if (configuredFor !== pub) {
    // "subject" = alamat situs (wajib https, bukan localhost), dipakai layanan push untuk menghubungi pemilik.
    const site = siteBaseUrl();
    const subject = site.startsWith("https://") && !site.includes("localhost") ? site : "https://internal.crustea.id";
    webpush.setVapidDetails(subject, pub, priv);
    configuredFor = pub;
  }
  return true;
}

export function pushConfigured(): boolean {
  return configure();
}

// "gone" = perangkat sudah mencabut izin / berganti langganan: hapus dari database.
export async function sendPush(device: PushDevice, payload: PushPayload, ttl: number): Promise<PushResult> {
  if (!configure()) return "error";
  // Baris lama dengan alamat di luar layanan push resmi tidak pernah dikirimi (audit P-19, migrasi 060).
  if (!isPushEndpoint(device.endpoint)) {
    console.error("web push dilewati: alamat perangkat bukan layanan push resmi", device.id);
    return "error";
  }
  try {
    await webpush.sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(payload),
      { TTL: ttl, urgency: "normal", timeout: 10_000 },
    );
    return "ok";
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    console.error("web push gagal:", status ?? "", (e as Error).message);
    return "error";
  }
}
