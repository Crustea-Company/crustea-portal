import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  computeLegalDocStatus,
  formatYmdForSheet,
  type LegalDocStage,
  type LegalSignatureStatus,
} from "@/lib/legal-docs";

export const runtime = "nodejs";

export async function GET() {
  const me = await getCurrentEmployee();
  if (!me) {
    return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });
  }

  const supabase = await createClient();
  const today = todayJakarta();

  const { data, error } = await supabase
    .from("legal_documents")
    .select(
      "title, category, doc_scope, parties, start_date, start_date_note, end_date, stage, signature_status, document_url, notes, letter_numbers(letter_number)",
    )
    .order("end_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Tracker Dokumen Legal");

  ws.columns = [
    { header: "No", key: "no", width: 6 },
    { header: "Nama Perjanjian", key: "title", width: 40 },
    { header: "Kategori", key: "category", width: 22 },
    { header: "Folder", key: "scope", width: 16 },
    { header: "Nomor Surat", key: "letterNo", width: 26 },
    { header: "Para Pihak", key: "parties", width: 34 },
    { header: "Tanggal Mulai", key: "startDate", width: 15 },
    { header: "Tanggal Habis Kontrak", key: "endDate", width: 18 },
    { header: "Sisa Hari", key: "remaining", width: 18 },
    { header: "Status Kontrak", key: "status", width: 18 },
    { header: "Tahap Dokumen", key: "stage", width: 14 },
    { header: "Tanda Tangan", key: "signature", width: 16 },
    { header: "Tautan Dokumen", key: "url", width: 20 },
    { header: "Catatan Legal / Tindak Lanjut", key: "notes", width: 34 },
    { header: "Perlu Tindakan", key: "action", width: 24 },
  ];

  ws.getRow(1).font = { bold: true };

  (data ?? []).forEach((row, idx) => {
    const computed = computeLegalDocStatus(
      {
        startDate: (row.start_date as string | null) ?? null,
        endDate: (row.end_date as string | null) ?? null,
        stage: row.stage as LegalDocStage,
        signatureStatus: row.signature_status as LegalSignatureStatus,
      },
      today,
    );
    const letterJoin = row.letter_numbers as { letter_number?: string } | { letter_number?: string }[] | null;
    const letterNo = Array.isArray(letterJoin)
      ? (letterJoin[0]?.letter_number ?? "")
      : (letterJoin?.letter_number ?? "");

    const added = ws.addRow({
      no: idx + 1,
      title: row.title,
      category: row.category,
      scope: row.doc_scope === "hr" ? "HR / Karyawan" : "Legal / Mitra",
      letterNo,
      parties: row.parties,
      startDate: row.start_date ? formatYmdForSheet(row.start_date as string) : ((row.start_date_note as string) ?? ""),
      endDate: row.end_date ? formatYmdForSheet(row.end_date as string) : "-",
      remaining: computed.remainingLabel,
      status: computed.status,
      stage: row.stage,
      signature: row.signature_status,
      url: row.document_url ? { text: "Buka dokumen", hyperlink: row.document_url as string } : "",
      notes: row.notes ?? "",
      action: computed.actionNeeded,
    });

    if (row.document_url) {
      added.getCell("url").font = { color: { argb: "FF0F766E" }, underline: true };
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="tracker-dokumen-legal-crustea.xlsx"`,
    },
  });
}
