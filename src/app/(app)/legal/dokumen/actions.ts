"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee, getRealCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  defaultDocScopeForCategory,
  defaultLetterTypeForLegalCategory,
  formatLetterNumber,
  resolveLetterTypeCode,
  type LegalDocScope,
  type LegalDocStage,
  type LegalSignatureStatus,
} from "@/lib/legal-docs";
import {
  importLegalDocsFromSheet,
  previewLegalDocsFromSheet,
  pushLegalDocRowToSheet,
  pushLetterRowToSheet,
  type SheetSyncPreview,
} from "@/lib/legal-sheets-sync";

function canManageLegal(role: string, dept: string | null): boolean {
  return role === "admin" || role === "ceo" || role === "head" || dept === "CA";
}

export type LegalDocFormInput = {
  title: string;
  category: string;
  docScope: LegalDocScope;
  parties: string;
  employeeId: string;
  startDate: string;
  endDate: string;
  durationMonths: string;
  stage: LegalDocStage;
  signatureStatus: LegalSignatureStatus;
  documentUrl: string;
  driveFileId: string;
  uploadedFileName: string;
  notes: string;
  // Sinkronisasi ke Penomoran Surat:
  letterMode: "auto" | "link" | "none";
  letterNumberId: string;
  letterType: string;
};

export async function createLegalDocumentAction(input: LegalDocFormInput): Promise<{
  ok: boolean;
  message: string;
}> {
  const me = await getCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin, CEO, Head, atau tim Corporate Affairs (CA) yang boleh menambah dokumen legal." };
  }

  const title = input.title.trim();
  const category = input.category.trim() || "Lainnya";
  const docScope: LegalDocScope = input.docScope === "hr" ? "hr" : defaultDocScopeForCategory(category);
  const parties = input.parties.trim();
  const employeeId = input.employeeId.trim() || null;
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(input.startDate.trim()) ? input.startDate.trim() : null;
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(input.endDate.trim()) ? input.endDate.trim() : null;
  const durationNum = input.durationMonths.trim() ? Number.parseInt(input.durationMonths.trim(), 10) : null;
  const durationMonths = durationNum && Number.isFinite(durationNum) && durationNum > 0 ? durationNum : null;
  const documentUrl = input.documentUrl.trim() || null;
  const driveFileId = input.driveFileId.trim() || null;
  const uploadedFileName = input.uploadedFileName.trim() || title;
  const notes = input.notes.trim() || null;

  if (!title) return { ok: false, message: "Nama perjanjian / dokumen wajib diisi." };
  if (!parties) return { ok: false, message: "Para pihak wajib diisi." };
  if (documentUrl && !/^https?:\/\//i.test(documentUrl)) {
    return { ok: false, message: "Tautan dokumen harus diawali http:// atau https://." };
  }

  const supabase = await createClient();
  let linkedLetterId: string | null = null;
  let generatedLetterNo: string | null = null;
  let letterSyncNote = "";

  // 1. Sinkronisasi ke Penomoran Surat sesuai pilihan (auto buat baru / tautkan yang sudah ada)
  if (input.letterMode === "auto") {
    const letterDate = startDate ?? todayJakarta();
    const seqYear = Number(letterDate.slice(0, 4));
    const letterType = input.letterType.trim() || defaultLetterTypeForLegalCategory(category);
    const typeCode = resolveLetterTypeCode(letterType);

    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: maxRow } = await supabase
        .from("letter_numbers")
        .select("seq_no")
        .eq("seq_year", seqYear)
        .order("seq_no", { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextSeq = ((maxRow?.seq_no as number | undefined) ?? 0) + 1;
      const letterNumber = formatLetterNumber(nextSeq, typeCode, letterDate);

      const { data: insertedLetter, error: insLetterErr } = await supabase
        .from("letter_numbers")
        .insert({
          seq_year: seqYear,
          seq_no: nextSeq,
          letter_number: letterNumber,
          letter_type: letterType,
          type_code: typeCode,
          letter_date: letterDate,
          requester_name: me.full_name,
          requester_employee_id: me.id,
          subject: title,
          attachment_label: documentUrl ? uploadedFileName : null,
          attachment_url: documentUrl,
          drive_file_id: driveFileId,
          notes,
          created_by: me.id,
          updated_by: me.id,
        })
        .select("id")
        .single();

      if (!insLetterErr && insertedLetter) {
        linkedLetterId = insertedLetter.id as string;
        generatedLetterNo = letterNumber;

        const letterPush = await pushLetterRowToSheet({
          sheetRow: null,
          requesterName: me.full_name,
          letterType,
          letterDate,
          subject: title,
          attachmentLabel: documentUrl ? uploadedFileName : null,
          attachmentUrl: documentUrl,
          notes,
        });
        if (letterPush.ok) {
          await supabase
            .from("letter_numbers")
            .update({ sheet_row: letterPush.sheetRow, synced_at: new Date().toISOString() })
            .eq("id", linkedLetterId);
          letterSyncNote = ` + nomor surat ${letterNumber} tercatat di Penomoran Surat & Sheets`;
        } else {
          letterSyncNote = ` + nomor surat ${letterNumber} dibuat (sync Sheets surat tertunda)`;
        }
        break;
      }
      if (insLetterErr?.code !== "23505") break;
    }
  } else if (input.letterMode === "link" && input.letterNumberId.trim()) {
    linkedLetterId = input.letterNumberId.trim();
    // Jika file baru diunggah di Tracker, ikut lengkapi lampiran di baris Penomoran Surat terkait!
    if (documentUrl) {
      const { data: letterRow } = await supabase
        .from("letter_numbers")
        .select("id, requester_name, letter_type, letter_date, subject, attachment_url, notes, sheet_row")
        .eq("id", linkedLetterId)
        .maybeSingle();

      if (letterRow && !letterRow.attachment_url) {
        await supabase
          .from("letter_numbers")
          .update({
            attachment_label: uploadedFileName,
            attachment_url: documentUrl,
            drive_file_id: driveFileId,
            updated_by: me.id,
            updated_at: new Date().toISOString(),
          })
          .eq("id", linkedLetterId);

        const pushRes = await pushLetterRowToSheet({
          sheetRow: (letterRow.sheet_row as number | null) ?? null,
          requesterName: letterRow.requester_name as string,
          letterType: letterRow.letter_type as string,
          letterDate: letterRow.letter_date as string,
          subject: (letterRow.subject as string | null) ?? title,
          attachmentLabel: uploadedFileName,
          attachmentUrl: documentUrl,
          notes: (letterRow.notes as string | null) ?? null,
        });
        if (pushRes.ok) {
          await supabase
            .from("letter_numbers")
            .update({ sheet_row: pushRes.sheetRow, synced_at: new Date().toISOString() })
            .eq("id", linkedLetterId);
        }
        letterSyncNote = " + lampiran otomatis melengkapi Penomoran Surat";
      }
    }
  }

  // 2. Simpan ke tabel legal_documents
  const { data: insertedDoc, error: docErr } = await supabase
    .from("legal_documents")
    .insert({
      title,
      category,
      doc_scope: docScope,
      parties,
      employee_id: employeeId,
      letter_number_id: linkedLetterId,
      start_date: startDate,
      end_date: endDate,
      duration_months: durationMonths,
      stage: input.stage,
      signature_status: input.signatureStatus,
      document_url: documentUrl,
      drive_file_id: driveFileId,
      notes,
      created_by: me.id,
      updated_by: me.id,
    })
    .select("id")
    .single();

  if (docErr || !insertedDoc) {
    return { ok: false, message: `Gagal menyimpan dokumen legal: ${docErr?.message ?? "error tidak dikenal"}` };
  }

  // 3. Dorong otomatis ke Google Sheets "Crustea Legal Document Tracker | 2026"
  const trackerPush = await pushLegalDocRowToSheet({
    sheetRow: null,
    title,
    category,
    parties,
    startDate,
    startDateNote: null,
    endDate,
    stage: input.stage,
    signatureStatus: input.signatureStatus,
    documentUrl,
    notes,
  });

  if (trackerPush.ok) {
    await supabase
      .from("legal_documents")
      .update({ sheet_row: trackerPush.sheetRow, synced_at: new Date().toISOString() })
      .eq("id", insertedDoc.id);
  }

  revalidatePath("/legal/dokumen");
  revalidatePath("/legal/surat");

  const baseMsg = trackerPush.ok
    ? `Dokumen "${title}" berhasil disimpan di portal & Google Sheets Tracker (baris ${trackerPush.sheetRow})${letterSyncNote}.`
    : `Dokumen "${title}" tersimpan di portal${letterSyncNote}, tetapi sinkronisasi ke Google Sheets Tracker gagal: ${trackerPush.message}`;

  return {
    ok: true,
    message: generatedLetterNo ? baseMsg : baseMsg,
  };
}

export async function createLegalDocumentsBatchAction(items: LegalDocFormInput[]): Promise<{
  ok: boolean;
  message: string;
  createdCount: number;
}> {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, message: "Minimal harus ada 1 dokumen untuk disimpan.", createdCount: 0 };
  }
  if (items.length === 1) {
    const single = await createLegalDocumentAction(items[0]);
    return { ok: single.ok, message: single.message, createdCount: single.ok ? 1 : 0 };
  }

  // Validasi awal seluruh item sebelum menyimpan ke database & Google Sheets
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.title.trim()) {
      return { ok: false, message: `Dokumen #${i + 1}: nama perjanjian / dokumen wajib diisi.`, createdCount: 0 };
    }
    if (!it.parties.trim()) {
      return { ok: false, message: `Dokumen #${i + 1}: para pihak wajib diisi.`, createdCount: 0 };
    }
    if (it.documentUrl.trim() && !/^https?:\/\//i.test(it.documentUrl.trim())) {
      return { ok: false, message: `Dokumen #${i + 1}: tautan dokumen harus diawali http:// atau https://.`, createdCount: 0 };
    }
  }

  const savedTitles: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const res = await createLegalDocumentAction(items[i]);
    if (!res.ok) {
      return {
        ok: savedTitles.length > 0,
        createdCount: savedTitles.length,
        message:
          savedTitles.length > 0
            ? `${savedTitles.length} dokumen berhasil disimpan (${savedTitles.join(", ")}), tetapi Dokumen #${i + 1} gagal: ${res.message}`
            : `Dokumen #${i + 1} gagal disimpan: ${res.message}`,
      };
    }
    savedTitles.push(items[i].title.trim());
  }

  return {
    ok: true,
    createdCount: savedTitles.length,
    message: `${savedTitles.length} dokumen legal berhasil disimpan di portal & disinkronkan ke Google Sheets (${savedTitles.join(", ")}).`,
  };
}

export async function updateLegalDocumentAction(
  id: string,
  input: LegalDocFormInput,
): Promise<{ ok: boolean; message: string }> {
  const me = await getCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin, CEO, Head, atau tim Corporate Affairs (CA) yang boleh mengubah dokumen legal." };
  }

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("legal_documents")
    .select("id, sheet_row, start_date_note, letter_number_id, document_url")
    .eq("id", id)
    .maybeSingle();

  if (readErr || !existing) {
    return { ok: false, message: "Dokumen legal tidak ditemukan." };
  }

  const title = input.title.trim();
  const category = input.category.trim() || "Lainnya";
  const docScope: LegalDocScope = input.docScope === "hr" ? "hr" : defaultDocScopeForCategory(category);
  const parties = input.parties.trim();
  const employeeId = input.employeeId.trim() || null;
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(input.startDate.trim()) ? input.startDate.trim() : null;
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(input.endDate.trim()) ? input.endDate.trim() : null;
  const durationNum = input.durationMonths.trim() ? Number.parseInt(input.durationMonths.trim(), 10) : null;
  const durationMonths = durationNum && Number.isFinite(durationNum) && durationNum > 0 ? durationNum : null;
  const documentUrl = input.documentUrl.trim() || null;
  const driveFileId = input.driveFileId.trim() || null;
  const uploadedFileName = input.uploadedFileName.trim() || title;
  const notes = input.notes.trim() || null;
  const linkedLetterId = input.letterMode === "link" && input.letterNumberId.trim() ? input.letterNumberId.trim() : null;

  if (!title) return { ok: false, message: "Nama perjanjian / dokumen wajib diisi." };
  if (!parties) return { ok: false, message: "Para pihak wajib diisi." };
  if (documentUrl && !/^https?:\/\//i.test(documentUrl)) {
    return { ok: false, message: "Tautan dokumen harus diawali http:// atau https://." };
  }

  const nowIso = new Date().toISOString();
  const { error: updErr } = await supabase
    .from("legal_documents")
    .update({
      title,
      category,
      doc_scope: docScope,
      parties,
      employee_id: employeeId,
      letter_number_id: linkedLetterId,
      start_date: startDate,
      start_date_note: startDate ? null : ((existing.start_date_note as string | null) ?? null),
      end_date: endDate,
      duration_months: durationMonths,
      stage: input.stage,
      signature_status: input.signatureStatus,
      document_url: documentUrl,
      drive_file_id: driveFileId,
      notes,
      updated_by: me.id,
      updated_at: nowIso,
    })
    .eq("id", id);

  if (updErr) return { ok: false, message: `Gagal memperbarui dokumen legal: ${updErr.message}` };

  // Sinkronkan balik ke Google Sheets Tracker
  const trackerPush = await pushLegalDocRowToSheet({
    sheetRow: (existing.sheet_row as number | null) ?? null,
    title,
    category,
    parties,
    startDate,
    startDateNote: startDate ? null : ((existing.start_date_note as string | null) ?? null),
    endDate,
    stage: input.stage,
    signatureStatus: input.signatureStatus,
    documentUrl,
    notes,
  });

  if (trackerPush.ok) {
    await supabase
      .from("legal_documents")
      .update({ sheet_row: trackerPush.sheetRow, synced_at: new Date().toISOString() })
      .eq("id", id);
  }

  // Jika dokumen terhubung ke Penomoran Surat dan tautan file berubah, ikut perbarui baris surat terkait!
  if (linkedLetterId && documentUrl && documentUrl !== existing.document_url) {
    const { data: letterRow } = await supabase
      .from("letter_numbers")
      .select("id, requester_name, letter_type, letter_date, subject, notes, sheet_row")
      .eq("id", linkedLetterId)
      .maybeSingle();

    if (letterRow) {
      await supabase
        .from("letter_numbers")
        .update({
          attachment_label: uploadedFileName,
          attachment_url: documentUrl,
          drive_file_id: driveFileId,
          updated_by: me.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", linkedLetterId);

      const letterPush = await pushLetterRowToSheet({
        sheetRow: (letterRow.sheet_row as number | null) ?? null,
        requesterName: letterRow.requester_name as string,
        letterType: letterRow.letter_type as string,
        letterDate: letterRow.letter_date as string,
        subject: (letterRow.subject as string | null) ?? title,
        attachmentLabel: uploadedFileName,
        attachmentUrl: documentUrl,
        notes: (letterRow.notes as string | null) ?? null,
      });
      if (letterPush.ok) {
        await supabase
          .from("letter_numbers")
          .update({ sheet_row: letterPush.sheetRow, synced_at: new Date().toISOString() })
          .eq("id", linkedLetterId);
      }
    }
  }

  revalidatePath("/legal/dokumen");
  revalidatePath("/legal/surat");
  return {
    ok: true,
    message: trackerPush.ok
      ? `Dokumen "${title}" berhasil diperbarui di portal & Google Sheets Tracker.`
      : `Dokumen "${title}" diperbarui di portal, tetapi sinkronisasi ke Google Sheets Tracker gagal: ${trackerPush.message}`,
  };
}

export async function deleteLegalDocumentAction(id: string): Promise<{ ok: boolean; message: string }> {
  const me = await getRealCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin/pengelola Legal & CA yang boleh menghapus dokumen legal." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("legal_documents").delete().eq("id", id);
  if (error) return { ok: false, message: `Gagal menghapus dokumen legal: ${error.message}` };

  revalidatePath("/legal/dokumen");
  revalidatePath("/legal/surat");
  return { ok: true, message: "Dokumen legal dihapus dari portal." };
}

export async function previewLegalDocsSheetAction(): Promise<SheetSyncPreview | { ok: false; message: string }> {
  const me = await getRealCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin, CEO, Head, atau tim CA yang boleh menarik data dari Google Sheets." };
  }
  const supabase = await createClient();
  return previewLegalDocsFromSheet(supabase);
}

export async function importLegalDocsSheetAction(): Promise<{ ok: boolean; message: string }> {
  const me = await getRealCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin, CEO, Head, atau tim CA yang boleh mengimpor dari Google Sheets." };
  }
  const supabase = await createClient();
  const res = await importLegalDocsFromSheet(supabase, me.id);
  if (!res.ok) return { ok: false, message: res.message };

  revalidatePath("/legal/dokumen");
  const skipNote = res.skippedCount > 0 ? ` (${res.skippedCount} baris dilewati)` : "";
  return {
    ok: true,
    message: `Berhasil menyinkronkan ${res.importedCount} dokumen dari Google Sheets Tracker (${res.newCount} baru, ${res.updatedCount} diperbarui)${skipNote}.`,
  };
}
