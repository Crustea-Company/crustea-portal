// Ekspor 1 atau beberapa SOP / Prosedur ke file PDF A4 langsung di browser (memakai jspdf).
// Gaya dokumen resmi PT Eco Karya Teknologi (Crustea Indonesia):
// - Kop Surat resmi (/brand/kop-surat.png) dalam tampilan hitam-putih (grayscale)
// - Font sans-serif standar PDF (helvetica -> dirender sebagai Arial di Windows/Chrome/Adobe)
// - Skema warna ketat hitam-putih / skala abu-abu (mudah dibaca & siap cetak)
// - Mendukung penuh blok visual Crustea (crustea-flow, crustea-cards, crustea-tabs, crustea-checklist)
//   serta menyembunyikan catatan internal pengelola (crustea-internal).

import { formatDate } from "@/lib/format";
import { drawFlowchartPdf, estimateFlowchartHeight } from "@/lib/procedure-flowchart-pdf";
import { parseProcedureVisuals, type FlowStep, type VisualCard } from "@/lib/procedure-visuals";

export type ProcedurePdfDoc = {
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  dept_name?: string;
  summary?: string;
  body: string;
  revision?: number;
  updated_at?: string;
};

export type MdBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "paragraph"; text: string }
  | { type: "bullet"; text: string; indent?: number }
  | { type: "ordered"; marker: string; text: string; indent?: number }
  | { type: "quote"; text: string }
  | { type: "code"; lines: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" };

export type KopSuratImage = {
  dataUrl: string;
  aspect: number; // height / width
};

export type BuildProcedurePdfOptions = {
  kopSurat?: KopSuratImage | null;
  todayYmd?: string;
};

type JsPdfInstance = InstanceType<typeof import("jspdf").jsPDF>;
type Rgb = readonly [number, number, number];
type FontStyle = "normal" | "bold" | "italic" | "bolditalic";

const COMPANY = {
  name: "PT Eco Karya Teknologi",
  contactLine: "info@crustea.id | (+62) 82140773592 | crustea.id",
  address: "Jl. Sanggung Timur 1 No. 242, Jatingaleh, Candisari, Kota Semarang, 50254",
  tagline: "Advancing The Future of Sustainable Aquaculture",
};

const KOP_SURAT_URL = "/brand/kop-surat.png";

// Font standar PDF sans-serif (dirender sebagai Arial di Windows, Chrome, Edge, & Adobe Reader).
const FONT_SANS = "helvetica";
const FONT_MONO = "courier";

// Palet ketat hitam-putih / grayscale (tanpa warna aksen selain hitam, putih, & abu-abu).
const C_BLACK: Rgb = [0, 0, 0];
const C_DARK: Rgb = [32, 32, 32];
const C_MUTED: Rgb = [90, 90, 90];
const C_BORDER_STRONG: Rgb = [30, 30, 30];
const C_BORDER: Rgb = [120, 120, 120];
const C_RULE_LIGHT: Rgb = [185, 185, 185];
const C_FILL_HEAD: Rgb = [232, 232, 232];
const C_FILL_SUBHEAD: Rgb = [242, 242, 242];
const C_FILL_SOFT: Rgb = [247, 247, 247];
const C_FILL_ZEBRA: Rgb = [251, 251, 251];
const C_WHITE: Rgb = [255, 255, 255];

let cachedKopSuratPromise: Promise<KopSuratImage | null> | null = null;

/**
 * Normalisasi teks agar 100% aman bagi encoding WinAnsi font PDF standar.
 * Mengubah simbol Unicode umum (seperti →, ≤, ≥, −) ke padanan ASCII yang akurat
 * sehingga tidak pernah memicu bug spasi lebar UTF-16BE di jsPDF.
 */
export function sanitizePdfText(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/[\u00A0\u2009\u202F]/g, " ")
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, "")
    .replace(/\u2192|\u2794|\u279C/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u2194/g, "<->")
    .replace(/\u21D2/g, "=>")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\u2260/g, "!=")
    .replace(/\u2248/g, "~")
    .replace(/\u2212/g, "-")
    .replace(/[\u2713\u2714]/g, "[v]")
    .replace(/[\u2717\u2718]/g, "[x]")
    .replace(/\u2610/g, "[ ]")
    .replace(/\u2611/g, "[v]")
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Bersihkan sintaks inline Markdown agar terbaca rapi di PDF (bukan mentah ** atau []). */
export function stripInlineMarkdown(raw: string): string {
  const cleaned = raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => (alt.trim() ? `[Ilustrasi: ${alt.trim()}]` : ""))
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|\s)\*([^*]+)\*(?=\s|[.,;:!?)]|$)/g, "$1$2")
    .replace(/(^|\s)_([^_]+)_(?=\s|[.,;:!?)]|$)/g, "$1$2")
    .replace(/~~([^~]+)~~/g, "$1");
  return sanitizePdfText(cleaned);
}

/** Pecah teks Ringkasan 30 Detik menjadi daftar baris bersih tanpa menggabungkan kalimat berdempetan. */
export function parseSummaryLines(summary?: string | null): string[] {
  if (!summary) return [];
  return summary
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/^[-•*]\s+/, ""))
    .map((line) => stripInlineMarkdown(line))
    .filter(Boolean);
}

// ---------- Parser inline bold/italic untuk penataan teks kaya di PDF ----------

type InlineRun = {
  text: string;
  bold: boolean;
  italic: boolean;
};

type RichToken = {
  text: string;
  bold: boolean;
  italic: boolean;
  width: number;
};

type WrappedRichLine = {
  tokens: RichToken[];
};

function sanitizePreserveSpaces(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/[\u00A0\u2009\u202F]/g, " ")
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, "")
    .replace(/\u2192|\u2794|\u279C/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u2194/g, "<->")
    .replace(/\u21D2/g, "=>")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\u2260/g, "!=")
    .replace(/\u2248/g, "~")
    .replace(/\u2212/g, "-")
    .replace(/[\u2713\u2714]/g, "[v]")
    .replace(/[\u2717\u2718]/g, "[x]")
    .replace(/\u2610/g, "[ ]")
    .replace(/\u2611/g, "[v]")
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, "");
}

function parseItalicRuns(text: string, bold: boolean, defaultItalic: boolean): InlineRun[] {
  const runs: InlineRun[] = [];
  const regex = /(^|\s)(?:\*([^*\s](?:[^*]*?[^*\s])?)\*|_([^_\s](?:[^_]*?[^_\s])?)_)(?=\s|[.,;:!?)]|$)/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const prefixSpace = match[1] ?? "";
    const italicContent = match[2] ?? match[3] ?? "";
    const beforeEnd = match.index + prefixSpace.length;
    if (beforeEnd > last) {
      runs.push({ text: text.slice(last, beforeEnd), bold, italic: defaultItalic });
    }
    if (italicContent) {
      runs.push({ text: italicContent, bold, italic: true });
    }
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    runs.push({ text: text.slice(last), bold, italic: defaultItalic });
  }
  return runs;
}

function parseInlineRuns(raw: string, defaultItalic = false): InlineRun[] {
  const prepared = sanitizePreserveSpaces(
    raw
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => (alt.trim() ? `[Ilustrasi: ${alt.trim()}]` : ""))
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1"),
  )
    .replace(/\s+/g, " ")
    .trim();

  if (!prepared) return [];

  const runs: InlineRun[] = [];
  const boldRegex = /\*\*([^*]+)\*\*|__([^_]+)__/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = boldRegex.exec(prepared)) !== null) {
    if (match.index > last) {
      runs.push(...parseItalicRuns(prepared.slice(last, match.index), false, defaultItalic));
    }
    const boldContent = match[1] ?? match[2] ?? "";
    if (boldContent) {
      runs.push(...parseItalicRuns(boldContent, true, defaultItalic));
    }
    last = match.index + match[0].length;
  }

  if (last < prepared.length) {
    runs.push(...parseItalicRuns(prepared.slice(last), false, defaultItalic));
  }

  return runs.filter((r) => r.text.length > 0);
}

function styleOf(bold: boolean, italic: boolean): FontStyle {
  if (bold && italic) return "bolditalic";
  if (bold) return "bold";
  if (italic) return "italic";
  return "normal";
}

function wrapRichRuns(
  pdf: JsPdfInstance,
  runs: InlineRun[],
  maxWidth: number,
  fontSize: number,
): WrappedRichLine[] {
  // Beri kelonggaran 3% agar variasi metrik font Arial/Liberation Sans tidak pernah mepet margin kanan.
  const safeMaxW = Math.max(12, maxWidth * 0.97);
  const measure = (text: string, bold: boolean, italic: boolean) => {
    pdf.setFont(FONT_SANS, styleOf(bold, italic));
    pdf.setFontSize(fontSize);
    return pdf.getTextWidth(text);
  };

  // Pecah run menjadi bagian kata + spasi agar penggulungan baris akurat dan tidak memotong kata di tengah.
  const pieces: { text: string; isSpace: boolean; bold: boolean; italic: boolean }[] = [];
  for (const run of runs) {
    const parts = run.text.match(/\s+|\S+/g) ?? [];
    for (const part of parts) {
      pieces.push({ text: part, isSpace: /^\s+$/.test(part), bold: run.bold, italic: run.italic });
    }
  }

  const lines: WrappedRichLine[] = [];
  let curTokens: RichToken[] = [];
  let curW = 0;

  const pushLine = () => {
    // Buang spasi di akhir baris.
    while (curTokens.length > 0 && curTokens[curTokens.length - 1].text === " ") {
      curTokens.pop();
    }
    if (curTokens.length > 0) {
      lines.push({ tokens: curTokens });
    }
    curTokens = [];
    curW = 0;
  };

  for (const piece of pieces) {
    if (piece.isSpace) {
      if (curTokens.length === 0 || curTokens[curTokens.length - 1].text === " ") continue;
      const spaceW = measure(" ", piece.bold, piece.italic);
      if (curW + spaceW <= safeMaxW) {
        curTokens.push({ text: " ", bold: piece.bold, italic: piece.italic, width: spaceW });
        curW += spaceW;
      } else {
        pushLine();
      }
      continue;
    }

    const wordW = measure(piece.text, piece.bold, piece.italic);
    if (curW + wordW <= safeMaxW) {
      curTokens.push({ text: piece.text, bold: piece.bold, italic: piece.italic, width: wordW });
      curW += wordW;
      continue;
    }

    // Jika baris saat ini sudah berisi kata lain, pindahkan kata baru ke baris berikutnya.
    if (curTokens.length > 0) {
      pushLine();
    }

    if (wordW <= safeMaxW) {
      curTokens.push({ text: piece.text, bold: piece.bold, italic: piece.italic, width: wordW });
      curW = wordW;
    } else {
      // Kata tunggal lebih lebar dari batas kolom (mis. URL panjang): pecah per karakter agar tidak keluar margin.
      let chunk = "";
      let chunkW = 0;
      for (const ch of piece.text) {
        const chW = measure(ch, piece.bold, piece.italic);
        if (chunk && chunkW + chW > safeMaxW) {
          curTokens.push({ text: chunk, bold: piece.bold, italic: piece.italic, width: chunkW });
          pushLine();
          chunk = ch;
          chunkW = chW;
        } else {
          chunk += ch;
          chunkW += chW;
        }
      }
      if (chunk) {
        curTokens.push({ text: chunk, bold: piece.bold, italic: piece.italic, width: chunkW });
        curW = chunkW;
      }
    }
  }

  pushLine();
  return lines;
}

const WINANSI_MAP: Record<number, number> = {
  0x2026: 0x85, // …
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
};

function encodeWinAnsiPdfLiteral(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const byte = WINANSI_MAP[code] ?? (code <= 0xff ? code : 0x20);
    if (byte === 0x5c) out += "\\\\";
    else if (byte === 0x28) out += "\\(";
    else if (byte === 0x29) out += "\\)";
    else out += String.fromCharCode(byte);
  }
  return out;
}

function drawRichLine(
  pdf: JsPdfInstance,
  line: WrappedRichLine,
  x: number,
  y: number,
  fontSize: number,
  color: Rgb,
) {
  // Gabungkan token berurutan dengan gaya (bold/italic) sama agar ukuran PDF ringkas
  // dan hasil salin-tempel teks tetap mulus.
  const merged: { text: string; bold: boolean; italic: boolean }[] = [];
  let i = 0;
  while (i < line.tokens.length) {
    const first = line.tokens[i];
    let text = first.text;
    let j = i + 1;
    while (
      j < line.tokens.length &&
      line.tokens[j].bold === first.bold &&
      line.tokens[j].italic === first.italic
    ) {
      text += line.tokens[j].text;
      j += 1;
    }
    merged.push({ text, bold: first.bold, italic: first.italic });
    i = j;
  }

  if (merged.length === 0) return;

  if (merged.length === 1) {
    pdf.setTextColor(color[0], color[1], color[2]);
    pdf.setFontSize(fontSize);
    pdf.setFont(FONT_SANS, styleOf(merged[0].bold, merged[0].italic));
    pdf.text(merged[0].text, x, y);
    return;
  }

  // Untuk baris campuran normal/bold/italic, gunakan satu blok PDF BT...ET agar viewer
  // (Arial di Windows/Chrome/Adobe) memajukan kursor sesuai lebar glyph asli — bebas tabrakan spasi.
  const k = pdf.internal.scaleFactor;
  const pageH = pdf.internal.pageSize.getHeight();
  const xPt = (x * k).toFixed(4);
  const yPt = ((pageH - y) * k).toFixed(4);
  const gray = (color[0] / 255).toFixed(3);

  const writer = (pdf.internal as unknown as { write?: (cmd: string) => void }).write;
  if (typeof writer === "function") {
    const ops: string[] = ["BT", `${gray} g`, `${xPt} ${yPt} Td`];
    for (const seg of merged) {
      pdf.setFont(FONT_SANS, styleOf(seg.bold, seg.italic));
      const fontId = pdf.getFont().id;
      ops.push(`/${fontId} ${fontSize} Tf (${encodeWinAnsiPdfLiteral(seg.text)}) Tj`);
    }
    ops.push("ET");
    writer(ops.join("\n"));
    return;
  }

  // Fallback jika internal.write tidak tersedia.
  pdf.setTextColor(color[0], color[1], color[2]);
  pdf.setFontSize(fontSize);
  let cx = x;
  for (const seg of merged) {
    pdf.setFont(FONT_SANS, styleOf(seg.bold, seg.italic));
    pdf.text(seg.text, cx, y);
    cx += pdf.getTextWidth(seg.text);
  }
}

// ---------- Parser blok Markdown ----------

function splitTableRow(line: string, preserveInline: boolean): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed
    .split("|")
    .map((c) => (preserveInline ? sanitizePdfText(c) : stripInlineMarkdown(c)));
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(trimmed);
}

const SKIPPED_LEGACY_VISUAL_LANGS = new Set([
  "alur",
  "diagram",
  "visual",
  "flow",
  "steps",
  "langkah",
  "mermaid",
  "checklist",
  "tabel-peran",
]);

function parseBlocksInternal(markdown: string, preserveInline: boolean): MdBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let inCodeFence = false;
  let codeFenceLang = "";
  let codeLines: string[] = [];
  let i = 0;

  const cleanText = (s: string) => (preserveInline ? sanitizePdfText(s) : stripInlineMarkdown(s));

  const flushCode = () => {
    const lang = codeFenceLang.toLowerCase();
    if (codeLines.length > 0 && !SKIPPED_LEGACY_VISUAL_LANGS.has(lang)) {
      if (preserveInline) {
        const cleaned = codeLines.map((l) => sanitizePreserveSpaces(l).trimEnd());
        if (cleaned.some((l) => l.trim().length > 0)) {
          blocks.push({ type: "code", lines: cleaned });
        }
      } else {
        const text = stripInlineMarkdown(codeLines.join(" "));
        if (text) blocks.push({ type: "paragraph", text });
      }
    }
    codeLines = [];
    codeFenceLang = "";
  };

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (trimmed.startsWith("```")) {
      if (inCodeFence) {
        flushCode();
        inCodeFence = false;
      } else {
        inCodeFence = true;
        codeFenceLang = trimmed.slice(3).trim();
      }
      i += 1;
      continue;
    }

    if (inCodeFence) {
      codeLines.push(raw);
      i += 1;
      continue;
    }

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^([-*_]){3,}$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      const text = stripInlineMarkdown(headingMatch[2]);
      if (text) blocks.push({ type: "heading", level, text });
      i += 1;
      continue;
    }

    // Tabel Markdown (baris header diikuti baris pemisah ---|---)
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed, false);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(splitTableRow(lines[i], preserveInline));
        i += 1;
      }
      if (headers.length > 0) blocks.push({ type: "table", headers, rows });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteParts: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        const qText = cleanText(lines[i].trim().replace(/^>\s?/, ""));
        if (qText) quoteParts.push(qText);
        i += 1;
      }
      if (quoteParts.length > 0) blocks.push({ type: "quote", text: quoteParts.join(" ") });
      continue;
    }

    const leadingSpaces = raw.length - raw.trimStart().length;
    const indentLevel = leadingSpaces >= 2 ? 1 : 0;

    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      const text = cleanText(bulletMatch[1]);
      if (text) {
        blocks.push(indentLevel > 0 ? { type: "bullet", text, indent: indentLevel } : { type: "bullet", text });
      }
      i += 1;
      continue;
    }

    const orderedMatch = /^(\d+[.)])\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      const text = cleanText(orderedMatch[2]);
      if (text) {
        blocks.push(
          indentLevel > 0
            ? { type: "ordered", marker: orderedMatch[1], text, indent: indentLevel }
            : { type: "ordered", marker: orderedMatch[1], text },
        );
      }
      i += 1;
      continue;
    }

    // Paragraf biasa (gabungkan baris berurutan yang tidak kosong & bukan struktur khusus)
    const paraParts: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith(">") ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur) ||
        /^([-*_]){3,}$/.test(cur) ||
        (cur.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      const clean = cleanText(cur);
      if (clean) paraParts.push(clean);
      i += 1;
    }
    if (paraParts.length > 0) {
      blocks.push({ type: "paragraph", text: paraParts.join(" ") });
    }
  }

  if (inCodeFence) flushCode();
  return blocks;
}

/** Urai teks Markdown prosedur menjadi blok terstruktur untuk dirender ke PDF. */
export function parseMarkdownBlocks(markdown: string): MdBlock[] {
  return parseBlocksInternal(markdown, false);
}

export function buildProcedurePdfFilename(docs: ProcedurePdfDoc[], todayYmd?: string): string {
  if (docs.length === 1) {
    const d = docs[0];
    const base = [d.sop_code, d.title].filter(Boolean).join("-");
    const safe = base
      .replace(/[^\w\s-]+/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 64);
    return `${safe || "Prosedur-Crustea"}.pdf`;
  }
  const datePart = todayYmd ?? new Date().toISOString().slice(0, 10);
  return `Crustea-SOP-Terpilih-${datePart}.pdf`;
}

// ---------- Kop Surat resmi hitam-putih (grayscale) ----------

async function loadGrayscaleKopSurat(): Promise<KopSuratImage | null> {
  if (typeof window === "undefined") return null;
  if (cachedKopSuratPromise) return cachedKopSuratPromise;

  cachedKopSuratPromise = (async () => {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Gagal memuat kop surat"));
        el.src = KOP_SURAT_URL;
      });
      const w = img.naturalWidth || 1999;
      const h = img.naturalHeight || 225;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;

      // Ubah ke skala abu-abu kontras bersih agar logo & garis hijau tetap tajam di cetak hitam-putih.
      for (let i = 0; i < d.length; i += 4) {
        const rawGray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const gray = rawGray >= 248 ? 255 : Math.max(0, Math.round(rawGray * 0.86));
        d[i] = gray;
        d[i + 1] = gray;
        d[i + 2] = gray;
      }
      ctx.putImageData(imgData, 0, 0);
      return { dataUrl: canvas.toDataURL("image/png"), aspect: h / w };
    } catch {
      return null;
    }
  })();

  const result = await cachedKopSuratPromise;
  if (!result) cachedKopSuratPromise = null;
  return result;
}

function drawKopSurat(
  pdf: JsPdfInstance,
  kop: KopSuratImage | null,
  marginX: number,
  contentW: number,
  yStart: number,
): number {
  const rightX = marginX + contentW;
  let y = yStart;

  if (kop) {
    const imgH = Math.min(24, Math.max(15, contentW * kop.aspect));
    pdf.addImage(kop.dataUrl, "PNG", marginX, y, contentW, imgH);
    y += imgH + 3.2;
  } else {
    // Fallback teks hitam-putih persis sesuai Kop Surat resmi PT Eco Karya Teknologi
    pdf.setFont(FONT_SANS, "bold").setFontSize(11.5).setTextColor(...C_BLACK);
    pdf.text(COMPANY.name, rightX, y + 4, { align: "right" });
    pdf.setFont(FONT_SANS, "bold").setFontSize(8.8).setTextColor(...C_BLACK);
    pdf.text(COMPANY.contactLine, rightX, y + 8.3, { align: "right" });
    pdf.setFont(FONT_SANS, "normal").setFontSize(8.2).setTextColor(...C_DARK);
    pdf.text(COMPANY.address, rightX, y + 12.4, { align: "right" });
    pdf.setFont(FONT_SANS, "italic").setFontSize(7.8).setTextColor(...C_DARK);
    pdf.text(COMPANY.tagline, marginX + contentW / 2, y + 16.5, { align: "center" });
    y += 19.5;
  }

  // Garis pemisah resmi hitam tunggal yang bersih di bawah kop surat
  pdf.setDrawColor(...C_BLACK).setLineWidth(0.45).line(marginX, y, rightX, y);
  return y + 6.5;
}

// ---------- Perhitungan lebar kolom tabel proporsional ----------

function computeTableColumnWidths(
  pdf: JsPdfInstance,
  headers: string[],
  rows: string[][],
  totalWidth: number,
  fontSize: number,
): number[] {
  const colCount = Math.max(1, headers.length, ...rows.map((r) => r.length));
  if (colCount === 1) return [totalWidth];

  pdf.setFont(FONT_SANS, "normal");
  pdf.setFontSize(fontSize);

  const rawWeights: number[] = [];
  for (let c = 0; c < colCount; c += 1) {
    const hText = stripInlineMarkdown(headers[c] ?? "");
    let maxW = pdf.getTextWidth(hText) + 6;
    for (const row of rows) {
      const cellText = stripInlineMarkdown(row[c] ?? "");
      const w = pdf.getTextWidth(cellText) + 5;
      if (w > maxW) maxW = w;
    }
    // Redam kolom sangat panjang agar tidak memakan ruang kolom pendek secara ekstrem.
    rawWeights.push(Math.min(Math.max(maxW, 14), totalWidth * 0.65));
  }

  const minColW = Math.min(18, totalWidth / colCount);
  const sumW = rawWeights.reduce((a, b) => a + b, 0) || 1;
  const widths = rawWeights.map((w) => Math.max(minColW, (w / sumW) * totalWidth));

  // Sesuaikan total lebar agar persis sama dengan totalWidth.
  const actualSum = widths.reduce((a, b) => a + b, 0);
  if (actualSum > 0) {
    const scale = totalWidth / actualSum;
    for (let c = 0; c < colCount; c += 1) {
      widths[c] *= scale;
    }
  }
  return widths;
}

function truncateToWidth(pdf: JsPdfInstance, text: string, maxWidth: number): string {
  if (pdf.getTextWidth(text) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 3 && pdf.getTextWidth(`${cut}...`) > maxWidth) {
    cut = cut.slice(0, -1).trimEnd();
  }
  return `${cut}...`;
}

// ---------- Mesin pembuat PDF prosedur ----------

type RunningHeaderInfo = {
  leftLabel: string;
  rightLabel: string;
};

/** Bangun instance jsPDF A4 hitam-putih resmi untuk 1 atau beberapa SOP. */
export async function buildProceduresPdfDocument(
  docs: ProcedurePdfDoc[],
  options: BuildProcedurePdfOptions = {},
): Promise<{ pdf: JsPdfInstance; filename: string }> {
  if (docs.length === 0) throw new Error("Pilih minimal 1 SOP untuk diekspor.");

  const { jsPDF } = await import("jspdf");
  const kop = options.kopSurat !== undefined ? options.kopSurat : await loadGrayscaleKopSurat();
  const pdf = new jsPDF({ unit: "mm", format: "a4" });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 18;
  const marginTopFirst = 11;
  const marginTopCont = 20;
  const marginBottom = 18;
  const maxY = pageH - marginBottom;
  const contentW = pageW - marginX * 2;
  const rightX = marginX + contentW;

  let y = marginTopFirst;
  let runningHeader: RunningHeaderInfo | null = null;

  const drawRunningHeader = () => {
    if (!runningHeader) return;
    pdf.setFont(FONT_SANS, "normal").setFontSize(8).setTextColor(...C_MUTED);
    const leftText = truncateToWidth(pdf, runningHeader.leftLabel, contentW - 42);
    pdf.text(leftText, marginX, 11.5);
    if (runningHeader.rightLabel) {
      pdf.text(runningHeader.rightLabel, rightX, 11.5, { align: "right" });
    }
    pdf.setDrawColor(...C_RULE_LIGHT).setLineWidth(0.2).line(marginX, 13.5, rightX, 13.5);
  };

  const addContinuationPage = () => {
    pdf.addPage();
    drawRunningHeader();
    y = marginTopCont;
  };

  const ensureSpace = (neededMm: number): boolean => {
    if (y + neededMm > maxY) {
      addContinuationPage();
      return true;
    }
    return false;
  };

  // Helper gambar teks kaya (mendukung **bold** & *italic*) dengan pemotongan halaman per baris yang aman.
  const drawRichParagraph = (
    rawText: string,
    opts: {
      x: number;
      width: number;
      fontSize: number;
      lineH: number;
      color?: Rgb;
      italic?: boolean;
      gapAfter?: number;
      leftBarX?: number;
      leftBarW?: number;
      leftBarColor?: Rgb;
      bgFill?: { x: number; w: number; color: Rgb; padTop?: number; padBottom?: number };
    },
  ) => {
    const runs = parseInlineRuns(rawText, Boolean(opts.italic));
    if (runs.length === 0) return;
    const lines = wrapRichRuns(pdf, runs, opts.width, opts.fontSize);
    if (lines.length === 0) return;

    const color = opts.color ?? C_BLACK;
    for (let idx = 0; idx < lines.length; idx += 1) {
      ensureSpace(opts.lineH + 0.5);
      if (opts.bgFill) {
        const extraTop = idx === 0 ? (opts.bgFill.padTop ?? 0) : 0;
        const extraBot = idx === lines.length - 1 ? (opts.bgFill.padBottom ?? 0) : 0;
        pdf.setFillColor(...opts.bgFill.color);
        pdf.rect(opts.bgFill.x, y - opts.lineH + 1.2 - extraTop, opts.bgFill.w, opts.lineH + extraTop + extraBot, "F");
      }
      if (opts.leftBarX !== undefined) {
        pdf.setFillColor(...(opts.leftBarColor ?? C_BLACK));
        pdf.rect(opts.leftBarX, y - opts.lineH + 1.2, opts.leftBarW ?? 0.9, opts.lineH + 0.2, "F");
      }
      drawRichLine(pdf, lines[idx], opts.x, y, opts.fontSize, color);
      y += opts.lineH;
    }
    if (opts.gapAfter) y += opts.gapAfter;
  };

  // Renderer blok Markdown (bisa dipakai di isi utama maupun di dalam blok visual dengan area x & width khusus).
  const renderBlocks = (
    blocks: MdBlock[],
    area: {
      x: number;
      width: number;
      fontSize?: number;
      lineH?: number;
      leftBarX?: number;
      leftBarColor?: Rgb;
      followedByVisual?: boolean;
      nextVisualReserveMm?: number;
    },
  ) => {
    const baseFont = area.fontSize ?? 9.8;
    const baseLineH = area.lineH ?? 4.9;

    const drawSideBar = (topY: number, height: number) => {
      if (area.leftBarX === undefined || height <= 0) return;
      pdf.setFillColor(...(area.leftBarColor ?? C_BORDER));
      pdf.rect(area.leftBarX, topY, 0.8, height, "F");
    };

    for (let blockIdx = 0; blockIdx < blocks.length; blockIdx += 1) {
      const block = blocks[blockIdx];
      const nextBlock = blocks[blockIdx + 1];
      if (block.type === "hr") {
        ensureSpace(6);
        y += 1.5;
        pdf.setDrawColor(...C_RULE_LIGHT).setLineWidth(0.25).line(area.x, y, area.x + area.width, y);
        y += 4;
        continue;
      }

      if (block.type === "heading") {
        const size =
          block.level === 1 ? 12 : block.level === 2 ? 11 : block.level === 3 ? 10.2 : 9.8;
        const lineH = block.level <= 2 ? 5.6 : 5;
        const topGap = block.level <= 2 ? 4.5 : 3;
        pdf.setFont(FONT_SANS, "bold").setFontSize(size);
        const wrapped = pdf.splitTextToSize(block.text, area.width) as string[];
        // Orphan protection: jaga agar judul tidak tertinggal sendirian sebelum tabel, kutipan, atau blok visual.
        const followReserve =
          nextBlock?.type === "table"
            ? 38
            : nextBlock?.type === "quote" || nextBlock?.type === "code"
              ? 24
              : !nextBlock && area.followedByVisual
                ? Math.min(maxY - marginTopCont - 15, area.nextVisualReserveMm ?? 34)
                : 14;
        ensureSpace(topGap + wrapped.length * lineH + followReserve);
        y += topGap;

        pdf.setFont(FONT_SANS, "bold").setFontSize(size).setTextColor(...C_BLACK);
        for (const line of wrapped) {
          pdf.text(line, area.x, y);
          y += lineH;
        }
        if (block.level <= 2) {
          pdf.setDrawColor(...C_BLACK).setLineWidth(0.3).line(area.x, y - 2.6, area.x + area.width, y - 2.6);
          y += 1.8;
        } else {
          y += 0.8;
        }
        continue;
      }

      if (block.type === "paragraph") {
        drawRichParagraph(block.text, {
          x: area.x,
          width: area.width,
          fontSize: baseFont,
          lineH: baseLineH,
          color: C_BLACK,
          gapAfter: 2.4,
          leftBarX: area.leftBarX,
          leftBarW: 0.8,
          leftBarColor: area.leftBarColor,
        });
        continue;
      }

      if (block.type === "bullet") {
        const levelIndent = (block.indent ?? 0) * 5;
        const bulletOffset = 4.5;
        const textX = area.x + levelIndent + bulletOffset;
        const textW = Math.max(20, area.width - levelIndent - bulletOffset);
        const runs = parseInlineRuns(block.text, false);
        const lines = wrapRichRuns(pdf, runs, textW, baseFont);
        if (lines.length === 0) continue;

        const marker = (block.indent ?? 0) > 0 ? "-" : "•";
        for (let idx = 0; idx < lines.length; idx += 1) {
          ensureSpace(baseLineH + 0.5);
          if (area.leftBarX !== undefined) drawSideBar(y - baseLineH + 1.2, baseLineH + 0.3);
          if (idx === 0) {
            pdf.setFont(FONT_SANS, "bold").setFontSize(baseFont).setTextColor(...C_BLACK);
            pdf.text(marker, area.x + levelIndent + 1.2, y);
          }
          drawRichLine(pdf, lines[idx], textX, y, baseFont, C_BLACK);
          y += baseLineH;
        }
        y += 1.2;
        continue;
      }

      if (block.type === "ordered") {
        const levelIndent = (block.indent ?? 0) * 5;
        pdf.setFont(FONT_SANS, "bold").setFontSize(baseFont);
        const markerW = Math.max(6, pdf.getTextWidth(block.marker) + 2);
        const textX = area.x + levelIndent + markerW;
        const textW = Math.max(20, area.width - levelIndent - markerW);
        const runs = parseInlineRuns(block.text, false);
        const lines = wrapRichRuns(pdf, runs, textW, baseFont);
        if (lines.length === 0) continue;

        for (let idx = 0; idx < lines.length; idx += 1) {
          ensureSpace(baseLineH + 0.5);
          if (area.leftBarX !== undefined) drawSideBar(y - baseLineH + 1.2, baseLineH + 0.3);
          if (idx === 0) {
            pdf.setFont(FONT_SANS, "bold").setFontSize(baseFont).setTextColor(...C_BLACK);
            pdf.text(block.marker, area.x + levelIndent, y);
          }
          drawRichLine(pdf, lines[idx], textX, y, baseFont, C_BLACK);
          y += baseLineH;
        }
        y += 1.2;
        continue;
      }

      if (block.type === "quote") {
        const qFont = Math.max(8.8, baseFont - 0.5);
        const qLineH = Math.max(4.4, baseLineH - 0.3);
        const padX = 4.5;
        const padY = 2.8;
        const runs = parseInlineRuns(block.text, true);
        const lines = wrapRichRuns(pdf, runs, area.width - padX * 2, qFont);
        if (lines.length === 0) continue;

        const fullH = lines.length * qLineH + padY * 2;
        if (fullH <= maxY - marginTopCont) {
          ensureSpace(fullH + 2.5);
          const boxTop = y - 3.2;
          pdf.setFillColor(...C_FILL_SOFT);
          pdf.rect(area.x, boxTop, area.width, fullH, "F");
          pdf.setFillColor(...C_BLACK);
          pdf.rect(area.x, boxTop, 1.1, fullH, "F");
          let qy = boxTop + padY + qLineH * 0.72;
          for (const line of lines) {
            drawRichLine(pdf, line, area.x + padX, qy, qFont, C_DARK);
            qy += qLineH;
          }
          y = boxTop + fullH + 4.8;
        } else {
          // Kutipan sangat panjang: alirkan per baris dengan latar & garis kiri agar tetap rapi lintas halaman.
          drawRichParagraph(block.text, {
            x: area.x + padX,
            width: area.width - padX * 2,
            fontSize: qFont,
            lineH: qLineH,
            color: C_DARK,
            italic: true,
            gapAfter: 2.5,
            leftBarX: area.x,
            leftBarW: 1.1,
            leftBarColor: C_BLACK,
            bgFill: { x: area.x, w: area.width, color: C_FILL_SOFT, padTop: 1.2, padBottom: 1.2 },
          });
        }
        continue;
      }

      if (block.type === "code") {
        const cFont = 8.4;
        const cLineH = 4.1;
        pdf.setFont(FONT_MONO, "normal").setFontSize(cFont);
        const wrappedCode: string[] = [];
        for (const rawLine of block.lines) {
          const split = pdf.splitTextToSize(rawLine || " ", area.width - 6) as string[];
          wrappedCode.push(...split);
        }
        if (wrappedCode.length === 0) continue;

        const padY = 2.4;
        const totalH = wrappedCode.length * cLineH + padY * 2;
        if (totalH <= maxY - marginTopCont) {
          ensureSpace(totalH + 2.5);
          const boxTop = y - 3;
          pdf.setFillColor(...C_FILL_SOFT);
          pdf.setDrawColor(...C_BORDER);
          pdf.setLineWidth(0.2);
          pdf.rect(area.x, boxTop, area.width, totalH, "FD");
          pdf.setFont(FONT_MONO, "normal").setFontSize(cFont).setTextColor(...C_DARK);
          let cy = boxTop + padY + 2.9;
          for (const line of wrappedCode) {
            pdf.text(line, area.x + 3, cy);
            cy += cLineH;
          }
          y = boxTop + totalH + 4.5;
        } else {
          for (const line of wrappedCode) {
            ensureSpace(cLineH + 0.5);
            pdf.setFont(FONT_MONO, "normal").setFontSize(cFont).setTextColor(...C_DARK);
            pdf.text(line, area.x + 2, y);
            y += cLineH;
          }
          y += 2;
        }
        continue;
      }

      if (block.type === "table") {
        const colCount = Math.max(1, block.headers.length, ...block.rows.map((r) => r.length));
        const tFont = 8.6;
        const tLineH = 4.1;
        const padX = 2.2;
        const padY = 2;
        const colWidths = computeTableColumnWidths(pdf, block.headers, block.rows, area.width, tFont);

        const prepareRow = (cells: string[], isHeader: boolean) => {
          const wrappedCells: WrappedRichLine[][] = [];
          for (let c = 0; c < colCount; c += 1) {
            const rawCell = cells[c] ?? "";
            const runs = isHeader
              ? [{ text: stripInlineMarkdown(rawCell), bold: true, italic: false }]
              : parseInlineRuns(rawCell, false);
            wrappedCells.push(wrapRichRuns(pdf, runs, Math.max(8, colWidths[c] - padX * 2), tFont));
          }
          const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
          const rowH = maxLines * tLineH + padY * 2;
          return { wrappedCells, rowH };
        };

        const headerPrep = prepareRow(block.headers, true);

        const drawPreparedRow = (
          prep: { wrappedCells: WrappedRichLine[][]; rowH: number },
          isHeader: boolean,
          rowIdx: number,
        ) => {
          const topY = y;
          if (isHeader) {
            pdf.setFillColor(...C_FILL_HEAD);
            pdf.rect(area.x, topY, area.width, prep.rowH, "F");
          } else if (rowIdx % 2 === 1) {
            pdf.setFillColor(...C_FILL_ZEBRA);
            pdf.rect(area.x, topY, area.width, prep.rowH, "F");
          }

          pdf.setDrawColor(...(isHeader ? C_BORDER_STRONG : C_BORDER));
          pdf.setLineWidth(isHeader ? 0.3 : 0.2);
          pdf.rect(area.x, topY, area.width, prep.rowH, "S");

          let cx = area.x;
          for (let c = 0; c < colCount; c += 1) {
            if (c > 0) {
              pdf.setDrawColor(...(isHeader ? C_BORDER_STRONG : C_BORDER));
              pdf.setLineWidth(0.2);
              pdf.line(cx, topY, cx, topY + prep.rowH);
            }
            const cellLines = prep.wrappedCells[c];
            let cy = topY + padY + tLineH * 0.75;
            for (const line of cellLines) {
              drawRichLine(pdf, line, cx + padX, cy, tFont, C_BLACK);
              cy += tLineH;
            }
            cx += colWidths[c];
          }
          y += prep.rowH;
        };

        // Pastikan minimal header + 1 baris pertama muat bersama agar header tidak terpisah sendiri.
        const firstRowH = block.rows.length > 0 ? prepareRow(block.rows[0], false).rowH : 8;
        ensureSpace(Math.min(headerPrep.rowH + firstRowH + 2, 42));
        y -= 1.5;
        drawPreparedRow(headerPrep, true, -1);

        for (let rIdx = 0; rIdx < block.rows.length; rIdx += 1) {
          const rowPrep = prepareRow(block.rows[rIdx], false);
          if (y + rowPrep.rowH > maxY) {
            addContinuationPage();
            drawPreparedRow(headerPrep, true, -1);
          }
          drawPreparedRow(rowPrep, false, rIdx);
        }
        y += 5;
      }
    }
  };

  // Renderer kartu visual (crustea-cards) dalam tampilan hitam-putih rapi.
  const renderVisualCard = (card: VisualCard) => {
    const titleText = stripInlineMarkdown(card.title);
    const badgeText = stripInlineMarkdown(card.badge);
    const metaParts = [
      card.pics.length > 0 ? `**PIC:** ${card.pics.map(stripInlineMarkdown).join(", ")}` : "",
      card.sla ? `**SLA:** ${sanitizePdfText(card.sla)}` : "",
    ].filter(Boolean);

    const cardPadX = 4;
    const innerX = marginX + cardPadX + 1;
    const innerW = contentW - cardPadX * 2 - 1;

    // Hitung tinggi header kartu agar selalu utuh bersama baris isi pertama.
    pdf.setFont(FONT_SANS, "bold").setFontSize(8);
    const badgeW = badgeText ? pdf.getTextWidth(badgeText) + 5 : 0;
    pdf.setFont(FONT_SANS, "bold").setFontSize(9.8);
    const titleMaxW = Math.max(30, innerW - (badgeW > 0 ? badgeW + 3 : 0));
    const titleLines = pdf.splitTextToSize(titleText, titleMaxW) as string[];
    const headH = Math.max(7.2, titleLines.length * 4.5 + 3.4);

    ensureSpace(headH + 14);
    const boxTop = y - 3;

    // Bar header kartu abu-abu terang dengan strip hitam di sisi kiri
    pdf.setFillColor(...C_FILL_SUBHEAD);
    pdf.setDrawColor(...C_BORDER);
    pdf.setLineWidth(0.25);
    pdf.rect(marginX, boxTop, contentW, headH, "FD");
    pdf.setFillColor(...C_BLACK);
    pdf.rect(marginX, boxTop, 1.3, headH, "F");

    let tx = innerX;
    if (badgeText) {
      // Tag badge hitam pekat teks putih (sangat tegas & tetap 100% hitam-putih)
      pdf.setFillColor(...C_BLACK);
      pdf.roundedRect(tx, boxTop + 1.4, badgeW, 4.6, 0.8, 0.8, "F");
      pdf.setFont(FONT_SANS, "bold").setFontSize(7.6).setTextColor(...C_WHITE);
      pdf.text(badgeText, tx + 2.5, boxTop + 4.7);
      tx += badgeW + 2.8;
    }

    pdf.setFont(FONT_SANS, "bold").setFontSize(9.8).setTextColor(...C_BLACK);
    let ty = boxTop + 4.9;
    for (const line of titleLines) {
      pdf.text(line, tx, ty);
      ty += 4.5;
    }

    y = boxTop + headH + 4.2;

    if (metaParts.length > 0) {
      drawRichParagraph(metaParts.join("   |   "), {
        x: innerX,
        width: innerW,
        fontSize: 8.6,
        lineH: 4.3,
        color: C_DARK,
        gapAfter: 1.6,
        leftBarX: marginX,
        leftBarW: 1.3,
        leftBarColor: C_BLACK,
      });
    }

    if (card.body.trim()) {
      const bodyBlocks = parseBlocksInternal(card.body, true);
      renderBlocks(bodyBlocks, {
        x: innerX,
        width: innerW,
        fontSize: 9.4,
        lineH: 4.7,
        leftBarX: marginX,
        leftBarColor: C_BLACK,
      });
    }

    // Garis bawah tipis penutup kartu agar batas antar kartu sangat jelas
    pdf.setDrawColor(...C_RULE_LIGHT).setLineWidth(0.2).line(marginX, y - 1.5, rightX, y - 1.5);
    y += 3.5;
  };

  // Renderer 1 tahap alur kerja (crustea-flow) hitam-putih.
  const renderFlowStep = (step: FlowStep, idx: number) => {
    const cleanTitle = stripInlineMarkdown(step.title);
    const stepHeading = /^(?:\d+[a-z]?|\+)[.)]\s*/i.test(cleanTitle) ? cleanTitle : `${idx + 1}. ${cleanTitle}`;
    const statusLabel = step.status === "berlaku" ? "BERLAKU" : step.status === "usulan" ? "USULAN" : "";

    const innerX = marginX + 4.5;
    const innerW = contentW - 8;

    pdf.setFont(FONT_SANS, "bold").setFontSize(7.6);
    const statusW = statusLabel ? pdf.getTextWidth(statusLabel) + 5 : 0;
    pdf.setFont(FONT_SANS, "bold").setFontSize(9.8);
    const headingLines = pdf.splitTextToSize(stepHeading, Math.max(30, innerW - statusW - 3)) as string[];
    const headH = Math.max(7.2, headingLines.length * 4.5 + 3.2);

    ensureSpace(headH + 15);
    const boxTop = y - 3;

    pdf.setFillColor(...C_FILL_HEAD);
    pdf.setDrawColor(...C_BORDER_STRONG);
    pdf.setLineWidth(0.25);
    pdf.rect(marginX, boxTop, contentW, headH, "FD");

    pdf.setFont(FONT_SANS, "bold").setFontSize(9.8).setTextColor(...C_BLACK);
    let ty = boxTop + 4.9;
    for (const line of headingLines) {
      pdf.text(line, innerX - 1, ty);
      ty += 4.5;
    }

    if (statusLabel) {
      const sx = rightX - statusW - 2.5;
      pdf.setFillColor(...C_WHITE);
      pdf.setDrawColor(...C_BLACK);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(sx, boxTop + 1.4, statusW, 4.5, 0.7, 0.7, "FD");
      pdf.setFont(FONT_SANS, "bold").setFontSize(7.4).setTextColor(...C_BLACK);
      pdf.text(statusLabel, sx + statusW / 2, boxTop + 4.6, { align: "center" });
    }

    y = boxTop + headH + 4.2;

    const metaParts = [
      step.pics.length > 0 ? `**PIC:** ${step.pics.map(stripInlineMarkdown).join(", ")}` : "",
      step.sla ? `**SLA:** ${sanitizePdfText(step.sla)}` : "",
      step.output ? `**Output:** ${sanitizePdfText(step.output)}` : "",
    ].filter(Boolean);

    if (metaParts.length > 0) {
      drawRichParagraph(metaParts.join("   |   "), {
        x: innerX,
        width: innerW,
        fontSize: 8.6,
        lineH: 4.3,
        color: C_DARK,
        gapAfter: 1.8,
        leftBarX: marginX,
        leftBarW: 0.9,
        leftBarColor: C_BORDER_STRONG,
      });
    }

    if (step.body.trim()) {
      const bodyBlocks = parseBlocksInternal(step.body, true);
      renderBlocks(bodyBlocks, {
        x: innerX,
        width: innerW,
        fontSize: 9.4,
        lineH: 4.7,
        leftBarX: marginX,
        leftBarColor: C_BORDER_STRONG,
      });
    }

    pdf.setDrawColor(...C_RULE_LIGHT).setLineWidth(0.2).line(marginX, y - 1.5, rightX, y - 1.5);
    y += 3.5;
  };

  // ---------- Halaman Daftar Isi jika mengekspor lebih dari 1 SOP ----------
  type TocStamp = { tocPage: number; y: number; docIndex: number };
  const tocStamps: TocStamp[] = [];
  const docStartPages: number[] = [];
  const exportDateStr = formatDate(options.todayYmd ?? new Date().toISOString().slice(0, 10));

  if (docs.length > 1) {
    runningHeader = {
      leftLabel: "Kumpulan Prosedur & SOP — Daftar Isi",
      rightLabel: COMPANY.name,
    };
    y = drawKopSurat(pdf, kop, marginX, contentW, marginTopFirst);

    pdf.setFont(FONT_SANS, "bold").setFontSize(13.5).setTextColor(...C_BLACK);
    pdf.text("KUMPULAN PROSEDUR & STANDAR OPERASIONAL", marginX + contentW / 2, y, { align: "center" });
    y += 5.5;
    pdf.setFont(FONT_SANS, "normal").setFontSize(9).setTextColor(...C_DARK);
    pdf.text(
      `Jumlah Dokumen: ${docs.length} Prosedur   |   Tanggal Ekspor: ${exportDateStr}`,
      marginX + contentW / 2,
      y,
      { align: "center" },
    );
    y += 6.5;

    pdf.setFont(FONT_SANS, "bold").setFontSize(10.5).setTextColor(...C_BLACK);
    pdf.text("Daftar Isi", marginX, y);
    y += 3;

    // Tabel Daftar Isi hitam-putih
    const colW = [11, 29, contentW - 11 - 29 - 24 - 14, 24, 14]; // No | Kode | Judul | Dept | Hal
    const drawTocHeader = () => {
      const h = 7;
      pdf.setFillColor(...C_FILL_HEAD);
      pdf.setDrawColor(...C_BORDER_STRONG);
      pdf.setLineWidth(0.3);
      pdf.rect(marginX, y, contentW, h, "FD");
      const labels = ["No.", "Kode", "Judul Prosedur", "Dept.", "Hal."];
      let cx = marginX;
      pdf.setFont(FONT_SANS, "bold").setFontSize(8.5).setTextColor(...C_BLACK);
      labels.forEach((lbl, idx) => {
        if (idx > 0) pdf.line(cx, y, cx, y + h);
        const align = idx === 0 || idx === 3 || idx === 4 ? "center" : "left";
        const tx = align === "center" ? cx + colW[idx] / 2 : cx + 2;
        pdf.text(lbl, tx, y + 4.8, { align });
        cx += colW[idx];
      });
      y += h;
    };

    drawTocHeader();

    docs.forEach((doc, idx) => {
      pdf.setFont(FONT_SANS, "normal").setFontSize(8.8);
      const titleLines = pdf.splitTextToSize(stripInlineMarkdown(doc.title), colW[2] - 4) as string[];
      const rowH = Math.max(6.5, titleLines.length * 4.2 + 2.6);
      if (y + rowH > maxY) {
        addContinuationPage();
        drawTocHeader();
      }

      if (idx % 2 === 1) {
        pdf.setFillColor(...C_FILL_ZEBRA);
        pdf.rect(marginX, y, contentW, rowH, "F");
      }
      pdf.setDrawColor(...C_BORDER).setLineWidth(0.2).rect(marginX, y, contentW, rowH, "S");

      let cx = marginX;
      for (let c = 1; c < colW.length; c += 1) {
        cx += colW[c - 1];
        pdf.line(cx, y, cx, y + rowH);
      }

      pdf.setFont(FONT_SANS, "normal").setFontSize(8.6).setTextColor(...C_BLACK);
      pdf.text(String(idx + 1), marginX + colW[0] / 2, y + 4.5, { align: "center" });
      pdf.text(stripInlineMarkdown(doc.sop_code ?? "-"), marginX + colW[0] + 2, y + 4.5);

      let ty = y + 4.5;
      for (const line of titleLines) {
        pdf.text(line, marginX + colW[0] + colW[1] + 2, ty);
        ty += 4.2;
      }

      const deptLabel = stripInlineMarkdown(doc.dept_code ?? "Umum");
      pdf.text(deptLabel, marginX + colW[0] + colW[1] + colW[2] + colW[3] / 2, y + 4.5, { align: "center" });

      tocStamps.push({
        tocPage: pdf.getNumberOfPages(),
        y: y + 4.5,
        docIndex: idx,
      });

      y += rowH;
    });
  }

  // ---------- Render setiap dokumen SOP ----------
  docs.forEach((doc, docIndex) => {
    if (docs.length > 1 || docIndex > 0) {
      pdf.addPage();
    }
    docStartPages[docIndex] = pdf.getNumberOfPages();

    const cleanTitle = stripInlineMarkdown(doc.title) || "Prosedur Operasional";
    const cleanCode = stripInlineMarkdown(doc.sop_code ?? "") || "-";
    const deptText = doc.dept_code
      ? `${stripInlineMarkdown(doc.dept_code)}${doc.dept_name ? ` (${stripInlineMarkdown(doc.dept_name)})` : ""}`
      : "Umum (Semua Departemen)";
    const revText = `Rev. ${doc.revision && doc.revision > 0 ? doc.revision : 1}`;
    const updatedText = doc.updated_at ? formatDate(doc.updated_at.slice(0, 10)) : exportDateStr;

    runningHeader = {
      leftLabel: cleanCode !== "-" ? `${cleanCode} — ${cleanTitle}` : cleanTitle,
      rightLabel: `${revText} · ${updatedText}`,
    };

    // 1. Kop Surat resmi hitam-putih
    y = drawKopSurat(pdf, kop, marginX, contentW, marginTopFirst);

    // 2. Judul dokumen rata tengah
    pdf.setFont(FONT_SANS, "bold").setFontSize(13.5).setTextColor(...C_BLACK);
    const titleLines = pdf.splitTextToSize(cleanTitle, contentW) as string[];
    for (const line of titleLines) {
      pdf.text(line, marginX + contentW / 2, y, { align: "center" });
      y += 5.8;
    }
    y += 1.5;

    // 3. Tabel identitas dokumen resmi (4 kolom hitam-putih)
    const metaCols = [
      { label: "Kode Dokumen", value: cleanCode, w: 34 },
      { label: "Unit / Departemen", value: deptText, w: contentW - 34 - 22 - 34 },
      { label: "Revisi", value: revText, w: 22 },
      { label: "Tanggal Pembaruan", value: updatedText, w: 34 },
    ];
    const metaHeadH = 5.6;
    pdf.setFont(FONT_SANS, "normal").setFontSize(8.6);
    const metaValueLines = metaCols.map(
      (col) => pdf.splitTextToSize(col.value, col.w - 4) as string[],
    );
    const maxMetaLines = Math.max(1, ...metaValueLines.map((l) => l.length));
    const metaValH = Math.max(6.2, maxMetaLines * 4 + 2.4);

    // Baris label
    pdf.setFillColor(...C_FILL_HEAD);
    pdf.setDrawColor(...C_BORDER_STRONG);
    pdf.setLineWidth(0.25);
    pdf.rect(marginX, y, contentW, metaHeadH, "FD");
    // Baris isi
    pdf.setFillColor(...C_WHITE);
    pdf.rect(marginX, y + metaHeadH, contentW, metaValH, "FD");

    let mx = marginX;
    metaCols.forEach((col, cIdx) => {
      if (cIdx > 0) {
        pdf.setDrawColor(...C_BORDER_STRONG).setLineWidth(0.2);
        pdf.line(mx, y, mx, y + metaHeadH + metaValH);
      }
      pdf.setFont(FONT_SANS, "bold").setFontSize(7.8).setTextColor(...C_DARK);
      pdf.text(col.label, mx + 2, y + 3.9);

      pdf.setFont(FONT_SANS, cIdx === 0 ? "bold" : "normal").setFontSize(8.6).setTextColor(...C_BLACK);
      let vy = y + metaHeadH + 4.3;
      for (const line of metaValueLines[cIdx]) {
        pdf.text(line, mx + 2, vy);
        vy += 4;
      }
      mx += col.w;
    });
    y += metaHeadH + metaValH + 6.5;

    // 4. Kotak Ringkasan Prosedur (jika diisi) — baris dipisah rapi, tidak berdempetan!
    const summaryLines = parseSummaryLines(doc.summary);
    if (summaryLines.length > 0) {
      const sFont = 9.2;
      const sLineH = 4.6;
      const padX = 4.5;
      const innerW = contentW - padX * 2;
      const isBullet = summaryLines.length > 1;
      const textIndent = isBullet ? 4 : 0;

      const wrappedItems = summaryLines.map((item) =>
        wrapRichRuns(pdf, parseInlineRuns(item, false), innerW - textIndent, sFont),
      );
      const totalTextLines = wrappedItems.reduce((acc, lines) => acc + lines.length, 0);
      const itemGaps = Math.max(0, wrappedItems.length - 1) * 1.4;
      const boxH = 7.5 + totalTextLines * sLineH + itemGaps + 3;

      if (boxH <= maxY - marginTopCont) {
        ensureSpace(boxH + 3);
        const boxTop = y - 2.5;
        pdf.setFillColor(...C_FILL_SOFT);
        pdf.setDrawColor(...C_BORDER_STRONG);
        pdf.setLineWidth(0.25);
        pdf.rect(marginX, boxTop, contentW, boxH, "FD");
        pdf.setFillColor(...C_BLACK);
        pdf.rect(marginX, boxTop, 1.3, boxH, "F");

        pdf.setFont(FONT_SANS, "bold").setFontSize(8.4).setTextColor(...C_BLACK);
        pdf.text("RINGKASAN PROSEDUR", marginX + padX, boxTop + 5);

        let sy = boxTop + 10.2;
        wrappedItems.forEach((lines, itemIdx) => {
          lines.forEach((line, lineIdx) => {
            if (isBullet && lineIdx === 0) {
              pdf.setFont(FONT_SANS, "bold").setFontSize(sFont).setTextColor(...C_BLACK);
              pdf.text("•", marginX + padX + 0.6, sy);
            }
            drawRichLine(pdf, line, marginX + padX + textIndent, sy, sFont, C_DARK);
            sy += sLineH;
          });
          if (itemIdx < wrappedItems.length - 1) sy += 1.4;
        });
        y = boxTop + boxH + 5.5;
      } else {
        // Fallback jika ringkasan luar biasa panjang
        ensureSpace(12);
        pdf.setFont(FONT_SANS, "bold").setFontSize(8.8).setTextColor(...C_BLACK);
        pdf.text("RINGKASAN PROSEDUR", marginX, y);
        y += 4.5;
        for (const item of summaryLines) {
          renderBlocks([isBullet ? { type: "bullet", text: item } : { type: "paragraph", text: item }], {
            x: marginX + 2,
            width: contentW - 2,
            fontSize: sFont,
            lineH: sLineH,
          });
        }
        y += 2;
      }
    }

    // 5. Isi prosedur (memakai parseProcedureVisuals agar blok crustea-* terstruktur rapi & internal disembunyikan)
    const segments = parseProcedureVisuals(doc.body).filter((s) => s.type !== "internal");
    for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
      const seg = segments[segIdx];
      const nextSeg = segments[segIdx + 1];

      if (seg.type === "markdown") {
        const blocks = parseBlocksInternal(seg.content, true);
        let nextVisualReserveMm: number | undefined;
        if (nextSeg?.type === "flow" && nextSeg.steps.length >= 2) {
          const chartH = estimateFlowchartHeight(pdf, nextSeg.steps, marginX, contentW, stripInlineMarkdown);
          const introH = (nextSeg.title ? 9 : 0) + (nextSeg.rule ? 13 : 0);
          if (introH + chartH <= maxY - marginTopCont - 14) {
            nextVisualReserveMm = introH + chartH;
          }
        }
        renderBlocks(blocks, {
          x: marginX,
          width: contentW,
          followedByVisual: Boolean(nextSeg && nextSeg.type !== "markdown"),
          nextVisualReserveMm,
        });
        continue;
      }

      if (seg.type === "cards") {
        if (seg.title) {
          ensureSpace(18);
          y += 2;
          pdf.setFont(FONT_SANS, "bold").setFontSize(10.5).setTextColor(...C_BLACK);
          const tLines = pdf.splitTextToSize(stripInlineMarkdown(seg.title), contentW) as string[];
          for (const line of tLines) {
            pdf.text(line, marginX, y);
            y += 5;
          }
          y += 1.5;
        }
        for (const card of seg.items) {
          renderVisualCard(card);
        }
        continue;
      }

      if (seg.type === "flow") {
        // Jaga agar judul blok alur + aturan utama ikut pindah bersama diagram flowchart bila tidak muat di sisa halaman.
        const chartEstH =
          seg.steps.length >= 2
            ? estimateFlowchartHeight(pdf, seg.steps, marginX, contentW, stripInlineMarkdown)
            : 0;
        const introEstH = (seg.title ? 9 : 0) + (seg.rule ? 13 : 0);
        if (chartEstH > 0 && introEstH + chartEstH <= maxY - marginTopCont) {
          ensureSpace(introEstH + chartEstH);
        } else {
          ensureSpace(24);
        }

        if (seg.title) {
          y += 2;
          pdf.setFont(FONT_SANS, "bold").setFontSize(10.5).setTextColor(...C_BLACK);
          const tLines = pdf.splitTextToSize(stripInlineMarkdown(seg.title), contentW) as string[];
          for (const line of tLines) {
            pdf.text(line, marginX, y);
            y += 5;
          }
          y += 1;
        }
        if (seg.rule) {
          drawRichParagraph(`**Aturan Utama:** ${sanitizePdfText(seg.rule)}`, {
            x: marginX + 3.5,
            width: contentW - 7,
            fontSize: 9,
            lineH: 4.5,
            color: C_DARK,
            italic: true,
            gapAfter: 3.5,
            leftBarX: marginX,
            leftBarW: 1,
            leftBarColor: C_BLACK,
            bgFill: { x: marginX, w: contentW, color: C_FILL_SOFT, padTop: 1.5, padBottom: 1.5 },
          });
        }

        // Gambar diagram alur (flowchart) vektor hitam-putih secara otomatis sebelum rincian tiap tahap.
        if (seg.steps.length >= 2) {
          y = drawFlowchartPdf({
            pdf,
            steps: seg.steps,
            marginX,
            contentW,
            y,
            maxY,
            marginTopCont,
            cleanText: stripInlineMarkdown,
            onNewPage: () => {
              addContinuationPage();
              return y;
            },
          });

          ensureSpace(20);
          pdf.setFont(FONT_SANS, "bold").setFontSize(8.5).setTextColor(...C_DARK);
          pdf.text("RINCIAN SETIAP TAHAP", marginX, y);
          y += 5;
        }

        seg.steps.forEach((step, idx) => renderFlowStep(step, idx));
        continue;
      }

      if (seg.type === "tabs") {
        if (seg.title) {
          ensureSpace(16);
          y += 2;
          pdf.setFont(FONT_SANS, "bold").setFontSize(10.5).setTextColor(...C_BLACK);
          const tLines = pdf.splitTextToSize(stripInlineMarkdown(seg.title), contentW) as string[];
          for (const line of tLines) {
            pdf.text(line, marginX, y);
            y += 5;
          }
          y += 1.2;
        }
        seg.items.forEach((tab, idx) => {
          const tabLabel = stripInlineMarkdown(tab.label);
          const headH = 6.8;
          ensureSpace(headH + 14);
          const boxTop = y - 2.8;
          pdf.setFillColor(...C_FILL_SUBHEAD);
          pdf.setDrawColor(...C_BORDER);
          pdf.setLineWidth(0.25);
          pdf.rect(marginX, boxTop, contentW, headH, "FD");
          pdf.setFillColor(...C_BLACK);
          pdf.rect(marginX, boxTop, 1.1, headH, "F");
          pdf.setFont(FONT_SANS, "bold").setFontSize(9.5).setTextColor(...C_BLACK);
          pdf.text(`${idx + 1}. ${tabLabel}`, marginX + 4, boxTop + 4.7);
          y = boxTop + headH + 4;

          const blocks = parseBlocksInternal(tab.body, true);
          renderBlocks(blocks, {
            x: marginX + 4,
            width: contentW - 6,
            fontSize: 9.5,
            lineH: 4.7,
            leftBarX: marginX,
            leftBarColor: C_BORDER,
          });
          y += 2;
        });
        continue;
      }

      if (seg.type === "checklist") {
        const titleText = stripInlineMarkdown(seg.title || "Daftar Periksa (Checklist)");
        const noteText = stripInlineMarkdown(seg.note);
        ensureSpace(18);
        y += 1.5;

        const headTop = y - 2.8;
        const headH = 6.8;
        pdf.setFillColor(...C_FILL_SUBHEAD);
        pdf.setDrawColor(...C_BORDER_STRONG);
        pdf.setLineWidth(0.25);
        pdf.rect(marginX, headTop, contentW, headH, "FD");
        pdf.setFont(FONT_SANS, "bold").setFontSize(9.6).setTextColor(...C_BLACK);
        pdf.text(titleText, marginX + 3.5, headTop + 4.7);
        y = headTop + headH + 4.2;

        if (noteText) {
          drawRichParagraph(`Catatan: ${noteText}`, {
            x: marginX + 3.5,
            width: contentW - 7,
            fontSize: 8.8,
            lineH: 4.3,
            color: C_DARK,
            italic: true,
            gapAfter: 2.2,
          });
        }

        const itemFont = 9.5;
        const itemLineH = 4.8;
        const boxSize = 2.9;
        for (const item of seg.items) {
          const runs = parseInlineRuns(item, false);
          const lines = wrapRichRuns(pdf, runs, contentW - 11, itemFont);
          if (lines.length === 0) continue;
          for (let lIdx = 0; lIdx < lines.length; lIdx += 1) {
            ensureSpace(itemLineH + 0.8);
            if (lIdx === 0) {
              pdf.setDrawColor(...C_BLACK).setLineWidth(0.3);
              pdf.rect(marginX + 3.5, y - 2.6, boxSize, boxSize, "S");
            }
            drawRichLine(pdf, lines[lIdx], marginX + 8.5, y, itemFont, C_BLACK);
            y += itemLineH;
          }
          y += 1.3;
        }
        pdf.setDrawColor(...C_RULE_LIGHT).setLineWidth(0.2).line(marginX, y - 0.5, rightX, y - 0.5);
        y += 4;
      }
    }
  });

  // Lengkapi nomor halaman aktual di Daftar Isi (ekspor multi-SOP).
  if (tocStamps.length > 0) {
    for (const stamp of tocStamps) {
      const startPage = docStartPages[stamp.docIndex];
      if (!startPage) continue;
      pdf.setPage(stamp.tocPage);
      pdf.setFont(FONT_SANS, "bold").setFontSize(8.6).setTextColor(...C_BLACK);
      pdf.text(String(startPage), rightX - 7, stamp.y, { align: "center" });
    }
  }

  // Footer resmi hitam-putih pada seluruh halaman PDF.
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    pdf.setPage(p);
    pdf.setDrawColor(...C_BORDER).setLineWidth(0.25).line(marginX, pageH - 13, rightX, pageH - 13);
    pdf.setFont(FONT_SANS, "normal").setFontSize(8).setTextColor(...C_MUTED);
    pdf.text("Dokumen Internal PT Eco Karya Teknologi (Crustea Indonesia)", marginX, pageH - 8.5);
    pdf.text(`Halaman ${p} dari ${totalPages}`, rightX, pageH - 8.5, { align: "right" });
  }

  const filename = buildProcedurePdfFilename(docs, options.todayYmd);
  return { pdf, filename };
}

/** Buat dan unduh file PDF A4 untuk 1 atau beberapa SOP sekaligus. */
export async function exportProceduresPdf(docs: ProcedurePdfDoc[]): Promise<string> {
  const { pdf, filename } = await buildProceduresPdfDocument(docs);
  pdf.save(filename);
  return filename;
}
