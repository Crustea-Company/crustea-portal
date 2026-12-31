"use client";

import { useEffect, useRef, useState } from "react";
import { todayJakarta } from "@/lib/format";
import type { PlanCommodity } from "@/lib/investor-performance";
import { profitReport, type LedgerData, type ProfitParams } from "@/lib/project-ledger";
import {
  fetchPublicPngBase64,
  renderCashChartPng,
  renderExpenseBreakdownPng,
  renderMonthlyChartPng,
} from "@/lib/project-dashboard-charts-png";
import {
  buildDashboardFileName,
  buildDashboardWorkbook,
  type DashboardExportMode,
  type DashboardExportProject,
} from "@/lib/project-dashboard-excel";

export type DashboardExportPayload = {
  project: DashboardExportProject;
  ledger: LedgerData;
  params: ProfitParams | null;
  commodity?: PlanCommodity;
  recipientLabel?: string | null;
  attachmentsByTx?: Record<string, string[]>;
};

export type DashboardExportLoader = (
  mode: DashboardExportMode,
) => Promise<{ ok: true; data: DashboardExportPayload } | { ok: false; message: string }>;

function triggerDownload(buffer: ArrayBuffer, fileName: string) {
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Tombol ekspor Excel Dashboard Realisasi:
// - allowInternal=true (halaman karyawan): dropdown pilih Versi Internal (lengkap) atau Versi Investor (bersih).
// - allowInternal=false (halaman investor): langsung unduh Versi Investor (bersih).
export default function DashboardExportButton({
  allowInternal,
  staticPayload,
  loadPayload,
}: {
  allowInternal: boolean;
  staticPayload?: DashboardExportPayload;
  loadPayload?: DashboardExportLoader;
}) {
  const [open, setOpen] = useState(false);
  const [busyMode, setBusyMode] = useState<DashboardExportMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function handleExport(mode: DashboardExportMode) {
    setOpen(false);
    setError(null);
    setBusyMode(mode);
    try {
      let payload = staticPayload;
      if (loadPayload) {
        const res = await loadPayload(mode);
        if (!res.ok) {
          setError(res.message);
          return;
        }
        payload = res.data;
      }
      if (!payload) {
        setError("Data dashboard tidak tersedia untuk diekspor.");
        return;
      }

      const exportedAt = todayJakarta();
      const profit = profitReport(payload.ledger, payload.params);
      const origin = typeof window !== "undefined" ? window.location.origin : "";

      // Rangkai URL lengkap untuk lampiran bukti (khusus mode internal)
      const attachmentsByTx =
        mode === "internal" && payload.attachmentsByTx
          ? Object.fromEntries(
              Object.entries(payload.attachmentsByTx).map(([txId, urls]) => [
                txId,
                urls.map((u) => (u.startsWith("/") && origin ? `${origin}${u}` : u)),
              ]),
            )
          : undefined;

      const logoPngBase64 = await fetchPublicPngBase64("/brand/crustea-logo.png");
      const monthlyChartPngBase64 = renderMonthlyChartPng(profit.months);
      const cashChartPngBase64 = renderCashChartPng(profit.cashByDate);
      const expenseChartPngBase64 = renderExpenseBreakdownPng(profit.expenseByCategory);

      const buf = await buildDashboardWorkbook({
        mode,
        exportedAt,
        recipientLabel: payload.recipientLabel,
        project: payload.project,
        ledger: payload.ledger,
        params: payload.params,
        commodity: payload.commodity,
        attachmentsByTx,
        images: {
          logoPngBase64,
          monthlyChartPngBase64,
          cashChartPngBase64,
          expenseChartPngBase64,
        },
      });

      const fileName = buildDashboardFileName(payload.project, mode, exportedAt);
      triggerDownload(buf, fileName);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat file Excel.");
    } finally {
      setBusyMode(null);
    }
  }

  const busy = busyMode !== null;

  if (!allowInternal) {
    return (
      <div className="flex flex-col items-end gap-1">
        <button
          type="button"
          onClick={() => handleExport("investor")}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60"
        >
          <span aria-hidden="true">↓</span>
          <span>{busy ? "Menyiapkan Excel…" : "Ekspor Excel"}</span>
        </button>
        {error && <p className="text-[11px] text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <div ref={boxRef} className="relative flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60"
      >
        <span aria-hidden="true">↓</span>
        <span>{busy ? (busyMode === "investor" ? "Menyiapkan Versi Investor…" : "Menyiapkan Versi Internal…") : "Ekspor Excel"}</span>
        <span aria-hidden="true" className="text-[10px] text-slate-500">
          ▾
        </span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-1.5 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => handleExport("internal")}
            className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-slate-50"
          >
            <span className="text-xs font-semibold text-slate-900">Versi Internal (Lengkap)</span>
            <span className="text-[11px] leading-snug text-slate-500">
              Termasuk link bukti, catatan internal, dan nama penginput.
            </span>
          </button>
          <div className="mx-3 border-t border-slate-100" />
          <button
            type="button"
            role="menuitem"
            onClick={() => handleExport("investor")}
            className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-slate-50"
          >
            <span className="text-xs font-semibold text-slate-900">Versi Investor (Bersih)</span>
            <span className="text-[11px] leading-snug text-slate-500">
              Tanpa bukti, catatan internal, &amp; penginput — siap kirim ke investor.
            </span>
          </button>
        </div>
      )}

      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
