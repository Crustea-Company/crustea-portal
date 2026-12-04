// Inti email ringkasan pagi (Langkah 5 Kalender & Reminder): fungsi murni tanpa akses database/jaringan.
// Isi pekerjaan memakai groupFlash yang sama dengan kartu Reminder di Beranda.
import { jakartaParts } from "@/lib/calendar";
import {
  BUCKETS,
  SOON_WINDOW_DAYS,
  LATE_WINDOW_DAYS,
  bucketHeading,
  formatDayLong,
  itemLine,
  type Bucket,
  type DeptGroup,
  type FlashItem,
} from "@/lib/reminder-brief";

export const PUSH_ACTIVE_DAYS = 14;

/** Tanggal Jakarta (YYYY-MM-DD) dari waktu UTC. */
export function jakartaDay(now: Date): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Hari kerja = bukan Sabtu/Minggu dan bukan hari libur (tabel holidays). */
export function isWorkday(day: string, holidays: ReadonlySet<string>): boolean {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return dow !== 0 && dow !== 6 && !holidays.has(day);
}

/**
 * Perangkat dianggap aktif bila notifikasi terakhir BENAR-BENAR sampai di perangkat itu ≤ 14 hari lalu
 * (last_seen_at, dilaporkan public/sw.js lewat /api/push/diterima; migrasi 076). Bukan last_ok_at: layanan push
 * menerima kiriman walau laptopnya tidak pernah dinyalakan (audit S-31). Perangkat yang belum pernah melapor
 * dihitung dari tanggal didaftarkan (baru diaktifkan = sedang dipakai).
 */
export function hasActivePush(
  devices: { created_at: string; last_seen_at?: string | null }[],
  now: Date,
): boolean {
  const limit = now.getTime() - PUSH_ACTIVE_DAYS * 86_400_000;
  return devices.some((d) => Date.parse(d.last_seen_at ?? d.created_at) >= limit);
}

export type DigestEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  visibility: "company" | "dept" | "private";
  dept_code: string | null;
  created_by: string;
  people: string[]; // id peserta
};

/** Acara yang relevan untuk orang ini (sama dengan cakupan "Saya" di kalender dan langganan .ics). */
export function eventRelevantTo(ev: DigestEvent, emp: { id: string; dept_code: string | null }): boolean {
  if (ev.created_by === emp.id || ev.people.includes(emp.id)) return true;
  if (ev.visibility === "company") return true;
  if (ev.visibility === "dept") return !!emp.dept_code && ev.dept_code === emp.dept_code;
  return false;
}

function shiftDay(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Acara yang berlangsung pada tanggal Jakarta `day`, urut jam (sepanjang hari lebih dulu). */
export function eventsOnDay(events: DigestEvent[], day: string): DigestEvent[] {
  return events
    .filter((ev) => {
      const s = jakartaParts(ev.starts_at).date;
      const e = ev.ends_at ? jakartaParts(ev.ends_at) : null;
      // Sepanjang hari: ends_at = 00.00 WIB tanggal TERAKHIR (termasuk), sama dengan eventItem di calendar.ts.
      // Acara berjam yang berakhir tepat 00.00 WIB tidak masuk ke hari berikutnya.
      const lastDay = !e ? s : !ev.all_day && e.time === "00:00" && e.date > s ? shiftDay(e.date, -1) : e.date;
      return s <= day && day <= lastDay;
    })
    .sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.starts_at.localeCompare(b.starts_at));
}

function eventLine(ev: DigestEvent, day: string): string {
  const s = jakartaParts(ev.starts_at);
  const e = ev.ends_at ? jakartaParts(ev.ends_at) : null;
  let when = "sepanjang hari";
  if (!ev.all_day) {
    when = s.date === day ? s.time : "berlangsung";
    if (e && e.date === day && e.time !== s.time) when += `–${e.time}`;
  }
  const where = ev.location ? ` · ${ev.location}` : "";
  return `${when} — ${ev.title}${where}`;
}

export type Digest = { subject: string; text: string; html: string };

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Email bersifat pribadi: nama PIC tidak ditulis (beda dengan teks WhatsApp yang dibagikan ke grup).
function emailLine(it: FlashItem, today: string): string {
  return itemLine({ ...it, people: [] }, today);
}

// Judul kelompok tanpa emoji (🔴 dll.), supaya email terlihat seperti email biasa.
function plainHeading(b: Bucket): string {
  return bucketHeading(b).replace(/^[^\p{L}]+/u, "");
}

function stripBullet(line: string): string {
  return line.replace(/^•\s*/, "");
}

/**
 * Susun email. Mengembalikan null bila tidak ada acara maupun pekerjaan bertenggat (tidak dikirim),
 * kecuali `force` (mode uji: tetap dibuat dengan kalimat "tidak ada").
 */
export function buildDigest(args: {
  name: string;
  today: string;
  groups: DeptGroup[];
  events: DigestEvent[]; // sudah disaring untuk orang ini
  baseUrl: string;
  force?: boolean;
}): Digest | null {
  const { name, today, groups, events, force } = args;
  const base = args.baseUrl.replace(/\/+$/, "");
  const dayEvents = eventsOnDay(events, today);
  const active = groups.filter((g) => g.oldCount > 0 || BUCKETS.some((b) => g.buckets[b].length > 0));
  if (!force && active.length === 0 && dayEvents.length === 0) return null;

  const first = name.trim().split(/\s+/)[0] || "";
  const dateLabel = formatDayLong(today);
  const subject = `Ringkasan pagi Crustea · ${dateLabel}`;

  // ---- Teks biasa ----
  const t: string[] = [`Selamat pagi${first ? `, ${first}` : ""}!`, `Ringkasan pekerjaan Anda, ${dateLabel}.`, ""];
  if (dayEvents.length) {
    t.push("ACARA HARI INI");
    for (const ev of dayEvents) t.push(`• ${eventLine(ev, today)}`);
    t.push("");
  }
  for (const g of active) {
    t.push(g.label.toUpperCase());
    for (const b of BUCKETS) {
      if (!g.buckets[b].length) continue;
      t.push(plainHeading(b));
      for (const it of g.buckets[b]) t.push(emailLine(it, today));
    }
    if (g.oldCount > 0) t.push(`+${g.oldCount} pekerjaan terlambat lebih dari ${LATE_WINDOW_DAYS} hari`);
    t.push("");
  }
  if (!active.length && !dayEvents.length) {
    t.push(`Tidak ada acara atau tenggat dalam ${SOON_WINDOW_DAYS} hari ke depan.`, "");
  }
  t.push(`Buka Crustea Portal: ${base}`);
  t.push("", `Tidak ingin menerima email ini? Matikan di Profil: ${base}/profil`);

  // ---- HTML polos (sengaja mirip email biasa: tanpa tombol/kotak berwarna, supaya Gmail tidak
  //      menaruhnya di tab Promosi) ----
  const h: string[] = [];
  h.push(`<p>Selamat pagi${first ? `, ${escapeHtml(first)}` : ""}!<br>Ringkasan pekerjaan Anda, ${escapeHtml(dateLabel)}.</p>`);
  const section = (title: string, rows: string[]) =>
    `<p style="margin-bottom:4px"><b>${escapeHtml(title)}</b></p><ul style="margin-top:0">${rows
      .map((r) => `<li>${escapeHtml(r)}</li>`)
      .join("")}</ul>`;
  if (dayEvents.length) h.push(section("Acara hari ini", dayEvents.map((ev) => eventLine(ev, today))));
  for (const g of active) {
    h.push(`<p style="margin-bottom:0"><b>${escapeHtml(g.label.toUpperCase())}</b></p>`);
    for (const b of BUCKETS) {
      if (!g.buckets[b].length) continue;
      h.push(section(plainHeading(b), g.buckets[b].map((it) => stripBullet(emailLine(it, today)))));
    }
    if (g.oldCount > 0) h.push(`<p><i>+${g.oldCount} pekerjaan terlambat lebih dari ${LATE_WINDOW_DAYS} hari</i></p>`);
  }
  if (!active.length && !dayEvents.length) {
    h.push(`<p>Tidak ada acara atau tenggat dalam ${SOON_WINDOW_DAYS} hari ke depan.</p>`);
  }
  h.push(`<p>Buka Crustea Portal: <a href="${escapeHtml(base)}">${escapeHtml(base)}</a></p>`);
  h.push(
    `<p style="color:#666;font-size:12px">Tidak ingin menerima email ini? Matikan di <a href="${escapeHtml(base)}/profil">Profil</a>.</p>`,
  );
  const html = `<!DOCTYPE html><html lang="id"><body>${h.join("")}</body></html>`;

  return { subject, text: t.join("\n"), html };
}
