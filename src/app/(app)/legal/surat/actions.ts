"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee, getRealCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatLetterNumber, resolveLetterTypeCode } from "@/lib/legal-docs";
import {
  importLettersFromSheet,
  previewLettersFromSheet,
  pushLetterRowToSheet,
  type SheetSyncPreview,
} from "@/lib/legal-sheets-sync";

function canManageLegal(role: string, dept: string | null): boolean {
  return role === "admin" || role === "ceo" || role === "head" || dept === "CA";
}

export type LetterFormInput = {
  letterType: string;
  letterDate: string;
  requesterName: string;
  subject: string;
  attachmentLabel: string;
  attachmentUrl: string;
  driveFileId: string;
  notes: string;
};

export async function createLetterNumberAction(input: LetterFormInput): Promise<{
  ok: boolean;
  message: string;
  letterNumber?: string;
  sheetSynced?: boolean;
}> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login tidak valid. Silakan login ulang." };

  const letterType = input.letterType.trim();
  const letterDate = input.letterDate.trim();
  const requesterName = input.requesterName.trim() || me.full_name;
  const subject = input.subject.trim() || null;
  const attachmentLabel = input.attachmentLabel.trim() || null;
  const attachmentUrl = input.attachmentUrl.trim() || null;
  const driveFileId = input.driveFileId.trim() || null;
  const notes = input.notes.trim() || null;

  if (!letterType) return { ok: false, message: "Pilih jenis surat terlebih dahulu." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(letterDate)) {
    return { ok: false, message: "Tanggal surat tidak valid." };
  }
  if (attachmentUrl && !/^https?:\/\//i.test(attachmentUrl)) {
    return { ok: false, message: "Tautan lampiran harus diawali http:// atau https://." };
  }

  const supabase = await createClient();
  const seqYear = Number(letterDate.slice(0, 4));
  const typeCode = resolveLetterTypeCode(letterType);

  // Cari nomor urut terakhir untuk tahun tersebut (dengan retry 2x bila bersamaan)
  let insertedId: string | null = null;
  let finalLetterNumber = "";

  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: maxRow, error: maxErr } = await supabase
      .from("letter_numbers")
      .select("seq_no")
      .eq("seq_year", seqYear)
      .order("seq_no", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (maxErr) {
      return { ok: false, message: `Gagal menghitung nomor urut surat: ${maxErr.message}` };
    }

    const nextSeq = ((maxRow?.seq_no as number | undefined) ?? 0) + 1;
    const letterNumber = formatLetterNumber(nextSeq, typeCode, letterDate);

    const { data: inserted, error: insErr } = await supabase
      .from("letter_numbers")
      .insert({
        seq_year: seqYear,
        seq_no: nextSeq,
        letter_number: letterNumber,
        letter_type: letterType,
        type_code: typeCode,
        letter_date: letterDate,
        requester_name: requesterName,
        requester_employee_id: me.id,
        subject,
        attachment_label: attachmentLabel,
        attachment_url: attachmentUrl,
        drive_file_id: driveFileId,
        notes,
        created_by: me.id,
        updated_by: me.id,
      })
      .select("id")
      .single();

    if (!insErr && inserted) {
      insertedId = inserted.id as string;
      finalLetterNumber = letterNumber;
      break;
    }
    if (insErr?.code !== "23505") {
      return { ok: false, message: `Gagal menyimpan nomor surat: ${insErr?.message ?? "error tidak dikenal"}` };
    }
  }

  if (!insertedId) {
    return { ok: false, message: "Nomor surat sedang dipakai bersamaan. Silakan klik Simpan sekali lagi." };
  }

  // Dorong otomatis ke Google Sheets (tanpa menimpa kolom rumus)
  const syncRes = await pushLetterRowToSheet({
    sheetRow: null,
    requesterName,
    letterType,
    letterDate,
    subject,
    attachmentLabel,
    attachmentUrl,
    notes,
  });

  if (syncRes.ok) {
    await supabase
      .from("letter_numbers")
      .update({ sheet_row: syncRes.sheetRow, synced_at: new Date().toISOString() })
      .eq("id", insertedId);
  }

  revalidatePath("/legal/surat");
  return {
    ok: true,
    letterNumber: finalLetterNumber,
    sheetSynced: syncRes.ok,
    message: syncRes.ok
      ? `Nomor surat ${finalLetterNumber} berhasil dibuat dan otomatis tersimpan ke Google Sheets (baris ${syncRes.sheetRow}).`
      : `Nomor surat ${finalLetterNumber} berhasil disimpan di portal, tetapi sinkronisasi ke Google Sheets gagal: ${syncRes.message}`,
  };
}

export async function createLetterNumbersBatchAction(items: LetterFormInput[]): Promise<{
  ok: boolean;
  message: string;
  createdCount: number;
  letterNumbers: string[];
}> {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, message: "Minimal harus ada 1 surat untuk disimpan.", createdCount: 0, letterNumbers: [] };
  }
  if (items.length === 1) {
    const single = await createLetterNumberAction(items[0]);
    return {
      ok: single.ok,
      message: single.message,
      createdCount: single.ok ? 1 : 0,
      letterNumbers: single.letterNumber ? [single.letterNumber] : [],
    };
  }

  // Validasi awal semua item sebelum mulai menulis agar tidak separuh gagal karena salah ketik
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.letterType.trim()) {
      return { ok: false, message: `Surat #${i + 1}: pilih jenis surat terlebih dahulu.`, createdCount: 0, letterNumbers: [] };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.letterDate.trim())) {
      return { ok: false, message: `Surat #${i + 1}: tanggal surat tidak valid.`, createdCount: 0, letterNumbers: [] };
    }
    if (it.attachmentUrl.trim() && !/^https?:\/\//i.test(it.attachmentUrl.trim())) {
      return { ok: false, message: `Surat #${i + 1}: tautan lampiran harus diawali http:// atau https://.`, createdCount: 0, letterNumbers: [] };
    }
  }

  const createdNumbers: string[] = [];
  let sheetFailCount = 0;

  for (let i = 0; i < items.length; i++) {
    const res = await createLetterNumberAction(items[i]);
    if (!res.ok) {
      return {
        ok: createdNumbers.length > 0,
        createdCount: createdNumbers.length,
        letterNumbers: createdNumbers,
        message:
          createdNumbers.length > 0
            ? `${createdNumbers.length} surat berhasil dibuat (${createdNumbers.join(", ")}), tetapi Surat #${i + 1} gagal: ${res.message}`
            : `Surat #${i + 1} gagal disimpan: ${res.message}`,
      };
    }
    if (res.letterNumber) createdNumbers.push(res.letterNumber);
    if (res.sheetSynced === false) sheetFailCount++;
  }

  const syncNote =
    sheetFailCount === 0
      ? "semuanya otomatis tersimpan ke Google Sheets"
      : `${createdNumbers.length - sheetFailCount} tersinkron ke Sheets, ${sheetFailCount} tertunda`;

  return {
    ok: true,
    createdCount: createdNumbers.length,
    letterNumbers: createdNumbers,
    message: `${createdNumbers.length} nomor surat berhasil dibuat (${createdNumbers.join(", ")}) — ${syncNote}.`,
  };
}

export async function updateLetterNumberAction(
  id: string,
  input: LetterFormInput,
): Promise<{ ok: boolean; message: string; sheetSynced?: boolean }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login tidak valid." };

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from("letter_numbers")
    .select("id, seq_no, letter_number, sheet_row, created_by")
    .eq("id", id)
    .maybeSingle();

  if (readErr || !existing) {
    return { ok: false, message: "Data nomor surat tidak ditemukan." };
  }
  if (!canManageLegal(me.app_role, me.dept_code) && existing.created_by !== me.id) {
    return { ok: false, message: "Kamu hanya boleh mengubah surat yang kamu buat sendiri." };
  }

  const letterType = input.letterType.trim();
  const letterDate = input.letterDate.trim();
  const requesterName = input.requesterName.trim() || me.full_name;
  const subject = input.subject.trim() || null;
  const attachmentLabel = input.attachmentLabel.trim() || null;
  const attachmentUrl = input.attachmentUrl.trim() || null;
  const driveFileId = input.driveFileId.trim() || null;
  const notes = input.notes.trim() || null;

  if (!letterType) return { ok: false, message: "Pilih jenis surat terlebih dahulu." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(letterDate)) {
    return { ok: false, message: "Tanggal surat tidak valid." };
  }
  if (attachmentUrl && !/^https?:\/\//i.test(attachmentUrl)) {
    return { ok: false, message: "Tautan lampiran harus diawali http:// atau https://." };
  }

  const typeCode = resolveLetterTypeCode(letterType);
  const letterNumber = formatLetterNumber(existing.seq_no as number, typeCode, letterDate);
  const nowIso = new Date().toISOString();

  const { error: updErr } = await supabase
    .from("letter_numbers")
    .update({
      letter_number: letterNumber,
      letter_type: letterType,
      type_code: typeCode,
      letter_date: letterDate,
      requester_name: requesterName,
      subject,
      attachment_label: attachmentLabel,
      attachment_url: attachmentUrl,
      drive_file_id: driveFileId,
      notes,
      updated_by: me.id,
      updated_at: nowIso,
    })
    .eq("id", id);

  if (updErr) {
    return { ok: false, message: `Gagal memperbarui nomor surat: ${updErr.message}` };
  }

  const syncRes = await pushLetterRowToSheet({
    sheetRow: (existing.sheet_row as number | null) ?? null,
    requesterName,
    letterType,
    letterDate,
    subject,
    attachmentLabel,
    attachmentUrl,
    notes,
  });

  if (syncRes.ok) {
    await supabase
      .from("letter_numbers")
      .update({ sheet_row: syncRes.sheetRow, synced_at: new Date().toISOString() })
      .eq("id", id);
  }

  revalidatePath("/legal/surat");
  return {
    ok: true,
    sheetSynced: syncRes.ok,
    message: syncRes.ok
      ? `Surat ${letterNumber} berhasil diperbarui di portal dan Google Sheets.`
      : `Surat ${letterNumber} diperbarui di portal, tetapi sinkronisasi ke Google Sheets gagal: ${syncRes.message}`,
  };
}

export async function deleteLetterNumberAction(id: string): Promise<{ ok: boolean; message: string }> {
  const me = await getRealCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin/pengelola Legal & CA yang boleh menghapus nomor surat." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("letter_numbers").delete().eq("id", id);
  if (error) return { ok: false, message: `Gagal menghapus nomor surat: ${error.message}` };

  revalidatePath("/legal/surat");
  return { ok: true, message: "Nomor surat dihapus dari portal." };
}

export async function previewLettersSheetAction(): Promise<SheetSyncPreview | { ok: false; message: string }> {
  const me = await getRealCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin, CEO, Head, atau tim CA yang boleh menarik data dari Google Sheets." };
  }

  const supabase = await createClient();
  return previewLettersFromSheet(supabase);
}

export async function importLettersSheetAction(): Promise<{
  ok: boolean;
  message: string;
}> {
  const me = await getRealCurrentEmployee();
  if (!me || !canManageLegal(me.app_role, me.dept_code)) {
    return { ok: false, message: "Hanya admin, CEO, Head, atau tim CA yang boleh mengimpor dari Google Sheets." };
  }

  const supabase = await createClient();
  const res = await importLettersFromSheet(supabase, me.id);
  if (!res.ok) return { ok: false, message: res.message };

  revalidatePath("/legal/surat");
  const skipNote = res.skippedCount > 0 ? ` (${res.skippedCount} baris dilewati karena belum lengkap tanggal/jenis)` : "";
  return {
    ok: true,
    message: `Berhasil menyinkronkan ${res.importedCount} surat dari Google Sheets (${res.newCount} baru, ${res.updatedCount} diperbarui)${skipNote}.`,
  };
}
