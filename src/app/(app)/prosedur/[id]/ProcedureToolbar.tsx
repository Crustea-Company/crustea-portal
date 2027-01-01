"use client";

import { useState } from "react";
import { exportProceduresHtml, previewProceduresHtml } from "@/lib/procedure-html";
import { exportProceduresPdf, type ProcedurePdfDoc } from "@/lib/procedure-pdf";
import { showToast } from "@/lib/toast";

// Tombol utilitas halaman baca: Salin tautan, Simpan HTML Offline, Simpan PDF, & Cetak.
export default function ProcedureToolbar({ doc }: { doc: ProcedurePdfDoc }) {
  const [copied, setCopied] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      showToast("Tautan prosedur disalin");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Abaikan jika browser memblokir clipboard.
    }
  };

  const previewHtml = () => {
    try {
      const opened = previewProceduresHtml([doc]);
      if (!opened) {
        showToast("Pop-up diblokir browser. Izinkan tab baru untuk membuka pratinjau.", { variant: "error" });
      }
    } catch {
      showToast("Gagal membuka pratinjau HTML. Coba lagi.", { variant: "error" });
    }
  };

  const saveHtml = () => {
    try {
      exportProceduresHtml([doc]);
      showToast("HTML offline prosedur berhasil diunduh");
    } catch {
      showToast("Gagal membuat HTML offline. Coba lagi.", { variant: "error" });
    }
  };

  const savePdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportProceduresPdf([doc]);
      showToast("PDF prosedur berhasil diunduh");
    } catch {
      showToast("Gagal membuat PDF. Coba lagi.", { variant: "error" });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <button
        type="button"
        onClick={copyLink}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        <span>{copied ? "✓" : "🔗"}</span>
        <span>{copied ? "Link tersalin" : "Salin link"}</span>
      </button>
      <button
        type="button"
        onClick={previewHtml}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        <span>👁️</span>
        <span>Pratinjau Cetak/HTML</span>
      </button>
      <button
        type="button"
        onClick={saveHtml}
        className="inline-flex items-center gap-1.5 rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
      >
        <span>🌐</span>
        <span>Simpan HTML</span>
      </button>
      <button
        type="button"
        onClick={savePdf}
        disabled={exportingPdf}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        <span>📄</span>
        <span>{exportingPdf ? "Menyiapkan…" : "Simpan PDF"}</span>
      </button>
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        <span>🖨️</span>
        <span>Cetak</span>
      </button>
    </div>
  );
}
