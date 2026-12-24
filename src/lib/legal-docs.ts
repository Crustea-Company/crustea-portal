// Aturan bisnis murni (tanpa I/O) untuk modul Legal & Persuratan:
// - Penomoran Surat (format NNN/KODE/CRUSTEA/BULAN_ROMAWI/TAHUN)
// - Tracker Dokumen Legal (status kontrak, sisa hari, perlu tindakan, pemetaan folder Drive)
// - Parser tanggal Indonesia/Inggris dari Google Sheets

export type LetterTypeOption = {
  label: string;
  code: string;
};

// Daftar jenis & kode surat resmi Crustea (diurutkan A-Z untuk dropdown portal).
export const LETTER_TYPES: readonly LetterTypeOption[] = [
  { label: "Berita Acara Serah Terima (BAST)", code: "22" },
  { label: "MOU", code: "16" },
  { label: "Perjanjian Kerahasiaan (NDA)", code: "18" },
  { label: "Perjanjian Kerja (PK)", code: "14" },
  { label: "Perjanjian Kerja Sama", code: "17" },
  { label: "Sertifikat (SRT)", code: "10" },
  { label: "Surat Balasan (SB)", code: "11" },
  { label: "Surat Kategori Prosedur", code: "19" },
  { label: "Surat Keputusan (SK)", code: "01" },
  { label: "Surat Keterangan (SKet)", code: "09" },
  { label: "Surat Kuasa", code: "21" },
  { label: "Surat Mandat (SM)", code: "07" },
  { label: "Surat Pemberitahuan (SPb)", code: "04" },
  { label: "Surat Peminjaman (SPp)", code: "05" },
  { label: "Surat Penawaran (SPen)", code: "13" },
  { label: "Surat Pengantar (SPeng)", code: "15" },
  { label: "Surat Perintah Kerja (SPK)", code: "20" },
  { label: "Surat Permohonan (SPm)", code: "03" },
  { label: "Surat Pernyataan (SPn)", code: "06" },
  { label: "Surat Rekomendasi (SR)", code: "12" },
  { label: "Surat Tugas (ST)", code: "08" },
  { label: "Surat Undangan (SU)", code: "02" },
];

// Kategori dokumen legal (diurutkan A-Z untuk dropdown portal).
export const LEGAL_DOC_CATEGORIES = [
  "BAST",
  "Lainnya",
  "MOU",
  "NDA",
  "NDA Karyawan",
  "Perjanjian Kerja Sama",
  "PKWT",
  "PKWTT",
  "Surat Perintah Kerja",
] as const;

export const LEGAL_DOC_STAGES = ["Draf", "Review", "Efektif", "Dibatalkan"] as const;
export type LegalDocStage = (typeof LEGAL_DOC_STAGES)[number];

export const LEGAL_SIGNATURE_STATUSES = ["Belum", "Crustea", "Mitra", "Kedua Pihak"] as const;
export type LegalSignatureStatus = (typeof LEGAL_SIGNATURE_STATUSES)[number];

export type LegalDocScope = "hr" | "legal";

const ROMAN_MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"] as const;

export function monthToRoman(month1to12: number): string {
  return ROMAN_MONTHS[Math.max(0, Math.min(11, Math.floor(month1to12) - 1))] ?? "I";
}

/**
 * Susun nomor surat resmi Crustea: NNN/KODE/CRUSTEA/BULAN_ROMAWI/TAHUN
 * Contoh: (1, "14", "2026-01-19") -> "001/14/CRUSTEA/I/2026"
 */
export function formatLetterNumber(seqNo: number, typeCode: string, dateYmd: string): string {
  const padded = String(Math.max(1, Math.floor(seqNo))).padStart(3, "0");
  const code = typeCode.trim().padStart(2, "0");
  const m = dateYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const year = m ? m[1] : String(new Date().getFullYear());
  const monthNum = m ? Number(m[2]) : new Date().getMonth() + 1;
  return `${padded}/${code}/CRUSTEA/${monthToRoman(monthNum)}/${year}`;
}

export function resolveLetterTypeCode(letterType: string): string {
  const clean = letterType.trim().toLowerCase();
  const exact = LETTER_TYPES.find((t) => t.label.toLowerCase() === clean);
  if (exact) return exact.code;
  const partial = LETTER_TYPES.find(
    (t) => clean.includes(t.label.toLowerCase()) || t.label.toLowerCase().includes(clean),
  );
  return partial?.code ?? "00";
}

/**
 * Tentukan folder Drive tujuan berdasarkan kategori dokumen:
 * - PKWT, PKWTT, NDA Karyawan -> 'hr' ([Kontrak Kerja 2026 Updated])
 * - PKS, MOU, NDA Mitra, BAST, SPK, Lainnya -> 'legal' (PKS/MOU/NDA)
 */
export function defaultDocScopeForCategory(category: string): LegalDocScope {
  const c = category.trim().toLowerCase();
  if (c === "pkwt" || c === "pkwtt" || c === "nda karyawan" || c.includes("perjanjian kerja (pk)")) {
    return "hr";
  }
  return "legal";
}

/**
 * Pemetaan default dari kategori Tracker Dokumen Legal ke Jenis Surat di Penomoran Surat.
 */
export function defaultLetterTypeForLegalCategory(category: string): string {
  const c = category.trim().toLowerCase();
  if (c === "pkwt" || c === "pkwtt") return "Perjanjian Kerja (PK)";
  if (c === "nda" || c === "nda karyawan") return "Perjanjian Kerahasiaan (NDA)";
  if (c === "perjanjian kerja sama") return "Perjanjian Kerja Sama";
  if (c === "mou") return "MOU";
  if (c === "bast") return "Berita Acara Serah Terima (BAST)";
  if (c === "surat perintah kerja") return "Surat Perintah Kerja (SPK)";
  return "Surat Pemberitahuan (SPb)";
}

/**
 * Pemetaan balik dari Jenis Surat di Penomoran Surat ke Kategori Tracker Dokumen Legal.
 */
export function defaultLegalCategoryForLetterType(letterType: string): string {
  const t = letterType.trim().toLowerCase();
  if (t.includes("perjanjian kerja (pk)")) return "PKWT";
  if (t.includes("nda") || t.includes("kerahasiaan")) return "NDA";
  if (t.includes("perjanjian kerja sama")) return "Perjanjian Kerja Sama";
  if (t.includes("mou")) return "MOU";
  if (t.includes("bast") || t.includes("serah terima")) return "BAST";
  if (t.includes("spk") || t.includes("perintah kerja")) return "Surat Perintah Kerja";
  return "Lainnya";
}

export function isTrackableLetterType(letterType: string): boolean {
  const t = letterType.trim().toLowerCase();
  return (
    t.includes("perjanjian kerja") ||
    t.includes("nda") ||
    t.includes("kerahasiaan") ||
    t.includes("mou") ||
    t.includes("bast") ||
    t.includes("serah terima") ||
    t.includes("spk") ||
    t.includes("perintah kerja")
  );
}

export type LetterArchiveStatus = "Lengkap" | "Belum Ada Lampiran" | "Tujuan Kosong" | "Data Belum Lengkap";

export function computeLetterArchiveStatus(input: {
  subject: string | null | undefined;
  attachmentLabel: string | null | undefined;
  attachmentUrl: string | null | undefined;
}): { status: LetterArchiveStatus; actionNeeded: string } {
  const hasSubject = Boolean(input.subject?.trim());
  const hasAttachment = Boolean(input.attachmentUrl?.trim() || input.attachmentLabel?.trim());
  if (hasSubject && hasAttachment) return { status: "Lengkap", actionNeeded: "-" };
  if (!hasSubject && !hasAttachment) return { status: "Data Belum Lengkap", actionNeeded: "Lengkapi Tujuan & Lampiran" };
  if (!hasSubject) return { status: "Tujuan Kosong", actionNeeded: "Lengkapi Tujuan" };
  return { status: "Belum Ada Lampiran", actionNeeded: "Upload / Tautkan Lampiran" };
}

export type LegalContractStatus =
  | "Aktif"
  | "Warning <30 Hari"
  | "Expired"
  | "Belum Efektif"
  | "Dibatalkan"
  | "Tanggal Belum Diisi";

export function computeLegalDocStatus(
  input: {
    startDate: string | null;
    endDate: string | null;
    stage: LegalDocStage;
    signatureStatus: LegalSignatureStatus;
  },
  todayYmd: string,
): {
  status: LegalContractStatus;
  daysRemaining: number | null;
  remainingLabel: string;
  actionNeeded: string;
} {
  if (input.stage === "Dibatalkan") {
    return { status: "Dibatalkan", daysRemaining: null, remainingLabel: "-", actionNeeded: "-" };
  }

  let daysRemaining: number | null = null;
  if (input.endDate && /^\d{4}-\d{2}-\d{2}$/.test(input.endDate)) {
    const endMs = Date.parse(`${input.endDate}T00:00:00Z`);
    const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
    if (Number.isFinite(endMs) && Number.isFinite(todayMs)) {
      daysRemaining = Math.round((endMs - todayMs) / 86_400_000);
    }
  }

  let remainingLabel = "-";
  if (daysRemaining !== null) {
    if (daysRemaining < 0) {
      const absDays = Math.abs(daysRemaining);
      if (absDays >= 365) {
        const yrs = Math.floor(absDays / 365);
        const mos = Math.floor((absDays % 365) / 30);
        remainingLabel = mos > 0 ? `${yrs} Thn ${mos} Bln Lewat` : `${yrs} Thn Lewat`;
      } else if (absDays >= 30) {
        remainingLabel = `${Math.floor(absDays / 30)} Bln Lewat`;
      } else {
        remainingLabel = `${absDays} Hari Lewat`;
      }
    } else if (daysRemaining === 0) {
      remainingLabel = "Berakhir Hari Ini";
    } else if (daysRemaining < 30) {
      remainingLabel = `${daysRemaining} Hari`;
    } else if (daysRemaining < 365) {
      remainingLabel = `${Math.floor(daysRemaining / 30)} Bulan`;
    } else {
      const yrs = Math.floor(daysRemaining / 365);
      const mos = Math.floor((daysRemaining % 365) / 30);
      remainingLabel = mos > 0 ? `${yrs} Thn ${mos} Bln` : `${yrs} Tahun`;
    }
  }

  if (daysRemaining !== null && daysRemaining < 0) {
    const action =
      input.stage === "Draf" || input.stage === "Review"
        ? "Draf lewat tanggal"
        : "Expired: perpanjang/tutup";
    return { status: "Expired", daysRemaining, remainingLabel, actionNeeded: action };
  }

  if (!input.startDate && !input.endDate) {
    return {
      status: "Tanggal Belum Diisi",
      daysRemaining: null,
      remainingLabel: "-",
      actionNeeded: "Lengkapi data",
    };
  }

  if (input.stage === "Draf" || input.stage === "Review") {
    const action = input.signatureStatus !== "Kedua Pihak" ? "Cek tanda tangan" : "Finalisasi dokumen";
    return { status: "Belum Efektif", daysRemaining, remainingLabel, actionNeeded: action };
  }

  if (daysRemaining !== null && daysRemaining <= 30) {
    return {
      status: "Warning <30 Hari",
      daysRemaining,
      remainingLabel,
      actionNeeded: "Segera perpanjang/tutup",
    };
  }

  const sigAction = input.signatureStatus !== "Kedua Pihak" ? "Cek tanda tangan" : "-";
  return { status: "Aktif", daysRemaining, remainingLabel, actionNeeded: sigAction };
}

/**
 * Tambah durasi bulan ke tanggal mulai (YYYY-MM-DD) -> tanggal habis kontrak (H-1 atau tanggal sama).
 */
export function addMonthsToYmd(startYmd: string, months: number): string | null {
  const m = startYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m || !Number.isFinite(months) || months <= 0) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + Math.floor(months), Number(m[3]) - 1));
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12,
};

/**
 * Parse tanggal dari Google Sheets dalam berbagai format:
 * - "2026-01-19"
 * - "19 Jan 2026" / "1 Agu 2024" / "31 Des 2024" / "17 Dec 2026"
 * - "1/19/2026" (MM/DD/YYYY dari Sheets)
 */
export function parseSheetDateToYmd(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s || s === "-") return null;

  // YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }

  // DD Mon YYYY (mis. "19 Jan 2026", "1 Agu 2024", "31 Des 2024")
  const dmy = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmy) {
    const month = MONTH_MAP[dmy[2].toLowerCase()];
    if (month) {
      return `${dmy[3]}-${String(month).padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    }
  }

  // MM/DD/YYYY
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const a = Number(mdy[1]);
    const b = Number(mdy[2]);
    const year = mdy[3];
    if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
      return `${year}-${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`;
    }
  }

  return null;
}

const SHORT_ID_MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"] as const;

export function formatYmdForSheet(ymd: string | null | undefined): string {
  if (!ymd) return "";
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const monthName = SHORT_ID_MONTHS[Number(m[2]) - 1] ?? m[2];
  return `${Number(m[3])} ${monthName} ${m[1]}`;
}
