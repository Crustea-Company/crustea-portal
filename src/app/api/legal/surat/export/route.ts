import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { computeLetterArchiveStatus, formatYmdForSheet } from "@/lib/legal-docs";

export const runtime = "nodejs";

export async function GET() {
  const me = await getCurrentEmployee();
  if (!me) {
    return NextResponse.json({ error: "Sesi login tidak valid." }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("letter_numbers")
    .select(
      "seq_year, seq_no, letter_number, requester_name, letter_type, letter_date, subject, attachment_label, attachment_url, notes",
    )
    .order("seq_year", { ascending: false })
    .order("seq_no", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Database Nomor Surat");

  ws.columns = [
    { header: "No", key: "no", width: 6 },
    { header: "Nomor", key: "seq", width: 8 },
    { header: "Requester", key: "requester", width: 18 },
    { header: "Jenis Surat", key: "type", width: 28 },
    { header: "Tanggal Surat", key: "date", width: 15 },
    { header: "Nomor Surat", key: "number", width: 28 },
    { header: "Tujuan / Perihal", key: "subject", width: 38 },
    { header: "Lampiran / Tautan Dokumen", key: "attachment", width: 32 },
    { header: "Status Arsip", key: "status", width: 20 },
    { header: "Perlu Tindakan", key: "action", width: 26 },
    { header: "Catatan", key: "notes", width: 30 },
  ];

  ws.getRow(1).font = { bold: true };

  (data ?? []).forEach((row, idx) => {
    const computed = computeLetterArchiveStatus({
      subject: row.subject as string | null,
      attachmentLabel: row.attachment_label as string | null,
      attachmentUrl: row.attachment_url as string | null,
    });
    const added = ws.addRow({
      no: idx + 1,
      seq: String(row.seq_no).padStart(3, "0"),
      requester: row.requester_name,
      type: row.letter_type,
      date: formatYmdForSheet(row.letter_date as string),
      number: row.letter_number,
      subject: row.subject ?? "",
      attachment: row.attachment_url
        ? { text: (row.attachment_label as string) || "Buka dokumen", hyperlink: row.attachment_url as string }
        : (row.attachment_label ?? ""),
      status: computed.status,
      action: computed.actionNeeded,
      notes: row.notes ?? "",
    });
    if (row.attachment_url) {
      added.getCell("attachment").font = { color: { argb: "FF0F766E" }, underline: true };
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="database-nomor-surat-crustea.xlsx"`,
    },
  });
}
