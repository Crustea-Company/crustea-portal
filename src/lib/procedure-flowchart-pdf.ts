// Mesin pembuat diagram alur (flowchart) vektor hitam-putih untuk PDF Prosedur (jsPDF).
// Mengubah blok `crustea-flow` secara otomatis menjadi diagram flowchart berpanah:
// - Alur lurus / bertahap (mis. 8 tahap SOP-CRUSTEA-01) -> grid baris kiri-ke-kanan berpanah
// - Titik keputusan (mis. "Keputusan Awal: ...?") -> bentuk segi enam keputusan (decision)
// - Cabang paralel (mis. "6a." & "6b.") -> garpu bercabang berdampingan lalu menyatu kembali
// - Jalur tambahan/opsional (mis. "+. Jalur Tambahan...") -> kotak bergaris putus-putus di sisi jalur utama

import type { FlowStep } from "@/lib/procedure-visuals";

type JsPdfInstance = InstanceType<typeof import("jspdf").jsPDF>;
type Rgb = readonly [number, number, number];

const FONT_SANS = "helvetica";

const C_BLACK: Rgb = [0, 0, 0];
const C_DARK: Rgb = [40, 40, 40];
const C_MUTED: Rgb = [95, 95, 95];
const C_BORDER: Rgb = [55, 55, 55];
const C_FILL_HEAD: Rgb = [235, 235, 235];
const C_FILL_DECISION: Rgb = [243, 243, 243];
const C_FILL_OPTIONAL: Rgb = [249, 249, 249];
const C_WHITE: Rgb = [255, 255, 255];

export type FlowNode = {
  step: FlowStep;
  badge: string;
  label: string;
  picSummary: string;
  isDecision: boolean;
  isOptional: boolean;
  branchBase: string | null;
};

export type FlowchartBand =
  | { kind: "row"; nodes: FlowNode[] }
  | { kind: "decision"; node: FlowNode }
  | { kind: "branch"; nodes: FlowNode[] }
  | { kind: "optional"; node: FlowNode };

/** Ekstrak kode tahap eksplisit (mis. "1", "6a", "6b", "+") dan judul bersih dari judul langkah. */
export function parseFlowStepLabel(rawTitle: string, fallbackNumber: number): {
  badge: string;
  label: string;
} {
  const trimmed = rawTitle.trim();
  const match = /^(\d+[a-z]?|\+)[.)]\s+(.+)$/i.exec(trimmed);
  if (match) {
    return { badge: match[1], label: match[2].trim() };
  }
  return { badge: String(fallbackNumber), label: trimmed || `Tahap ${fallbackNumber}` };
}

function summarizePics(pics: string[], clean: (s: string) => string): string {
  const cleaned = pics.map(clean).filter(Boolean);
  if (cleaned.length === 0) return "";
  if (cleaned.length <= 2) return cleaned.join(", ");
  return `${cleaned[0]}, ${cleaned[1]}, +${cleaned.length - 2}`;
}

function splitBalancedRows(nodes: FlowNode[]): FlowNode[][] {
  const n = nodes.length;
  if (n <= 4) return [nodes];
  if (n === 5) return [nodes.slice(0, 3), nodes.slice(3)];
  if (n === 6) return [nodes.slice(0, 3), nodes.slice(3)];
  if (n === 7) return [nodes.slice(0, 4), nodes.slice(4)];
  if (n === 8) return [nodes.slice(0, 4), nodes.slice(4)];
  if (n === 9) return [nodes.slice(0, 3), nodes.slice(3, 6), nodes.slice(6)];

  const rows: FlowNode[][] = [];
  for (let i = 0; i < n; i += 4) {
    rows.push(nodes.slice(i, i + 4));
  }
  // Hindari 1 kotak sendirian di baris paling akhir bila baris sebelumnya berisi 4 kotak.
  if (rows.length >= 2 && rows[rows.length - 1].length === 1 && rows[rows.length - 2].length === 4) {
    const prev = rows[rows.length - 2];
    const last = rows[rows.length - 1];
    last.unshift(prev.pop()!);
  }
  return rows;
}

/** Kelompokkan daftar langkah `crustea-flow` menjadi baris, keputusan, cabang paralel, dan jalur opsional. */
export function buildFlowchartBands(steps: FlowStep[], cleanText: (s: string) => string): FlowchartBand[] {
  const nodes: FlowNode[] = steps.map((step, idx) => {
    const { badge, label } = parseFlowStepLabel(cleanText(step.title), idx + 1);
    const branchMatch = /^(\d+)[a-z]$/i.exec(badge);
    const branchBase = branchMatch ? branchMatch[1] : null;
    const isOptional = badge === "+" || /^(?:jalur\s+tambahan|opsional)\b/i.test(label);
    const isDecision = !branchBase && !isOptional && (/\?$/.test(label) || /^keputusan\b/i.test(label));
    return {
      step,
      badge,
      label,
      picSummary: summarizePics(step.pics, cleanText),
      isDecision,
      isOptional,
      branchBase,
    };
  });

  const bands: FlowchartBand[] = [];
  let normalBuf: FlowNode[] = [];

  const flushNormal = () => {
    if (normalBuf.length === 0) return;
    for (const row of splitBalancedRows(normalBuf)) {
      bands.push({ kind: "row", nodes: row });
    }
    normalBuf = [];
  };

  let i = 0;
  while (i < nodes.length) {
    const cur = nodes[i];

    if (cur.isDecision) {
      flushNormal();
      bands.push({ kind: "decision", node: cur });
      i += 1;
      continue;
    }

    if (cur.branchBase) {
      const group: FlowNode[] = [cur];
      let j = i + 1;
      while (j < nodes.length && nodes[j].branchBase === cur.branchBase) {
        group.push(nodes[j]);
        j += 1;
      }
      if (group.length >= 2) {
        flushNormal();
        bands.push({ kind: "branch", nodes: group });
        i = j;
        continue;
      }
    }

    if (cur.isOptional) {
      flushNormal();
      bands.push({ kind: "optional", node: cur });
      i += 1;
      continue;
    }

    normalBuf.push(cur);
    i += 1;
  }

  flushNormal();
  return bands;
}

// ---------- Primitif vektor panah & bentuk flowchart ----------

function drawArrowHeadRight(pdf: JsPdfInstance, tipX: number, tipY: number, size = 1.6) {
  pdf.setFillColor(...C_BLACK);
  pdf.triangle(tipX, tipY, tipX - size * 1.25, tipY - size * 0.72, tipX - size * 1.25, tipY + size * 0.72, "F");
}

function drawArrowHeadDown(pdf: JsPdfInstance, tipX: number, tipY: number, size = 1.6) {
  pdf.setFillColor(...C_BLACK);
  pdf.triangle(tipX, tipY, tipX - size * 0.72, tipY - size * 1.25, tipX + size * 0.72, tipY - size * 1.25, "F");
}

function drawTerminator(pdf: JsPdfInstance, cx: number, yTop: number, text: string, w = 24, h = 6) {
  const x = cx - w / 2;
  pdf.setFillColor(...C_BLACK);
  pdf.setDrawColor(...C_BLACK);
  pdf.setLineWidth(0.35);
  pdf.roundedRect(x, yTop, w, h, h / 2, h / 2, "FD");
  pdf.setFont(FONT_SANS, "bold").setFontSize(7.5).setTextColor(...C_WHITE);
  pdf.text(text, cx, yTop + h * 0.67, { align: "center" });
}

type MeasuredBox = {
  titleLines: string[];
  picLines: string[];
  height: number;
};

function measureNodeBox(pdf: JsPdfInstance, node: FlowNode, boxW: number, fontSize = 8): MeasuredBox {
  const innerW = Math.max(14, boxW - 4.4);
  pdf.setFont(FONT_SANS, "bold").setFontSize(fontSize);
  const titleLines = pdf.splitTextToSize(node.label, innerW) as string[];
  pdf.setFont(FONT_SANS, "normal").setFontSize(6.9);
  const picLines = node.picSummary ? (pdf.splitTextToSize(node.picSummary, innerW) as string[]) : [];

  const headerH = 5.2;
  const titleH = titleLines.length * 3.4;
  const picH = picLines.length > 0 ? picLines.length * 3 + 1.2 : 0;
  const height = Math.max(14, headerH + 2.2 + titleH + picH + 1.8);
  return { titleLines, picLines, height };
}

function drawNodeBox(
  pdf: JsPdfInstance,
  node: FlowNode,
  measured: MeasuredBox,
  x: number,
  yTop: number,
  w: number,
  h: number,
  opts: { dashed?: boolean; fontSize?: number } = {},
) {
  const fontSize = opts.fontSize ?? 8;
  const headerH = 5.2;

  // Badan kotak
  pdf.setFillColor(...(opts.dashed ? C_FILL_OPTIONAL : C_WHITE));
  pdf.setDrawColor(...(opts.dashed ? C_BORDER : C_BLACK));
  pdf.setLineWidth(opts.dashed ? 0.35 : 0.32);
  if (opts.dashed) pdf.setLineDashPattern([1.6, 1.1], 0);
  pdf.roundedRect(x, yTop, w, h, 1.6, 1.6, "FD");
  if (opts.dashed) pdf.setLineDashPattern([], 0);

  // Strip atas abu-abu lembut dengan nomor tahap + status singkat
  pdf.setFillColor(...C_FILL_HEAD);
  pdf.setDrawColor(...C_BORDER);
  pdf.setLineWidth(0.2);
  pdf.rect(x + 0.16, yTop + 0.16, w - 0.32, headerH, "F");
  pdf.line(x, yTop + headerH, x + w, yTop + headerH);

  // Lencana nomor hitam pekat teks putih
  pdf.setFont(FONT_SANS, "bold").setFontSize(7);
  const badgeW = Math.max(5.2, pdf.getTextWidth(node.badge) + 2.8);
  pdf.setFillColor(...C_BLACK);
  pdf.roundedRect(x + 1.4, yTop + 0.9, badgeW, 3.6, 0.7, 0.7, "F");
  pdf.setTextColor(...C_WHITE);
  pdf.text(node.badge, x + 1.4 + badgeW / 2, yTop + 3.55, { align: "center" });

  // Tag status di kanan strip (Berlaku / Usulan / Opsional)
  const rightTag = opts.dashed
    ? "Opsional"
    : node.step.status === "berlaku"
      ? "Berlaku"
      : node.step.status === "usulan"
        ? "Usulan"
        : "";
  if (rightTag) {
    pdf.setFont(FONT_SANS, opts.dashed ? "italic" : "normal").setFontSize(6.5).setTextColor(...C_DARK);
    pdf.text(rightTag, x + w - 1.6, yTop + 3.5, { align: "right" });
  }

  // Judul tahap (tebal, hitam)
  pdf.setFont(FONT_SANS, "bold").setFontSize(fontSize).setTextColor(...C_BLACK);
  let ty = yTop + headerH + 3.5;
  for (const line of measured.titleLines) {
    pdf.text(line, x + 2.2, ty);
    ty += 3.4;
  }

  // Ringkasan PIC (kecil, abu gelap) di bagian bawah kotak
  if (measured.picLines.length > 0) {
    pdf.setFont(FONT_SANS, "normal").setFontSize(6.9).setTextColor(...C_MUTED);
    let py = yTop + h - 1.8 - (measured.picLines.length - 1) * 3;
    for (const line of measured.picLines) {
      pdf.text(line, x + 2.2, py);
      py += 3;
    }
  }
}

/** Gambar kotak keputusan berujung runcing (heksagon lebar) agar teks Indonesia terbaca utuh & jelas. */
function drawDecisionHexagon(
  pdf: JsPdfInstance,
  node: FlowNode,
  cx: number,
  yTop: number,
  w: number,
  h: number,
  titleLines: string[],
) {
  const tip = 6.5;
  const xL = cx - w / 2;
  const xR = cx + w / 2;
  const yMid = yTop + h / 2;
  const yBot = yTop + h;

  pdf.setFillColor(...C_FILL_DECISION);
  pdf.setDrawColor(...C_BLACK);
  pdf.setLineWidth(0.45);
  pdf.lines(
    [
      [w - tip * 2, 0],
      [tip, h / 2],
      [-tip, h / 2],
      [-(w - tip * 2), 0],
      [-tip, -h / 2],
      [tip, -h / 2],
    ],
    xL + tip,
    yTop,
    [1, 1],
    "FD",
    true,
  );

  // Label kecil "KEPUTUSAN · Tahap X"
  pdf.setFont(FONT_SANS, "bold").setFontSize(6.8).setTextColor(...C_DARK);
  pdf.text(`KEPUTUSAN (TAHAP ${node.badge.toUpperCase()})`, cx, yTop + 4, { align: "center" });

  pdf.setFont(FONT_SANS, "bold").setFontSize(8.2).setTextColor(...C_BLACK);
  let ty = yTop + 8.1;
  for (const line of titleLines) {
    pdf.text(line, cx, ty, { align: "center" });
    ty += 3.6;
  }

  if (node.picSummary) {
    pdf.setFont(FONT_SANS, "normal").setFontSize(6.8).setTextColor(...C_MUTED);
    pdf.text(`PIC: ${node.picSummary}`, cx, yBot - 2.1, { align: "center" });
  }

  return { leftX: xL, rightX: xR, midY: yMid, bottomY: yBot };
}

type BandLayout = {
  band: FlowchartBand;
  height: number;
  // Geometri terhitung untuk menggambar & menyambung panah dengan presisi
  boxW: number;
  gapX: number;
  startX: number;
  boxCentersX: number[];
  measured: MeasuredBox[];
  decisionTitleLines?: string[];
  decisionW?: number;
};

function computeBandLayout(pdf: JsPdfInstance, band: FlowchartBand, marginX: number, contentW: number): BandLayout {
  if (band.kind === "row") {
    const count = band.nodes.length;
    const gapX = count >= 4 ? 5.2 : 6.8;
    // Lebar tiap kotak seragam; bila baris terakhir punya lebih sedikit kotak dari 4, tetap sejajar rapi di kiri.
    const maxCols = Math.min(4, Math.max(count, count === 1 ? 2 : count));
    const boxW = Math.min(54, (contentW - gapX * (maxCols - 1)) / maxCols);
    const measured = band.nodes.map((n) => measureNodeBox(pdf, n, boxW, 8));
    const height = Math.max(...measured.map((m) => m.height));
    const totalRowW = count * boxW + (count - 1) * gapX;
    // Pusatkan baris bila kurang dari penuh agar visual seimbang, atau rata kiri bila >= 3 kotak.
    const startX = count <= 2 ? marginX + (contentW - totalRowW) / 2 : marginX;
    const boxCentersX = band.nodes.map((_, i) => startX + i * (boxW + gapX) + boxW / 2);
    return { band, height, boxW, gapX, startX, boxCentersX, measured };
  }

  if (band.kind === "decision") {
    const decisionW = Math.min(126, contentW - 18);
    const innerW = decisionW - 18;
    pdf.setFont(FONT_SANS, "bold").setFontSize(8.2);
    const decisionTitleLines = pdf.splitTextToSize(band.node.label, innerW) as string[];
    const picExtra = band.node.picSummary ? 3.8 : 0;
    const height = Math.max(15, 6.2 + decisionTitleLines.length * 3.6 + picExtra + 2.8);
    const cx = marginX + contentW / 2;
    return {
      band,
      height,
      boxW: decisionW,
      gapX: 0,
      startX: cx - decisionW / 2,
      boxCentersX: [cx],
      measured: [],
      decisionTitleLines,
      decisionW,
    };
  }

  if (band.kind === "branch") {
    const count = band.nodes.length;
    const gapX = 10;
    const boxW = (contentW - gapX * (count - 1)) / count;
    const measured = band.nodes.map((n) => measureNodeBox(pdf, n, boxW, 8.2));
    const height = Math.max(...measured.map((m) => m.height));
    const startX = marginX;
    const boxCentersX = band.nodes.map((_, i) => startX + i * (boxW + gapX) + boxW / 2);
    return { band, height, boxW, gapX, startX, boxCentersX, measured };
  }

  // kind === "optional": diletakkan di sebelah kanan jalur utama (garis utama melintas di sisi kiri)
  const leftLaneW = 24;
  const boxW = contentW - leftLaneW;
  const measured = [measureNodeBox(pdf, band.node, boxW, 8)];
  const height = measured[0].height;
  const startX = marginX + leftLaneW;
  return {
    band,
    height,
    boxW,
    gapX: 0,
    startX,
    boxCentersX: [startX + boxW / 2],
    measured,
  };
}

export type DrawFlowchartContext = {
  pdf: JsPdfInstance;
  steps: FlowStep[];
  marginX: number;
  contentW: number;
  y: number;
  maxY: number;
  marginTopCont: number;
  cleanText: (s: string) => string;
  onNewPage: () => number; // mengembalikan y baru setelah header halaman lanjutan digambar
};

/** Estimasi total tinggi diagram flowchart (mm) agar judul blok alur tidak terpisah dari diagramnya. */
export function estimateFlowchartHeight(
  pdf: JsPdfInstance,
  steps: FlowStep[],
  marginX: number,
  contentW: number,
  cleanText: (s: string) => string,
): number {
  if (steps.length === 0) return 0;
  const bands = buildFlowchartBands(steps, cleanText);
  const layouts = bands.map((b) => computeBandLayout(pdf, b, marginX, contentW));
  const hasOptional = bands.some((b) => b.kind === "optional");
  const hasStatus = steps.some((s) => Boolean(s.status));
  const legendH = hasOptional || hasStatus ? 5 : 0;
  return (
    5.5 +
    5.6 +
    4.5 +
    layouts.reduce((sum, l) => sum + l.height, 0) +
    Math.max(0, layouts.length - 1) * 6 +
    4.5 +
    5.6 +
    legendH +
    4
  );
}

/** Gambar diagram flowchart hitam-putih lengkap dari sebuah `crustea-flow`, lalu kembalikan posisi `y` terbaru. */
export function drawFlowchartPdf(ctx: DrawFlowchartContext): number {
  const { pdf, steps, marginX, contentW, maxY, marginTopCont, cleanText, onNewPage } = ctx;
  if (steps.length === 0) return ctx.y;

  const bands = buildFlowchartBands(steps, cleanText);
  const layouts = bands.map((b) => computeBandLayout(pdf, b, marginX, contentW));

  const startPillH = 5.6;
  const endPillH = 5.6;
  const connectorH = 6;
  const startGap = 4.5;
  const endGap = 4.5;
  const hasOptional = bands.some((b) => b.kind === "optional");
  const hasStatus = steps.some((s) => Boolean(s.status));
  const legendH = hasOptional || hasStatus ? 5 : 0;

  const totalDiagramH =
    5.5 + // subjudul "Diagram Alur (Flowchart)"
    startPillH +
    startGap +
    layouts.reduce((sum, l) => sum + l.height, 0) +
    Math.max(0, layouts.length - 1) * connectorH +
    endGap +
    endPillH +
    legendH +
    4;

  let y = ctx.y;
  const availablePageH = maxY - marginTopCont;

  // Jika seluruh flowchart muat dalam 1 halaman tapi tidak muat di sisa halaman saat ini, pindah halaman agar utuh.
  if (totalDiagramH <= availablePageH && y + totalDiagramH > maxY) {
    y = onNewPage();
  } else if (y + 38 > maxY) {
    y = onNewPage();
  }

  // Label kecil penanda diagram
  pdf.setFont(FONT_SANS, "bold").setFontSize(8.2).setTextColor(...C_DARK);
  pdf.text("DIAGRAM ALUR (FLOWCHART)", marginX, y);
  y += 3.5;

  // 1. Terminator MULAI tepat di atas kotak pertama
  const firstEntryX = layouts[0].boxCentersX[0];
  drawTerminator(pdf, firstEntryX, y, "MULAI", 22, startPillH);
  pdf.setDrawColor(...C_BLACK).setLineWidth(0.35);
  pdf.line(firstEntryX, y + startPillH, firstEntryX, y + startPillH + startGap - 1.2);
  drawArrowHeadDown(pdf, firstEntryX, y + startPillH + startGap);
  y += startPillH + startGap;

  // Lacak posisi keluar band sebelumnya untuk menggambar panah penghubung antar-band
  let prevLayout: BandLayout | null = null;
  let prevBottomY = y;
  let prevPage = pdf.getNumberOfPages();

  // Gambar tiap band satu per satu (aman bila flowchart sangat panjang dan butuh pindah halaman antar-band)
  for (let bIdx = 0; bIdx < layouts.length; bIdx += 1) {
    const cur = layouts[bIdx];
    const next = layouts[bIdx + 1] ?? null;

    // Cek kebutuhan pindah halaman sebelum band ini (kecuali band pertama yang sudah dipastikan muat bersama MULAI)
    const needH = (bIdx > 0 ? connectorH : 0) + cur.height + (bIdx === layouts.length - 1 ? endGap + endPillH : 0);
    if (bIdx > 0 && y + needH > maxY) {
      y = onNewPage();
      prevLayout = null; // halaman baru: gambar panah masuk pendek dari atas ke band ini
      const entryX = cur.band.kind === "optional" ? marginX + 12 : cur.boxCentersX[0];
      pdf.setDrawColor(...C_BLACK).setLineWidth(0.35);
      pdf.line(entryX, y, entryX, y + 3.2);
      drawArrowHeadDown(pdf, entryX, y + 4.4);
      y += 4.5;
    } else if (bIdx > 0 && prevLayout && prevPage === pdf.getNumberOfPages()) {
      // Gambar konektor presisi dari band sebelumnya ke band sekarang!
      const connTop = prevBottomY;
      const connBot = prevBottomY + connectorH;
      const connMid = connTop + connectorH / 2;
      pdf.setDrawColor(...C_BLACK).setLineWidth(0.35);

      if (prevLayout.band.kind === "decision" && cur.band.kind === "branch") {
        // Garpu simetris dari bawah-tengah heksagon keputusan membelah ke masing-masing cabang paralel (mis. 6a & 6b)
        const decCenterX = prevLayout.boxCentersX[0];
        const targets = cur.boxCentersX;
        const leftTarget = targets[0];
        const rightTarget = targets[targets.length - 1];

        pdf.line(decCenterX, connTop, decCenterX, connMid);
        pdf.line(Math.min(decCenterX, leftTarget), connMid, Math.max(decCenterX, rightTarget), connMid);
        for (const tx of targets) {
          pdf.line(tx, connMid, tx, connBot - 1.2);
          drawArrowHeadDown(pdf, tx, connBot);
        }
      } else if (prevLayout.band.kind === "branch") {
        // Gabungkan (merge) semua cabang paralel menuju titik masuk band berikutnya
        const entryX = cur.band.kind === "optional" ? marginX + 12 : cur.boxCentersX[0];
        const leftX = prevLayout.boxCentersX[0];
        const rightX = prevLayout.boxCentersX[prevLayout.boxCentersX.length - 1];
        for (const bx of prevLayout.boxCentersX) {
          pdf.line(bx, connTop, bx, connMid);
        }
        const minBar = Math.min(leftX, entryX);
        const maxBar = Math.max(rightX, entryX);
        pdf.line(minBar, connMid, maxBar, connMid);
        pdf.line(entryX, connMid, entryX, connBot - 1.2);
        drawArrowHeadDown(pdf, entryX, connBot);
      } else if (cur.band.kind === "optional") {
        // Jalur utama turun ke jalur kiri (laneX), lalu membelok putus-putus ke kotak opsional
        const laneX = marginX + 12;
        const exitX = prevLayout.boxCentersX[prevLayout.boxCentersX.length - 1];
        pdf.line(exitX, connTop, exitX, connMid);
        pdf.line(exitX, connMid, laneX, connMid);
        pdf.line(laneX, connMid, laneX, connBot);
      } else if (prevLayout.band.kind === "optional") {
        // Lanjutkan garis jalur utama di sisi kiri langsung menuju kotak pertama band berikutnya
        const laneX = marginX + 12;
        const entryX = cur.boxCentersX[0];
        pdf.line(laneX, connTop, laneX, connMid);
        pdf.line(laneX, connMid, entryX, connMid);
        pdf.line(entryX, connMid, entryX, connBot - 1.2);
        drawArrowHeadDown(pdf, entryX, connBot);
      } else {
        // Alur standar (row -> row atau row -> decision atau decision -> row)
        const exitX = prevLayout.boxCentersX[prevLayout.boxCentersX.length - 1];
        const entryX = cur.boxCentersX[0];
        if (Math.abs(exitX - entryX) < 0.8) {
          pdf.line(exitX, connTop, exitX, connBot - 1.2);
          drawArrowHeadDown(pdf, entryX, connBot);
        } else {
          pdf.line(exitX, connTop, exitX, connMid);
          pdf.line(exitX, connMid, entryX, connMid);
          pdf.line(entryX, connMid, entryX, connBot - 1.2);
          drawArrowHeadDown(pdf, entryX, connBot);
        }
      }

      y = connBot;
    }

    const bandTop = y;

    // Gambar isi band sesuai jenisnya
    if (cur.band.kind === "row") {
      const rowNodes = cur.band.nodes;
      rowNodes.forEach((node, idx) => {
        const bx = cur.startX + idx * (cur.boxW + cur.gapX);
        drawNodeBox(pdf, node, cur.measured[idx], bx, bandTop, cur.boxW, cur.height, { fontSize: 8 });
        // Panah horizontal ke kotak berikutnya dalam baris yang sama
        if (idx < rowNodes.length - 1) {
          const arrowStartX = bx + cur.boxW;
          const arrowEndX = bx + cur.boxW + cur.gapX;
          const midY = bandTop + cur.height / 2;
          pdf.setDrawColor(...C_BLACK).setLineWidth(0.35);
          pdf.line(arrowStartX, midY, arrowEndX - 1.3, midY);
          drawArrowHeadRight(pdf, arrowEndX, midY);
        }
      });
    } else if (cur.band.kind === "decision") {
      drawDecisionHexagon(
        pdf,
        cur.band.node,
        cur.boxCentersX[0],
        bandTop,
        cur.decisionW ?? cur.boxW,
        cur.height,
        cur.decisionTitleLines ?? [cur.band.node.label],
      );
    } else if (cur.band.kind === "branch") {
      cur.band.nodes.forEach((node, idx) => {
        const bx = cur.startX + idx * (cur.boxW + cur.gapX);
        drawNodeBox(pdf, node, cur.measured[idx], bx, bandTop, cur.boxW, cur.height, { fontSize: 8.2 });
      });
    } else if (cur.band.kind === "optional") {
      // Jalur utama terus mengalir di sisi kiri (garis tegas)
      const laneX = marginX + 12;
      const midY = bandTop + cur.height / 2;
      pdf.setDrawColor(...C_BLACK).setLineWidth(0.35);
      pdf.line(laneX, bandTop, laneX, bandTop + cur.height);

      // Panah putus-putus menyamping ke kotak opsional
      pdf.setDrawColor(...C_BORDER).setLineWidth(0.32);
      pdf.setLineDashPattern([1.5, 1.1], 0);
      pdf.line(laneX, midY, cur.startX - 1.3, midY);
      pdf.setLineDashPattern([], 0);
      drawArrowHeadRight(pdf, cur.startX, midY, 1.3);

      drawNodeBox(pdf, cur.band.node, cur.measured[0], cur.startX, bandTop, cur.boxW, cur.height, {
        dashed: true,
        fontSize: 8,
      });

      // Jika ini band terakhir (tanpa band setelahnya), tutup garis vertikal jalur utama
      if (!next) {
        pdf.setDrawColor(...C_BLACK).setLineWidth(0.35);
        pdf.line(laneX, bandTop + cur.height, laneX, bandTop + cur.height + 1);
      }
    }

    prevBottomY = bandTop + cur.height;
    prevLayout = cur;
    prevPage = pdf.getNumberOfPages();
    y = prevBottomY;
  }

  // 2. Terminator SELESAI di bawah kotak terakhir
  const lastLayout = layouts[layouts.length - 1];
  const lastExitX =
    lastLayout.band.kind === "optional"
      ? marginX + 12
      : lastLayout.band.kind === "branch"
        ? marginX + contentW / 2
        : lastLayout.boxCentersX[lastLayout.boxCentersX.length - 1];

  pdf.setDrawColor(...C_BLACK).setLineWidth(0.35);
  if (lastLayout.band.kind === "branch") {
    const mergeY = y + endGap * 0.45;
    for (const bx of lastLayout.boxCentersX) {
      pdf.line(bx, y, bx, mergeY);
    }
    pdf.line(
      lastLayout.boxCentersX[0],
      mergeY,
      lastLayout.boxCentersX[lastLayout.boxCentersX.length - 1],
      mergeY,
    );
    pdf.line(lastExitX, mergeY, lastExitX, y + endGap - 1.2);
  } else {
    pdf.line(lastExitX, y, lastExitX, y + endGap - 1.2);
  }
  drawArrowHeadDown(pdf, lastExitX, y + endGap);
  y += endGap;

  drawTerminator(pdf, lastExitX, y, "SELESAI", 24, endPillH);
  y += endPillH + 3;

  // Keterangan kecil di bawah diagram (hitam-putih)
  if (hasOptional || hasStatus) {
    const items: string[] = [];
    if (hasOptional) items.push("Garis tegas = alur utama", "Garis putus-putus = jalur opsional");
    if (hasStatus) items.push("Berlaku = standar aktif", "Usulan = draf penyelarasan");
    pdf.setFont(FONT_SANS, "italic").setFontSize(7.3).setTextColor(...C_MUTED);
    pdf.text(`Keterangan: ${items.join("  |  ")}`, marginX, y + 1.2);
    y += 3.8;
  }

  // Garis pemisah tipis antara diagram flowchart dan rincian tiap tahap di bawahnya
  pdf.setDrawColor(...C_BORDER).setLineWidth(0.2).line(marginX, y + 0.5, marginX + contentW, y + 0.5);
  return y + 5.5;
}
