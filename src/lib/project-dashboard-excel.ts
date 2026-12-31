// Generator file Excel (.xlsx) Dashboard Realisasi Proyek Crustea.
// Tema visual monokrom (hitam, putih, abu-abu) kecuali Logo Crustea yang berwarna.
// Berjalan baik di browser maupun Node.js (Vitest) tanpa ketergantungan DOM.

import type ExcelJS from "exceljs";
import { STAGE_LABEL, TYPE_LABEL, type AquaStage, type ProjectType } from "@/lib/aquaculture";
import { investorPerformance, type PlanCommodity } from "@/lib/investor-performance";
import {
  BUDGET_KIND_LABEL,
  STOCK_MOVE_LABEL,
  TX_KIND_SHORT,
  budgetReport,
  isOutflow,
  profitReport,
  stockBalances,
  stockItemLabel,
  type LedgerData,
  type ProfitParams,
  type TxKind,
} from "@/lib/project-ledger";

export type DashboardExportMode = "internal" | "investor";

export type DashboardExportProject = {
  number: string;
  name: string;
  type: ProjectType;
  category: string | null;
  stage: AquaStage;
  location?: string | null;
  contractSignedOn?: string | null;
  investorCapital?: number;
  investorCount?: number;
};

export type DashboardExportImages = {
  logoPngBase64?: string | null;
  monthlyChartPngBase64?: string | null;
  cashChartPngBase64?: string | null;
  expenseChartPngBase64?: string | null;
};

export type DashboardExportInput = {
  mode: DashboardExportMode;
  exportedAt: string; // YYYY-MM-DD (WIB)
  recipientLabel?: string | null;
  project: DashboardExportProject;
  ledger: LedgerData;
  params: ProfitParams | null;
  commodity?: PlanCommodity;
  attachmentsByTx?: Record<string, string[]>;
  images?: DashboardExportImages;
};

// Palet monokrom murni (hitam, putih, abu-abu) agar elegan di layar & tajam saat dicetak.
const MONO = {
  black: "FF111827",
  charcoal: "FF1F2937",
  darkGray: "FF374151",
  midGray: "FF6B7280",
  borderDark: "FF9CA3AF",
  borderLight: "FFD1D5DB",
  borderSoft: "FFE5E7EB",
  fillHeaderSub: "FFE5E7EB",
  fillSubtotal: "FFF3F4F6",
  fillZebra: "FFF9FAFB",
  white: "FFFFFFFF",
} as const;

const FONT_NAME = "Calibri";
const NUM_RP = '"Rp "#,##0;-"Rp "#,##0;"-"';
const NUM_RP_ZERO = '"Rp "#,##0;-"Rp "#,##0;"Rp "0';
const NUM_QTY = "#,##0.###";
const NUM_INT = "#,##0";
const NUM_PCT = "0.0%";
const NUM_DEC2 = "0.00";
const DATE_FMT = "dd mmm yyyy";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

function formatMonthId(ym: string): string {
  const [y, m] = ym.split("-");
  const idx = Number(m) - 1;
  return idx >= 0 && idx < 12 ? `${MONTH_NAMES[idx]} ${y}` : ym;
}

function formatDateId(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  const idx = Number(m) - 1;
  return idx >= 0 && idx < 12 && d ? `${Number(d)} ${MONTH_NAMES[idx]} ${y}` : iso;
}

function escFormula(s: string): string {
  return s.replace(/"/g, '""');
}

function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

function solidFill(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function thinBorder(argb: string = MONO.borderLight): Partial<ExcelJS.Borders> {
  const s: ExcelJS.Border = { style: "thin", color: { argb } };
  return { top: s, bottom: s, left: s, right: s };
}

function applyPageSetup(ws: ExcelJS.Worksheet, opts: { showGridLines?: boolean; printTitleRow?: number; freezeRow?: number } = {}) {
  ws.views = [
    {
      showGridLines: opts.showGridLines ?? true,
      ...(opts.freezeRow ? { state: "frozen" as const, ySplit: opts.freezeRow } : {}),
    },
  ];
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    ...(opts.printTitleRow ? { printTitlesRow: `${opts.printTitleRow}:${opts.printTitleRow}` } : {}),
  };
  ws.headerFooter = {
    oddFooter: "&LPT Eco Karya Teknologi (Crustea)&C&A&RHalaman &P dari &N",
  };
}

function styleSheetHeader(
  ws: ExcelJS.Worksheet,
  totalCols: number,
  title: string,
  subtitle: string,
  badgeText: string,
) {
  const lastCol = colLetter(totalCols);
  ws.mergeCells(`A1:${colLetter(Math.max(1, totalCols - 2))}1`);
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { name: FONT_NAME, size: 15, bold: true, color: { argb: MONO.black } };
  ws.getCell("A1").alignment = { vertical: "middle", horizontal: "left" };

  if (totalCols >= 3) {
    ws.mergeCells(`${colLetter(totalCols - 1)}1:${lastCol}1`);
    const badge = ws.getCell(`${colLetter(totalCols - 1)}1`);
    badge.value = badgeText;
    badge.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: MONO.white } };
    badge.fill = solidFill(MONO.black);
    badge.alignment = { vertical: "middle", horizontal: "center" };
  }

  ws.mergeCells(`A2:${lastCol}2`);
  ws.getCell("A2").value = subtitle;
  ws.getCell("A2").font = { name: FONT_NAME, size: 10, color: { argb: MONO.midGray } };
  ws.getCell("A2").alignment = { vertical: "middle", horizontal: "left" };

  ws.getRow(1).height = 24;
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 8;

  for (let c = 1; c <= totalCols; c++) {
    ws.getCell(2, c).border = { bottom: { style: "medium", color: { argb: MONO.black } } };
  }
}

function styleTableHeader(row: ExcelJS.Row, colCount: number, rightAlignedCols: number[] = [], centerCols: number[] = []) {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: MONO.white } };
    cell.fill = solidFill(MONO.black);
    cell.alignment = {
      vertical: "middle",
      horizontal: rightAlignedCols.includes(c) ? "right" : centerCols.includes(c) ? "center" : "left",
      wrapText: true,
    };
    cell.border = thinBorder(MONO.charcoal);
  }
}

function styleTotalRow(row: ExcelJS.Row, colCount: number, dark = false) {
  row.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: dark ? MONO.white : MONO.black } };
    cell.fill = solidFill(dark ? MONO.charcoal : MONO.fillSubtotal);
    cell.border = {
      top: { style: "thin", color: { argb: MONO.black } },
      bottom: { style: "double", color: { argb: MONO.black } },
      left: { style: "thin", color: { argb: MONO.borderLight } },
      right: { style: "thin", color: { argb: MONO.borderLight } },
    };
  }
}

function styleSectionBanner(ws: ExcelJS.Worksheet, rowNum: number, colCount: number, label: string) {
  ws.mergeCells(rowNum, 1, rowNum, colCount);
  const cell = ws.getCell(rowNum, 1);
  cell.value = label;
  cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: MONO.black } };
  cell.fill = solidFill(MONO.fillHeaderSub);
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  for (let c = 1; c <= colCount; c++) {
    ws.getCell(rowNum, c).border = {
      top: { style: "thin", color: { argb: MONO.borderDark } },
      bottom: { style: "thin", color: { argb: MONO.black } },
    };
  }
  ws.getRow(rowNum).height = 22;
}

export function buildDashboardFileName(project: Pick<DashboardExportProject, "number" | "name">, mode: DashboardExportMode, exportedAt: string): string {
  const safe = `${project.number}-${project.name}`
    .replace(/[^\w-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  const suffix = mode === "investor" ? "-Investor" : "";
  return `Dashboard-Realisasi-${safe}-${exportedAt.slice(0, 10)}${suffix}.xlsx`;
}

export async function buildDashboardWorkbook(input: DashboardExportInput): Promise<ArrayBuffer> {
  const ExcelJSModule = (await import("exceljs")).default;
  const wb = new ExcelJSModule.Workbook();
  wb.creator = "Crustea Portal";
  wb.created = new Date();
  wb.company = "PT Eco Karya Teknologi (Crustea)";

  const { mode, project, ledger, params, commodity, exportedAt, recipientLabel, attachmentsByTx, images } = input;
  const isInternal = mode === "internal";
  const badgeText = isInternal ? "VERSI INTERNAL" : "VERSI INVESTOR";
  const stageLabel = STAGE_LABEL[project.stage] ?? project.stage;
  const typeLabel = project.category || TYPE_LABEL[project.type] || project.type;
  const subtitle = `${project.number} · ${project.name} · ${typeLabel} · Tahap: ${stageLabel} · Dicetak ${formatDateId(exportedAt)}`;

  const budget = budgetReport(ledger);
  const profit = profitReport(ledger, params);
  const balances = stockBalances(ledger);
  const perf = investorPerformance({
    ledger,
    budget,
    profit,
    params,
    commodity,
    investorCapital: project.investorCapital ?? 0,
  });
  const hasStock = ledger.stockItems.length > 0 || ledger.stockMoves.length > 0;
  const lineNames = Object.fromEntries(ledger.budget.map((b) => [b.id, `${b.grp} · ${b.item}`]));

  // Buat semua sheet sesuai urutan baca eksekutif: Dashboard paling depan.
  const wsDash = wb.addWorksheet("Dashboard");
  const wsBudget = wb.addWorksheet("Anggaran vs Realisasi");
  const wsProfit = wb.addWorksheet("Laba Rugi & Arus Kas");
  const wsJournal = wb.addWorksheet("Jurnal Transaksi");
  const wsStock = hasStock ? wb.addWorksheet("Stok") : null;

  // =========================================================================
  // 1. SHEET JURNAL TRANSAKSI (dibangun lebih dulu agar nomor baris pasti)
  // =========================================================================
  const jHeaders = [
    "Tanggal",
    "Jenis",
    "Kategori",
    "Uraian",
    "Pos Anggaran",
    "Siklus",
    "ID Kolam",
    "Volume",
    "Satuan",
    "Kg/Sak",
    "Ekor/Kg",
    "Harga Satuan",
    "Masuk (Rp)",
    "Keluar (Rp)",
    "Status",
    ...(isInternal ? ["Bukti", "Catatan", "Dicatat Oleh"] : []),
  ];
  const jCols = jHeaders.length;
  styleSheetHeader(wsJournal, jCols, "JURNAL TRANSAKSI PROYEK", subtitle, badgeText);

  const jHeaderRow = 5;
  wsJournal.getRow(4).height = 6;
  const jHead = wsJournal.getRow(jHeaderRow);
  jHeaders.forEach((h, idx) => {
    jHead.getCell(idx + 1).value = h;
  });
  styleTableHeader(jHead, jCols, [8, 10, 11, 12, 13, 14], [1, 2, 6, 7, 9, 15]);

  // Urut kronologis (terlama -> terbaru) seperti buku kas.
  const sortedTx = [...ledger.transactions].sort((a, b) => a.tx_date.localeCompare(b.tx_date));
  const jFirst = jHeaderRow + 1;

  sortedTx.forEach((t, idx) => {
    const r = jFirst + idx;
    const row = wsJournal.getRow(r);
    const out = isOutflow(t.kind);
    const lineLabel = t.budget_line_id ? (lineNames[t.budget_line_id] ?? "") : out ? "Di luar anggaran" : "";

    row.getCell(1).value = new Date(`${t.tx_date}T00:00:00Z`);
    row.getCell(2).value = TX_KIND_SHORT[t.kind];
    row.getCell(3).value = t.category;
    row.getCell(4).value = t.description;
    row.getCell(5).value = lineLabel;
    row.getCell(6).value = t.cycle ?? "";
    row.getCell(7).value = t.pond ?? "";
    row.getCell(8).value = t.qty ?? "";
    row.getCell(9).value = t.uom ?? "";
    row.getCell(10).value = t.kg_per_sack ?? "";
    row.getCell(11).value = t.fish_per_kg ?? "";
    row.getCell(12).value = t.unit_price ?? "";
    row.getCell(13).value = out ? 0 : t.amount;
    row.getCell(14).value = out ? t.amount : 0;
    row.getCell(15).value = t.status === "unpaid" ? "Belum" : "Lunas";

    if (isInternal) {
      const attUrls = attachmentsByTx?.[t.id] ?? [];
      const proofParts = [...attUrls];
      if (t.proof && !proofParts.includes(t.proof)) proofParts.push(t.proof);
      row.getCell(16).value = proofParts.join("\n");
      row.getCell(17).value = t.note ?? "";
      row.getCell(18).value = t.creator?.full_name ?? "";
    }

    const zebra = idx % 2 === 1;
    row.height = 19;
    for (let c = 1; c <= jCols; c++) {
      const cell = row.getCell(c);
      cell.font = { name: FONT_NAME, size: 9.5, color: { argb: MONO.black } };
      if (zebra) cell.fill = solidFill(MONO.fillZebra);
      cell.border = thinBorder(MONO.borderSoft);
      cell.alignment = {
        vertical: "middle",
        horizontal: [8, 10, 11, 12, 13, 14].includes(c) ? "right" : [1, 2, 6, 7, 9, 15].includes(c) ? "center" : "left",
        wrapText: c === 4 || c === 5 || c === 16 || c === 17,
      };
    }
    row.getCell(1).numFmt = DATE_FMT;
    row.getCell(8).numFmt = NUM_QTY;
    row.getCell(10).numFmt = NUM_QTY;
    row.getCell(11).numFmt = NUM_QTY;
    row.getCell(12).numFmt = NUM_RP;
    row.getCell(13).numFmt = NUM_RP;
    row.getCell(14).numFmt = NUM_RP;
    if (t.status === "unpaid") {
      row.getCell(15).font = { name: FONT_NAME, size: 9.5, bold: true, italic: true, color: { argb: MONO.darkGray } };
    }
  });

  const jLast = sortedTx.length > 0 ? jFirst + sortedTx.length - 1 : jFirst;
  const jHasRows = sortedTx.length > 0;
  const jTotalRowNum = jHasRows ? jLast + 1 : jFirst;

  if (!jHasRows) {
    wsJournal.mergeCells(jFirst, 1, jFirst, jCols);
    const emptyCell = wsJournal.getCell(jFirst, 1);
    emptyCell.value = "Belum ada transaksi tercatat pada proyek ini.";
    emptyCell.font = { name: FONT_NAME, size: 10, italic: true, color: { argb: MONO.midGray } };
    emptyCell.alignment = { vertical: "middle", horizontal: "center" };
    wsJournal.getRow(jFirst).height = 24;
  } else {
    const jTot = wsJournal.getRow(jTotalRowNum);
    const sumIn = sortedTx.filter((t) => !isOutflow(t.kind)).reduce((s, t) => s + t.amount, 0);
    const sumOut = sortedTx.filter((t) => isOutflow(t.kind)).reduce((s, t) => s + t.amount, 0);
    jTot.getCell(1).value = "TOTAL";
    jTot.getCell(4).value = `${sortedTx.length} transaksi`;
    jTot.getCell(13).value = { formula: `SUM(M${jFirst}:M${jLast})`, result: sumIn };
    jTot.getCell(14).value = { formula: `SUM(N${jFirst}:N${jLast})`, result: sumOut };
    styleTotalRow(jTot, jCols, false);
    jTot.getCell(13).numFmt = NUM_RP_ZERO;
    jTot.getCell(14).numFmt = NUM_RP_ZERO;
    jTot.getCell(13).alignment = { vertical: "middle", horizontal: "right" };
    jTot.getCell(14).alignment = { vertical: "middle", horizontal: "right" };
    wsJournal.autoFilter = { from: { row: jHeaderRow, column: 1 }, to: { row: jLast, column: jCols } };
  }

  const jWidths = [13, 13, 18, 34, 26, 8, 10, 10, 9, 9, 10, 15, 16, 16, 10, ...(isInternal ? [28, 26, 18] : [])];
  jWidths.forEach((w, i) => {
    wsJournal.getColumn(i + 1).width = w;
  });
  applyPageSetup(wsJournal, { showGridLines: true, printTitleRow: jHeaderRow, freezeRow: jHeaderRow });

  // Helper referensi range Jurnal untuk rumus SUMIFS di sheet lain.
  const jSheet = "'Jurnal Transaksi'";
  const jKindRange = `${jSheet}!$B$${jFirst}:$B$${jLast}`;
  const jCatRange = `${jSheet}!$C$${jFirst}:$C$${jLast}`;
  const jLineRange = `${jSheet}!$E$${jFirst}:$E$${jLast}`;
  const jInRange = `${jSheet}!$M$${jFirst}:$M$${jLast}`;
  const jOutRange = `${jSheet}!$N$${jFirst}:$N$${jLast}`;
  const jStatusRange = `${jSheet}!$O$${jFirst}:$O$${jLast}`;

  // =========================================================================
  // 2. SHEET ANGGARAN VS REALISASI
  // =========================================================================
  const bCols = 13;
  styleSheetHeader(wsBudget, bCols, "ANGGARAN VS REALISASI PROYEK", subtitle, badgeText);
  wsBudget.getRow(4).height = 6;

  const bHeaderRow = 5;
  const bHeaders = [
    "No",
    "Jenis",
    "Kelompok",
    "Pos Anggaran",
    "Volume",
    "Satuan",
    "Harga Satuan",
    "Anggaran (Rp)",
    "Realisasi (Rp)",
    "Selisih (Rp)",
    "Serapan",
    "Belum Lunas (Rp)",
    "Jml Trx",
  ];
  const bHead = wsBudget.getRow(bHeaderRow);
  bHeaders.forEach((h, i) => {
    bHead.getCell(i + 1).value = h;
  });
  styleTableHeader(bHead, bCols, [5, 7, 8, 9, 10, 11, 12, 13], [1, 2, 6]);

  // Cek apakah setiap kombinasi (kind, grp · item) unik agar SUMIFS 100% akurat.
  const labelKindCounts = new Map<string, number>();
  for (const bl of ledger.budget) {
    const k = `${bl.kind}|${bl.grp} · ${bl.item}`;
    labelKindCounts.set(k, (labelKindCounts.get(k) ?? 0) + 1);
  }

  let bRow = bHeaderRow + 1;
  let itemNo = 0;
  const costSubtotalRows: number[] = [];
  const incomeSubtotalRows: number[] = [];
  const txKindForBudget: Record<"capex" | "expense" | "income", TxKind> = {
    capex: "capex",
    expense: "expense",
    income: "income",
  };

  for (const g of budget.groups) {
    // Sub-banner kelompok
    wsBudget.mergeCells(bRow, 1, bRow, bCols);
    const grpCell = wsBudget.getCell(bRow, 1);
    grpCell.value = `${BUDGET_KIND_LABEL[g.kind]} — ${g.grp}`;
    grpCell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: MONO.black } };
    grpCell.fill = solidFill(MONO.fillHeaderSub);
    grpCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    for (let c = 1; c <= bCols; c++) {
      wsBudget.getCell(bRow, c).border = thinBorder(MONO.borderDark);
    }
    wsBudget.getRow(bRow).height = 20;
    bRow++;

    const grpStart = bRow;
    const isInc = g.kind === "income";
    const txShort = TX_KIND_SHORT[txKindForBudget[g.kind]];
    const sumCol = isInc ? jInRange : jOutRange;

    for (const la of g.lines) {
      itemNo++;
      const row = wsBudget.getRow(bRow);
      const fullLabel = `${la.line.grp} · ${la.line.item}`;
      const isUnique = (labelKindCounts.get(`${la.line.kind}|${fullLabel}`) ?? 0) === 1;

      row.getCell(1).value = itemNo;
      row.getCell(2).value = BUDGET_KIND_LABEL[la.line.kind];
      row.getCell(3).value = la.line.grp;
      row.getCell(4).value = la.line.item;
      row.getCell(5).value = la.line.qty;
      row.getCell(6).value = la.line.uom ?? "";
      row.getCell(7).value = la.line.price;
      row.getCell(8).value = la.line.amount;

      if (jHasRows && isUnique) {
        const crit = escFormula(fullLabel);
        row.getCell(9).value = {
          formula: `SUMIFS(${sumCol},${jLineRange},"${crit}",${jKindRange},"${txShort}")`,
          result: la.actual,
        };
        row.getCell(12).value = {
          formula: `SUMIFS(${sumCol},${jLineRange},"${crit}",${jKindRange},"${txShort}",${jStatusRange},"Belum")`,
          result: la.unpaid,
        };
        row.getCell(13).value = {
          formula: `COUNTIFS(${jLineRange},"${crit}",${jKindRange},"${txShort}")`,
          result: la.count,
        };
      } else {
        row.getCell(9).value = la.actual;
        row.getCell(12).value = la.unpaid;
        row.getCell(13).value = la.count;
      }

      const diffVal = isInc ? la.actual - la.line.amount : la.line.amount - la.actual;
      row.getCell(10).value = {
        formula: isInc ? `I${bRow}-H${bRow}` : `H${bRow}-I${bRow}`,
        result: diffVal,
      };
      const pctVal = la.line.amount > 0 ? la.actual / la.line.amount : 0;
      row.getCell(11).value = {
        formula: `IFERROR(I${bRow}/H${bRow},0)`,
        result: pctVal,
      };

      const zebra = (bRow - grpStart) % 2 === 1;
      row.height = 19;
      for (let c = 1; c <= bCols; c++) {
        const cell = row.getCell(c);
        cell.font = { name: FONT_NAME, size: 9.5, color: { argb: MONO.black } };
        if (zebra) cell.fill = solidFill(MONO.fillZebra);
        cell.border = thinBorder(MONO.borderSoft);
        cell.alignment = {
          vertical: "middle",
          horizontal: [5, 7, 8, 9, 10, 11, 12, 13].includes(c) ? "right" : [1, 6].includes(c) ? "center" : "left",
          wrapText: c === 4,
        };
      }
      row.getCell(5).numFmt = NUM_QTY;
      row.getCell(7).numFmt = NUM_RP;
      row.getCell(8).numFmt = NUM_RP_ZERO;
      row.getCell(9).numFmt = NUM_RP_ZERO;
      row.getCell(10).numFmt = NUM_RP_ZERO;
      row.getCell(11).numFmt = NUM_PCT;
      row.getCell(12).numFmt = NUM_RP;
      row.getCell(13).numFmt = NUM_INT;
      // Tandai overbudget (biaya > anggaran) dengan bold miring (tetap monokrom).
      if (!isInc && la.actual > la.line.amount && la.line.amount > 0) {
        row.getCell(10).font = { name: FONT_NAME, size: 9.5, bold: true, italic: true, color: { argb: MONO.black } };
        row.getCell(11).font = { name: FONT_NAME, size: 9.5, bold: true, italic: true, color: { argb: MONO.black } };
      }
      bRow++;
    }

    const grpEnd = bRow - 1;
    const subRow = wsBudget.getRow(bRow);
    const subUnpaid = g.lines.reduce((s, l) => s + l.unpaid, 0);
    const subCount = g.lines.reduce((s, l) => s + l.count, 0);
    const subDiff = isInc ? g.actual - g.budget : g.budget - g.actual;
    subRow.getCell(3).value = `Subtotal ${g.grp}`;
    subRow.getCell(8).value = { formula: `SUM(H${grpStart}:H${grpEnd})`, result: g.budget };
    subRow.getCell(9).value = { formula: `SUM(I${grpStart}:I${grpEnd})`, result: g.actual };
    subRow.getCell(10).value = { formula: isInc ? `I${bRow}-H${bRow}` : `H${bRow}-I${bRow}`, result: subDiff };
    subRow.getCell(11).value = { formula: `IFERROR(I${bRow}/H${bRow},0)`, result: g.budget > 0 ? g.actual / g.budget : 0 };
    subRow.getCell(12).value = { formula: `SUM(L${grpStart}:L${grpEnd})`, result: subUnpaid };
    subRow.getCell(13).value = { formula: `SUM(M${grpStart}:M${grpEnd})`, result: subCount };

    subRow.height = 20;
    for (let c = 1; c <= bCols; c++) {
      const cell = subRow.getCell(c);
      cell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: MONO.black } };
      cell.fill = solidFill(MONO.fillSubtotal);
      cell.border = {
        top: { style: "thin", color: { argb: MONO.borderDark } },
        bottom: { style: "thin", color: { argb: MONO.black } },
        left: { style: "thin", color: { argb: MONO.borderSoft } },
        right: { style: "thin", color: { argb: MONO.borderSoft } },
      };
      if ([8, 9, 10, 11, 12, 13].includes(c)) cell.alignment = { vertical: "middle", horizontal: "right" };
    }
    subRow.getCell(8).numFmt = NUM_RP_ZERO;
    subRow.getCell(9).numFmt = NUM_RP_ZERO;
    subRow.getCell(10).numFmt = NUM_RP_ZERO;
    subRow.getCell(11).numFmt = NUM_PCT;
    subRow.getCell(12).numFmt = NUM_RP;
    subRow.getCell(13).numFmt = NUM_INT;

    if (isInc) incomeSubtotalRows.push(bRow);
    else costSubtotalRows.push(bRow);
    bRow++;
  }

  // Baris Biaya di Luar Anggaran
  const outsideRowNum = bRow;
  const outRow = wsBudget.getRow(outsideRowNum);
  const outUnpaid = budget.outside.filter((t) => t.status === "unpaid").reduce((s, t) => s + t.amount, 0);
  outRow.getCell(2).value = "Di luar anggaran";
  outRow.getCell(4).value = "Biaya / Capex tanpa pos anggaran";
  outRow.getCell(8).value = 0;
  if (jHasRows) {
    outRow.getCell(9).value = {
      formula: `SUMIFS(${jOutRange},${jLineRange},"Di luar anggaran")`,
      result: budget.outsideTotal,
    };
    outRow.getCell(12).value = {
      formula: `SUMIFS(${jOutRange},${jLineRange},"Di luar anggaran",${jStatusRange},"Belum")`,
      result: outUnpaid,
    };
    outRow.getCell(13).value = {
      formula: `COUNTIFS(${jLineRange},"Di luar anggaran")`,
      result: budget.outside.length,
    };
  } else {
    outRow.getCell(9).value = 0;
    outRow.getCell(12).value = 0;
    outRow.getCell(13).value = 0;
  }
  outRow.getCell(10).value = { formula: `H${outsideRowNum}-I${outsideRowNum}`, result: -budget.outsideTotal };
  outRow.getCell(11).value = 0;
  outRow.height = 20;
  for (let c = 1; c <= bCols; c++) {
    const cell = outRow.getCell(c);
    cell.font = { name: FONT_NAME, size: 9.5, italic: true, color: { argb: MONO.darkGray } };
    cell.border = thinBorder(MONO.borderLight);
    if ([8, 9, 10, 11, 12, 13].includes(c)) cell.alignment = { vertical: "middle", horizontal: "right" };
  }
  outRow.getCell(8).numFmt = NUM_RP_ZERO;
  outRow.getCell(9).numFmt = NUM_RP_ZERO;
  outRow.getCell(10).numFmt = NUM_RP_ZERO;
  outRow.getCell(11).numFmt = NUM_PCT;
  outRow.getCell(12).numFmt = NUM_RP;
  outRow.getCell(13).numFmt = NUM_INT;
  bRow++;

  // Baris Grand Total Biaya (Capex + Biaya + Di luar anggaran)
  const totalCostRowNum = bRow;
  const tcRow = wsBudget.getRow(totalCostRowNum);
  const sumRefs = (rows: number[], col: string, extra?: string) => {
    const parts = [...rows.map((r) => `${col}${r}`), ...(extra ? [extra] : [])];
    return parts.length > 0 ? parts.join("+") : "0";
  };
  tcRow.getCell(2).value = "TOTAL BIAYA & CAPEX";
  tcRow.getCell(8).value = { formula: sumRefs(costSubtotalRows, "H"), result: budget.costBudget };
  tcRow.getCell(9).value = { formula: sumRefs(costSubtotalRows, "I", `I${outsideRowNum}`), result: budget.costActual };
  tcRow.getCell(10).value = { formula: `H${totalCostRowNum}-I${totalCostRowNum}`, result: budget.costBudget - budget.costActual };
  tcRow.getCell(11).value = {
    formula: `IFERROR(I${totalCostRowNum}/H${totalCostRowNum},0)`,
    result: budget.costBudget > 0 ? budget.costActual / budget.costBudget : 0,
  };
  tcRow.getCell(12).value = { formula: sumRefs(costSubtotalRows, "L", `L${outsideRowNum}`), result: budget.unpaid };
  tcRow.getCell(13).value = {
    formula: sumRefs(costSubtotalRows, "M", `M${outsideRowNum}`),
    result: ledger.transactions.filter((t) => isOutflow(t.kind)).length,
  };
  styleTotalRow(tcRow, bCols, true);
  [8, 9, 10, 11, 12, 13].forEach((c) => {
    tcRow.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
  });
  tcRow.getCell(8).numFmt = NUM_RP_ZERO;
  tcRow.getCell(9).numFmt = NUM_RP_ZERO;
  tcRow.getCell(10).numFmt = NUM_RP_ZERO;
  tcRow.getCell(11).numFmt = NUM_PCT;
  tcRow.getCell(12).numFmt = NUM_RP_ZERO;
  tcRow.getCell(13).numFmt = NUM_INT;
  bRow++;

  // Baris Grand Total Target Pendapatan
  const totalIncRowNum = bRow;
  const tiRow = wsBudget.getRow(totalIncRowNum);
  tiRow.getCell(2).value = "TOTAL TARGET PENDAPATAN";
  tiRow.getCell(8).value = { formula: sumRefs(incomeSubtotalRows, "H"), result: budget.incomeBudget };
  tiRow.getCell(9).value = jHasRows
    ? { formula: `SUMIFS(${jInRange},${jKindRange},"Pemasukan")`, result: budget.incomeActual }
    : budget.incomeActual;
  tiRow.getCell(10).value = { formula: `I${totalIncRowNum}-H${totalIncRowNum}`, result: budget.incomeActual - budget.incomeBudget };
  tiRow.getCell(11).value = {
    formula: `IFERROR(I${totalIncRowNum}/H${totalIncRowNum},0)`,
    result: budget.incomeBudget > 0 ? budget.incomeActual / budget.incomeBudget : 0,
  };
  tiRow.getCell(12).value = jHasRows
    ? { formula: `SUMIFS(${jInRange},${jKindRange},"Pemasukan",${jStatusRange},"Belum")`, result: ledger.transactions.filter((t) => t.kind === "income" && t.status === "unpaid").reduce((s, t) => s + t.amount, 0) }
    : 0;
  tiRow.getCell(13).value = jHasRows
    ? { formula: `COUNTIFS(${jKindRange},"Pemasukan")`, result: ledger.transactions.filter((t) => t.kind === "income").length }
    : 0;
  styleTotalRow(tiRow, bCols, false);
  [8, 9, 10, 11, 12, 13].forEach((c) => {
    tiRow.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
  });
  tiRow.getCell(8).numFmt = NUM_RP_ZERO;
  tiRow.getCell(9).numFmt = NUM_RP_ZERO;
  tiRow.getCell(10).numFmt = NUM_RP_ZERO;
  tiRow.getCell(11).numFmt = NUM_PCT;
  tiRow.getCell(12).numFmt = NUM_RP;
  tiRow.getCell(13).numFmt = NUM_INT;

  [5, 22, 16, 32, 10, 9, 15, 17, 17, 16, 10, 16, 9].forEach((w, i) => {
    wsBudget.getColumn(i + 1).width = w;
  });
  applyPageSetup(wsBudget, { showGridLines: true, printTitleRow: bHeaderRow, freezeRow: bHeaderRow });

  // =========================================================================
  // 3. SHEET LABA RUGI & ARUS KAS
  // =========================================================================
  const pCols = Math.max(7, profit.cycles.length > 0 ? 9 + profit.cycleCategories.length : 7);
  styleSheetHeader(wsProfit, pCols, "LAPORAN LABA RUGI & ARUS KAS", subtitle, badgeText);
  wsProfit.getRow(4).height = 8;

  let pRow = 5;
  styleSectionBanner(wsProfit, pRow, 6, "A. LAPORAN LABA RUGI (AKRUAL — SEMUA TRANSAKSI)");
  pRow++;

  const plHead = wsProfit.getRow(pRow);
  ["Komponen", "Kategori / Keterangan", "Nominal (Rp)", "Porsi (%)"].forEach((h, i) => {
    const colIdx = i === 0 ? 1 : i === 1 ? 2 : i === 2 ? 4 : 5;
    plHead.getCell(colIdx).value = h;
  });
  wsProfit.mergeCells(pRow, 2, pRow, 3);
  styleTableHeader(plHead, 5, [4, 5], []);
  pRow++;

  const addPlRow = (
    comp: string,
    desc: string,
    val: ExcelJS.CellValue,
    pctVal: ExcelJS.CellValue | null,
    opts: { bold?: boolean; fill?: string; borderBottom?: "thin" | "double"; numFmt?: string } = {},
  ) => {
    const r = pRow++;
    wsProfit.mergeCells(r, 2, r, 3);
    const row = wsProfit.getRow(r);
    row.getCell(1).value = comp;
    row.getCell(2).value = desc;
    row.getCell(4).value = val;
    if (pctVal !== null) row.getCell(5).value = pctVal;
    row.height = opts.bold ? 21 : 19;
    for (let c = 1; c <= 5; c++) {
      const cell = row.getCell(c);
      cell.font = { name: FONT_NAME, size: 9.5, bold: !!opts.bold, color: { argb: MONO.black } };
      if (opts.fill) cell.fill = solidFill(opts.fill);
      cell.border = {
        top: { style: "thin", color: { argb: MONO.borderSoft } },
        bottom: { style: opts.borderBottom ?? "thin", color: { argb: opts.borderBottom ? MONO.black : MONO.borderSoft } },
        left: { style: "thin", color: { argb: MONO.borderSoft } },
        right: { style: "thin", color: { argb: MONO.borderSoft } },
      };
      cell.alignment = { vertical: "middle", horizontal: c >= 4 ? "right" : "left" };
    }
    row.getCell(4).numFmt = opts.numFmt ?? NUM_RP_ZERO;
    if (pctVal !== null) row.getCell(5).numFmt = NUM_PCT;
    return r;
  };

  // Pendapatan per kategori
  const incStartRow = pRow;
  if (profit.incomeByCategory.length === 0) {
    addPlRow("Pendapatan", "Belum ada pemasukan", 0, 0);
  } else {
    for (const ic of profit.incomeByCategory) {
      const f = jHasRows
        ? {
            formula: `SUMIFS(${jInRange},${jKindRange},"Pemasukan",${jCatRange},"${escFormula(ic.category)}")`,
            result: ic.amount,
          }
        : ic.amount;
      addPlRow("Pendapatan", ic.category, f, null);
    }
  }
  const incEndRow = pRow - 1;
  const plTotalIncRow = addPlRow(
    "TOTAL PENDAPATAN",
    "Seluruh pemasukan penjualan proyek",
    { formula: `SUM(D${incStartRow}:D${incEndRow})`, result: profit.income },
    1,
    { bold: true, fill: MONO.fillSubtotal, borderBottom: "thin" },
  );
  // Isi persentase tiap baris pendapatan terhadap total pendapatan
  for (let r = incStartRow; r <= incEndRow; r++) {
    const amt = profit.incomeByCategory[r - incStartRow]?.amount ?? 0;
    wsProfit.getCell(r, 5).value = {
      formula: `IFERROR(D${r}/$D$${plTotalIncRow},0)`,
      result: profit.income > 0 ? amt / profit.income : 0,
    };
    wsProfit.getCell(r, 5).numFmt = NUM_PCT;
  }

  // Biaya operasional per kategori
  const expStartRow = pRow;
  if (profit.expenseByCategory.length === 0) {
    addPlRow("Biaya Operasional", "Belum ada biaya operasional", 0, 0);
  } else {
    for (const ec of profit.expenseByCategory) {
      const f = jHasRows
        ? {
            formula: `SUMIFS(${jOutRange},${jKindRange},"Biaya",${jCatRange},"${escFormula(ec.category)}")`,
            result: ec.amount,
          }
        : ec.amount;
      addPlRow("Biaya Operasional", ec.category, f, null);
    }
  }
  const expEndRow = pRow - 1;
  const plTotalExpRow = addPlRow(
    "TOTAL BIAYA OPERASIONAL",
    "Tidak termasuk Capex (investasi awal)",
    { formula: `SUM(D${expStartRow}:D${expEndRow})`, result: profit.expense },
    { formula: `IFERROR(D${pRow}/$D$${plTotalIncRow},0)`, result: profit.income > 0 ? profit.expense / profit.income : 0 },
    { bold: true, fill: MONO.fillSubtotal, borderBottom: "thin" },
  );
  for (let r = expStartRow; r <= expEndRow; r++) {
    const amt = profit.expenseByCategory[r - expStartRow]?.amount ?? 0;
    wsProfit.getCell(r, 5).value = {
      formula: `IFERROR(D${r}/$D$${plTotalExpRow},0)`,
      result: profit.expense > 0 ? amt / profit.expense : 0,
    };
    wsProfit.getCell(r, 5).numFmt = NUM_PCT;
  }

  // Laba Kotor, Bonus, Zakat, Laba Bersih, Bagi Hasil
  const plGrossRow = addPlRow(
    "LABA / RUGI KOTOR",
    "Pendapatan dikurangi Biaya Operasional",
    { formula: `D${plTotalIncRow}-D${plTotalExpRow}`, result: profit.gross },
    { formula: `IFERROR(D${pRow}/$D$${plTotalIncRow},0)`, result: profit.margin ?? 0 },
    { bold: true, fill: MONO.fillHeaderSub, borderBottom: "thin" },
  );

  const bonusPct = (params?.bonus_pct ?? 0) / 100;
  const zakatPct = (params?.zakat_pct ?? 0) / 100;
  const investorPct = (params?.investor_pct ?? 0) / 100;

  let plBonusRow: number | null = null;
  let plZakatRow: number | null = null;
  if (params && (params.bonus_pct > 0 || params.zakat_pct > 0)) {
    plBonusRow = addPlRow(
      "Bonus Pengelola",
      `${params.bonus_pct}% dari laba kotor positif`,
      { formula: `MAX(0,D${plGrossRow})*${bonusPct}`, result: profit.bonus },
      bonusPct,
    );
    plZakatRow = addPlRow(
      "Zakat",
      `${params.zakat_pct}% dari laba kotor positif`,
      { formula: `MAX(0,D${plGrossRow})*${zakatPct}`, result: profit.zakat },
      zakatPct,
    );
  }

  const netFormula =
    plBonusRow && plZakatRow ? `D${plGrossRow}-D${plBonusRow}-D${plZakatRow}` : `D${plGrossRow}`;
  const plNetRow = addPlRow(
    "LABA / RUGI BERSIH",
    plBonusRow ? "Setelah bonus & zakat" : "Laba bersih operasional",
    { formula: netFormula, result: profit.net },
    { formula: `IFERROR(D${pRow}/$D$${plTotalIncRow},0)`, result: profit.income > 0 ? profit.net / profit.income : 0 },
    { bold: true, fill: MONO.fillHeaderSub, borderBottom: "double" },
  );

  let plInvestorShareRow: number | null = null;
  let plCrusteaShareRow: number | null = null;
  if (profit.investorShare !== null && profit.crusteaShare !== null && params) {
    plInvestorShareRow = addPlRow(
      "Bagian Investor",
      `${params.investor_pct}% dari laba bersih positif`,
      { formula: `MAX(0,D${plNetRow})*${investorPct}`, result: profit.investorShare },
      investorPct,
      { bold: true },
    );
    plCrusteaShareRow = addPlRow(
      "Bagian Crustea",
      `Sisa laba bersih (${100 - params.investor_pct}%)`,
      { formula: `D${plNetRow}-D${plInvestorShareRow}`, result: profit.crusteaShare },
      1 - investorPct,
      { bold: true },
    );
  }

  pRow++; // spasi

  // BAGIAN B: ARUS KAS (TRANSAKSI LUNAS)
  styleSectionBanner(wsProfit, pRow, 6, "B. RINGKASAN ARUS KAS (HANYA TRANSAKSI LUNAS)");
  pRow++;

  const cfHead = wsProfit.getRow(pRow);
  wsProfit.mergeCells(pRow, 2, pRow, 3);
  cfHead.getCell(1).value = "Arus Kas";
  cfHead.getCell(2).value = "Keterangan";
  cfHead.getCell(4).value = "Nominal (Rp)";
  cfHead.getCell(5).value = "Status";
  styleTableHeader(cfHead, 5, [4], [5]);
  pRow++;

  const addCfRow = (label: string, desc: string, val: ExcelJS.CellValue, statusText: string, bold = false, fill?: string, doubleBottom = false) => {
    const r = pRow++;
    wsProfit.mergeCells(r, 2, r, 3);
    const row = wsProfit.getRow(r);
    row.getCell(1).value = label;
    row.getCell(2).value = desc;
    row.getCell(4).value = val;
    row.getCell(5).value = statusText;
    row.height = bold ? 21 : 19;
    for (let c = 1; c <= 5; c++) {
      const cell = row.getCell(c);
      cell.font = { name: FONT_NAME, size: 9.5, bold, color: { argb: MONO.black } };
      if (fill) cell.fill = solidFill(fill);
      cell.border = {
        top: { style: "thin", color: { argb: MONO.borderSoft } },
        bottom: { style: doubleBottom ? "double" : "thin", color: { argb: doubleBottom ? MONO.black : MONO.borderSoft } },
        left: { style: "thin", color: { argb: MONO.borderSoft } },
        right: { style: "thin", color: { argb: MONO.borderSoft } },
      };
      cell.alignment = { vertical: "middle", horizontal: c === 4 ? "right" : c === 5 ? "center" : "left" };
    }
    row.getCell(4).numFmt = NUM_RP_ZERO;
    return r;
  };

  const cfCapInRow = addCfRow(
    "Modal Masuk",
    "Dana modal investor / kerja yang sudah diterima",
    jHasRows ? { formula: `SUMIFS(${jInRange},${jKindRange},"Modal masuk",${jStatusRange},"Lunas")`, result: profit.cashFlow.capitalIn } : 0,
    "Lunas",
  );
  const cfIncRow = addCfRow(
    "Pemasukan",
    "Pemasukan penjualan yang sudah diterima",
    jHasRows ? { formula: `SUMIFS(${jInRange},${jKindRange},"Pemasukan",${jStatusRange},"Lunas")`, result: profit.cashFlow.income } : 0,
    "Lunas",
  );
  const cfExpRow = addCfRow(
    "Biaya Operasional",
    "Biaya operasional yang sudah dibayar",
    jHasRows ? { formula: `SUMIFS(${jOutRange},${jKindRange},"Biaya",${jStatusRange},"Lunas")`, result: profit.cashFlow.expense } : 0,
    "Lunas",
  );
  const cfCapexRow = addCfRow(
    "Investasi Awal (Capex)",
    "Pembelian peralatan / konstruksi yang sudah dibayar",
    jHasRows ? { formula: `SUMIFS(${jOutRange},${jKindRange},"Capex",${jStatusRange},"Lunas")`, result: profit.cashFlow.capex } : 0,
    "Lunas",
  );
  const cfCashRow = addCfRow(
    "SALDO KAS SAAT INI",
    "Modal Masuk + Pemasukan − Biaya − Capex (Lunas)",
    { formula: `D${cfCapInRow}+D${cfIncRow}-D${cfExpRow}-D${cfCapexRow}`, result: profit.cash },
    "Lunas",
    true,
    MONO.fillHeaderSub,
    true,
  );
  const cfRecvRow = addCfRow(
    "Piutang Belum Diterima",
    "Pemasukan / modal masuk berstatus Belum Lunas",
    jHasRows ? { formula: `SUMIFS(${jInRange},${jStatusRange},"Belum")`, result: profit.receivable } : 0,
    "Belum",
  );
  const cfPayRow = addCfRow(
    "Utang Belum Dibayar",
    "Biaya / Capex berstatus Belum Lunas",
    jHasRows ? { formula: `SUMIFS(${jOutRange},${jStatusRange},"Belum")`, result: profit.payable } : 0,
    "Belum",
  );
  const cfSettledRow = addCfRow(
    "PROYEKSI KAS BILA LUNAS",
    "Saldo Kas + Piutang − Utang",
    { formula: `D${cfCashRow}+D${cfRecvRow}-D${cfPayRow}`, result: profit.cashIfSettled },
    "Proyeksi",
    true,
    MONO.fillSubtotal,
  );

  pRow++; // spasi

  // BAGIAN C: REKAP BULANAN
  if (profit.months.length > 0) {
    styleSectionBanner(wsProfit, pRow, 6, "C. REKAP KEUANGAN PER BULAN");
    pRow++;
    const mHead = wsProfit.getRow(pRow);
    ["Bulan", "Modal Masuk (Rp)", "Pemasukan (Rp)", "Biaya Operasional (Rp)", "Capex (Rp)", "Laba Operasional (Rp)"].forEach((h, i) => {
      mHead.getCell(i + 1).value = h;
    });
    styleTableHeader(mHead, 6, [2, 3, 4, 5, 6], [1]);
    pRow++;

    const mStart = pRow;
    profit.months.forEach((m, idx) => {
      const r = pRow++;
      const row = wsProfit.getRow(r);
      row.getCell(1).value = formatMonthId(m.month);
      row.getCell(2).value = m.capitalIn;
      row.getCell(3).value = m.income;
      row.getCell(4).value = m.expense;
      row.getCell(5).value = m.capex;
      row.getCell(6).value = { formula: `C${r}-D${r}`, result: m.profit };
      row.height = 19;
      for (let c = 1; c <= 6; c++) {
        const cell = row.getCell(c);
        cell.font = { name: FONT_NAME, size: 9.5, color: { argb: MONO.black } };
        if (idx % 2 === 1) cell.fill = solidFill(MONO.fillZebra);
        cell.border = thinBorder(MONO.borderSoft);
        cell.alignment = { vertical: "middle", horizontal: c === 1 ? "center" : "right" };
        if (c >= 2) cell.numFmt = NUM_RP;
      }
      row.getCell(6).numFmt = NUM_RP_ZERO;
    });
    const mEnd = pRow - 1;
    const mTot = wsProfit.getRow(pRow++);
    mTot.getCell(1).value = "TOTAL";
    for (let c = 2; c <= 6; c++) {
      const col = colLetter(c);
      const resVal =
        c === 2
          ? profit.capitalIn
          : c === 3
            ? profit.income
            : c === 4
              ? profit.expense
              : c === 5
                ? profit.capex
                : profit.gross;
      mTot.getCell(c).value = { formula: `SUM(${col}${mStart}:${col}${mEnd})`, result: resVal };
      mTot.getCell(c).numFmt = NUM_RP_ZERO;
      mTot.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
    }
    styleTotalRow(mTot, 6, false);
    mTot.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
    pRow++;
  }

  // BAGIAN D: REKAP PER SIKLUS (BUDIDAYA)
  if (profit.cycles.length > 0) {
    const cHeaders = [
      "Siklus",
      ...profit.cycleCategories,
      "Total Biaya (Rp)",
      "Pemasukan (Rp)",
      "Laba (Rp)",
      "Benih (ekor)",
      "Pakan (kg)",
      "Panen (kg)",
      "FCR",
      "SR (%)",
    ];
    const cCount = cHeaders.length;
    styleSectionBanner(wsProfit, pRow, cCount, "D. REKAP PER SIKLUS BUDIDAYA");
    pRow++;
    const cHead = wsProfit.getRow(pRow++);
    cHeaders.forEach((h, i) => {
      cHead.getCell(i + 1).value = h;
    });
    styleTableHeader(
      cHead,
      cCount,
      Array.from({ length: cCount - 1 }, (_, i) => i + 2),
      [1],
    );

    const catCount = profit.cycleCategories.length;
    const costColIdx = 2 + catCount;
    const incColIdx = costColIdx + 1;
    const profColIdx = incColIdx + 1;
    const seedColIdx = profColIdx + 1;
    const feedColIdx = seedColIdx + 1;
    const harvColIdx = feedColIdx + 1;
    const fcrColIdx = harvColIdx + 1;
    const srColIdx = fcrColIdx + 1;

    const cStart = pRow;
    profit.cycles.forEach((cy, idx) => {
      const r = pRow++;
      const row = wsProfit.getRow(r);
      row.getCell(1).value = `Siklus ${cy.cycle}`;
      profit.cycleCategories.forEach((cat, i) => {
        row.getCell(2 + i).value = cy.costByCategory[cat] ?? 0;
      });
      row.getCell(costColIdx).value =
        catCount > 0
          ? { formula: `SUM(B${r}:${colLetter(1 + catCount)}${r})`, result: cy.cost }
          : cy.cost;
      row.getCell(incColIdx).value = cy.income;
      row.getCell(profColIdx).value = {
        formula: `${colLetter(incColIdx)}${r}-${colLetter(costColIdx)}${r}`,
        result: cy.profit,
      };
      row.getCell(seedColIdx).value = cy.seedFish || "";
      row.getCell(feedColIdx).value = cy.feedKg || "";
      row.getCell(harvColIdx).value = cy.harvestKg || "";
      row.getCell(fcrColIdx).value =
        cy.fcr !== null
          ? { formula: `IFERROR(${colLetter(feedColIdx)}${r}/${colLetter(harvColIdx)}${r},"")`, result: cy.fcr }
          : "";
      row.getCell(srColIdx).value = cy.survival !== null ? cy.survival : "";

      row.height = 19;
      for (let c = 1; c <= cCount; c++) {
        const cell = row.getCell(c);
        cell.font = { name: FONT_NAME, size: 9.5, color: { argb: MONO.black } };
        if (idx % 2 === 1) cell.fill = solidFill(MONO.fillZebra);
        cell.border = thinBorder(MONO.borderSoft);
        cell.alignment = { vertical: "middle", horizontal: c === 1 ? "center" : "right" };
      }
      for (let c = 2; c <= profColIdx; c++) row.getCell(c).numFmt = NUM_RP;
      row.getCell(profColIdx).numFmt = NUM_RP_ZERO;
      row.getCell(seedColIdx).numFmt = NUM_INT;
      row.getCell(feedColIdx).numFmt = NUM_QTY;
      row.getCell(harvColIdx).numFmt = NUM_QTY;
      row.getCell(fcrColIdx).numFmt = NUM_DEC2;
      row.getCell(srColIdx).numFmt = NUM_PCT;
    });

    const cEnd = pRow - 1;
    const cTot = wsProfit.getRow(pRow++);
    cTot.getCell(1).value = "TOTAL";
    for (let c = 2; c <= harvColIdx; c++) {
      const col = colLetter(c);
      const sumVal =
        c === costColIdx
          ? profit.cycles.reduce((s, x) => s + x.cost, 0)
          : c === incColIdx
            ? profit.cycles.reduce((s, x) => s + x.income, 0)
            : c === profColIdx
              ? profit.cycles.reduce((s, x) => s + x.profit, 0)
              : c === seedColIdx
                ? profit.cycles.reduce((s, x) => s + x.seedFish, 0)
                : c === feedColIdx
                  ? profit.cycles.reduce((s, x) => s + x.feedKg, 0)
                  : c === harvColIdx
                    ? profit.cycles.reduce((s, x) => s + x.harvestKg, 0)
                    : profit.cycles.reduce((s, x) => s + (x.costByCategory[profit.cycleCategories[c - 2]] ?? 0), 0);
      cTot.getCell(c).value = { formula: `SUM(${col}${cStart}:${col}${cEnd})`, result: sumVal };
      cTot.getCell(c).numFmt = c <= profColIdx ? NUM_RP_ZERO : c === seedColIdx ? NUM_INT : NUM_QTY;
      cTot.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
    }
    styleTotalRow(cTot, cCount, false);
    cTot.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
  }

  [24, 22, 18, 18, 16, 18].forEach((w, i) => {
    wsProfit.getColumn(i + 1).width = w;
  });
  for (let c = 7; c <= pCols; c++) wsProfit.getColumn(c).width = 14;
  applyPageSetup(wsProfit, { showGridLines: true });

  // =========================================================================
  // 4. SHEET STOK (hanya dibuat jika ada item stok atau mutasi stok)
  // =========================================================================
  let stockTotalValueCell: string | null = null;
  let stockMaterialCount = 0;
  let stockProductCount = 0;
  let stockTotalValue = 0;

  if (wsStock) {
    const materials = balances.filter((b) => b.item.kind === "material");
    const products = balances.filter((b) => b.item.kind === "product");
    stockMaterialCount = materials.length;
    stockProductCount = products.length;
    stockTotalValue = products.reduce((s, p) => s + p.value, 0);

    const sCols = Math.max(14, isInternal ? 10 : 6);
    styleSheetHeader(wsStock, sCols, "STOK PROYEK & RIWAYAT MUTASI", subtitle, badgeText);
    wsStock.getRow(4).height = 8;

    let sRow = 5;

    if (materials.length > 0) {
      styleSectionBanner(wsStock, sRow++, 7, "A. SALDO STOK BAHAN BAKU");
      const mh = wsStock.getRow(sRow++);
      ["Nama Bahan", "Satuan", "Rencana", "Masuk", "Terpakai", "Penyesuaian", "Saldo Akhir"].forEach((h, i) => {
        mh.getCell(i + 1).value = h;
      });
      styleTableHeader(mh, 7, [3, 4, 5, 6, 7], [2]);
      const mStart = sRow;
      materials.forEach((b, idx) => {
        const r = sRow++;
        const row = wsStock.getRow(r);
        row.getCell(1).value = stockItemLabel(b.item);
        row.getCell(2).value = b.item.unit;
        row.getCell(3).value = b.item.plan_qty;
        row.getCell(4).value = b.received;
        row.getCell(5).value = b.used;
        row.getCell(6).value = b.adjust;
        row.getCell(7).value = { formula: `D${r}-E${r}+F${r}`, result: b.balance };
        row.height = 19;
        for (let c = 1; c <= 7; c++) {
          const cell = row.getCell(c);
          cell.font = { name: FONT_NAME, size: 9.5, bold: c === 7, color: { argb: MONO.black } };
          if (idx % 2 === 1) cell.fill = solidFill(MONO.fillZebra);
          cell.border = thinBorder(MONO.borderSoft);
          cell.alignment = { vertical: "middle", horizontal: c >= 3 ? "right" : c === 2 ? "center" : "left" };
          if (c >= 3) cell.numFmt = NUM_QTY;
        }
      });
      const mEnd = sRow - 1;
      const mTot = wsStock.getRow(sRow++);
      mTot.getCell(1).value = "TOTAL BAHAN BAKU";
      for (let c = 3; c <= 7; c++) {
        const col = colLetter(c);
        const val =
          c === 3
            ? materials.reduce((s, x) => s + x.item.plan_qty, 0)
            : c === 4
              ? materials.reduce((s, x) => s + x.received, 0)
              : c === 5
                ? materials.reduce((s, x) => s + x.used, 0)
                : c === 6
                  ? materials.reduce((s, x) => s + x.adjust, 0)
                  : materials.reduce((s, x) => s + x.balance, 0);
        mTot.getCell(c).value = { formula: `SUM(${col}${mStart}:${col}${mEnd})`, result: val };
        mTot.getCell(c).numFmt = NUM_QTY;
        mTot.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
      }
      styleTotalRow(mTot, 7, false);
      sRow++;
    }

    if (products.length > 0) {
      styleSectionBanner(wsStock, sRow++, 14, "B. SALDO STOK PRODUK JADI");
      const ph = wsStock.getRow(sRow++);
      [
        "Nama Produk",
        "Ukuran",
        "Satuan",
        "Kode Produk",
        "Rencana",
        "Dipacking",
        "Terjual",
        "Sampel",
        "Rusak",
        "Retur",
        "Penyesuaian",
        "Saldo Akhir",
        "Harga Jual (Rp)",
        "Nilai Stok (Rp)",
      ].forEach((h, i) => {
        ph.getCell(i + 1).value = h;
      });
      styleTableHeader(ph, 14, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14], [2, 3, 4]);
      const pStart = sRow;
      products.forEach((b, idx) => {
        const r = sRow++;
        const row = wsStock.getRow(r);
        row.getCell(1).value = b.item.name;
        row.getCell(2).value = b.item.size ?? "";
        row.getCell(3).value = b.item.unit;
        row.getCell(4).value = b.item.product_code ?? "";
        row.getCell(5).value = b.item.plan_qty;
        row.getCell(6).value = b.received;
        row.getCell(7).value = b.sold;
        row.getCell(8).value = b.sample;
        row.getCell(9).value = b.damaged;
        row.getCell(10).value = b.returned;
        row.getCell(11).value = b.adjust;
        row.getCell(12).value = { formula: `F${r}+J${r}+K${r}-G${r}-H${r}-I${r}`, result: b.balance };
        row.getCell(13).value = b.item.sale_price;
        row.getCell(14).value = { formula: `MAX(0,L${r})*M${r}`, result: b.value };
        row.height = 19;
        for (let c = 1; c <= 14; c++) {
          const cell = row.getCell(c);
          cell.font = { name: FONT_NAME, size: 9.5, bold: c === 12 || c === 14, color: { argb: MONO.black } };
          if (idx % 2 === 1) cell.fill = solidFill(MONO.fillZebra);
          cell.border = thinBorder(MONO.borderSoft);
          cell.alignment = { vertical: "middle", horizontal: c >= 5 ? "right" : [2, 3, 4].includes(c) ? "center" : "left" };
          if (c >= 5 && c <= 12) cell.numFmt = NUM_QTY;
          if (c >= 13) cell.numFmt = NUM_RP_ZERO;
        }
      });
      const pEnd = sRow - 1;
      const pTot = wsStock.getRow(sRow++);
      pTot.getCell(1).value = "TOTAL PRODUK JADI";
      for (let c = 5; c <= 12; c++) {
        const col = colLetter(c);
        pTot.getCell(c).value = { formula: `SUM(${col}${pStart}:${col}${pEnd})`, result: undefined };
        pTot.getCell(c).numFmt = NUM_QTY;
        pTot.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
      }
      pTot.getCell(14).value = { formula: `SUM(N${pStart}:N${pEnd})`, result: stockTotalValue };
      pTot.getCell(14).numFmt = NUM_RP_ZERO;
      pTot.getCell(14).alignment = { vertical: "middle", horizontal: "right" };
      styleTotalRow(pTot, 14, false);
      stockTotalValueCell = `Stok!N${pTot.number}`;
      sRow++;
    }

    if (ledger.stockMoves.length > 0) {
      const itemMap = new Map(ledger.stockItems.map((i) => [i.id, i]));
      const moveCols = isInternal ? 10 : 6;
      styleSectionBanner(wsStock, sRow++, moveCols, "C. RIWAYAT MUTASI STOK");
      const mvHead = wsStock.getRow(sRow++);
      [
        "Tanggal",
        "Barang",
        "Jenis Mutasi",
        "Jumlah",
        "Satuan",
        "Bahan Terpakai",
        ...(isInternal ? ["Kanal", "Referensi", "Catatan", "Dicatat Oleh"] : []),
      ].forEach((h, i) => {
        mvHead.getCell(i + 1).value = h;
      });
      styleTableHeader(mvHead, moveCols, [4], [1, 3, 5]);

      const sortedMoves = [...ledger.stockMoves].sort((a, b) => a.move_date.localeCompare(b.move_date));
      sortedMoves.forEach((m, idx) => {
        const r = sRow++;
        const row = wsStock.getRow(r);
        const item = itemMap.get(m.item_id);
        const mat = m.material_item_id ? itemMap.get(m.material_item_id) : null;
        row.getCell(1).value = new Date(`${m.move_date}T00:00:00Z`);
        row.getCell(2).value = item ? stockItemLabel(item) : m.item_id;
        row.getCell(3).value = STOCK_MOVE_LABEL[m.kind] ?? m.kind;
        row.getCell(4).value = m.qty;
        row.getCell(5).value = item?.unit ?? "";
        row.getCell(6).value = mat && m.material_qty ? `${stockItemLabel(mat)} (${m.material_qty} ${mat.unit})` : "";
        if (isInternal) {
          row.getCell(7).value = m.channel ?? "";
          row.getCell(8).value = m.reference ?? "";
          row.getCell(9).value = m.note ?? "";
          row.getCell(10).value = m.creator?.full_name ?? "";
        }
        row.height = 19;
        for (let c = 1; c <= moveCols; c++) {
          const cell = row.getCell(c);
          cell.font = { name: FONT_NAME, size: 9.5, color: { argb: MONO.black } };
          if (idx % 2 === 1) cell.fill = solidFill(MONO.fillZebra);
          cell.border = thinBorder(MONO.borderSoft);
          cell.alignment = { vertical: "middle", horizontal: c === 4 ? "right" : [1, 3, 5].includes(c) ? "center" : "left" };
        }
        row.getCell(1).numFmt = DATE_FMT;
        row.getCell(4).numFmt = NUM_QTY;
      });
    }

    [24, 12, 10, 14, 11, 12, 11, 10, 10, 10, 12, 13, 15, 17].forEach((w, i) => {
      wsStock.getColumn(i + 1).width = w;
    });
    applyPageSetup(wsStock, { showGridLines: true });
  }

  // =========================================================================
  // 5. SHEET DASHBOARD (EXECUTIVE SUMMARY — MONOKROM + LOGO BERWARNA)
  // =========================================================================
  // Grid 12 kolom (A–L) yang simetris untuk 3 KPI cards per baris (masing-masing 4 kolom)
  // dan 2 panel grafik / tabel berdampingan (masing-masing 6 kolom).
  const dashWidths = [11, 12, 12, 11, 11, 12, 12, 11, 11, 12, 12, 11];
  dashWidths.forEach((w, i) => {
    wsDash.getColumn(i + 1).width = w;
  });

  // Banner Header: Logo Crustea berwarna di kiri (A1:B3), Judul & Nama Proyek di tengah (C1:I3), Badge & Tanggal di kanan (J1:L3)
  wsDash.getRow(1).height = 24;
  wsDash.getRow(2).height = 22;
  wsDash.getRow(3).height = 18;

  wsDash.mergeCells("A1:B3");
  wsDash.mergeCells("C1:I1");
  wsDash.mergeCells("C2:I2");
  wsDash.mergeCells("C3:I3");
  wsDash.mergeCells("J1:L1");
  wsDash.mergeCells("J2:L2");
  wsDash.mergeCells("J3:L3");

  wsDash.getCell("C1").value = "LAPORAN DASHBOARD REALISASI PROYEK";
  wsDash.getCell("C1").font = { name: FONT_NAME, size: 15, bold: true, color: { argb: MONO.black } };
  wsDash.getCell("C1").alignment = { vertical: "bottom", horizontal: "left" };

  wsDash.getCell("C2").value = `${project.name}`;
  wsDash.getCell("C2").font = { name: FONT_NAME, size: 12, bold: true, color: { argb: MONO.darkGray } };
  wsDash.getCell("C2").alignment = { vertical: "middle", horizontal: "left" };

  wsDash.getCell("C3").value = `PT Eco Karya Teknologi (Crustea) · ${project.number} · ${typeLabel} · Tahap: ${stageLabel}`;
  wsDash.getCell("C3").font = { name: FONT_NAME, size: 9.5, color: { argb: MONO.midGray } };
  wsDash.getCell("C3").alignment = { vertical: "top", horizontal: "left" };

  const dBadge = wsDash.getCell("J1");
  dBadge.value = badgeText;
  dBadge.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: MONO.white } };
  dBadge.fill = solidFill(MONO.black);
  dBadge.alignment = { vertical: "middle", horizontal: "center" };

  wsDash.getCell("J2").value = `Dicetak: ${formatDateId(exportedAt)}`;
  wsDash.getCell("J2").font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: MONO.darkGray } };
  wsDash.getCell("J2").alignment = { vertical: "middle", horizontal: "right" };

  wsDash.getCell("J3").value = recipientLabel ? `Untuk: ${recipientLabel}` : "Sumber: internal.crustea.id";
  wsDash.getCell("J3").font = { name: FONT_NAME, size: 9, color: { argb: MONO.midGray } };
  wsDash.getCell("J3").alignment = { vertical: "top", horizontal: "right" };

  for (let c = 1; c <= 12; c++) {
    wsDash.getCell(3, c).border = { bottom: { style: "thick", color: { argb: MONO.black } } };
  }

  // Sematkan Logo Crustea berwarna di kotak A1:B3
  if (images?.logoPngBase64) {
    const logoId = wb.addImage({ base64: images.logoPngBase64, extension: "png" });
    wsDash.addImage(logoId, {
      tl: { col: 0.35, row: 0.15 },
      ext: { width: 58, height: 74 },
    });
  } else {
    wsDash.getCell("A1").value = "CRUSTEA";
    wsDash.getCell("A1").font = { name: FONT_NAME, size: 13, bold: true, color: { argb: MONO.black } };
    wsDash.getCell("A1").alignment = { vertical: "middle", horizontal: "center" };
  }

  // Baris Meta Proyek (baris 5)
  wsDash.getRow(4).height = 8;
  wsDash.getRow(5).height = 20;
  const metaParts: string[] = [];
  if (project.location) metaParts.push(`Lokasi: ${project.location}`);
  if (project.contractSignedOn) metaParts.push(`Kontrak: ${formatDateId(project.contractSignedOn)}`);
  if ((project.investorCapital ?? 0) > 0) {
    metaParts.push(
      `Modal Investor: Rp ${Math.round(project.investorCapital!).toLocaleString("id-ID")}${project.investorCount ? ` (${project.investorCount} investor)` : ""}`,
    );
  }
  metaParts.push(`Total Transaksi: ${ledger.transactions.length}`);
  metaParts.push(`Pos Anggaran: ${ledger.budget.length}`);

  wsDash.mergeCells("A5:L5");
  const metaCell = wsDash.getCell("A5");
  metaCell.value = metaParts.join("   |   ");
  metaCell.font = { name: FONT_NAME, size: 9, color: { argb: MONO.darkGray } };
  metaCell.fill = solidFill(MONO.fillZebra);
  metaCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  for (let c = 1; c <= 12; c++) {
    wsDash.getCell(5, c).border = thinBorder(MONO.borderSoft);
  }

  // 6 KPI CARDS (2 baris x 3 kartu; masing-masing kartu 4 kolom x 3 baris)
  const bSheet = "'Anggaran vs Realisasi'";
  const pSheet = "'Laba Rugi & Arus Kas'";

  type KpiCardDef = {
    label: string;
    value: ExcelJS.CellValue;
    numFmt: string;
    sub: ExcelJS.CellValue;
    subFmt?: string;
    accentDark?: boolean;
  };

  const kpiCards: KpiCardDef[] = [
    {
      label: "ANGGARAN BIAYA & CAPEX",
      value: { formula: `${bSheet}!H${totalCostRowNum}`, result: budget.costBudget },
      numFmt: NUM_RP_ZERO,
      sub: `Target Pendapatan: Rp ${Math.round(budget.incomeBudget).toLocaleString("id-ID")}`,
    },
    {
      label: "REALISASI BIAYA & CAPEX",
      value: { formula: `${bSheet}!I${totalCostRowNum}`, result: budget.costActual },
      numFmt: NUM_RP_ZERO,
      sub: {
        formula: `IFERROR("Serapan "&TEXT(${bSheet}!K${totalCostRowNum},"0.0%")&" dari anggaran","Belum ada anggaran")`,
        result: budget.costBudget > 0 ? `Serapan ${((budget.costActual / budget.costBudget) * 100).toFixed(1)}% dari anggaran` : "Belum ada anggaran",
      },
    },
    {
      label: "TOTAL PEMASUKAN",
      value: { formula: `${pSheet}!D${plTotalIncRow}`, result: profit.income },
      numFmt: NUM_RP_ZERO,
      sub: {
        formula:
          budget.incomeBudget > 0
            ? `IFERROR("Capaian "&TEXT(${bSheet}!K${totalIncRowNum},"0.0%")&" dari target","Belum ada target")`
            : `"Dari "&COUNTIFS(${jKindRange},"Pemasukan")&" transaksi pemasukan"`,
        result:
          budget.incomeBudget > 0
            ? `Capaian ${((budget.incomeActual / budget.incomeBudget) * 100).toFixed(1)}% dari target`
            : `Dari ${ledger.transactions.filter((t) => t.kind === "income").length} transaksi pemasukan`,
      },
    },
    {
      label: "LABA / RUGI BERSIH",
      value: { formula: `${pSheet}!D${plNetRow}`, result: profit.net },
      numFmt: NUM_RP_ZERO,
      sub: {
        formula: `IF(${pSheet}!D${plTotalIncRow}>0,"Margin kotor "&TEXT(${pSheet}!E${plGrossRow},"0.0%"),"Belum ada pendapatan")`,
        result: profit.margin !== null ? `Margin kotor ${(profit.margin * 100).toFixed(1)}%` : "Belum ada pendapatan",
      },
      accentDark: true,
    },
    {
      label: "SALDO KAS (LUNAS)",
      value: { formula: `${pSheet}!D${cfCashRow}`, result: profit.cash },
      numFmt: NUM_RP_ZERO,
      sub: {
        formula: `"Bila semua lunas: Rp "&TEXT(${pSheet}!D${cfSettledRow},"#,##0")`,
        result: `Bila semua lunas: Rp ${Math.round(profit.cashIfSettled).toLocaleString("id-ID")}`,
      },
    },
    {
      label: "BELUM LUNAS (UTANG BIAYA)",
      value: { formula: `${pSheet}!D${cfPayRow}`, result: profit.payable },
      numFmt: NUM_RP_ZERO,
      sub: {
        formula: `"Piutang belum diterima: Rp "&TEXT(${pSheet}!D${cfRecvRow},"#,##0")`,
        result: `Piutang belum diterima: Rp ${Math.round(profit.receivable).toLocaleString("id-ID")}`,
      },
    },
  ];

  const drawKpiCard = (startRow: number, startCol: number, card: KpiCardDef) => {
    const endCol = startCol + 3;
    wsDash.mergeCells(startRow, startCol, startRow, endCol);
    wsDash.mergeCells(startRow + 1, startCol, startRow + 1, endCol);
    wsDash.mergeCells(startRow + 2, startCol, startRow + 2, endCol);

    const lbl = wsDash.getCell(startRow, startCol);
    lbl.value = card.label;
    lbl.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: card.accentDark ? MONO.borderLight : MONO.midGray } };
    lbl.alignment = { vertical: "bottom", horizontal: "left", indent: 1 };

    const val = wsDash.getCell(startRow + 1, startCol);
    val.value = card.value;
    val.numFmt = card.numFmt;
    val.font = { name: FONT_NAME, size: 15, bold: true, color: { argb: card.accentDark ? MONO.white : MONO.black } };
    val.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

    const sub = wsDash.getCell(startRow + 2, startCol);
    sub.value = card.sub;
    sub.font = { name: FONT_NAME, size: 8.5, color: { argb: card.accentDark ? MONO.borderLight : MONO.midGray } };
    sub.alignment = { vertical: "top", horizontal: "left", indent: 1 };

    const bg = card.accentDark ? MONO.black : MONO.white;
    for (let r = startRow; r <= startRow + 2; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const cell = wsDash.getCell(r, c);
        cell.fill = solidFill(bg);
        cell.border = {
          top: r === startRow ? { style: "medium", color: { argb: MONO.black } } : undefined,
          bottom: r === startRow + 2 ? { style: "thin", color: { argb: MONO.borderDark } } : undefined,
          left: c === startCol ? { style: "thin", color: { argb: MONO.borderDark } } : undefined,
          right: c === endCol ? { style: "thin", color: { argb: MONO.borderDark } } : undefined,
        };
      }
    }
  };

  wsDash.getRow(6).height = 8;
  [7, 8, 9].forEach((r, i) => (wsDash.getRow(r).height = i === 1 ? 26 : 16));
  drawKpiCard(7, 1, kpiCards[0]);
  drawKpiCard(7, 5, kpiCards[1]);
  drawKpiCard(7, 9, kpiCards[2]);

  wsDash.getRow(10).height = 8;
  [11, 12, 13].forEach((r, i) => (wsDash.getRow(r).height = i === 1 ? 26 : 16));
  drawKpiCard(11, 1, kpiCards[3]);
  drawKpiCard(11, 5, kpiCards[4]);
  drawKpiCard(11, 9, kpiCards[5]);

  let dRow = 15;
  wsDash.getRow(14).height = 10;

  // GRAFIK VISUAL MONOKROM (PNG resolusi tinggi)
  const hasMonthlyImg = !!images?.monthlyChartPngBase64;
  const hasCashImg = !!images?.cashChartPngBase64;
  const hasExpenseImg = !!images?.expenseChartPngBase64;

  if (hasMonthlyImg || hasCashImg || hasExpenseImg) {
    wsDash.mergeCells(dRow, 1, dRow, 12);
    const chTitle = wsDash.getCell(dRow, 1);
    chTitle.value = "VISUALISASI KINERJA KEUANGAN";
    chTitle.font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: MONO.black } };
    chTitle.fill = solidFill(MONO.fillHeaderSub);
    chTitle.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    for (let c = 1; c <= 12; c++) {
      wsDash.getCell(dRow, c).border = { bottom: { style: "thin", color: { argb: MONO.black } } };
    }
    wsDash.getRow(dRow).height = 22;
    dRow++;

    const chartTopRow = dRow;
    const chartRowSpan = 13;
    for (let r = chartTopRow; r < chartTopRow + chartRowSpan; r++) {
      wsDash.getRow(r).height = 18;
    }

    const leftImg = images?.monthlyChartPngBase64 ?? images?.expenseChartPngBase64 ?? null;
    const rightImg =
      images?.monthlyChartPngBase64
        ? (images?.cashChartPngBase64 ?? images?.expenseChartPngBase64 ?? null)
        : (images?.cashChartPngBase64 ?? null);

    if (leftImg && rightImg) {
      const id1 = wb.addImage({ base64: leftImg, extension: "png" });
      const id2 = wb.addImage({ base64: rightImg, extension: "png" });
      wsDash.addImage(id1, {
        tl: { col: 0.1, row: chartTopRow - 0.85 },
        ext: { width: 470, height: 225 },
      });
      wsDash.addImage(id2, {
        tl: { col: 6.1, row: chartTopRow - 0.85 },
        ext: { width: 470, height: 225 },
      });
    } else if (leftImg || rightImg) {
      const onlyImg = (leftImg ?? rightImg)!;
      const id1 = wb.addImage({ base64: onlyImg, extension: "png" });
      wsDash.addImage(id1, {
        tl: { col: 0.1, row: chartTopRow - 0.85 },
        ext: { width: 640, height: 225 },
      });
    }

    dRow = chartTopRow + chartRowSpan + 1;
  }

  // RINGKASAN EKSEKUTIF: KIRI = RINGKASAN LABA RUGI & BAGI HASIL, KANAN = KINERJA & PROYEKSI INVESTOR
  const summaryStart = dRow;
  wsDash.mergeCells(summaryStart, 1, summaryStart, 6);
  wsDash.getCell(summaryStart, 1).value = "RINGKASAN LABA RUGI & ARUS KAS";
  wsDash.getCell(summaryStart, 1).font = { name: FONT_NAME, size: 10, bold: true, color: { argb: MONO.white } };
  wsDash.getCell(summaryStart, 1).fill = solidFill(MONO.black);
  wsDash.getCell(summaryStart, 1).alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  wsDash.mergeCells(summaryStart, 7, summaryStart, 12);
  wsDash.getCell(summaryStart, 7).value = "INDIKATOR KINERJA & PROYEKSI";
  wsDash.getCell(summaryStart, 7).font = { name: FONT_NAME, size: 10, bold: true, color: { argb: MONO.white } };
  wsDash.getCell(summaryStart, 7).fill = solidFill(MONO.black);
  wsDash.getCell(summaryStart, 7).alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  wsDash.getRow(summaryStart).height = 22;

  const leftRows: { label: string; val: ExcelJS.CellValue; fmt: string; bold?: boolean; shade?: boolean }[] = [
    { label: "Total Pendapatan", val: { formula: `${pSheet}!D${plTotalIncRow}`, result: profit.income }, fmt: NUM_RP_ZERO },
    { label: "Total Biaya Operasional", val: { formula: `${pSheet}!D${plTotalExpRow}`, result: profit.expense }, fmt: NUM_RP_ZERO },
    { label: "Laba / Rugi Kotor", val: { formula: `${pSheet}!D${plGrossRow}`, result: profit.gross }, fmt: NUM_RP_ZERO, bold: true, shade: true },
    { label: "Laba / Rugi Bersih", val: { formula: `${pSheet}!D${plNetRow}`, result: profit.net }, fmt: NUM_RP_ZERO, bold: true, shade: true },
    ...(plInvestorShareRow && plCrusteaShareRow
      ? [
          { label: `Bagian Investor (${params?.investor_pct ?? 0}%)`, val: { formula: `${pSheet}!D${plInvestorShareRow}`, result: profit.investorShare ?? 0 }, fmt: NUM_RP_ZERO },
          { label: `Bagian Crustea (${100 - (params?.investor_pct ?? 0)}%)`, val: { formula: `${pSheet}!D${plCrusteaShareRow}`, result: profit.crusteaShare ?? 0 }, fmt: NUM_RP_ZERO },
        ]
      : []),
    { label: "Investasi Awal (Capex) Lunas", val: { formula: `${pSheet}!D${cfCapexRow}`, result: profit.cashFlow.capex }, fmt: NUM_RP_ZERO },
    { label: "Saldo Kas Saat Ini (Lunas)", val: { formula: `${pSheet}!D${cfCashRow}`, result: profit.cash }, fmt: NUM_RP_ZERO, bold: true, shade: true },
  ];

  const rightRows: { label: string; val: ExcelJS.CellValue; fmt: string; bold?: boolean; shade?: boolean }[] = [
    { label: "Modal Dasar ROI", val: perf.capitalBase, fmt: NUM_RP_ZERO },
    {
      label: "ROI Realisasi (Kumulatif)",
      val: perf.roiRealized !== null ? perf.roiRealized : "-",
      fmt: perf.roiRealized !== null ? NUM_PCT : "@",
      bold: true,
      shade: true,
    },
    {
      label: "Proyeksi ROI per Tahun (RAB)",
      val: perf.roiProjectedYear !== null ? perf.roiProjectedYear : "-",
      fmt: perf.roiProjectedYear !== null ? NUM_PCT : "@",
    },
    {
      label: "Perkiraan Balik Modal",
      val: perf.paybackYears !== null ? `${perf.paybackYears.toFixed(1)} tahun` : "-",
      fmt: "@",
    },
    {
      label: "Survival Rate (SR) Rata-rata",
      val: perf.sr.average !== null ? perf.sr.average : "-",
      fmt: perf.sr.average !== null ? NUM_PCT : "@",
    },
    {
      label: "Feed Conversion Ratio (FCR) Rata-rata",
      val: perf.fcr.average !== null ? perf.fcr.average : "-",
      fmt: perf.fcr.average !== null ? NUM_DEC2 : "@",
    },
    ...(hasStock
      ? [
          {
            label: `Stok Proyek (${stockMaterialCount} bahan, ${stockProductCount} produk)`,
            val: stockTotalValueCell ? { formula: stockTotalValueCell, result: stockTotalValue } : stockTotalValue,
            fmt: NUM_RP_ZERO,
            bold: true,
            shade: true,
          },
        ]
      : []),
  ];

  const pairLen = Math.max(leftRows.length, rightRows.length);
  for (let i = 0; i < pairLen; i++) {
    const r = summaryStart + 1 + i;
    wsDash.getRow(r).height = 20;

    // Kiri (A:D label, E:F nilai)
    wsDash.mergeCells(r, 1, r, 4);
    wsDash.mergeCells(r, 5, r, 6);
    const lr = leftRows[i];
    if (lr) {
      wsDash.getCell(r, 1).value = lr.label;
      wsDash.getCell(r, 5).value = lr.val;
      wsDash.getCell(r, 5).numFmt = lr.fmt;
      for (let c = 1; c <= 6; c++) {
        const cell = wsDash.getCell(r, c);
        cell.font = { name: FONT_NAME, size: 9.5, bold: !!lr.bold, color: { argb: MONO.black } };
        if (lr.shade) cell.fill = solidFill(MONO.fillSubtotal);
        else if (i % 2 === 1) cell.fill = solidFill(MONO.fillZebra);
        cell.border = thinBorder(MONO.borderSoft);
        cell.alignment = { vertical: "middle", horizontal: c >= 5 ? "right" : "left", indent: c === 1 ? 1 : 0 };
      }
    }

    // Kanan (G:J label, K:L nilai)
    wsDash.mergeCells(r, 7, r, 10);
    wsDash.mergeCells(r, 11, r, 12);
    const rr = rightRows[i];
    if (rr) {
      wsDash.getCell(r, 7).value = rr.label;
      wsDash.getCell(r, 11).value = rr.val;
      if (rr.fmt !== "@") wsDash.getCell(r, 11).numFmt = rr.fmt;
      for (let c = 7; c <= 12; c++) {
        const cell = wsDash.getCell(r, c);
        cell.font = { name: FONT_NAME, size: 9.5, bold: !!rr.bold, color: { argb: MONO.black } };
        if (rr.shade) cell.fill = solidFill(MONO.fillSubtotal);
        else if (i % 2 === 1) cell.fill = solidFill(MONO.fillZebra);
        cell.border = thinBorder(MONO.borderSoft);
        cell.alignment = { vertical: "middle", horizontal: c >= 11 ? "right" : "left", indent: c === 7 ? 1 : 0 };
      }
    }
  }

  // Catatan kaki di sheet Dashboard
  const footRow = summaryStart + pairLen + 2;
  wsDash.mergeCells(footRow, 1, footRow, 12);
  const foot = wsDash.getCell(footRow, 1);
  foot.value =
    "Catatan: Seluruh angka ringkasan terhubung langsung melalui rumus Excel ke sheet Anggaran vs Realisasi, Laba Rugi & Arus Kas, Jurnal Transaksi" +
    (hasStock ? ", dan Stok." : ".");
  foot.font = { name: FONT_NAME, size: 8.5, italic: true, color: { argb: MONO.midGray } };
  foot.alignment = { vertical: "middle", horizontal: "left" };

  applyPageSetup(wsDash, { showGridLines: false });

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
