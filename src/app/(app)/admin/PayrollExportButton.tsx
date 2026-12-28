"use client";

import { useState } from "react";
import { download, newWorkbook, styleHeader } from "@/lib/xlsx-core";
import { formatDateTime } from "@/lib/format";
import { ADJUSTMENT_LABEL, type PayrollPeriodReview, type PayrollRow } from "@/lib/payroll";

// File dibuat di browser dan langsung diunduh; tidak disimpan di server.
export default function PayrollExportButton({
  rows,
  periodLabel,
  periodMonth,
  periodReview,
}: {
  rows: PayrollRow[];
  periodLabel: string;
  periodMonth: string;
  periodReview?: PayrollPeriodReview | null;
}) {
  const [busy, setBusy] = useState(false);

  const exportXlsx = async () => {
    setBusy(true);
    try {
      const wb = await newWorkbook();
      const ws = wb.addWorksheet("Rekap gaji");
      ws.columns = [
        { header: "Nama", key: "name", width: 28 },
        { header: "Departemen", key: "dept", width: 12 },
        { header: "Status", key: "status", width: 10 },
        { header: "Jam tercatat", key: "totalHours", width: 13 },
        { header: "Jam ekspektasi", key: "expectedHours", width: 15 },
        { header: "Ketercapaian", key: "achievement", width: 13 },
        { header: "Gaji bulanan (Rp)", key: "salary", width: 18 },
        { header: "Dibayar sesuai ATS (Rp)", key: "paid", width: 22 },
        { header: "Tambahan (Rp)", key: "additions", width: 15 },
        { header: "Potongan (Rp)", key: "deductions", width: 15 },
        { header: "Gaji bersih (Rp)", key: "net", width: 17 },
        { header: "Gaji bln sebelumnya (Rp)", key: "prevNet", width: 22 },
        { header: "Selisih bln lalu (Rp)", key: "prevDiff", width: 20 },
        { header: "Catatan HR", key: "hrNote", width: 38 },
        { header: "Catatan CEO", key: "ceoNote", width: 38 },
        { header: "Bank", key: "bankName", width: 16 },
        { header: "No. Rekening", key: "accountNumber", width: 22 },
        { header: "Atas Nama", key: "accountHolder", width: 26 },
        { header: "Log susulan (jam)", key: "correctionHours", width: 17 },
        { header: "Keterangan", key: "note", width: 34 },
      ];
      for (const r of rows) {
        const prevNet = r.prevNet ?? null;
        const prevDiff = r.net !== null && prevNet !== null ? r.net - prevNet : null;
        ws.addRow({
          name: r.name,
          dept: r.dept,
          status: r.status,
          totalHours: r.totalHours === null ? null : Math.round(r.totalHours * 10) / 10,
          expectedHours: r.kind === "noats" ? null : r.expectedHours,
          achievement: r.kind === "ats" ? r.achievement : null,
          salary: r.salary,
          paid: r.paid,
          additions: r.additions || null,
          deductions: r.deductions || null,
          net: r.net,
          prevNet,
          prevDiff,
          hrNote: r.hrNote ?? "",
          ceoNote: r.ceoNote ?? "",
          bankName: r.bankAccount?.bank_name ?? "",
          accountNumber: r.bankAccount?.account_number ?? "",
          accountHolder: r.bankAccount?.account_holder ?? "",
          correctionHours: r.correctionHours ? Math.round(r.correctionHours * 10) / 10 : null,
          note: [
            r.kind === "noats" && "tidak wajib ATS, dibayar penuh",
            r.kind === "nosnap" && "belum ada snapshot, belum dihitung",
            r.salary === null && "gaji belum diisi",
            r.imported && "data impor",
            !r.active && "nonaktif",
          ]
            .filter(Boolean)
            .join(", "),
        });
      }
      const last = rows.length + 1;
      const total = ws.addRow({ name: "TOTAL" });
      for (const col of ["G", "H", "I", "J", "K", "L", "M"]) {
        total.getCell(col).value = { formula: `SUM(${col}2:${col}${last})` };
      }
      total.font = { bold: true };
      ws.getColumn("achievement").numFmt = "0.0%";
      ws.getColumn("accountNumber").numFmt = "@";
      for (const k of ["salary", "paid", "additions", "deductions", "net", "prevNet", "prevDiff"]) {
        ws.getColumn(k).numFmt = "#,##0";
      }
      styleHeader(ws);

      const detail = wb.addWorksheet("Potongan & tambahan");
      detail.columns = [
        { header: "Nama", key: "name", width: 28 },
        { header: "Departemen", key: "dept", width: 12 },
        { header: "Jenis", key: "kind", width: 11 },
        { header: "Nama potongan/tambahan", key: "label", width: 26 },
        { header: "Jumlah (Rp)", key: "amount", width: 15 },
        { header: "Keterangan", key: "note", width: 40 },
      ];
      for (const r of rows) {
        for (const a of r.adjustments) {
          detail.addRow({
            name: r.name,
            dept: r.dept,
            kind: ADJUSTMENT_LABEL[a.kind],
            label: a.label,
            amount: a.amount,
            note: a.note ?? "",
          });
        }
      }
      detail.getColumn("amount").numFmt = "#,##0";
      styleHeader(detail);

      const info = wb.addWorksheet("Keterangan");
      info.addRows([
        ["Periode", periodLabel],
        [
          "Status persetujuan CEO",
          periodReview?.ceoApprovedAt
            ? `Sudah disetujui (${periodReview.ceoApprovedLabel || "CEO"}) pada ${formatDateTime(periodReview.ceoApprovedAt)}`
            : "Belum disetujui CEO",
        ],
        ...(periodReview?.hrSummary ? [["Catatan umum HR", periodReview.hrSummary]] : []),
        ...(periodReview?.ceoSummary ? [["Catatan umum CEO", periodReview.ceoSummary]] : []),
        ["Dibayar sesuai ATS", "Gaji bulanan x ketercapaian, maksimal gaji penuh (tanpa lembur). Tidak wajib ATS = penuh."],
        ["Gaji bersih", "Dibayar sesuai ATS + tambahan - potongan."],
        ["Ketercapaian", "Dari snapshot saat periode dikunci; tidak dihitung ulang."],
        ["Log susulan", "Jam yang dicatat setelah periode dikunci; tidak mengubah gaji."],
      ]);
      info.getColumn(1).width = 20;
      info.getColumn(2).width = 90;

      await download(wb, `rekap-gaji-${periodMonth.slice(0, 7)}.xlsx`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={exportXlsx}
      disabled={busy || rows.length === 0}
      className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40"
    >
      {busy ? "Menyiapkan..." : "Export ke Excel"}
    </button>
  );
}
