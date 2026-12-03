// Pembuat teks iCalendar (RFC 5545) untuk langganan kalender (Google Calendar, Outlook, Apple).
// Murni, tanpa database dan tanpa pustaka. Dipakai route /kalender/feed/[kode].

/** Satu kejadian di file .ics. Sepanjang hari: date (+ endDate termasuk). Berjam: start (+ end) ISO. */
export type IcsEvent = {
  uid: string; // stabil per item, supaya Google memperbarui (bukan menggandakan)
  title: string;
  allDay: boolean;
  date?: string; // YYYY-MM-DD, untuk sepanjang hari
  endDate?: string; // YYYY-MM-DD, hari terakhir (termasuk)
  start?: string; // ISO, untuk berjam
  end?: string | null; // ISO
  location?: string | null;
  url?: string | null;
  description?: string | null;
  updated?: string | null; // ISO
};

/** Escape teks sesuai RFC 5545: \ ; , dan baris baru. */
export function icsEscape(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Lipat baris > 75 byte (UTF-8) menjadi beberapa baris berawalan spasi, tanpa memotong satu huruf. */
export function icsFold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      parts.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74; // baris lanjutan diawali satu spasi
    }
    cur += ch;
    curBytes += b;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

/** 2026-12-07 -> 20261207 */
function icsDate(d: string): string {
  return d.replace(/-/g, "");
}

/** ISO -> 20261207T020000Z (UTC). */
function icsUtc(ts: string): string {
  return new Date(ts).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function nextDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function eventLines(ev: IcsEvent, stamp: string): string[] {
  const out = ["BEGIN:VEVENT", `UID:${icsEscape(ev.uid)}`, `DTSTAMP:${stamp}`];
  if (ev.allDay) {
    if (!ev.date || !DATE_RE.test(ev.date)) return [];
    const last = ev.endDate && DATE_RE.test(ev.endDate) && ev.endDate > ev.date ? ev.endDate : ev.date;
    out.push(`DTSTART;VALUE=DATE:${icsDate(ev.date)}`, `DTEND;VALUE=DATE:${icsDate(nextDay(last))}`);
    out.push("TRANSP:TRANSPARENT"); // tenggat/libur tidak membuat status "sibuk"
  } else {
    if (!ev.start || Number.isNaN(Date.parse(ev.start))) return [];
    out.push(`DTSTART:${icsUtc(ev.start)}`);
    if (ev.end && !Number.isNaN(Date.parse(ev.end)) && Date.parse(ev.end) > Date.parse(ev.start)) {
      out.push(`DTEND:${icsUtc(ev.end)}`);
    }
  }
  out.push(`SUMMARY:${icsEscape(ev.title)}`);
  if (ev.location) out.push(`LOCATION:${icsEscape(ev.location)}`);
  if (ev.description) out.push(`DESCRIPTION:${icsEscape(ev.description)}`);
  if (ev.url && /^https?:\/\//i.test(ev.url)) out.push(`URL:${ev.url.replace(/[\r\n]/g, "")}`);
  if (ev.updated && !Number.isNaN(Date.parse(ev.updated))) out.push(`LAST-MODIFIED:${icsUtc(ev.updated)}`);
  out.push("END:VEVENT");
  return out;
}

/** File .ics lengkap (baris CRLF). now = waktu pembuatan (untuk DTSTAMP). */
export function buildIcs({ name, events, now = new Date() }: { name: string; events: IcsEvent[]; now?: Date }): string {
  const stamp = icsUtc(now.toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Crustea//Crustea Portal Kalender//ID",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(name)}`,
    "X-WR-TIMEZONE:Asia/Jakarta",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...events.flatMap((e) => eventLines(e, stamp)),
    "END:VCALENDAR",
  ];
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

/** Kode langganan dari segmen alamat: "abc…xyz.ics" -> "abc…xyz"; selain 32 huruf/angka = null. */
export function parseFeedCode(segment: string): string | null {
  const s = segment.replace(/\.ics$/i, "").toLowerCase();
  return /^[a-z0-9]{32}$/.test(s) ? s : null;
}
