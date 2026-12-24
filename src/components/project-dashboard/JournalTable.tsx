"use client";

import { Fragment, useMemo, useState } from "react";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import { formatDate, formatNumber } from "@/lib/format";
import {
  isLegacyUrlCovered,
  moduleAttachmentHref,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { TX_KIND_SHORT, isOutflow, type Tx, type TxKind } from "@/lib/project-ledger";

const rp = (n: number) => `${n < 0 ? "−" : ""}Rp${formatNumber(Math.round(Math.abs(n)))}`;
const KIND_STYLE: Record<TxKind, string> = {
  income: "bg-brand-50 text-brand-800 ring-1 ring-brand-200/70",
  expense: "bg-slate-100 text-slate-700",
  capex: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70",
  capital_in: "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70",
};

const OUTSIDE_FILTER = "__outside__";

// Jurnal transaksi: filter ringkas + tabel ledger padat (klik baris untuk rincian) + Export Excel.
// onEdit/onDelete/attachmentsByTx hanya diberikan di halaman karyawan (internal=true).
export default function JournalTable({
  transactions,
  lineNames,
  fileName,
  internal = false,
  projectId,
  attachmentsByTx,
  onEdit,
  onDelete,
}: {
  transactions: Tx[];
  lineNames: Record<string, string>;
  fileName: string;
  internal?: boolean;
  projectId?: string;
  attachmentsByTx?: Record<string, ModuleAttachmentRow[]>;
  onEdit?: (t: Tx) => void;
  onDelete?: (t: Tx) => void;
}) {
  const [kind, setKind] = useState<TxKind | "">("");
  const [category, setCategory] = useState("");
  const [budgetLine, setBudgetLine] = useState("");
  const [status, setStatus] = useState<"" | "paid" | "unpaid">("");
  const [cycle, setCycle] = useState("");
  const [q, setQ] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const categories = useMemo(() => [...new Set(transactions.map((t) => t.category))].sort(), [transactions]);
  const cycles = useMemo(
    () => [...new Set(transactions.map((t) => t.cycle).filter((c): c is number => !!c))].sort((a, b) => a - b),
    [transactions],
  );
  const usedBudgetLines = useMemo(() => {
    const ids = [...new Set(transactions.map((t) => t.budget_line_id).filter((id): id is string => Boolean(id)))];
    return ids
      .map((id) => ({ id, label: lineNames[id] ?? id }))
      .sort((a, b) => a.label.localeCompare(b.label, "id"));
  }, [transactions, lineNames]);
  const hasOutside = useMemo(() => transactions.some((t) => !t.budget_line_id && isOutflow(t.kind)), [transactions]);
  const hasUnpaid = useMemo(() => transactions.some((t) => t.status === "unpaid"), [transactions]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return [...transactions]
      .filter((t) => {
        if (kind && t.kind !== kind) return false;
        if (category && t.category !== category) return false;
        if (cycle && String(t.cycle ?? "") !== cycle) return false;
        if (status && t.status !== status) return false;
        if (budgetLine === OUTSIDE_FILTER) {
          if (t.budget_line_id || !isOutflow(t.kind)) return false;
        } else if (budgetLine && t.budget_line_id !== budgetLine) {
          return false;
        }
        if (s) {
          const lineLabel = t.budget_line_id ? (lineNames[t.budget_line_id] ?? "") : "";
          const hay = [
            t.description,
            t.category,
            lineLabel,
            t.pond ?? "",
            internal ? (t.note ?? "") : "",
            internal ? (t.creator?.full_name ?? "") : "",
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(s)) return false;
        }
        return true;
      })
      .sort((a, b) => b.tx_date.localeCompare(a.tx_date));
  }, [transactions, kind, category, budgetLine, status, cycle, q, lineNames, internal]);

  const totalIn = rows.filter((t) => !isOutflow(t.kind)).reduce((s, t) => s + t.amount, 0);
  const totalOut = rows.filter((t) => isOutflow(t.kind)).reduce((s, t) => s + t.amount, 0);
  const net = totalIn - totalOut;
  const unpaidCount = rows.filter((t) => t.status === "unpaid").length;
  const hasFilter = Boolean(kind || category || budgetLine || status || cycle || q.trim());

  function resetFilters() {
    setKind("");
    setCategory("");
    setBudgetLine("");
    setStatus("");
    setCycle("");
    setQ("");
  }

  async function exportExcel() {
    setBusy(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Jurnal");
      ws.columns = [
        { header: "Tanggal", key: "date", width: 12 },
        { header: "Jenis", key: "kind", width: 14 },
        { header: "Kategori", key: "category", width: 18 },
        { header: "Uraian", key: "desc", width: 34 },
        { header: "Pos anggaran", key: "line", width: 28 },
        { header: "Siklus", key: "cycle", width: 8 },
        { header: "ID kolam", key: "pond", width: 10 },
        { header: "Volume", key: "qty", width: 10 },
        { header: "Satuan", key: "uom", width: 9 },
        { header: "Kg per sak", key: "kgsack", width: 10 },
        { header: "Ekor per kg", key: "fishkg", width: 11 },
        { header: "Harga satuan", key: "price", width: 14 },
        { header: "Masuk", key: "in", width: 14 },
        { header: "Keluar", key: "out", width: 14 },
        { header: "Status", key: "status", width: 10 },
        ...(internal
          ? [
              { header: "Bukti", key: "proof", width: 30 },
              { header: "Catatan", key: "note", width: 30 },
            ]
          : []),
      ];
      const head = ws.getRow(1);
      head.font = { bold: true, color: { argb: "FFFFFFFF" } };
      head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      for (const t of [...rows].reverse()) {
        const txAtts = internal ? (attachmentsByTx?.[t.id] ?? []) : [];
        const proofParts: string[] = [];
        for (const a of txAtts) {
          const href = moduleAttachmentHref(a);
          if (href) proofParts.push(href.startsWith("/") && origin ? `${origin}${href}` : href);
        }
        if (t.proof && !isLegacyUrlCovered(t.proof, txAtts)) proofParts.push(t.proof);
        ws.addRow({
          date: new Date(`${t.tx_date}T00:00:00Z`),
          kind: TX_KIND_SHORT[t.kind],
          category: t.category,
          desc: t.description,
          line: t.budget_line_id ? (lineNames[t.budget_line_id] ?? "") : isOutflow(t.kind) ? "Di luar anggaran" : "",
          cycle: t.cycle ?? "",
          pond: t.pond ?? "",
          qty: t.qty ?? "",
          uom: t.uom ?? "",
          kgsack: t.kg_per_sack ?? "",
          fishkg: t.fish_per_kg ?? "",
          price: t.unit_price ?? "",
          in: isOutflow(t.kind) ? "" : t.amount,
          out: isOutflow(t.kind) ? t.amount : "",
          status: t.status === "paid" ? "Lunas" : "Belum",
          proof: proofParts.join("\n"),
          note: t.note ?? "",
        });
      }
      ws.getColumn("date").numFmt = "dd-mm-yyyy";
      for (const k of ["price", "in", "out"]) ws.getColumn(k).numFmt = "#,##0";
      ws.views = [{ state: "frozen", ySplit: 1 }];
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setBusy(false);
    }
  }

  const selectCls =
    "rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 outline-none transition-colors hover:border-slate-300 focus:border-brand-600";
  const hasActions = Boolean(onEdit || onDelete);

  const renderDetailContent = (t: Tx) => {
    const txAtts = internal ? (attachmentsByTx?.[t.id] ?? []) : [];
    const hasProof = internal && (txAtts.length > 0 || Boolean(t.proof));
    const volText =
      t.qty !== null
        ? [
            `${formatNumber(t.qty)} ${t.uom ?? ""}`.trim(),
            t.unit_price !== null ? `× ${rp(t.unit_price)}` : null,
            t.kg_per_sack ? `${formatNumber(t.kg_per_sack)} kg/sak` : null,
            t.fish_per_kg ? `${formatNumber(t.fish_per_kg)} ekor/kg` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : null;
    const posText = t.budget_line_id ? (lineNames[t.budget_line_id] ?? "-") : isOutflow(t.kind) ? "Di luar anggaran" : null;

    return (
      <div className="flex flex-col gap-1.5 text-xs text-slate-600">
        <p className="font-medium text-slate-900">{t.description}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            Kategori: <strong className="font-medium text-slate-800">{t.category}</strong>
          </span>
          {posText && (
            <span>
              Pos:{" "}
              <strong className={`font-medium ${!t.budget_line_id && isOutflow(t.kind) ? "text-amber-700" : "text-slate-800"}`}>
                {posText}
              </strong>
            </span>
          )}
          {volText && <span className="tabular-nums">Volume: {volText}</span>}
          {t.cycle && <span>Siklus {t.cycle}</span>}
          {t.pond && <span>Kolam {t.pond}</span>}
          <span>Status: {t.status === "paid" ? "Lunas" : "Belum dibayar"}</span>
        </div>
        {internal && (t.note || t.creator) && (
          <p className="text-slate-500">
            {t.note && <span>Catatan: {t.note}</span>}
            {t.note && t.creator && " · "}
            {t.creator && <span>Dicatat oleh {t.creator.full_name}</span>}
          </p>
        )}
        {hasProof && (
          <div className="pt-0.5">
            <ModuleAttachmentList
              attachments={txAtts}
              legacyUrl={t.proof}
              legacyLabel="Bukti"
              folderHref={projectId ? `/projects/${projectId}/lampiran?bagian=jurnal&tx=${t.id}` : undefined}
              compact
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Bar filter ringkas */}
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari uraian, kategori, pos…"
          aria-label="Cari transaksi"
          className="min-w-[11rem] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none transition-colors hover:border-slate-300 focus:border-brand-600 sm:max-w-[14rem]"
        />
        <select aria-label="Jenis" value={kind} onChange={(e) => setKind(e.target.value as TxKind | "")} className={selectCls}>
          <option value="">Semua jenis</option>
          {(Object.keys(TX_KIND_SHORT) as TxKind[]).map((k) => (
            <option key={k} value={k}>
              {TX_KIND_SHORT[k]}
            </option>
          ))}
        </select>
        {categories.length > 1 && (
          <select aria-label="Kategori" value={category} onChange={(e) => setCategory(e.target.value)} className={selectCls}>
            <option value="">Semua kategori</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        {(usedBudgetLines.length > 0 || hasOutside) && (
          <select
            aria-label="Pos anggaran"
            value={budgetLine}
            onChange={(e) => setBudgetLine(e.target.value)}
            className={`${selectCls} max-w-[13rem]`}
          >
            <option value="">Semua pos</option>
            {hasOutside && <option value={OUTSIDE_FILTER}>Di luar anggaran</option>}
            {usedBudgetLines.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        )}
        {hasUnpaid && (
          <select aria-label="Status pembayaran" value={status} onChange={(e) => setStatus(e.target.value as "" | "paid" | "unpaid")} className={selectCls}>
            <option value="">Semua status</option>
            <option value="paid">Lunas</option>
            <option value="unpaid">Belum dibayar</option>
          </select>
        )}
        {cycles.length > 0 && (
          <select aria-label="Siklus" value={cycle} onChange={(e) => setCycle(e.target.value)} className={selectCls}>
            <option value="">Semua siklus</option>
            {cycles.map((c) => (
              <option key={c} value={String(c)}>
                Siklus {c}
              </option>
            ))}
          </select>
        )}
        {hasFilter && (
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
          >
            Reset
          </button>
        )}
        <button
          type="button"
          disabled={busy || rows.length === 0}
          onClick={exportExcel}
          className="ml-auto shrink-0 rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50"
        >
          {busy ? "Menyiapkan…" : "⬇ Excel"}
        </button>
      </div>

      {/* Ringkasan angka hasil filter */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
        <span>
          <strong className="tabular-nums text-slate-900">{formatNumber(rows.length)}</strong>
          {hasFilter && <span className="text-slate-400"> / {formatNumber(transactions.length)}</span>} transaksi
        </span>
        <span className="text-slate-300">·</span>
        <span>
          Masuk <strong className="tabular-nums text-brand-800">{rp(totalIn)}</strong>
        </span>
        <span>
          Keluar <strong className="tabular-nums text-slate-900">{rp(totalOut)}</strong>
        </span>
        <span className="hidden text-slate-300 sm:inline">·</span>
        <span className="hidden sm:inline">
          Selisih <strong className={`tabular-nums ${net < 0 ? "text-red-700" : "text-brand-800"}`}>{net > 0 ? `+${rp(net)}` : rp(net)}</strong>
        </span>
        {unpaidCount > 0 && (
          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
            {unpaidCount} belum lunas
          </span>
        )}
        <span className="ml-auto hidden text-[11px] text-slate-400 md:inline">Klik baris untuk rincian</span>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500">
          {hasFilter ? "Tidak ada transaksi yang cocok dengan filter." : "Belum ada transaksi."}
        </p>
      ) : (
        <>
          {/* Tampilan desktop: tabel ledger 1 baris padat, klik baris untuk buka detail */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
            <table className="w-full text-xs">
              <thead className="bg-slate-50/90 text-left text-[11px] text-slate-500">
                <tr>
                  <th className="w-[5.75rem] px-2.5 py-1.5 font-medium">Tanggal</th>
                  <th className="w-[4.5rem] px-2 py-1.5 font-medium">Jenis</th>
                  <th className="px-2 py-1.5 font-medium">Uraian · Kategori · Pos</th>
                  <th className="w-[7.5rem] px-2.5 py-1.5 text-right font-medium">Nominal</th>
                  {hasActions && <th className="w-[5.75rem] px-2 py-1.5 text-right font-medium">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {rows.map((t) => {
                  const open = expandedId === t.id;
                  const outflow = isOutflow(t.kind);
                  const txAtts = internal ? (attachmentsByTx?.[t.id] ?? []) : [];
                  const proofCount = internal ? txAtts.length + (t.proof && !isLegacyUrlCovered(t.proof, txAtts) ? 1 : 0) : 0;
                  const posShort = t.budget_line_id ? (lineNames[t.budget_line_id] ?? "") : outflow ? "Di luar anggaran" : "";

                  return (
                    <Fragment key={t.id}>
                      <tr
                        onClick={() => setExpandedId(open ? null : t.id)}
                        className={`cursor-pointer transition-colors ${open ? "bg-brand-50/40" : "hover:bg-slate-50/80"}`}
                      >
                        <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-slate-500">
                          <span className={`mr-1 inline-block text-[9px] text-slate-400 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>
                            ▶
                          </span>
                          {formatDate(t.tx_date)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          <span className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${KIND_STYLE[t.kind]}`}>
                            {TX_KIND_SHORT[t.kind]}
                          </span>
                        </td>
                        <td className="max-w-0 px-2 py-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-slate-900">{t.description}</span>
                            <span className="shrink-0 text-[11px] text-slate-400">· {t.category}</span>
                            {posShort && (
                              <span
                                className={`hidden max-w-[14rem] truncate rounded px-1 py-0.5 text-[10px] lg:inline-block ${
                                  !t.budget_line_id && outflow ? "bg-amber-50 font-medium text-amber-800" : "bg-slate-100 text-slate-600"
                                }`}
                                title={posShort}
                              >
                                {posShort}
                              </span>
                            )}
                            {t.status === "unpaid" && (
                              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Belum</span>
                            )}
                            {proofCount > 0 && (
                              <span
                                className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-600"
                                title={`${proofCount} bukti transaksi`}
                              >
                                📎{proofCount}
                              </span>
                            )}
                            {internal && t.note && (
                              <span className="shrink-0 text-[10px] text-slate-400" title={t.note}>
                                💬
                              </span>
                            )}
                          </div>
                        </td>
                        <td className={`whitespace-nowrap px-2.5 py-1.5 text-right font-semibold tabular-nums ${outflow ? "text-slate-900" : "text-brand-800"}`}>
                          {outflow ? "−" : "+"}
                          {rp(t.amount)}
                        </td>
                        {hasActions && (
                          <td
                            className="whitespace-nowrap px-2 py-1.5 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {onEdit && (
                              <button
                                type="button"
                                onClick={() => onEdit(t)}
                                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-brand-700 hover:bg-brand-50"
                              >
                                Ubah
                              </button>
                            )}
                            {onDelete && (
                              <button
                                type="button"
                                onClick={() => onDelete(t)}
                                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
                              >
                                Hapus
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                      {open && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={hasActions ? 5 : 4} className="px-4 py-2.5">
                            {renderDetailContent(t)}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Tampilan mobile: baris ringkas 2-line yang bisa diklik untuk rincian & aksi */}
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white md:hidden">
            {rows.map((t) => {
              const open = expandedId === t.id;
              const outflow = isOutflow(t.kind);
              const txAtts = internal ? (attachmentsByTx?.[t.id] ?? []) : [];
              const proofCount = internal ? txAtts.length + (t.proof && !isLegacyUrlCovered(t.proof, txAtts) ? 1 : 0) : 0;
              return (
                <li key={t.id} className={open ? "bg-brand-50/30" : ""}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : t.id)}
                    className="flex w-full flex-col gap-0.5 px-3 py-2 text-left"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-900">{t.description}</span>
                      <span className={`shrink-0 text-sm font-semibold tabular-nums ${outflow ? "text-slate-900" : "text-brand-800"}`}>
                        {outflow ? "−" : "+"}
                        {rp(t.amount)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="tabular-nums">{formatDate(t.tx_date)}</span>
                      <span className={`rounded px-1.5 py-0.25 text-[10px] font-semibold ${KIND_STYLE[t.kind]}`}>{TX_KIND_SHORT[t.kind]}</span>
                      <span className="truncate">{t.category}</span>
                      {!t.budget_line_id && outflow && <span className="font-medium text-amber-700">· Luar anggaran</span>}
                      {t.status === "unpaid" && (
                        <span className="rounded bg-amber-100 px-1 py-0.25 text-[10px] font-semibold text-amber-800">Belum</span>
                      )}
                      {proofCount > 0 && <span className="text-slate-500">📎{proofCount}</span>}
                    </div>
                  </button>
                  {open && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2.5">
                      {renderDetailContent(t)}
                      {hasActions && (
                        <div className="mt-2 flex gap-2 border-t border-slate-200/70 pt-2">
                          {onEdit && (
                            <button
                              type="button"
                              onClick={() => onEdit(t)}
                              className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                            >
                              Ubah
                            </button>
                          )}
                          {onDelete && (
                            <button
                              type="button"
                              onClick={() => onDelete(t)}
                              className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
