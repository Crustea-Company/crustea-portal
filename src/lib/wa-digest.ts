// Perencana & pemformat pesan ringkas WhatsApp per divisi (murni, tanpa akses database).
// Menggabungkan aktivitas dalam satu jendela 5 menit menjadi 1 pesan rapi per grup divisi
// supaya grup tidak kebanjiran dan nomor bot tetap aman dari pembatasan WhatsApp.

import { formatDateTime, formatNumber } from "./format";

export const WA_WINDOW_MS = 24 * 60 * 60 * 1000;
export const WA_MAX_ITEMS_PER_MESSAGE = 15;
export const WA_MAX_ATTEMPTS = 3;
export const DEFAULT_SITE_URL = "https://internal.crustea.id";

export type WaChannelRow = {
  dept_code: string;
  group_id: string | null;
  group_name: string | null;
  enabled: boolean;
  show_amount: boolean;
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
  const parts: string[] = [`${idx}. *[${mod}]* ${row.title}`];

  // Perlindungan ganda: nominal rupiah hanya boleh tampil jika kanal mengizinkan (FA & MGT).
  if (showAmount && typeof row.amount === "number" && Number.isFinite(row.amount) && row.amount > 0) {
    parts.push(`*(Rp ${formatNumber(Math.round(row.amount))})*`);
  }

  // Privasi mutlak: modul masukan tidak pernah menampilkan nama pelaku atau isi catatan.
  if (row.module !== "masukan" && row.actor_name?.trim()) {
    parts.push(`· oleh _${row.actor_name.trim()}_`);
  }

  const lines = [parts.join(" ")];
  const note = row.module === "masukan" ? "" : (row.note ?? "").trim();
  if (note) {
    lines.push(`   ↳ _"${note}"_`);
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
