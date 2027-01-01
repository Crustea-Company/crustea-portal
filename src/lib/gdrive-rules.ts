// Aturan bersama untuk unggahan file Google Drive (dipakai browser dan server).
// Tanpa dependensi Node.js agar aman diimpor oleh komponen "use client".

export const DRIVE_ROOT_FOLDER_NAME = "Crustea Portal";
export const DRIVE_MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB per file
export const DRIVE_MAX_FILES_PER_SECTION = 10;

export const DRIVE_MODULES = [
  "request",
  "shipment",
  "project_journal",
  "project_report",
  "work_log",
  "asset",
  "kpi",
  "leave",
  "sales_lead",
  "template",
  "dm_content",
  "field_survey",
  "after_sales_ticket",
] as const;

export type DriveModule = (typeof DRIVE_MODULES)[number];

export const DRIVE_MODULE_FOLDER: Record<DriveModule, string> = {
  request: "Pengajuan",
  shipment: "Pengiriman",
  project_journal: "Project Management",
  project_report: "Project Management",
  work_log: "Log Kerja",
  asset: "Aset",
  kpi: "KPI",
  leave: "Cuti & Izin",
  sales_lead: "Penjualan",
  template: "Template",
  dm_content: "Digital Marketing",
  field_survey: "Survei Lapangan",
  after_sales_ticket: "Tiket After Sales",
};

// Nama sub-folder kategori di bawah "Crustea Portal / Template / ..."
export const TEMPLATE_CATEGORY_FOLDER: Record<string, string> = {
  template_form: "Template & Form Kerja",
  legal_contract: "Surat, Kontrak & Legal",
  pitch_compro: "Pitch Deck & Company Profile",
  presentation: "Presentasi Program & Proyek",
  catalog_brochure: "Katalog & Brosur",
  branding_print: "Materi Cetak & Branding",
  social_poster: "Konten Medsos & Poster",
  report_strategy: "Laporan & Dokumen Strategi",
  other_verify: "Lainnya",
};

// Nama sub-folder per tahap pipeline di dalam "Penjualan / Tahun / [No. Lead - Nama Customer] / ..."
// Angka awal mengikuti urutan tahap pipeline agar rapi & kronologis di Google Drive.
export const SALES_DOC_FOLDER: Record<string, string> = {
  site_visit: "03-Site-Visit",
  quotation: "05-Quotation",
  contract: "08-Kontrak-Legal",
  won: "09-Closing-SO-PO",
  paid: "10-Pembayaran-Invoice",
  work_order: "11-Work-Order",
  installed: "12-Instalasi-BAST",
  feedback: "13-Feedback-Lainnya",
};

export const REQUEST_KIND_FOLDER: Record<string, string> = {
  reimburse: "Reimburse",
  payment: "Pembayaran",
  procurement: "Pengadaan",
  travel: "Perjalanan Dinas",
  commission: "Komisi",
  aqua_plan: "RAB Aquaculture",
  transfer: "Bukti Transfer",
};

const MONTH_ID = ["01-Jan", "02-Feb", "03-Mar", "04-Apr", "05-Mei", "06-Jun", "07-Jul", "08-Agu", "09-Sep", "10-Okt", "11-Nov", "12-Des"];

// Daftar tipe file yang diizinkan: Foto, Dokumen Kerja, dan Video pendek.
export const ALLOWED_MIME_TYPES = new Set([
  // Gambar / foto
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  // Dokumen kerja
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/csv",
  "text/plain",
  // Video pendek
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",
]);

export const ALLOWED_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "heic",
  "heif",
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "csv",
  "txt",
  "mp4",
  "mov",
  "webm",
  "3gp",
]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

// Nilai atribut accept="..." pada <input type="file">.
export const DRIVE_FILE_ACCEPT =
  "image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm,.3gp";

export function isDriveModule(value: string): value is DriveModule {
  return (DRIVE_MODULES as readonly string[]).includes(value);
}

export function extractExtension(filename: string): string {
  const clean = filename.trim().split(/[\\/]/).pop() ?? "";
  const dot = clean.lastIndexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return "";
  return clean.slice(dot + 1).toLowerCase();
}

export function resolveMimeType(filename: string, rawMime: string): string | null {
  const mime = rawMime.trim().toLowerCase().split(";")[0];
  if (mime && ALLOWED_MIME_TYPES.has(mime)) return mime;
  const ext = extractExtension(filename);
  if (ext && ALLOWED_EXTENSIONS.has(ext)) return EXT_TO_MIME[ext] ?? null;
  return null;
}

export function validateDriveFile(input: {
  name: string;
  size: number;
  type: string;
}): { ok: true; mimeType: string } | { ok: false; message: string } {
  if (!input.name.trim()) {
    return { ok: false, message: "Nama file tidak boleh kosong." };
  }
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return { ok: false, message: `File "${input.name}" kosong (0 byte).` };
  }
  if (input.size > DRIVE_MAX_FILE_BYTES) {
    return {
      ok: false,
      message: `Ukuran "${input.name}" (${formatBytesId(input.size)}) melebihi batas maksimal 25 MB. Perkecil file atau tempel sebagai link.`,
    };
  }
  const mimeType = resolveMimeType(input.name, input.type);
  if (!mimeType) {
    return {
      ok: false,
      message: `Jenis file "${input.name}" belum didukung. Gunakan foto, PDF, dokumen Office (Word/Excel/PPT/CSV), atau video pendek (MP4/MOV/WebM).`,
    };
  }
  return { ok: true, mimeType };
}

// Bersihkan nama folder atau nama file agar rapi di Google Drive dan aman dari karakter aneh.
export function sanitizeSegment(raw: string, fallback = "Lainnya", maxLen = 60): string {
  const cleaned = raw
    .replace(/[\r\n\t\\/:"*?<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .replace(/\.+$/, "")
    .trim();
  return cleaned || fallback;
}

export function buildDriveFileName(originalName: string, dateYmd: string): string {
  const ext = extractExtension(originalName);
  const baseRaw = ext ? originalName.slice(0, -(ext.length + 1)) : originalName;
  const base = sanitizeSegment(baseRaw, "lampiran", 70).replace(/\s+/g, "-");
  const prefix = /^\d{4}-\d{2}-\d{2}$/.test(dateYmd) ? `${dateYmd}_` : "";
  return ext ? `${prefix}${base}.${ext}` : `${prefix}${base}`;
}

// Susun path folder otomatis di bawah "Crustea Portal":
// - Pengajuan         : ["Pengajuan", "2026", "Reimburse"] (atau kategori pengajuan lain / "Bukti Transfer")
// - Pengiriman        : ["Pengiriman", "2026", "12-Des"]
// - Project Management: ["Project Management", "2026", "<Nama Proyek>"]
// - Log Kerja         : ["Log Kerja", "2026", "12-Des"]
// - Aset              : ["Aset", "2026"]
// - KPI               : ["KPI", "2026"]
export function buildFolderSegments(input: {
  module: DriveModule;
  dateYmd: string; // YYYY-MM-DD (WIB)
  sublabel?: string | null; // mis. kind pengajuan ("reimburse") atau nama proyek
  purpose?: string | null;
}): string[] {
  const year = /^\d{4}/.test(input.dateYmd) ? input.dateYmd.slice(0, 4) : String(new Date().getUTCFullYear());
  const monthIdx = /^\d{4}-\d{2}/.test(input.dateYmd) ? Number(input.dateYmd.slice(5, 7)) - 1 : new Date().getUTCMonth();
  const monthLabel = MONTH_ID[monthIdx] ?? "01-Jan";
  const root = DRIVE_MODULE_FOLDER[input.module];

  if (input.module === "request") {
    if (input.purpose === "transfer") return [root, year, REQUEST_KIND_FOLDER.transfer];
    const key = (input.sublabel ?? "").trim().toLowerCase();
    const cat = REQUEST_KIND_FOLDER[key] ?? (input.sublabel ? sanitizeSegment(input.sublabel) : "Umum");
    return [root, year, cat];
  }
  if (
    input.module === "shipment" ||
    input.module === "work_log" ||
    input.module === "leave" ||
    input.module === "dm_content" ||
    input.module === "field_survey"
  ) {
    return [root, year, monthLabel];
  }
  if (input.module === "project_journal" || input.module === "project_report") {
    const projectFolder = input.sublabel ? sanitizeSegment(input.sublabel, "Proyek", 50) : monthLabel;
    return [root, year, projectFolder];
  }
  if (input.module === "sales_lead") {
    const leadFolder = input.sublabel ? sanitizeSegment(input.sublabel, "Lead", 70) : monthLabel;
    // CL4-04: Gunakan tahun dari kode lead (mis. LD-2026-041) bila tersedia agar tidak tercampur ke tahun kalender berjalan.
    const leadYear = input.sublabel?.match(/\bLD-(20\d{2})\b/i)?.[1] ?? year;
    const purposeKey = (input.purpose ?? "").trim().toLowerCase();
    const stageFolder =
      SALES_DOC_FOLDER[purposeKey] ??
      (purposeKey ? sanitizeSegment(purposeKey, "13-Feedback-Lainnya", 40) : "13-Feedback-Lainnya");
    return [root, leadYear, leadFolder, stageFolder];
  }
  if (input.module === "after_sales_ticket") {
    const ticketFolder = input.sublabel ? sanitizeSegment(input.sublabel, "Tiket", 70) : monthLabel;
    return [root, year, ticketFolder];
  }
  if (input.module === "template") {
    const key = (input.sublabel ?? "").trim().toLowerCase();
    const catFolder =
      TEMPLATE_CATEGORY_FOLDER[key] ?? (input.sublabel ? sanitizeSegment(input.sublabel, "Umum", 50) : "Umum");
    return [root, catFolder];
  }
  return [root, year];
}

// Apakah file aman & nyaman dibuka inline di tab browser (gambar, PDF, video)?
export function canDisplayInline(mimeType: string): boolean {
  return (
    mimeType === "application/pdf" ||
    mimeType.startsWith("image/") ||
    mimeType.startsWith("video/")
  );
}

// Format ukuran byte dengan gaya Indonesia (titik ribuan & koma desimal).
export function formatBytesId(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "-";
  if (bytes >= 1024 * 1024 * 1024) {
    const gb = bytes / 1024 / 1024 / 1024;
    return `${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(gb)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    const mb = bytes / 1024 / 1024;
    return `${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(mb)} MB`;
  }
  if (bytes >= 1024) {
    return `${new Intl.NumberFormat("id-ID").format(Math.ceil(bytes / 1024))} KB`;
  }
  return `${new Intl.NumberFormat("id-ID").format(bytes)} B`;
}

// Persentase pemakaian kuota Google Drive dan level peringatannya.
export function quotaAlertLevel(usageBytes: number | null, limitBytes: number | null): {
  percent: number | null;
  level: "ok" | "warn" | "critical" | "unknown";
} {
  if (usageBytes === null || limitBytes === null || limitBytes <= 0) {
    return { percent: null, level: "unknown" };
  }
  const percent = Math.min(100, Math.round((usageBytes / limitBytes) * 1000) / 10);
  if (percent >= 90) return { percent, level: "critical" };
  if (percent >= 80) return { percent, level: "warn" };
  return { percent, level: "ok" };
}
