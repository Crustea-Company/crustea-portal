// Fungsi murni untuk fitur @Mention rekan kerja di ruang diskusi/komentar.
// Tanpa akses database/DOM agar dapat dipakai di browser, server, dan dites lewat Vitest.

import type { RequestKind } from "./requests";

export type MentionPerson = {
  id: string;
  full_name: string;
  dept_code?: string | null;
  app_role?: string | null;
};

export type ActiveMentionMatch = {
  /** Indeks karakter '@' pada string teks. */
  start: number;
  /** Posisi kursor saat ini. */
  end: number;
  /** Kata kunci yang diketik setelah '@'. */
  query: string;
};

/**
 * Deteksi apakah posisi kursor saat ini sedang mengetik @mention.
 * Valid jika '@' berada di awal teks atau didahului spasi/baris baru/tanda kurung,
 * dan tidak ada baris baru antara '@' hingga kursor.
 */
export function findActiveMentionQuery(text: string, cursorPos: number): ActiveMentionMatch | null {
  if (cursorPos <= 0 || cursorPos > text.length) return null;
  const before = text.slice(0, cursorPos);
  const atIdx = before.lastIndexOf("@");
  if (atIdx < 0) return null;

  if (atIdx > 0 && !/[\s(\[{,:;]/.test(before[atIdx - 1])) {
    return null;
  }

  const query = before.slice(atIdx + 1);
  if (query.length > 35 || /[\r\n@]/.test(query)) return null;
  // Jangan buka menu lagi bila sudah lewat 2 spasi berturut-turut.
  if (/\s{2,}/.test(query)) return null;

  return { start: atIdx, end: cursorPos, query };
}

/** Saring dan urutkan kandidat @Mention (diawali kata kunci di urutan teratas). */
export function filterMentionCandidates(
  people: MentionPerson[],
  query: string,
  excludeEmployeeId?: string | null,
  limit = 6,
): MentionPerson[] {
  const q = query.trim().toLowerCase();
  const eligible = people.filter((p) => p.id !== excludeEmployeeId && p.full_name.trim().length > 0);
  if (!q) return eligible.slice(0, limit);

  const starts: MentionPerson[] = [];
  const wordStarts: MentionPerson[] = [];
  const contains: MentionPerson[] = [];

  for (const p of eligible) {
    const lower = p.full_name.toLowerCase();
    const dept = (p.dept_code ?? "").toLowerCase();
    if (lower.startsWith(q)) {
      starts.push(p);
    } else if (lower.split(/\s+/).some((w) => w.startsWith(q)) || dept === q) {
      wordStarts.push(p);
    } else if (lower.includes(q) || dept.includes(q)) {
      contains.push(p);
    }
  }

  return [...starts, ...wordStarts, ...contains].slice(0, limit);
}

/** Sisipkan `@Nama Lengkap ` pada posisi kursor aktif. */
export function insertMention(
  text: string,
  match: ActiveMentionMatch,
  person: Pick<MentionPerson, "full_name">,
): { nextText: string; nextCursor: number } {
  const inserted = `@${person.full_name.trim()} `;
  const nextText = text.slice(0, match.start) + inserted + text.slice(match.end);
  return { nextText, nextCursor: match.start + inserted.length };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Ekstrak ID karyawan unik yang disebut lewat `@Nama Lengkap` dalam teks komentar.
 * Mencocokkan nama terpanjang lebih dulu agar tidak salah cocok antara nama pendek dan panjang.
 */
export function extractMentionedIds(
  text: string,
  allowedPeople: MentionPerson[],
  excludeEmployeeId?: string | null,
): string[] {
  if (!text || !text.includes("@") || allowedPeople.length === 0) return [];

  const sorted = [...allowedPeople]
    .filter((p) => p.id !== excludeEmployeeId && p.full_name.trim().length > 0)
    .sort((a, b) => b.full_name.trim().length - a.full_name.trim().length);

  const found = new Set<string>();
  for (const p of sorted) {
    const name = p.full_name.trim();
    const re = new RegExp(`(^|[\\s(\\[{,:;])@${escapeRegExp(name)}(?=$|[\\s.,!?;:)\\]}])`, "i");
    if (re.test(text)) {
      found.add(p.id);
    }
  }
  return [...found];
}

export type MentionSegment = { type: "text" | "mention"; value: string };

/**
 * Pecah teks komentar menjadi segmen biasa dan segmen `@Nama` yang cocok dengan daftar karyawan
 * untuk disorot lembut di tampilan komentar.
 */
export function splitMentionSegments(text: string, people: Pick<MentionPerson, "full_name">[]): MentionSegment[] {
  if (!text || !text.includes("@") || people.length === 0) {
    return [{ type: "text", value: text }];
  }

  const names = [...new Set(people.map((p) => p.full_name.trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  if (names.length === 0) return [{ type: "text", value: text }];

  const pattern = names.map(escapeRegExp).join("|");
  const re = new RegExp(`(^|[\\s(\\[{,:;])(@(?:${pattern}))(?=$|[\\s.,!?;:)\\]}])`, "gi");

  const segments: MentionSegment[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const prefix = m[1] ?? "";
    const mention = m[2] ?? "";
    const mentionStart = m.index + prefix.length;
    if (mentionStart > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, mentionStart) });
    }
    segments.push({ type: "mention", value: mention });
    lastIndex = mentionStart + mention.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }
  return segments.length > 0 ? segments : [{ type: "text", value: text }];
}

/**
 * Privasi Pengajuan: saring daftar karyawan yang MEMANG berhak membuka pengajuan tersebut
 * agar @Mention di modul Pengajuan tidak pernah menampilkan atau mengirim notifikasi ke pihak luar.
 */
export function allowedRequestMentionPeople(
  req: {
    kind: RequestKind;
    requester_id: string;
    dept_code: string | null;
    assigner_id: string | null;
  },
  allEmployees: MentionPerson[],
): MentionPerson[] {
  return allEmployees.filter((e) => {
    if (e.id === req.requester_id) return true;
    if (req.assigner_id && e.id === req.assigner_id) return true;
    if (e.app_role === "admin" || e.app_role === "ceo") return true;
    if (e.dept_code === "FA") return true;
    if (req.kind === "procurement") {
      if (e.dept_code === "TO") return true;
      if (e.app_role === "head" && req.dept_code && e.dept_code === req.dept_code) return true;
    }
    if (req.kind === "travel" && e.dept_code === "CA") return true;
    if (req.kind === "aqua_plan" && e.dept_code === "AQ") return true;
    return false;
  });
}
