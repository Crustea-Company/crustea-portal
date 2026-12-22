"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { saveLeadPayments, type LeadPaymentDraft } from "@/app/(app)/penjualan/actions";
import { formatDate, formatNumber } from "@/lib/format";
import type { LeadStage } from "@/lib/sales";
import {
  canSettleLead,
  computeLeadPaymentProgress,
  extractLeadPaymentLabel,
  isLeadPaid,
  type LeadPayment,
} from "@/lib/sales-payments";

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;

type EditableRow = {
  key: string;
  id: string | null; // null = termin baru
  label: string;
  amount: number;
  status: "paid" | "unpaid";
  revenue_date: string;
};

function toEditableRows(payments: LeadPayment[], customer: string, leadNumber: string): EditableRow[] {
  return payments
    .filter((p) => !p.shared && !p.fromJournal)
    .map((p, idx) => ({
      key: p.id || `row-${idx}`,
      id: p.id,
      label: extractLeadPaymentLabel(p.description, customer, leadNumber),
      amount: Math.round(p.amount || 0),
      status: p.status,
      revenue_date: p.revenue_date,
    }));
}

export default function SalesPaymentPanel({
  leadId,
  leadNumber,
  customer,
  stage,
  totalValue,
  paidOn,
  payments,
  today,
  canRecord,
  canMarkPaid,
  onFeedback,
}: {
  leadId: string;
  leadNumber: string;
  customer: string;
  stage: LeadStage;
  totalValue: number;
  paidOn: string | null;
  payments: LeadPayment[];
  today: string;
  canRecord: boolean; // F&A, Admin, CEO: boleh catat DP/termin ke KPI
  canMarkPaid: boolean; // F&A, Admin: boleh menandai tahap Closing -> Lunas
  onFeedback?: (ok: boolean, text: string) => void;
}) {
  const router = useRouter();
  const lockedRows = useMemo(() => payments.filter((p) => p.shared || p.fromJournal), [payments]);
  const [rows, setRows] = useState<EditableRow[]>(() => toEditableRows(payments, customer, leadNumber));
  const [markPaidDate, setMarkPaidDate] = useState(today);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    setRows(toEditableRows(payments, customer, leadNumber));
  }, [leadId, payments, customer, leadNumber]);

  const previewPayments: LeadPayment[] = useMemo(
    () => [
      ...lockedRows,
      ...rows.map((r) => ({
        id: r.id ?? r.key,
        revenue_date: r.revenue_date,
        amount: r.amount,
        description: r.label,
        status: r.status,
        allocation: null,
      })),
    ],
    [lockedRows, rows],
  );

  const prog = computeLeadPaymentProgress({ stage, value: totalValue, paid_on: paidOn }, previewPayments);
  const savedProg = computeLeadPaymentProgress({ stage, value: totalValue, paid_on: paidOn }, payments);
  const alreadyStagePaid = isLeadPaid({ stage, paid_on: paidOn });
  const canSettleStage = canMarkPaid && canSettleLead({ stage, paid_on: paidOn });

  const addRow = (preset?: Partial<EditableRow>) => {
    setRows((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${prev.length + 1}`,
        id: null,
        label: preset?.label ?? (prev.length === 0 ? "DP" : `Termin ${prev.length + 1}`),
        amount: preset?.amount ?? 0,
        status: preset?.status ?? "paid",
        revenue_date: preset?.revenue_date ?? today,
      },
    ]);
  };

  const splitTerms = (dpPct: number) => {
    const base = Math.max(0, Math.round(totalValue || 0));
    const dp = Math.round((base * dpPct) / 100);
    const rest = Math.max(0, base - dp);
    const nowKey = Date.now();
    const list: EditableRow[] = [
      {
        key: `new-${nowKey}-1`,
        id: null,
        label: `DP ${dpPct}%`,
        amount: dp,
        status: "paid",
        revenue_date: today,
      },
    ];
    if (rest > 0) {
      list.push({
        key: `new-${nowKey}-2`,
        id: null,
        label: `Pelunasan ${100 - dpPct}%`,
        amount: rest,
        status: "unpaid",
        revenue_date: today,
      });
    }
    setRows(list);
  };

  const updateRow = (key: string, patch: Partial<EditableRow>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        if (patch.status === "paid" && (!next.revenue_date || next.revenue_date > today)) {
          next.revenue_date = today;
        }
        return next;
      }),
    );
  };

  const removeRow = (key: string) => setRows((prev) => prev.filter((r) => r.key !== key));

  const save = (alsoMarkPaid: boolean) => {
    setMsg(null);
    const drafts: LeadPaymentDraft[] = rows.map((r) => ({
      id: r.id,
      label: r.label.trim(),
      amount: Math.max(0, Math.round(r.amount || 0)),
      status: r.status,
      revenue_date: r.revenue_date,
    }));

    for (const [i, d] of drafts.entries()) {
      if (!d.label) {
        setMsg({ ok: false, text: `Isi keterangan termin #${i + 1}, atau hapus baris yang kosong.` });
        return;
      }
      if (d.amount <= 0) {
        setMsg({ ok: false, text: `Isi nominal termin #${i + 1} (lebih dari Rp0).` });
        return;
      }
      if (!d.revenue_date) {
        setMsg({ ok: false, text: `Pilih tanggal untuk termin #${i + 1}.` });
        return;
      }
      if (d.status === "paid" && d.revenue_date > today) {
        setMsg({ ok: false, text: `Tanggal uang masuk termin #${i + 1} tidak boleh di masa depan.` });
        return;
      }
    }

    start(async () => {
      const res = await saveLeadPayments(leadId, drafts, alsoMarkPaid ? markPaidDate : null);
      if (!res.ok) {
        setMsg({ ok: false, text: res.message });
        onFeedback?.(false, res.message);
        return;
      }
      const text = alsoMarkPaid
        ? res.autoSettledAmount > 0
          ? `Tersimpan! Sisa ${rp(res.autoSettledAmount)} otomatis dicatat ke KPI & penjualan ditandai LUNAS.`
          : "Pembayaran tersimpan & penjualan ditandai LUNAS (tercatat di KPI)."
        : "Progres pembayaran (DP / termin) tersimpan dan langsung tersinkron ke KPI Target Kuartal.";
      setMsg({ ok: true, text });
      onFeedback?.(true, text);
      router.refresh();
    });
  };

  // Mode baca saja (non-F&A/Admin/CEO): tampil bila ada catatan pembayaran atau sudah closing.
  if (!canRecord) {
    if (payments.length === 0 && stage !== "won" && !alreadyStagePaid) return null;
    return (
      <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm md:text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 md:text-base">Progres pembayaran (DP &amp; pelunasan)</h3>
            <p className="text-slate-600">
              {savedProg.state === "paid"
                ? `Lunas seluruhnya (${rp(savedProg.paidAmount)} tercatat di KPI).`
                : savedProg.paidAmount > 0
                  ? `Sudah masuk ${rp(savedProg.paidAmount)} (tercatat di KPI) · Sisa ${rp(savedProg.remainingAmount)}.`
                  : "Belum ada pembayaran DP/pelunasan yang dicatat Finance."}
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
              savedProg.state === "paid"
                ? "bg-emerald-100 text-emerald-900"
                : savedProg.state === "dp"
                  ? "bg-amber-100 text-amber-900"
                  : "bg-slate-100 text-slate-700"
            }`}
          >
            {savedProg.pct}% masuk
          </span>
        </div>

        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${
              savedProg.state === "paid" ? "bg-emerald-600" : "bg-amber-500"
            }`}
            style={{ width: `${savedProg.pct}%` }}
          />
        </div>

        {payments.length > 0 && (
          <ul className="divide-y divide-slate-100 text-sm">
            {payments.map((p, idx) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className={p.status === "paid" ? "font-medium text-slate-900" : "text-slate-600"}>
                    <span className="mr-1.5">{p.status === "paid" ? "✅" : "⬜"}</span>
                    <span className="text-xs text-slate-400">{idx + 1}. </span>
                    {extractLeadPaymentLabel(p.description, customer, leadNumber)}
                  </p>
                  <p className="mt-0.5 pl-6 text-xs text-slate-500">
                    {p.status === "paid"
                      ? `Masuk ${formatDate(p.revenue_date)} · Tercatat di KPI`
                      : `Rencana ${formatDate(p.revenue_date)} · Belum masuk`}
                  </p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">{rp(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  // Mode edit khusus tim F&A, Admin, dan CEO.
  const sumEntered = previewPayments.reduce((s, p) => s + (p.amount || 0), 0);
  const allRowsPaid = rows.length > 0 && rows.every((r) => r.status === "paid");

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-amber-300/80 bg-amber-50/40 p-3.5 text-xs md:text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-sm font-bold text-slate-900 md:text-base">Progres Pembayaran (DP &amp; Pelunasan)</h3>
            <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
              Otomatis masuk KPI
            </span>
          </div>
          <p className="mt-0.5 text-slate-600">
            Centang <strong>Sudah masuk</strong> saat DP/termin diterima di rekening agar langsung tercatat di realisasi Target Kuartal &amp; KPI pada bulan uang masuk.
          </p>
        </div>

        {stage !== "lost" && (
          <div className="flex flex-wrap items-center gap-1.5">
            {rows.length === 0 && lockedRows.length === 0 && totalValue > 0 && (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => splitTerms(30)}
                  className="rounded-lg bg-brand-700 px-2.5 py-1.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  DP 30% + Pelunasan
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => splitTerms(50)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  DP 50% + Pelunasan
                </button>
              </>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={() => addRow()}
              className="rounded-lg border border-brand-600 bg-white px-2.5 py-1.5 font-semibold text-brand-800 hover:bg-brand-50 disabled:opacity-50"
            >
              + Tambah DP / termin
            </button>
          </div>
        )}
      </div>

      {/* Ringkasan bar progres */}
      <div className="rounded-lg border border-slate-200 bg-white p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Sudah masuk (KPI): <strong className="tabular-nums text-emerald-800">{rp(prog.paidAmount)}</strong>
            {" · "}
            Sisa tagihan:{" "}
            <strong className={`tabular-nums ${prog.remainingAmount > 0 ? "text-amber-800" : "text-emerald-800"}`}>
              {rp(prog.remainingAmount)}
            </strong>
          </span>
          <span className="font-semibold tabular-nums text-slate-600">
            Nilai deal: {totalValue > 0 ? rp(totalValue) : "Belum diisi"}
            {previewPayments.length > 0 && totalValue > 0 && sumEntered !== totalValue && (
              <span className="ml-1.5 text-amber-700">(jumlah termin: {rp(sumEntered)})</span>
            )}
          </span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${
              prog.state === "paid" || (totalValue > 0 && prog.paidAmount >= totalValue)
                ? "bg-emerald-600"
                : "bg-amber-500"
            }`}
            style={{ width: `${prog.pct}%` }}
          />
        </div>
      </div>

      {/* Baris terkunci (pembayaran gabungan lintas lead / cermin jurnal proyek) */}
      {lockedRows.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {lockedRows.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">
                  {p.status === "paid" ? "✅ " : "⬜ "}
                  {p.description}
                </p>
                <p className="text-[11px] text-slate-600">
                  {formatDate(p.revenue_date)} ·{" "}
                  {p.shared ? "Pembayaran gabungan lintas lead" : "Dari jurnal proyek"} ·{" "}
                  <Link href="/kpi/target" className="font-semibold text-brand-700 hover:underline">
                    Lihat di Target Kuartal →
                  </Link>
                </p>
              </div>
              <span className="font-bold tabular-nums text-emerald-900">{rp(p.amount)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Daftar termin/DP yang bisa diedit per poin */}
      {rows.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {rows.map((r, idx) => {
            const paid = r.status === "paid";
            return (
              <div
                key={r.key}
                className={`grid grid-cols-1 gap-2 rounded-lg border p-2.5 transition-colors duration-200 sm:grid-cols-[auto_1fr_150px_150px_auto] sm:items-center ${
                  r.id === null ? "anim-page-in " : ""
                }${paid ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-white"}`}
              >
                <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={paid}
                    disabled={pending}
                    onChange={(e) => updateRow(r.key, { status: e.target.checked ? "paid" : "unpaid" })}
                    aria-label={`Tandai termin ${idx + 1} sudah masuk ke KPI`}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  <span className={`text-xs md:text-sm ${paid ? "text-emerald-800" : "text-slate-500"}`}>
                    {paid ? "Masuk (KPI)" : "Rencana"}
                  </span>
                </label>

                <input
                  type="text"
                  maxLength={200}
                  value={r.label}
                  disabled={pending}
                  onChange={(e) => updateRow(r.key, { label: e.target.value })}
                  placeholder={`Keterangan termin ${idx + 1} (mis. DP 30%)`}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs md:text-sm text-slate-900 outline-none focus:border-brand-600"
                />

                <div className="flex items-center gap-1">
                  <span className="text-slate-400">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    disabled={pending}
                    value={r.amount ? formatNumber(r.amount) : ""}
                    onChange={(e) =>
                      updateRow(r.key, { amount: Number(e.target.value.replace(/\D/g, "")) || 0 })
                    }
                    placeholder="0"
                    aria-label={`Nominal termin ${idx + 1}`}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs md:text-sm tabular-nums text-slate-900 outline-none focus:border-brand-600"
                  />
                </div>

                <input
                  type="date"
                  max={paid ? today : undefined}
                  disabled={pending}
                  value={r.revenue_date}
                  onChange={(e) => updateRow(r.key, { revenue_date: e.target.value })}
                  aria-label={`Tanggal termin ${idx + 1}`}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs md:text-sm text-slate-900"
                />

                <button
                  type="button"
                  disabled={pending}
                  onClick={() => removeRow(r.key)}
                  title="Hapus termin"
                  aria-label={`Hapus termin ${idx + 1}`}
                  className="self-end rounded px-1.5 py-1 text-slate-400 hover:bg-red-50 hover:text-red-700 sm:self-center"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      {rows.length === 0 && lockedRows.length === 0 && (
        <p className="rounded-lg border border-dashed border-amber-300 bg-white/80 px-3 py-2 text-slate-600">
          Belum ada catatan DP/termin. Klik <strong>DP 30% + Pelunasan</strong>, <strong>DP 50% + Pelunasan</strong>, atau{" "}
          <strong>+ Tambah DP / termin</strong> di atas untuk mencatat uang masuk sebagian ke KPI.
        </p>
      )}

      {msg && (
        <p className={`anim-pop-in rounded-lg px-2.5 py-1.5 font-medium ${msg.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-700"}`}>
          {msg.text}
        </p>
      )}

      {stage !== "lost" && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => save(false)}
              className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50 md:text-sm"
            >
              {pending ? "Menyimpan..." : "Simpan progres pembayaran"}
            </button>
            <Link
              href="/kpi/target"
              className="text-xs font-medium text-brand-800 hover:underline md:text-sm"
            >
              Lihat di KPI Target Kuartal →
            </Link>
          </div>

          {canSettleStage && !alreadyStagePaid && (
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="flex items-center gap-1 text-slate-600">
                Tgl Lunas:
                <input
                  type="date"
                  max={today}
                  value={markPaidDate}
                  onChange={(e) => setMarkPaidDate(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 md:text-sm"
                />
              </label>
              <button
                type="button"
                disabled={pending || !markPaidDate}
                onClick={() => save(true)}
                className="rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 md:text-sm"
              >
                {prog.hasLinkedPaid && prog.remainingAmount > 0
                  ? `Simpan, Catat Sisa ${rp(prog.remainingAmount)} & Lunas`
                  : allRowsPaid
                    ? "✓ Semua Termin Masuk — Tandai Lunas"
                    : "Simpan & Tandai Lunas"}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
