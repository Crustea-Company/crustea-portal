// Perencana & pemformat pesan ringkas WhatsApp per divisi (murni, tanpa akses database).
// Menggabungkan aktivitas dalam satu jendela 5 menit menjadi 1 pesan rapi per grup divisi
// supaya grup tidak kebanjiran dan nomor bot tetap aman dari pembatasan WhatsApp.

import { formatDateTime, formatNumber } from "./format";

export const WA_WINDOW_MS = 24 * 60 * 60 * 1000;
export const WA_MAX_ITEMS_PER_MESSAGE = 15;
export const WA_MAX_ATTEMPTS = 3;
export const WA_TITLE_BODY_MAX = 50;
export const WA_NOTE_MAX = 120;
export const DEFAULT_SITE_URL = "https://internal.crustea.id";

export type WaChannelRow = {
  dept_code: string;
  group_id: string | null;
  group_name: string | null;
  enabled: boolean;
  show_amount: boolean;
  brief_enabled?: boolean | null;
};

export type WaOutboxRow = {
  id: number;
  dept_code: string;
  module: string;
  event_type: string;
  title: string;
  actor_name: string | null;
  amount: number | null;
  note: string | null;
  link: string;
  attempts: number;
  created_at: string;
};

export type WaBatchMessage = {
  deptCode: string;
  deptName: string;
  groupId: string;
  ids: number[];
  text: string;
};

export const WA_MODULE_LABEL: Record<string, string> = {
  pengajuan: "Pengajuan",
  pengiriman: "Pengiriman",
  stok: "Stok",
  aset: "Aset",
  penjualan: "Penjualan",
  proyek: "Proyek",
  tugas: "Tugas",
  program: "Program",
  kpi: "KPI",
  masukan: "Masukan",
};

export const WA_DEPT_FALLBACK: Record<string, string> = {
  FA: "Finance & Accounting",
  TO: "TechOps",
  CA: "Corporate Affairs",
  BDS: "Business Development & Sales",
  DM: "Digital Marketing",
  AQ: "Aquaculture",
  MGT: "Management / Pimpinan",
};

const ID_MONTHS: Record<string, string> = {
  januari: "01",
  jan: "01",
  februari: "02",
  feb: "02",
  maret: "03",
  mar: "03",
  april: "04",
  apr: "04",
  mei: "05",
  juni: "06",
  jun: "06",
  juli: "07",
  jul: "07",
  agustus: "08",
  agt: "08",
  agu: "08",
  september: "09",
  sep: "09",
  sept: "09",
  oktober: "10",
  okt: "10",
  november: "11",
  nov: "11",
  desember: "12",
  des: "12",
};

const ID_DATE_RE =
  /\b(\d{1,2})\s+(januari|jan|februari|feb|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agt|agu|september|sept|sep|oktober|okt|november|nov|desember|des)\s+(\d{4})\b/gi;

// "18 Desember 2026" -> "18-12-2026" agar pesan lebih singkat di layar HP.
export function compactIndonesianDates(text: string): string {
  return text.replace(ID_DATE_RE, (_m, d: string, mon: string, y: string) => {
    const mm = ID_MONTHS[mon.toLowerCase()];
    if (!mm) return _m;
    return `${d.padStart(2, "0")}-${mm}-${y}`;
  });
}

// Hapus pengulangan nama modul yang sudah tertulis di awalan *[Modul]*.
function stripRedundantPrefix(module: string, title: string): string {
  const t = title.trim();
  if (module === "tugas") {
    return t
      .replace(/^Komentar tugas:\s*/i, "Komentar: ")
      .replace(/^Tugas baru:\s*/i, "Baru: ")
      .replace(/^Tugas dihapus:\s*/i, "Dihapus: ");
  }
  if (module === "pengiriman") {
    return t
      .replace(/^Permintaan kiriman\s+/i, "Permintaan ")
      .replace(/^Catatan kiriman\s+/i, "Catatan: ");
  }
  if (module === "aset") {
    return t
      .replace(/^Aset baru:\s*/i, "Baru: ")
      .replace(/^Catatan aset\s+/i, "Catatan: ")
      .replace(/^Perawatan aset\s+/i, "Perawatan: ")
      .replace(/^Opname aset\s+/i, "Opname: ")
      .replace(/^Aset\s+/i, "");
  }
  if (module === "penjualan") {
    return t
      .replace(/^Catatan lead\s+/i, "Catatan: ")
      .replace(/^Lead baru\s+/i, "Baru: ");
  }
  if (module === "proyek") {
    return t
      .replace(/^Catatan proyek\s+/i, "Catatan: ")
      .replace(/^Proyek baru\s+/i, "Baru: ");
  }
  if (module === "stok") {
    return t.replace(/^Stok\s+/i, "");
  }
  if (module === "program") {
    return t.replace(/^Laporan program\s+/i, "Laporan: ");
  }
  if (module === "kpi") {
    return t.replace(/^Realisasi KPI\s+/i, "");
  }
  return t;
}

// Potong teks di batas kata agar tidak memotong tengah kata.
function clipWords(text: string, max: number): string {
  const s = text.trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max).trimEnd();
  const lastSpace = cut.lastIndexOf(" ");
  const clean = lastSpace >= Math.floor(max * 0.55) ? cut.slice(0, lastSpace) : cut;
  return `${clean.replace(/[.,;:\-·]+$/, "").trimEnd()} ...`;
}

// Ringkas judul aktivitas: pertahankan akhiran penting (status "— ..." dan tanda kurung terakhir "(...)"),
// potong bagian nama tengah yang terlalu panjang agar nyaman dibaca di WA HP.
export function compactWaTitle(module: string, rawTitle: string, maxBody = WA_TITLE_BODY_MAX): string {
  const normalized = compactIndonesianDates(stripRedundantPrefix(module, rawTitle));

  // Pisahkan akhiran status " — ..." jika ada agar tahap/status tetap utuh.
  const dashIdx = normalized.lastIndexOf(" — ");
  let main = dashIdx > 0 ? normalized.slice(0, dashIdx).trim() : normalized;
  const statusSuffix = dashIdx > 0 ? normalized.slice(dashIdx) : "";

  // Pisahkan akhiran dalam kurung terakhir "(...)" jika pendek (mis. tanggal "(18-12-2026)" atau sisa stok).
  let parenSuffix = "";
  const parenMatch = main.match(/\s*(\([^()]{1,36}\))$/);
  if (parenMatch) {
    parenSuffix = ` ${parenMatch[1]}`;
    main = main.slice(0, main.length - parenMatch[0].length).trim();
  }

  return `${clipWords(main, maxBody)}${parenSuffix}${statusSuffix}`;
}

function cleanSiteUrl(raw: string | null | undefined): string {
  const s = (raw ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(s) ? s : DEFAULT_SITE_URL;
}

function fullLink(siteUrl: string, path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${siteUrl}${cleanPath}`;
}

type TaskEventKind = "create" | "delete" | "comment" | "add_pic" | "add_support" | "status" | "other";

type ParsedTaskRow = {
  row: WaOutboxRow;
  kind: TaskEventKind;
  baseLabel: string;
  taskId: string | null;
  taskCode: string | null;
  detail: string;
};

type DigestEntry =
  | { kind: "single"; row: WaOutboxRow }
  | { kind: "task_group"; items: ParsedTaskRow[] };

const TASK_LINK_ID_RE = /#task-([^&#\s]+)/i;
const TASK_CODE_RE = /^([A-Z]{2,5}-\d+)\b/;

// Urai baris antrean modul `tugas` agar banyak update pada 1 tugas yang sama
// (mis. Baru + tambah beberapa PIC + tambah beberapa support + status/komentar)
// bisa digabung menjadi satu poin bernomor yang rapi.
function parseTaskOutboxRow(row: WaOutboxRow): ParsedTaskRow {
  const raw = row.title.trim();
  const idMatch = row.link.match(TASK_LINK_ID_RE);
  const taskId = idMatch ? idMatch[1] : null;

  let kind: TaskEventKind = "other";
  let baseLabel = raw;
  let detail = "";

  if (/^Tugas baru:\s*/i.test(raw)) {
    kind = "create";
    baseLabel = raw.replace(/^Tugas baru:\s*/i, "").trim();
  } else if (/^Tugas dihapus:\s*/i.test(raw)) {
    kind = "delete";
    baseLabel = raw.replace(/^Tugas dihapus:\s*/i, "").trim();
  } else if (/^Komentar tugas:\s*/i.test(raw)) {
    kind = "comment";
    baseLabel = raw.replace(/^Komentar tugas:\s*/i, "").trim();
  } else {
    const dashIdx = raw.lastIndexOf(" — ");
    if (dashIdx > 0) {
      baseLabel = raw.slice(0, dashIdx).trim();
      const suffix = raw.slice(dashIdx + 3).trim();
      const picMatch = suffix.match(/^tambah PIC(?:\s+(.+))?$/i);
      const supportMatch = suffix.match(/^tambah support(?:\s+(.+))?$/i);
      if (picMatch) {
        kind = "add_pic";
        detail = (picMatch[1] ?? "").trim();
      } else if (supportMatch) {
        kind = "add_support";
        detail = (supportMatch[1] ?? "").trim();
      } else {
        kind = "status";
        detail = suffix;
      }
    }
  }

  const codeMatch = baseLabel.match(TASK_CODE_RE);
  const taskCode = codeMatch ? codeMatch[1] : null;

  return { row, kind, baseLabel, taskId, taskCode, detail };
}

function groupOutboxRows(rows: WaOutboxRow[]): DigestEntry[] {
  const entries: DigestEntry[] = [];
  const taskById = new Map<string, Extract<DigestEntry, { kind: "task_group" }>>();
  const taskByCode = new Map<string, Extract<DigestEntry, { kind: "task_group" }>>();
  const taskByLabel = new Map<string, Extract<DigestEntry, { kind: "task_group" }>>();

  for (const row of rows) {
    if (row.module !== "tugas") {
      entries.push({ kind: "single", row });
      continue;
    }

    const parsed = parseTaskOutboxRow(row);
    const labelKey = parsed.baseLabel.toLowerCase();

    let group =
      (parsed.taskId ? taskById.get(parsed.taskId) : undefined) ??
      (parsed.taskCode ? taskByCode.get(parsed.taskCode) : undefined) ??
      (!parsed.taskId && !parsed.taskCode ? taskByLabel.get(labelKey) : undefined);

    if (!group) {
      group = { kind: "task_group", items: [] };
      entries.push(group);
    }

    group.items.push(parsed);
    if (parsed.taskId) taskById.set(parsed.taskId, group);
    if (parsed.taskCode) taskByCode.set(parsed.taskCode, group);
    if (!parsed.taskId && !parsed.taskCode) taskByLabel.set(labelKey, group);
  }

  return entries;
}

function formatPeopleSublines(
  label: "Tambah PIC" | "Tambah support",
  items: ParsedTaskRow[],
  primaryActor: string,
): string[] {
  if (!items.length) return [];

  // Kelompokkan per pelaku (umumnya hanya 1 pelaku -> 1 baris gabungan dipisah koma).
  const order: string[] = [];
  const byActor = new Map<string, { names: string[]; hasUnnamed: boolean }>();

  for (const it of items) {
    const actor = it.row.actor_name?.trim() ?? "";
    let bucket = byActor.get(actor);
    if (!bucket) {
      bucket = { names: [], hasUnnamed: false };
      byActor.set(actor, bucket);
      order.push(actor);
    }
    if (it.detail) {
      if (!bucket.names.includes(it.detail)) bucket.names.push(it.detail);
    } else {
      bucket.hasUnnamed = true;
    }
  }

  return order.map((actor) => {
    const bucket = byActor.get(actor)!;
    const text = bucket.names.length ? `${label}: ${bucket.names.join(", ")}` : label;
    const actorSuffix = actor && actor !== primaryActor ? ` · _${actor}_` : "";
    return `   - ${text}${actorSuffix}`;
  });
}

function formatTaskGroup(items: ParsedTaskRow[], idx: number, siteUrl: string): string {
  // Jika hanya ada 1 aktivitas pada tugas ini, gunakan format 1 baris standar yang ringkas.
  if (items.length === 1) {
    return formatItemLine(items[0].row, idx, false, siteUrl);
  }

  const created = items.find((i) => i.kind === "create");
  const deleted = items.find((i) => i.kind === "delete");
  const primary = created ?? items[0];
  const primaryActor = primary.row.actor_name?.trim() ?? "";

  const headerTitle = created
    ? compactWaTitle("tugas", created.row.title)
    : compactWaTitle("tugas", primary.baseLabel);

  const headParts: string[] = [`${idx}. *[Tugas]* ${headerTitle}`];
  if (primaryActor) {
    headParts.push(`· _${primaryActor}_`);
  }

  const lines: string[] = [headParts.join(" ")];

  const picItems = items.filter((i) => i.kind === "add_pic");
  const supportItems = items.filter((i) => i.kind === "add_support");
  const statusItems = items.filter((i) => i.kind === "status");
  const commentItems = items.filter((i) => i.kind === "comment");
  const otherItems = items.filter((i) => i.kind === "other");

  lines.push(...formatPeopleSublines("Tambah PIC", picItems, primaryActor));
  lines.push(...formatPeopleSublines("Tambah support", supportItems, primaryActor));

  for (const st of statusItems) {
    const actor = st.row.actor_name?.trim() ?? "";
    const actorSuffix = actor && actor !== primaryActor ? ` · _${actor}_` : "";
    lines.push(`   - Status: ${compactIndonesianDates(st.detail)}${actorSuffix}`);
  }

  for (const cm of commentItems) {
    const actor = cm.row.actor_name?.trim() ?? "";
    const actorSuffix = actor && actor !== primaryActor ? ` · _${actor}_` : "";
    const note = (cm.row.note ?? "").trim();
    if (note) {
      lines.push(`   - Komentar: _"${clipWords(compactIndonesianDates(note), WA_NOTE_MAX)}"_${actorSuffix}`);
    } else {
      lines.push(`   - Komentar baru${actorSuffix}`);
    }
  }

  for (const ot of otherItems) {
    if (ot === primary) continue;
    const actor = ot.row.actor_name?.trim() ?? "";
    const actorSuffix = actor && actor !== primaryActor ? ` · _${actor}_` : "";
    lines.push(`   - ${compactWaTitle("tugas", ot.row.title)}${actorSuffix}`);
  }

  if (deleted) {
    const actor = deleted.row.actor_name?.trim() ?? "";
    const actorSuffix = actor && actor !== primaryActor ? ` · _${actor}_` : "";
    lines.push(`   - Tugas dihapus${actorSuffix}`);
  }

  // Jika tugas sudah dihapus, arahkan ke halaman daftar tugas; selain itu utamakan link langsung #task-.
  const preferredLink = deleted
    ? deleted.row.link
    : (items.find((i) => i.taskId)?.row.link ?? primary.row.link);
  lines.push(`   🔗 ${fullLink(siteUrl, preferredLink)}`);

  return lines.join("\n");
}

function formatItemLine(row: WaOutboxRow, idx: number, showAmount: boolean, siteUrl: string): string {
  const mod = WA_MODULE_LABEL[row.module] ?? row.module;
  const title = compactWaTitle(row.module, row.title);
  const parts: string[] = [`${idx}. *[${mod}]* ${title}`];

  // Perlindungan ganda: nominal rupiah hanya boleh tampil jika kanal mengizinkan (FA & MGT).
  if (showAmount && typeof row.amount === "number" && Number.isFinite(row.amount) && row.amount > 0) {
    parts.push(`*(Rp ${formatNumber(Math.round(row.amount))})*`);
  }

  // Privasi mutlak: modul masukan tidak pernah menampilkan nama pelaku atau isi catatan.
  if (row.module !== "masukan" && row.actor_name?.trim()) {
    parts.push(`· _${row.actor_name.trim()}_`);
  }

  const lines = [parts.join(" ")];
  const rawNote = row.module === "masukan" ? "" : (row.note ?? "").trim();
  if (rawNote) {
    lines.push(`   ↳ _"${clipWords(compactIndonesianDates(rawNote), WA_NOTE_MAX)}"_`);
  }
  lines.push(`   🔗 ${fullLink(siteUrl, row.link)}`);
  return lines.join("\n");
}

// Pengaman lapis kedua di pemformat WA: bila dalam 1 batch divisi ada baris komentar bawaan
// sekaligus baris "Menyebut <Nama> di ..." untuk komentar yang sama (modul, pelaku, tautan, isi sama),
// gabungkan menjadi 1 baris rapi agar tidak pernah dobel di grup WA.
function mergeDuplicateMentionNotes(rows: WaOutboxRow[]): WaOutboxRow[] {
  const mentionRe = /^Menyebut\s+(.+?)\s+di\s+(?:Tugas|Proyek|Penjualan|Komunitas)(?::\s*|$)/i;
  const normNote = (s: string | null) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 120);
  const keyOf = (r: WaOutboxRow) =>
    `${r.module}|${(r.actor_name ?? "").trim().toLowerCase()}|${r.link}|${normNote(r.note)}`;

  const commentByKey = new Map<string, number>();
  const result: WaOutboxRow[] = [];

  for (const row of rows) {
    if (row.event_type === "note" && !mentionRe.test(row.title.trim())) {
      commentByKey.set(keyOf(row), result.length);
      result.push(row);
      continue;
    }

    const m = row.event_type === "note" ? row.title.trim().match(mentionRe) : null;
    if (m) {
      const k = keyOf(row);
      const existingIdx = commentByKey.get(k);
      if (existingIdx !== undefined) {
        const base = result[existingIdx];
        const names = m[1].trim();
        let nextTitle = base.title;
        if (/^Komentar tugas:\s*/i.test(nextTitle)) {
          nextTitle = `Komentar (tag ${names}): ${nextTitle.replace(/^Komentar tugas:\s*/i, "")}`;
        } else if (/^Komentar:\s*/i.test(nextTitle)) {
          nextTitle = `Komentar (tag ${names}): ${nextTitle.replace(/^Komentar:\s*/i, "")}`;
        } else if (!/\(tag /i.test(nextTitle)) {
          nextTitle = `(Tag ${names}) ${nextTitle}`;
        }
        result[existingIdx] = { ...base, title: nextTitle };
        continue;
      }
    }

    result.push(row);
  }

  return result;
}

export function formatWaDigestMessage(
  deptName: string,
  rows: WaOutboxRow[],
  showAmount: boolean,
  now: Date,
  siteUrl: string,
): string {
  const base = cleanSiteUrl(siteUrl);
  const stamp = `${formatDateTime(now.toISOString())} WIB`;
  const entries = groupOutboxRows(mergeDuplicateMentionNotes(rows));
  const shown = entries.slice(0, WA_MAX_ITEMS_PER_MESSAGE);
  const overflow = entries.length - shown.length;

  const header = `🔔 *Update Portal · ${deptName}*\n_${stamp}_`;
  const body = shown
    .map((entry, i) =>
      entry.kind === "task_group"
        ? formatTaskGroup(entry.items, i + 1, base)
        : formatItemLine(entry.row, i + 1, showAmount, base),
    )
    .join("\n\n");
  const footer =
    overflow > 0
      ? `\n\n_…dan ${overflow} aktivitas lainnya. Buka ${base} untuk melihat seluruhnya._`
      : "";

  return `${header}\n\n${body}${footer}`;
}

export function planWaBatches(
  rows: WaOutboxRow[],
  channels: Map<string, WaChannelRow>,
  deptNames: Map<string, string>,
  now: Date,
  siteUrl?: string,
): { batches: WaBatchMessage[]; skipIds: number[] } {
  const cutoffMs = now.getTime() - WA_WINDOW_MS;
  const skipIds: number[] = [];
  const grouped = new Map<string, WaOutboxRow[]>();

  for (const row of rows) {
    const createdMs = Date.parse(row.created_at);
    const ch = channels.get(row.dept_code);
    const groupId = ch?.group_id?.trim() ?? "";

    // Lewati antrean usang (> 24 jam) atau kanal yang sedang nonaktif / belum punya grup.
    if (Number.isNaN(createdMs) || createdMs < cutoffMs || !ch?.enabled || !groupId) {
      skipIds.push(row.id);
      continue;
    }

    const list = grouped.get(row.dept_code) ?? [];
    list.push(row);
    grouped.set(row.dept_code, list);
  }

  const base = cleanSiteUrl(siteUrl);
  const batches: WaBatchMessage[] = [];
  const deptOrder = [...grouped.keys()].sort((a, b) => a.localeCompare(b));

  for (const deptCode of deptOrder) {
    const list = grouped.get(deptCode)!;
    const ch = channels.get(deptCode)!;
    const deptName = deptNames.get(deptCode) ?? WA_DEPT_FALLBACK[deptCode] ?? deptCode;
    batches.push({
      deptCode,
      deptName,
      groupId: ch.group_id!.trim(),
      ids: list.map((r) => r.id),
      text: formatWaDigestMessage(deptName, list, ch.show_amount, now, base),
    });
  }

  return { batches, skipIds };
}
