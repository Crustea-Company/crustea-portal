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

export function formatWaDigestMessage(
  deptName: string,
  rows: WaOutboxRow[],
  showAmount: boolean,
  now: Date,
  siteUrl: string,
): string {
  const base = cleanSiteUrl(siteUrl);
  const stamp = `${formatDateTime(now.toISOString())} WIB`;
  const shown = rows.slice(0, WA_MAX_ITEMS_PER_MESSAGE);
  const overflow = rows.length - shown.length;

  const header = `🔔 *Update Portal · ${deptName}*\n_${stamp}_`;
  const body = shown.map((r, i) => formatItemLine(r, i + 1, showAmount, base)).join("\n\n");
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
