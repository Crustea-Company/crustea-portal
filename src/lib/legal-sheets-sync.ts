// Sinkronisasi dua arah antara Supabase dan Google Sheets untuk modul Legal & Persuratan.
// HANYA untuk kode server (jangan diimpor dari komponen "use client").

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  a1Range,
  batchUpdateSheetValues,
  loadLegalGoogleConfig,
  readSheetFormulas,
  readSheetValues,
} from "@/lib/gsheets";
import {
  formatLetterNumber,
  formatYmdForSheet,
  parseSheetDateToYmd,
  resolveLetterTypeCode,
} from "@/lib/legal-docs";

export const SURAT_SHEET_TAB = "Database Nomor Surat";
export const SURAT_DATA_START_ROW = 7;

export type ParsedSheetLetter = {
  sheetRow: number;
  seqYear: number;
  seqNo: number;
  letterNumber: string;
  requesterName: string;
  letterType: string;
  typeCode: string;
  letterDate: string;
  subject: string | null;
  attachmentLabel: string | null;
  attachmentUrl: string | null;
  notes: string | null;
};

export type SheetSyncPreviewSample = {
  kind: "baru" | "diubah";
  key: string;
  summary: string;
};

export type SheetSyncPreview = {
  ok: true;
  totalSheetRows: number;
  newCount: number;
  updatedCount: number;
  unchangedCount: number;
  skippedCount: number;
  samples: SheetSyncPreviewSample[];
};

/**
 * Ekstrak URL dan label dari sel Google Sheets yang mungkin berisi =HYPERLINK("url", "label") atau URL langsung.
 */
export function parseHyperlinkCell(
  displayValue: string | undefined,
  formulaValue: string | undefined,
): { label: string | null; url: string | null } {
  const disp = (displayValue ?? "").trim();
  const form = (formulaValue ?? "").trim();

  const hyperMatch = form.match(/^=HYPERLINK\s*\(\s*"([^"]+)"\s*[,;]\s*"([^"]*)"\s*\)$/i);
  if (hyperMatch) {
    const url = hyperMatch[1].trim();
    const label = hyperMatch[2].trim() || disp || "Buka dokumen";
    return {
      label,
      url: /^https?:\/\//i.test(url) ? url : null,
    };
  }

  if (/^https?:\/\//i.test(disp)) {
    return { label: "Buka dokumen", url: disp };
  }
  if (/^https?:\/\//i.test(form)) {
    return { label: disp || "Buka dokumen", url: form };
  }

  const cleanDisp = disp === "-" ? "" : disp;
  return { label: cleanDisp || null, url: null };
}

function buildSheetHyperlinkValue(label: string | null | undefined, url: string | null | undefined): string {
  const cleanUrl = (url ?? "").trim();
  const cleanLabel = (label ?? "").trim();
  if (cleanUrl && /^https?:\/\//i.test(cleanUrl)) {
    const safeUrl = cleanUrl.replace(/"/g, '""');
    const safeLabel = (cleanLabel || "Buka dokumen").replace(/"/g, '""');
    return `=HYPERLINK("${safeUrl}", "${safeLabel}")`;
  }
  return cleanLabel;
}

function parseLettersFromRawGrid(
  displayRows: string[][],
  formulaColH: string[][],
): { parsed: ParsedSheetLetter[]; skippedCount: number } {
  const parsed: ParsedSheetLetter[] = [];
  let skippedCount = 0;

  for (let i = 0; i < displayRows.length; i++) {
    const r = displayRows[i] ?? [];
    const sheetRow = SURAT_DATA_START_ROW + i;

    const rawSeq = (r[1] ?? r[0] ?? "").trim();
    const requesterName = (r[2] ?? "").trim();
    const letterType = (r[3] ?? "").trim();
    const rawDate = (r[4] ?? "").trim();
    const rawLetterNo = (r[5] ?? "").trim();
    const subject = (r[6] ?? "").trim() || null;
    const rawAttachDisp = r[7];
    const rawAttachForm = formulaColH[i]?.[0];
    const notes = (r[11] ?? "").trim() || null;

    // Abaikan baris kosong sepenuhnya
    if (!requesterName && !letterType && !rawLetterNo && !subject) continue;

    const seqNo = Number.parseInt(rawSeq.replace(/[^\d]/g, ""), 10);
    const letterDate = parseSheetDateToYmd(rawDate);
    if (!Number.isFinite(seqNo) || seqNo <= 0 || !letterDate || !letterType) {
      skippedCount++;
      continue;
    }

    const seqYear = Number(letterDate.slice(0, 4));
    const codeFromNumber = rawLetterNo.split("/")[1]?.trim();
    const typeCode =
      codeFromNumber && /^\d{1,3}$/.test(codeFromNumber)
        ? codeFromNumber.padStart(2, "0")
        : resolveLetterTypeCode(letterType);
    const letterNumber =
      rawLetterNo && !rawLetterNo.startsWith("#")
        ? rawLetterNo
        : formatLetterNumber(seqNo, typeCode, letterDate);

    const attach = parseHyperlinkCell(rawAttachDisp, rawAttachForm);

    parsed.push({
      sheetRow,
      seqYear,
      seqNo,
      letterNumber,
      requesterName: requesterName || "-",
      letterType,
      typeCode,
      letterDate,
      subject,
      attachmentLabel: attach.label,
      attachmentUrl: attach.url,
      notes,
    });
  }

  return { parsed, skippedCount };
}

export async function fetchParsedLettersFromSheet(): Promise<
  { ok: true; parsed: ParsedSheetLetter[]; skippedCount: number } | { ok: false; message: string }
> {
  const cfg = await loadLegalGoogleConfig();
  if (!cfg.suratSheetId) {
    return {
      ok: false,
      message: "Link Google Sheets 'Database Nomor Surat' belum diatur di menu Admin → Google Drive.",
    };
  }
  const [displayRows, formulaColH] = await Promise.all([
    readSheetValues(cfg.suratSheetId, a1Range(SURAT_SHEET_TAB, `A${SURAT_DATA_START_ROW}:L1000`)),
    readSheetFormulas(cfg.suratSheetId, a1Range(SURAT_SHEET_TAB, `H${SURAT_DATA_START_ROW}:H1000`)),
  ]);
  const { parsed, skippedCount } = parseLettersFromRawGrid(displayRows, formulaColH);
  return { ok: true, parsed, skippedCount };
}

type ExistingLetterLite = {
  id: string;
  seq_year: number;
  seq_no: number;
  letter_number: string;
  requester_name: string;
  letter_type: string;
  letter_date: string;
  subject: string | null;
  attachment_label: string | null;
  attachment_url: string | null;
  notes: string | null;
  sheet_row: number | null;
};

function letterDiffers(existing: ExistingLetterLite, incoming: ParsedSheetLetter): boolean {
  return (
    existing.letter_number !== incoming.letterNumber ||
    existing.requester_name !== incoming.requesterName ||
    existing.letter_type !== incoming.letterType ||
    existing.letter_date !== incoming.letterDate ||
    (existing.subject ?? null) !== (incoming.subject ?? null) ||
    (existing.attachment_label ?? null) !== (incoming.attachmentLabel ?? null) ||
    (incoming.attachmentUrl !== null && (existing.attachment_url ?? null) !== incoming.attachmentUrl) ||
    (existing.notes ?? null) !== (incoming.notes ?? null) ||
    existing.sheet_row !== incoming.sheetRow
  );
}

export async function previewLettersFromSheet(
  supabase: SupabaseClient,
): Promise<SheetSyncPreview | { ok: false; message: string }> {
  try {
    const fetched = await fetchParsedLettersFromSheet();
    if (!fetched.ok) return fetched;

    const { data, error } = await supabase
      .from("letter_numbers")
      .select(
        "id, seq_year, seq_no, letter_number, requester_name, letter_type, letter_date, subject, attachment_label, attachment_url, notes, sheet_row",
      );
    if (error) return { ok: false, message: `Gagal membaca data portal: ${error.message}` };

    const byKey = new Map<string, ExistingLetterLite>();
    for (const row of (data ?? []) as ExistingLetterLite[]) {
      byKey.set(`${row.seq_year}:${row.seq_no}`, row);
    }

    let newCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    const samples: SheetSyncPreviewSample[] = [];

    for (const item of fetched.parsed) {
      const existing = byKey.get(`${item.seqYear}:${item.seqNo}`);
      if (!existing) {
        newCount++;
        if (samples.length < 10) {
          samples.push({
            kind: "baru",
            key: item.letterNumber,
            summary: `${item.requesterName} · ${item.letterType}${item.subject ? ` — ${item.subject}` : ""}`,
          });
        }
      } else if (letterDiffers(existing, item)) {
        updatedCount++;
        if (samples.length < 10) {
          samples.push({
            kind: "diubah",
            key: item.letterNumber,
            summary: `${item.requesterName} · ${item.subject ?? "(tujuan kosong)"}`,
          });
        }
      } else {
        unchangedCount++;
      }
    }

    return {
      ok: true,
      totalSheetRows: fetched.parsed.length,
      newCount,
      updatedCount,
      unchangedCount,
      skippedCount: fetched.skippedCount,
      samples,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function importLettersFromSheet(
  supabase: SupabaseClient,
  actorId: string,
): Promise<
  | { ok: true; importedCount: number; newCount: number; updatedCount: number; skippedCount: number }
  | { ok: false; message: string }
> {
  try {
    const fetched = await fetchParsedLettersFromSheet();
    if (!fetched.ok) return fetched;
    if (fetched.parsed.length === 0) {
      return { ok: false, message: "Tidak ada baris nomor surat yang terbaca dari Google Sheets." };
    }

    const { data: existingRows, error: readErr } = await supabase
      .from("letter_numbers")
      .select(
        "id, seq_year, seq_no, letter_number, requester_name, letter_type, letter_date, subject, attachment_label, attachment_url, notes, sheet_row",
      );
    if (readErr) return { ok: false, message: `Gagal membaca data portal: ${readErr.message}` };

    const byKey = new Map<string, ExistingLetterLite>();
    for (const row of (existingRows ?? []) as ExistingLetterLite[]) {
      byKey.set(`${row.seq_year}:${row.seq_no}`, row);
    }

    const nowIso = new Date().toISOString();
    let newCount = 0;
    let updatedCount = 0;

    const payload = fetched.parsed.map((item) => {
      const existing = byKey.get(`${item.seqYear}:${item.seqNo}`);
      if (!existing) newCount++;
      else if (letterDiffers(existing, item)) updatedCount++;

      return {
        seq_year: item.seqYear,
        seq_no: item.seqNo,
        letter_number: item.letterNumber,
        letter_type: item.letterType,
        type_code: item.typeCode,
        letter_date: item.letterDate,
        requester_name: item.requesterName,
        subject: item.subject,
        attachment_label: item.attachmentLabel,
        // Pertahankan attachment_url lama di portal jika di Sheets hanya tertulis teks label tanpa link.
        attachment_url: item.attachmentUrl ?? existing?.attachment_url ?? null,
        notes: item.notes,
        sheet_row: item.sheetRow,
        synced_at: nowIso,
        updated_by: actorId,
        updated_at: nowIso,
      };
    });

    // Upsert dalam batch 200 baris agar ringan dan cepat
    for (let i = 0; i < payload.length; i += 200) {
      const chunk = payload.slice(i, i + 200);
      const { error } = await supabase.from("letter_numbers").upsert(chunk, {
        onConflict: "seq_year,seq_no",
      });
      if (error) return { ok: false, message: `Gagal menyimpan data impor ke portal: ${error.message}` };
    }

    return {
      ok: true,
      importedCount: payload.length,
      newCount,
      updatedCount,
      skippedCount: fetched.skippedCount,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/**
 * Tulis 1 baris surat ke Google Sheets "Database Nomor Surat" TANPA menyentuh kolom rumus (A, B, F, I, J, K).
 * Hanya menulis kolom input: C (Requester), D (Jenis Surat), E (Tanggal), G (Tujuan), H (Lampiran), L (Catatan).
 */
export async function pushLetterRowToSheet(input: {
  sheetRow: number | null;
  requesterName: string;
  letterType: string;
  letterDate: string;
  subject: string | null;
  attachmentLabel: string | null;
  attachmentUrl: string | null;
  notes: string | null;
}): Promise<{ ok: true; sheetRow: number } | { ok: false; message: string }> {
  try {
    const cfg = await loadLegalGoogleConfig();
    if (!cfg.suratSheetId) {
      return { ok: false, message: "Google Sheets Nomor Surat belum diatur di Admin → Google Drive." };
    }

    let targetRow = input.sheetRow;
    if (!targetRow || targetRow < SURAT_DATA_START_ROW) {
      // Cari baris kosong pertama pada kolom C (Requester) mulai baris 7
      const colC = await readSheetValues(
        cfg.suratSheetId,
        a1Range(SURAT_SHEET_TAB, `C${SURAT_DATA_START_ROW}:D1000`),
      );
      let lastFilledOffset = -1;
      for (let i = 0; i < colC.length; i++) {
        if ((colC[i]?.[0] ?? "").trim() || (colC[i]?.[1] ?? "").trim()) {
          lastFilledOffset = i;
        }
      }
      targetRow = SURAT_DATA_START_ROW + lastFilledOffset + 1;
    }

    const attachmentCell = buildSheetHyperlinkValue(input.attachmentLabel, input.attachmentUrl);

    await batchUpdateSheetValues(cfg.suratSheetId, [
      {
        range: a1Range(SURAT_SHEET_TAB, `C${targetRow}:E${targetRow}`),
        values: [[input.requesterName, input.letterType, formatYmdForSheet(input.letterDate)]],
      },
      {
        range: a1Range(SURAT_SHEET_TAB, `G${targetRow}:H${targetRow}`),
        values: [[input.subject ?? "", attachmentCell]],
      },
      {
        range: a1Range(SURAT_SHEET_TAB, `L${targetRow}:L${targetRow}`),
        values: [[input.notes ?? ""]],
      },
    ]);

    return { ok: true, sheetRow: targetRow };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

// =====================================================================
// SINKRONISASI 2 ARAH: TRACKER DOKUMEN LEGAL ("Updated Tracker")
// =====================================================================

export const TRACKER_SHEET_TAB = "Updated Tracker";
export const TRACKER_DATA_START_ROW = 7;

export type ParsedSheetLegalDoc = {
  sheetRow: number;
  title: string;
  category: string;
  docScope: "hr" | "legal";
  parties: string;
  startDate: string | null;
  startDateNote: string | null;
  endDate: string | null;
  stage: "Draf" | "Review" | "Efektif" | "Dibatalkan";
  signatureStatus: "Belum" | "Crustea" | "Mitra" | "Kedua Pihak";
  documentUrl: string | null;
  notes: string | null;
};

function normalizeStage(raw: string | undefined): "Draf" | "Review" | "Efektif" | "Dibatalkan" {
  const s = (raw ?? "").trim().toLowerCase();
  if (s === "efektif") return "Efektif";
  if (s === "review") return "Review";
  if (s === "dibatalkan" || s === "batal") return "Dibatalkan";
  return "Draf";
}

function normalizeSignature(raw: string | undefined): "Belum" | "Crustea" | "Mitra" | "Kedua Pihak" {
  const s = (raw ?? "").trim().toLowerCase();
  if (s.includes("kedua")) return "Kedua Pihak";
  if (s.includes("crustea")) return "Crustea";
  if (s.includes("mitra") || s.includes("karyawan") || s.includes("pihak lain")) return "Mitra";
  return "Belum";
}

function inferDocScopeFromSheetRow(category: string, title: string): "hr" | "legal" {
  const c = category.trim().toLowerCase();
  const t = title.trim().toLowerCase();
  if (
    c === "pkwt" ||
    c === "pkwtt" ||
    c === "nda karyawan" ||
    t.startsWith("pkwt") ||
    t.startsWith("pkwtt") ||
    t.includes("kontrak kerja")
  ) {
    return "hr";
  }
  return "legal";
}

function parseLegalDocsFromRawGrid(
  displayRows: string[][],
  formulaColK: string[][],
): { parsed: ParsedSheetLegalDoc[]; skippedCount: number } {
  const parsed: ParsedSheetLegalDoc[] = [];
  let skippedCount = 0;

  for (let i = 0; i < displayRows.length; i++) {
    const r = displayRows[i] ?? [];
    const sheetRow = TRACKER_DATA_START_ROW + i;

    const title = (r[1] ?? "").trim();
    const category = (r[2] ?? "").trim();
    const parties = (r[3] ?? "").trim();
    const rawStart = (r[4] ?? "").trim();
    const rawEnd = (r[5] ?? "").trim();
    const rawStage = r[8];
    const rawSig = r[9];
    const rawUrlDisp = r[10];
    const rawUrlForm = formulaColK[i]?.[0];
    const rawNotes = (r[11] ?? "").trim();

    if (!title && !category && !parties) continue;
    if (!title) {
      skippedCount++;
      continue;
    }

    const startDate = parseSheetDateToYmd(rawStart);
    const startDateNote = !startDate && rawStart && rawStart !== "-" ? rawStart.slice(0, 120) : null;
    const endDate = parseSheetDateToYmd(rawEnd);
    const link = parseHyperlinkCell(rawUrlDisp, rawUrlForm);
    const cleanCategory = category || "Lainnya";

    parsed.push({
      sheetRow,
      title: title.slice(0, 300),
      category: cleanCategory.slice(0, 80),
      docScope: inferDocScopeFromSheetRow(cleanCategory, title),
      parties: (parties || "-").slice(0, 300),
      startDate,
      startDateNote,
      endDate,
      stage: normalizeStage(rawStage),
      signatureStatus: normalizeSignature(rawSig),
      documentUrl: link.url,
      notes: rawNotes && rawNotes !== "-" ? rawNotes.slice(0, 2000) : null,
    });
  }

  return { parsed, skippedCount };
}

export async function fetchParsedLegalDocsFromSheet(): Promise<
  { ok: true; parsed: ParsedSheetLegalDoc[]; skippedCount: number } | { ok: false; message: string }
> {
  const cfg = await loadLegalGoogleConfig();
  if (!cfg.trackerSheetId) {
    return {
      ok: false,
      message: "Link Google Sheets 'Tracker Dokumen Legal' belum diatur di menu Admin → Google Drive.",
    };
  }
  const [displayRows, formulaColK] = await Promise.all([
    readSheetValues(cfg.trackerSheetId, a1Range(TRACKER_SHEET_TAB, `A${TRACKER_DATA_START_ROW}:M500`)),
    readSheetFormulas(cfg.trackerSheetId, a1Range(TRACKER_SHEET_TAB, `K${TRACKER_DATA_START_ROW}:K500`)),
  ]);
  const { parsed, skippedCount } = parseLegalDocsFromRawGrid(displayRows, formulaColK);
  return { ok: true, parsed, skippedCount };
}

type ExistingLegalDocLite = {
  id: string;
  title: string;
  category: string;
  parties: string;
  start_date: string | null;
  start_date_note: string | null;
  end_date: string | null;
  stage: string;
  signature_status: string;
  document_url: string | null;
  notes: string | null;
  sheet_row: number | null;
};

function legalDocTitleKey(title: string, parties: string): string {
  return `${title.trim().toLowerCase()}||${parties.trim().toLowerCase()}`;
}

function legalDocDiffers(existing: ExistingLegalDocLite, incoming: ParsedSheetLegalDoc): boolean {
  return (
    existing.title !== incoming.title ||
    existing.category !== incoming.category ||
    existing.parties !== incoming.parties ||
    (existing.start_date ?? null) !== incoming.startDate ||
    (existing.start_date_note ?? null) !== incoming.startDateNote ||
    (existing.end_date ?? null) !== incoming.endDate ||
    existing.stage !== incoming.stage ||
    existing.signature_status !== incoming.signatureStatus ||
    (incoming.documentUrl !== null && (existing.document_url ?? null) !== incoming.documentUrl) ||
    (existing.notes ?? null) !== incoming.notes ||
    existing.sheet_row !== incoming.sheetRow
  );
}

export async function previewLegalDocsFromSheet(
  supabase: SupabaseClient,
): Promise<SheetSyncPreview | { ok: false; message: string }> {
  try {
    const fetched = await fetchParsedLegalDocsFromSheet();
    if (!fetched.ok) return fetched;

    const { data, error } = await supabase
      .from("legal_documents")
      .select(
        "id, title, category, parties, start_date, start_date_note, end_date, stage, signature_status, document_url, notes, sheet_row",
      );
    if (error) return { ok: false, message: `Gagal membaca data tracker portal: ${error.message}` };

    const byRow = new Map<number, ExistingLegalDocLite>();
    const byKey = new Map<string, ExistingLegalDocLite>();
    for (const row of (data ?? []) as ExistingLegalDocLite[]) {
      if (row.sheet_row) byRow.set(row.sheet_row, row);
      byKey.set(legalDocTitleKey(row.title, row.parties), row);
    }

    let newCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    const samples: SheetSyncPreviewSample[] = [];

    for (const item of fetched.parsed) {
      const existing = byRow.get(item.sheetRow) ?? byKey.get(legalDocTitleKey(item.title, item.parties));
      if (!existing) {
        newCount++;
        if (samples.length < 10) {
          samples.push({
            kind: "baru",
            key: item.category,
            summary: `${item.title} (${item.parties})`,
          });
        }
      } else if (legalDocDiffers(existing, item)) {
        updatedCount++;
        if (samples.length < 10) {
          samples.push({
            kind: "diubah",
            key: item.category,
            summary: `${item.title} · ${item.stage} / ${item.signatureStatus}`,
          });
        }
      } else {
        unchangedCount++;
      }
    }

    return {
      ok: true,
      totalSheetRows: fetched.parsed.length,
      newCount,
      updatedCount,
      unchangedCount,
      skippedCount: fetched.skippedCount,
      samples,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function importLegalDocsFromSheet(
  supabase: SupabaseClient,
  actorId: string,
): Promise<
  | { ok: true; importedCount: number; newCount: number; updatedCount: number; skippedCount: number }
  | { ok: false; message: string }
> {
  try {
    const fetched = await fetchParsedLegalDocsFromSheet();
    if (!fetched.ok) return fetched;
    if (fetched.parsed.length === 0) {
      return { ok: false, message: "Tidak ada dokumen legal yang terbaca dari tab 'Updated Tracker'." };
    }

    const { data: existingRows, error: readErr } = await supabase
      .from("legal_documents")
      .select(
        "id, title, category, parties, start_date, start_date_note, end_date, stage, signature_status, document_url, notes, sheet_row",
      );
    if (readErr) return { ok: false, message: `Gagal membaca data tracker portal: ${readErr.message}` };

    const byRow = new Map<number, ExistingLegalDocLite>();
    const byKey = new Map<string, ExistingLegalDocLite>();
    for (const row of (existingRows ?? []) as ExistingLegalDocLite[]) {
      if (row.sheet_row) byRow.set(row.sheet_row, row);
      byKey.set(legalDocTitleKey(row.title, row.parties), row);
    }

    const nowIso = new Date().toISOString();
    let newCount = 0;
    let updatedCount = 0;
    const toInsert: Record<string, unknown>[] = [];
    const toUpdate: { id: string; fields: Record<string, unknown> }[] = [];

    for (const item of fetched.parsed) {
      const existing = byRow.get(item.sheetRow) ?? byKey.get(legalDocTitleKey(item.title, item.parties));
      const fields = {
        title: item.title,
        category: item.category,
        doc_scope: item.docScope,
        parties: item.parties,
        start_date: item.startDate,
        start_date_note: item.startDateNote,
        end_date: item.endDate,
        stage: item.stage,
        signature_status: item.signatureStatus,
        document_url: item.documentUrl ?? existing?.document_url ?? null,
        notes: item.notes,
        sheet_row: item.sheetRow,
        synced_at: nowIso,
        updated_by: actorId,
        updated_at: nowIso,
      };

      if (!existing) {
        newCount++;
        toInsert.push({ ...fields, created_by: actorId });
      } else if (legalDocDiffers(existing, item)) {
        updatedCount++;
        toUpdate.push({ id: existing.id, fields });
      }
    }

    if (toInsert.length > 0) {
      for (let i = 0; i < toInsert.length; i += 100) {
        const { error } = await supabase.from("legal_documents").insert(toInsert.slice(i, i + 100));
        if (error) return { ok: false, message: `Gagal menambah dokumen legal baru: ${error.message}` };
      }
    }

    for (const item of toUpdate) {
      const { error } = await supabase.from("legal_documents").update(item.fields).eq("id", item.id);
      if (error) return { ok: false, message: `Gagal memperbarui dokumen legal: ${error.message}` };
    }

    return {
      ok: true,
      importedCount: fetched.parsed.length,
      newCount,
      updatedCount,
      skippedCount: fetched.skippedCount,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/**
 * Tulis 1 baris dokumen legal ke Google Sheets "Crustea Legal Document Tracker | 2026" tab "Updated Tracker"
 * TANPA menyentuh kolom rumus (A, G, H, M, N, O, P).
 * Hanya menulis kolom input: B:F (Nama, Kategori, Para Pihak, Tgl Mulai, Tgl Habis) dan I:L (Tahap, TTD, Tautan, Catatan).
 */
export async function pushLegalDocRowToSheet(input: {
  sheetRow: number | null;
  title: string;
  category: string;
  parties: string;
  startDate: string | null;
  startDateNote: string | null;
  endDate: string | null;
  stage: string;
  signatureStatus: string;
  documentUrl: string | null;
  notes: string | null;
}): Promise<{ ok: true; sheetRow: number } | { ok: false; message: string }> {
  try {
    const cfg = await loadLegalGoogleConfig();
    if (!cfg.trackerSheetId) {
      return { ok: false, message: "Google Sheets Tracker Dokumen Legal belum diatur di Admin → Google Drive." };
    }

    let targetRow = input.sheetRow;
    if (!targetRow || targetRow < TRACKER_DATA_START_ROW) {
      const colB = await readSheetValues(
        cfg.trackerSheetId,
        a1Range(TRACKER_SHEET_TAB, `B${TRACKER_DATA_START_ROW}:C500`),
      );
      let lastFilledOffset = -1;
      for (let i = 0; i < colB.length; i++) {
        if ((colB[i]?.[0] ?? "").trim() || (colB[i]?.[1] ?? "").trim()) {
          lastFilledOffset = i;
        }
      }
      targetRow = TRACKER_DATA_START_ROW + lastFilledOffset + 1;
    }

    const startCell = input.startDate ? formatYmdForSheet(input.startDate) : (input.startDateNote ?? "");
    const endCell = input.endDate ? formatYmdForSheet(input.endDate) : "-";
    const linkCell = buildSheetHyperlinkValue("Buka dokumen", input.documentUrl);

    await batchUpdateSheetValues(cfg.trackerSheetId, [
      {
        range: a1Range(TRACKER_SHEET_TAB, `B${targetRow}:F${targetRow}`),
        values: [[input.title, input.category, input.parties, startCell, endCell]],
      },
      {
        range: a1Range(TRACKER_SHEET_TAB, `I${targetRow}:L${targetRow}`),
        values: [[input.stage, input.signatureStatus, linkCell, input.notes ?? ""]],
      },
    ]);

    return { ok: true, sheetRow: targetRow };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
