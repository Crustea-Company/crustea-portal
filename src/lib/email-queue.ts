// Mengirim banyak email satu per satu dengan jeda dan coba ulang (audit P-21). Murni: pengirim, jam, dan
// tidur disuntikkan, jadi bisa dites tanpa menunggu (email-queue.test.ts).
// - Resend membatasi sekitar 2 permintaan/detik: antar-pengiriman diberi jeda GAP_MS (<= 1,7/detik).
// - Gagal yang layak diulang (429, 5xx, koneksi) dicoba lagi sampai MAX_TRIES kali, menunggu Retry-After
//   dari Resend atau BACKOFF_MS x percobaan.
// - Lewat tenggat (deadline): email sisanya tidak dicoba, hasilnya "deferred" supaya pemanggil bisa
//   membiarkannya untuk jadwal berikutnya (ringkasan pagi: jadwal kedua 07.30 WIB).
import type { EmailResult } from "@/lib/email";

export const GAP_MS = 600;
export const MAX_TRIES = 3;
export const BACKOFF_MS = 1000;
const MAX_WAIT_MS = 10_000;

export type QueueResult = { status: "sent" } | { status: "failed"; message: string } | { status: "deferred" };

export type QueueDeps = {
  send: (i: number) => Promise<EmailResult>;
  sleep: (ms: number) => Promise<void>;
  now: () => number; // milidetik
  deadline: number; // milidetik (nilai now()); tidak memulai percobaan baru setelah ini
};

export async function sendQueued(count: number, deps: QueueDeps): Promise<QueueResult[]> {
  const out: QueueResult[] = [];
  let first = true;
  for (let i = 0; i < count; i++) {
    let result: QueueResult = { status: "deferred" };
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      if (!first) await deps.sleep(GAP_MS);
      if (deps.now() >= deps.deadline) break;
      first = false;
      const r = await deps.send(i);
      if (r.ok) {
        result = { status: "sent" };
        break;
      }
      result = { status: "failed", message: r.message };
      if (!r.retryable || attempt === MAX_TRIES) break;
      const wait = Math.min(MAX_WAIT_MS, r.retryAfterMs ?? BACKOFF_MS * attempt);
      if (deps.now() + wait >= deps.deadline) break;
      await deps.sleep(wait);
    }
    out.push(result);
  }
  return out;
}
