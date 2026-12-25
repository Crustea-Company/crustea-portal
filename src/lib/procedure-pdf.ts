// Ekspor 1 atau beberapa SOP / Prosedur ke file PDF A4 langsung di browser (memakai jspdf).
// Tidak menyimpan file di server dan tidak menambah beban database.

import { BRAND_HEX } from "@/lib/brand";
import { formatDate } from "@/lib/format";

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
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "bullet"; text: string }
  | { type: "ordered"; marker: string; text: string }
  | { type: "quote"; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" };

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = Number.parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Bersihkan sintaks inline Markdown agar terbaca rapi di PDF (bukan mentah ** atau []). */
export function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => (alt.trim() ? `[Ilustrasi: ${alt.trim()}]` : ""))
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|\s)\*([^*]+)\*(?=\s|[.,;:!?)]|$)/g, "$1$2")
    .replace(/(^|\s)_([^_]+)_(?=\s|[.,;:!?)]|$)/g, "$1$2")
    .replace(/~~([^~]+)~~/g, "$1")
    // Hilangkan emoji / karakter di luar rentang Latin dasar yang tidak didukung font bawaan jsPDF.
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u2192]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => stripInlineMarkdown(c));
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(trimmed);
}

/** Urai teks Markdown prosedur menjadi blok terstruktur untuk dirender ke PDF. */
export function parseMarkdownBlocks(markdown: string): MdBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let inCodeFence = false;
  let codeFenceLang = "";
  let codeLines: string[] = [];
  let i = 0;

  const flushCode = () => {
    // Blok visual interaktif khusus portal tidak perlu dicetak sebagai JSON mentah di PDF.
    const visualLangs = new Set(["alur", "diagram", "visual", "flow", "steps", "langkah", "mermaid", "checklist", "tabel-peran"]);
    if (codeLines.length > 0 && !visualLangs.has(codeFenceLang.toLowerCase())) {
      const text = stripInlineMarkdown(codeLines.join(" "));
      if (text) blocks.push({ type: "paragraph", text });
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

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      const text = stripInlineMarkdown(headingMatch[2]);
      if (text) blocks.push({ type: "heading", level, text });
      i += 1;
      continue;
    }

    // Tabel Markdown (baris header diikuti baris pemisah ---|---)
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      if (headers.length > 0) blocks.push({ type: "table", headers, rows });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteParts: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        const qText = stripInlineMarkdown(lines[i].trim().replace(/^>\s?/, ""));
        if (qText) quoteParts.push(qText);
        i += 1;
      }
      if (quoteParts.length > 0) blocks.push({ type: "quote", text: quoteParts.join(" ") });
      continue;
    }

    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      const text = stripInlineMarkdown(bulletMatch[1]);
      if (text) blocks.push({ type: "bullet", text });
      i += 1;
      continue;
    }

    const orderedMatch = /^(\d+[.)])\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      const text = stripInlineMarkdown(orderedMatch[2]);
      if (text) blocks.push({ type: "ordered", marker: orderedMatch[1], text });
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
      const clean = stripInlineMarkdown(cur);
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

/** Buat dan unduh file PDF A4 untuk 1 atau beberapa SOP sekaligus. */
export async function exportProceduresPdf(docs: ProcedurePdfDoc[]): Promise<string> {
  if (docs.length === 0) throw new Error("Pilih minimal 1 SOP untuk diekspor.");

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 18;
  const marginTop = 18;
  const marginBottom = 18;
  const contentW = pageW - marginX * 2;
  const [brR, brG, brB] = hexToRgb(BRAND_HEX);

  let y = marginTop;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - marginBottom) {
      pdf.addPage();
      y = marginTop;
    }
  };

  // Jika mengekspor lebih dari 1 SOP, tambahkan halaman Daftar Isi di depan.
  if (docs.length > 1) {
    pdf.setFillColor(brR, brG, brB);
    pdf.rect(0, 0, pageW, 30, "F");

    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.text("PT ECO KARYA TEKNOLOGI (CRUSTEA INDONESIA)", marginX, 11);
    pdf.setFontSize(17);
    pdf.text("Kumpulan Prosedur & SOP", marginX, 20);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.text(
      `${docs.length} dokumen terpilih · Diekspor ${formatDate(new Date().toISOString().slice(0, 10))}`,
      marginX,
      26,
    );

    y = 40;
    pdf.setTextColor(15, 23, 42);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text("Daftar Isi", marginX, y);
    y += 3;
    pdf.setDrawColor(brR, brG, brB);
    pdf.setLineWidth(0.5);
    pdf.line(marginX, y, pageW - marginX, y);
    y += 6;

    docs.forEach((doc, idx) => {
      ensureSpace(10);
      const code = doc.sop_code ? `[${doc.sop_code}] ` : "";
      const dept = doc.dept_code ? ` (${doc.dept_code})` : " (Umum)";
      const line = `${idx + 1}. ${code}${stripInlineMarkdown(doc.title)}${dept}`;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.setTextColor(30, 41, 59);
      const wrapped = pdf.splitTextToSize(line, contentW);
      pdf.text(wrapped, marginX, y);
      y += wrapped.length * 5.2 + 2;
    });
  }

  docs.forEach((doc, docIndex) => {
    if (docs.length > 1 || docIndex > 0) {
      pdf.addPage();
      y = marginTop;
    }

    // Header resmi per dokumen SOP
    pdf.setFillColor(brR, brG, brB);
    pdf.rect(marginX, y, contentW, 1.5, "F");
    y += 6;

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(brR, brG, brB);
    const metaTop = [
      "PT ECO KARYA TEKNOLOGI (CRUSTEA)",
      doc.sop_code ? doc.sop_code : null,
      doc.dept_code ? `Dept. ${doc.dept_code}${doc.dept_name ? ` (${doc.dept_name})` : ""}` : "Umum",
      doc.revision && doc.revision > 1 ? `Rev. ${doc.revision}` : null,
    ]
      .filter(Boolean)
      .join("  ·  ");
    pdf.text(metaTop, marginX, y);
    y += 6.5;

    // Judul SOP
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(15.5);
    pdf.setTextColor(15, 23, 42);
    const titleLines = pdf.splitTextToSize(stripInlineMarkdown(doc.title), contentW);
    pdf.text(titleLines, marginX, y);
    y += titleLines.length * 6.8 + 1.5;

    if (doc.updated_at) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(100, 116, 139);
      pdf.text(`Diperbarui ${formatDate(doc.updated_at.slice(0, 10))}`, marginX, y);
      y += 5;
    }

    // Kotak ringkasan (jika ada)
    const summaryText = stripInlineMarkdown(doc.summary ?? "");
    if (summaryText) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9.5);
      const sumLines = pdf.splitTextToSize(summaryText, contentW - 8);
      const boxH = sumLines.length * 4.8 + 6;
      ensureSpace(boxH + 4);
      pdf.setFillColor(240, 253, 250);
      pdf.setDrawColor(153, 246, 228);
      pdf.setLineWidth(0.3);
      pdf.roundedRect(marginX, y, contentW, boxH, 2, 2, "FD");
      pdf.setTextColor(19, 78, 74);
      pdf.text(sumLines, marginX + 4, y + 5.2);
      y += boxH + 5;
    } else {
      pdf.setDrawColor(226, 232, 240);
      pdf.setLineWidth(0.3);
      pdf.line(marginX, y, pageW - marginX, y);
      y += 5;
    }

    // Isi Markdown
    const blocks = parseMarkdownBlocks(doc.body);
    for (const block of blocks) {
      if (block.type === "hr") {
        ensureSpace(6);
        pdf.setDrawColor(226, 232, 240);
        pdf.setLineWidth(0.3);
        pdf.line(marginX, y + 1, pageW - marginX, y + 1);
        y += 5;
        continue;
      }

      if (block.type === "heading") {
        const fontSize = block.level === 1 ? 13 : block.level === 2 ? 11.5 : 10.5;
        const lineH = block.level === 1 ? 6 : 5.4;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(fontSize);
        const lines = pdf.splitTextToSize(block.text, contentW);
        // Orphan protection: pastikan judul tidak sendirian di paling bawah halaman.
        ensureSpace(lines.length * lineH + 12);
        y += block.level === 3 ? 2 : 3.5;
        pdf.setTextColor(block.level === 3 ? 30 : brR, block.level === 3 ? 41 : brG, block.level === 3 ? 59 : brB);
        pdf.text(lines, marginX, y);
        y += lines.length * lineH + 1.5;
        continue;
      }

      if (block.type === "paragraph") {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(10);
        pdf.setTextColor(30, 41, 59);
        const lines = pdf.splitTextToSize(block.text, contentW);
        ensureSpace(lines.length * 4.9 + 2.5);
        pdf.text(lines, marginX, y);
        y += lines.length * 4.9 + 2.5;
        continue;
      }

      if (block.type === "bullet") {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(10);
        pdf.setTextColor(30, 41, 59);
        const indent = 5;
        const lines = pdf.splitTextToSize(block.text, contentW - indent);
        ensureSpace(lines.length * 4.9 + 1.5);
        pdf.text("•", marginX + 1.2, y);
        pdf.text(lines, marginX + indent, y);
        y += lines.length * 4.9 + 1.5;
        continue;
      }

      if (block.type === "ordered") {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(10);
        pdf.setTextColor(30, 41, 59);
        const indent = 7;
        const lines = pdf.splitTextToSize(block.text, contentW - indent);
        ensureSpace(lines.length * 4.9 + 1.5);
        pdf.setFont("helvetica", "bold");
        pdf.text(block.marker, marginX, y);
        pdf.setFont("helvetica", "normal");
        pdf.text(lines, marginX + indent, y);
        y += lines.length * 4.9 + 1.5;
        continue;
      }

      if (block.type === "quote") {
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(9.5);
        const lines = pdf.splitTextToSize(block.text, contentW - 8);
        const boxH = lines.length * 4.8 + 4;
        ensureSpace(boxH + 3);
        pdf.setFillColor(248, 250, 252);
        pdf.rect(marginX, y - 3, contentW, boxH, "F");
        pdf.setFillColor(brR, brG, brB);
        pdf.rect(marginX, y - 3, 1.2, boxH, "F");
        pdf.setTextColor(51, 65, 85);
        pdf.text(lines, marginX + 4.5, y + 1.2);
        y += boxH + 1.5;
        continue;
      }

      if (block.type === "table") {
        const colCount = Math.max(1, block.headers.length);
        const colW = contentW / colCount;
        const pad = 2;

        const drawRow = (cells: string[], isHeader: boolean) => {
          pdf.setFont("helvetica", isHeader ? "bold" : "normal");
          pdf.setFontSize(8.8);
          const wrappedCells = Array.from({ length: colCount }, (_, cIdx) =>
            pdf.splitTextToSize(cells[cIdx] ?? "", Math.max(10, colW - pad * 2)),
          );
          const maxLines = Math.max(1, ...wrappedCells.map((w) => w.length));
          const rowH = maxLines * 4.3 + 3.2;
          ensureSpace(rowH + 1);

          if (isHeader) {
            pdf.setFillColor(240, 253, 250);
            pdf.rect(marginX, y, contentW, rowH, "F");
          }
          pdf.setDrawColor(203, 213, 225);
          pdf.setLineWidth(0.25);
          pdf.rect(marginX, y, contentW, rowH, "S");

          pdf.setTextColor(isHeader ? brR : 30, isHeader ? brG : 41, isHeader ? brB : 59);
          for (let c = 0; c < colCount; c += 1) {
            if (c > 0) pdf.line(marginX + c * colW, y, marginX + c * colW, y + rowH);
            pdf.text(wrappedCells[c], marginX + c * colW + pad, y + 4);
          }
          y += rowH;
        };

        ensureSpace(14);
        drawRow(block.headers, true);
        for (const r of block.rows) drawRow(r, false);
        y += 3.5;
      }
    }
  });

  // Footer halaman pada seluruh halaman PDF
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    pdf.setPage(p);
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.25);
    pdf.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(148, 163, 184);
    pdf.text("Crustea Portal · Dokumen Internal PT Eco Karya Teknologi", marginX, pageH - 8);
    pdf.text(`Halaman ${p} / ${totalPages}`, pageW - marginX, pageH - 8, { align: "right" });
  }

  const filename = buildProcedurePdfFilename(docs);
  pdf.save(filename);
  return filename;
}
