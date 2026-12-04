// Menyusun notifikasi perangkat (web push) dari notifikasi lonceng yang belum dikirim. Murni, dites di push-plan.test.ts.
// Aturan (docs/fase-2-3/12-kalender-reminder.md, Langkah 4):
// - maks. 1 push per notifikasi (penanda notifications.pushed_at);
// - jam tenang 21.00–06.00 WIB: ditunda sampai pagi, kecuali pengingat "acara mulai 30 menit lagi";
// - lebih dari 3 notifikasi untuk satu orang sekaligus = digabung "Anda punya N pemberitahuan baru";
// - notifikasi yang sudah dibaca di aplikasi tidak dikirim lagi (langsung ditandai terkirim);
// - penerima yang sudah nonaktif (keluar) tidak pernah dikirimi (langsung ditandai terkirim; audit P-20);
// - pengingat "Besok: …" (event-h1) yang tertahan jam tenang sampai hari acara dikirim sebagai "Hari ini: …",
//   dan tidak dikirim lagi bila acaranya sudah mulai (audit S-30).
import { describeNotification, notificationPath, type NotificationItem } from "@/lib/notification-view";

export type PendingNotification = NotificationItem & {
  employee_id: string;
  dedupe_key: string | null;
  owner?: { is_active: boolean } | null; // penerima (employees); kosong = dianggap aktif
};

export type PushMessage = {
  employeeId: string;
  ids: number[]; // notifikasi yang diwakili pesan ini
  title: string;
  body: string;
  url: string; // alamat di dalam aplikasi, diawali "/"
  tag: string; // pesan dengan tag sama menggantikan yang lama di layar HP
  ttl: number; // detik: berapa lama layanan push boleh menyimpan pesan bila HP sedang mati
};

export type PushPlan = {
  messages: PushMessage[];
  skip: number[]; // tandai terkirim tanpa dikirim (sudah dibaca / penerima nonaktif)
  held: number[]; // ditunda (jam tenang): tidak ditandai, dicoba lagi nanti
};

export const MAX_SEPARATE = 3;
const QUIET_FROM = 21;
const QUIET_UNTIL = 6;
const DAY = 24 * 60 * 60;

export function jakartaHour(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", hourCycle: "h23" }).format(now));
}

export function isQuietHour(now: Date): boolean {
  const h = jakartaHour(now);
  return h >= QUIET_FROM || h < QUIET_UNTIL;
}

// Pengingat yang tetap dikirim saat jam tenang (acara yang dibuat sendiri / diikuti, mulai 30 menit lagi).
export function isUrgent(n: Pick<PendingNotification, "dedupe_key">): boolean {
  return !!n.dedupe_key?.startsWith("event-soon:");
}

const jakartaDate = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

/** Waktu mulai acara dari kunci pengingat H-1 ("event-h1:<id>:<epoch detik>"); null bila bukan pengingat H-1. */
export function eventH1Start(n: Pick<PendingNotification, "dedupe_key">): number | null {
  const m = n.dedupe_key?.match(/^event-h1:.+:(\d+)$/);
  return m ? Number(m[1]) * 1000 : null;
}

export function planPushes(items: PendingNotification[], now: Date): PushPlan {
  const quiet = isQuietHour(now);
  const skip: number[] = [];
  const held: number[] = [];
  const perPerson = new Map<string, PendingNotification[]>();

  for (const n of items) {
    const h1 = eventH1Start(n);
    if (n.read_at || n.owner?.is_active === false) skip.push(n.id);
    else if (h1 !== null && h1 <= now.getTime()) skip.push(n.id); // acara sudah mulai: pengingat H-1 basi
    else if (quiet && !isUrgent(n)) held.push(n.id);
    else {
      const list = perPerson.get(n.employee_id) ?? [];
      list.push(n);
      perPerson.set(n.employee_id, list);
    }
  }

  const messages: PushMessage[] = [];
  for (const [employeeId, list] of perPerson) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    if (list.length > MAX_SEPARATE) {
      messages.push({
        employeeId,
        ids: list.map((n) => n.id),
        title: "Crustea Portal",
        body: `Anda punya ${list.length} pemberitahuan baru. Ketuk untuk membuka.`,
        url: "/",
        tag: "crustea-ringkasan",
        ttl: DAY,
      });
      continue;
    }
    for (const n of list) {
      const d = describeNotification(n);
      const h1 = eventH1Start(n);
      const sameDay = h1 !== null && jakartaDate(h1) === jakartaDate(now.getTime());
      messages.push({
        employeeId,
        ids: [n.id],
        title: d.label,
        body: sameDay ? d.text.replace(/^Besok: /, "Hari ini: ") : d.text,
        url: notificationPath(n),
        tag: `crustea-n${n.id}`,
        // Pengingat acara tidak berguna setelah acaranya mulai: jangan disimpan layanan push lebih lama dari itu.
        ttl: isUrgent(n) ? 30 * 60 : h1 !== null ? Math.max(60, Math.min(DAY, Math.floor((h1 - now.getTime()) / 1000))) : DAY,
      });
    }
  }
  return { messages, skip, held };
}
