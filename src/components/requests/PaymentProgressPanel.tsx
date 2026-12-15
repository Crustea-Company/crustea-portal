"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { saveRequestPaymentProgress } from "@/app/(app)/pengajuan/actions";
import { formatDate, formatNumber } from "@/lib/format";
import {
  computePaymentProgress,
  normalizePaymentItems,
  suggestPaymentItemsFromRequest,
  type PaymentItem,
} from "@/lib/payment-progress";
import type { RequestKind, RequestStatus } from "@/lib/requests";

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;

export default function PaymentProgressPanel({
  requestId,
  kind,
  title,
  amount,
  status,
  paidOn,
  data,
  initialItems,
  initialFaNote,
  today,
  editable,
  canMarkFullyPaid,
  migration092Ready = true,
  onFeedback,
}: {
  requestId: string;
  kind: RequestKind;
  title: string;
  amount: number;
  status: RequestStatus;
  paidOn: string | null;
  data: Record<string, unknown>;
  initialItems: unknown;
  initialFaNote?: string | null;
  today: string;
  editable: boolean; // true = tim F&A / admin bisa edit checklist & catatan progres
  canMarkFullyPaid: boolean; // boleh tombol "Simpan & Tandai Lunas"
  migration092Ready?: boolean;
  onFeedback?: (ok: boolean, text: string) => void;
}) {
  const router = useRouter();
  const savedItems = normalizePaymentItems(initialItems);
  const [items, setItems] = useState<PaymentItem[]>(savedItems);
  const [faNote, setFaNote] = useState(initialFaNote ?? "");
  const [markPaidDate, setMarkPaidDate] = useState(today);
  const [lastAddedId, setLastAddedId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!lastAddedId) return;
    const t = setTimeout(() => setLastAddedId(null), 950);
    return () => clearTimeout(t);
  }, [lastAddedId]);

  useEffect(() => {
    setItems(normalizePaymentItems(initialItems));
    setFaNote(initialFaNote ?? "");
  }, [requestId, initialItems, initialFaNote]);

  const progress = computePaymentProgress(amount, status, paidOn, items);
  const isAlreadyPaid = status === "paid" || (status === "completed" && Boolean(paidOn));

  const fillFromDetails = () => {
    const suggested = suggestPaymentItemsFromRequest({ kind, title, amount, data });
    setItems(suggested);
  };

  const splitTwoTerms = () => {
    const half = Math.floor(amount / 2);
    const rest = Math.max(0, amount - half);
    setItems([
      { id: "p-1", label: "Termin 1 / DP", amount: half, paid: false, paid_on: null, note: "" },
      { id: "p-2", label: "Termin 2 / Pelunasan", amount: rest, paid: false, paid_on: null, note: "" },
    ]);
  };

  const addItem = () => {
    const newId = `p-${Date.now()}-${items.length + 1}`;
    setItems((prev) => [
      ...prev,
      {
        id: newId,
        label: "",
        amount: 0,
        paid: false,
        paid_on: null,
        note: "",
      },
    ]);
    setLastAddedId(newId);
  };

  const updateItem = (id: string, patch: Partial<PaymentItem>) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const next = { ...it, ...patch };
        if (patch.paid === true && !next.paid_on) next.paid_on = today;
        if (patch.paid === false) next.paid_on = null;
        return next;
      }),
    );
  };

  const removeItem = (id: string) => setItems((prev) => prev.filter((it) => it.id !== id));

  const save = (alsoMarkPaid: boolean) => {
    setMsg(null);
    const cleaned = items
      .map((it, idx) => ({
        ...it,
        id: it.id || `p-${idx + 1}`,
        label: it.label.trim(),
        amount: Math.max(0, Math.round(it.amount || 0)),
        paid_on: it.paid ? it.paid_on || today : null,
        note: it.note.trim(),
      }))
      .filter((it) => it.label.length > 0);

    if (items.length > 0 && cleaned.length < items.length) {
      setMsg({ ok: false, text: "Isi keterangan untuk setiap poin, atau hapus poin yang kosong." });
      return;
    }

    start(async () => {
      const res = await saveRequestPaymentProgress(
        requestId,
        cleaned,
        faNote,
        alsoMarkPaid ? markPaidDate : null,
      );
      const text = res.ok
        ? alsoMarkPaid
          ? "Progres tersimpan & pengajuan ditandai LUNAS (Ditransfer)."
          : "Progres pembayaran & catatan Finance tersimpan."
        : res.message;
      setMsg({ ok: res.ok, text });
      onFeedback?.(res.ok, text);
      if (res.ok) router.refresh();
    });
  };

  // Mode baca saja (pemohon / CEO): tampil hanya bila ada poin pembayaran.
  if (!editable) {
    if (savedItems.length === 0) return null;
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-slate-900">Progres transfer per poin</h2>
            <p className="text-xs text-slate-600">
              {progress.state === "paid"
                ? `Lunas seluruhnya (${rp(amount)})`
                : `Sudah ditransfer ${rp(progress.paidAmount)} dari ${rp(amount)} · Sisa ${rp(progress.remainingAmount)}`}
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
              progress.state === "paid"
                ? "bg-emerald-100 text-emerald-900"
                : progress.state === "partial"
                  ? "bg-amber-100 text-amber-900"
                  : "bg-slate-100 text-slate-700"
            }`}
          >
            {progress.paidItems}/{progress.totalItems} poin · {progress.pct}%
          </span>
        </div>

        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${
              progress.state === "paid" ? "bg-emerald-600" : "bg-amber-500"
            }`}
            style={{ width: `${progress.pct}%` }}
          />
        </div>

        <ul className="divide-y divide-slate-100 text-sm">
          {savedItems.map((it, idx) => (
            <li key={it.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className={it.paid ? "text-slate-600" : "font-medium text-slate-900"}>
                  <span className="mr-1.5">{it.paid ? "✅" : "⬜"}</span>
                  <span className="text-xs text-slate-400">{idx + 1}. </span>
                  {it.label}
                </p>
                {(it.paid_on || it.note) && (
                  <p className="mt-0.5 pl-6 text-xs text-slate-500">
                    {it.paid_on ? `Ditransfer ${formatDate(it.paid_on)}` : ""}
                    {it.paid_on && it.note ? " · " : ""}
                    {it.note}
                  </p>
                )}
              </div>
              <span className="shrink-0 font-semibold tabular-nums text-slate-900">{rp(it.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  // Mode edit khusus tim F&A / Admin.
  const sumItems = items.reduce((s, it) => s + (it.amount || 0), 0);
  const allChecked = items.length > 0 && items.every((it) => it.paid);

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-amber-300/80 bg-amber-50/40 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-900">Progres Transfer per Poin &amp; Catatan Finance</h3>
          <p className="text-slate-600">
            Centang poin yang sudah ditransfer jika pembayaran dilakukan bertahap/sebagian.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {items.length === 0 && (
            <>
              <button
                type="button"
                disabled={!migration092Ready || pending}
                onClick={fillFromDetails}
                className="rounded-lg bg-brand-700 px-2.5 py-1.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                Isi poin otomatis dari rincian
              </button>
              <button
                type="button"
                disabled={!migration092Ready || pending}
                onClick={splitTwoTerms}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Bagi 2 termin (DP + Lunas)
              </button>
            </>
          )}
          <button
            type="button"
            disabled={!migration092Ready || pending}
            onClick={addItem}
            className="rounded-lg border border-brand-600 bg-white px-2.5 py-1.5 font-semibold text-brand-800 hover:bg-brand-50 disabled:opacity-50"
          >
            + Tambah poin
          </button>
        </div>
      </div>

      {/* Ringkasan bar progres */}
      <div className="rounded-lg border border-slate-200 bg-white p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Sudah TF: <strong className="text-emerald-800">{rp(progress.paidAmount)}</strong>
            {" · "}
            Sisa belum TF:{" "}
            <strong className={progress.remainingAmount > 0 ? "text-amber-800" : "text-emerald-800"}>
              {rp(progress.remainingAmount)}
            </strong>
          </span>
          <span className="font-semibold text-slate-600">
            Total pengajuan: {rp(amount)}
            {items.length > 0 && sumItems !== amount && (
              <span className="ml-1.5 text-amber-700">(jumlah poin: {rp(sumItems)})</span>
            )}
          </span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${
              progress.state === "paid" || allChecked ? "bg-emerald-600" : "bg-amber-500"
            }`}
            style={{ width: `${progress.pct}%` }}
          />
        </div>
      </div>

      {/* Daftar checklist poin */}
      {items.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {items.map((it, idx) => (
            <div
              key={it.id}
              className={`grid grid-cols-1 gap-2 rounded-lg border p-2 transition-colors sm:grid-cols-[auto_1fr_115px_125px_145px_auto] sm:items-center ${
                it.paid ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-white"
              } ${lastAddedId === it.id ? "anim-page-in anim-flash" : ""}`}
            >
              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={it.paid}
                  disabled={!migration092Ready || pending}
                  onChange={(e) => updateItem(it.id, { paid: e.target.checked })}
                  aria-label={`Tandai poin ${idx + 1} sudah ditransfer`}
                  className="h-4 w-4 accent-emerald-700"
                />
                <span className="sm:hidden">{it.paid ? "Sudah TF" : "Belum TF"}</span>
              </label>

              <input
                type="text"
                maxLength={300}
                value={it.label}
                disabled={!migration092Ready || pending}
                onChange={(e) => updateItem(it.id, { label: e.target.value })}
                placeholder={`Keterangan poin ${idx + 1}`}
                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-brand-600"
              />

              <div className="flex items-center gap-1">
                <span className="text-slate-400">Rp</span>
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={!migration092Ready || pending}
                  value={it.amount ? formatNumber(it.amount) : ""}
                  onChange={(e) =>
                    updateItem(it.id, { amount: Number(e.target.value.replace(/\D/g, "")) || 0 })
                  }
                  placeholder="0"
                  aria-label={`Nominal poin ${idx + 1}`}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs tabular-nums text-slate-900 outline-none focus:border-brand-600"
                />
              </div>

              <input
                type="date"
                max={today}
                disabled={!migration092Ready || pending || !it.paid}
                value={it.paid ? (it.paid_on ?? today) : ""}
                onChange={(e) => updateItem(it.id, { paid_on: e.target.value || null })}
                aria-label={`Tanggal transfer poin ${idx + 1}`}
                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
              />

              <input
                type="text"
                maxLength={200}
                value={it.note}
                disabled={!migration092Ready || pending}
                onChange={(e) => updateItem(it.id, { note: e.target.value })}
                placeholder="Catatan poin (opsional)"
                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-brand-600"
              />

              <button
                type="button"
                disabled={!migration092Ready || pending}
                onClick={() => removeItem(it.id)}
                title="Hapus poin"
                aria-label={`Hapus poin ${idx + 1}`}
                className="self-end rounded px-1.5 py-1 text-slate-400 hover:bg-red-50 hover:text-red-700 sm:self-center"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Catatan progres singkat Finance (tampil di halaman utama) */}
      <label className="flex flex-col gap-1 font-semibold text-slate-800">
        Catatan progres singkat{" "}
        <span className="font-normal text-slate-500">
          (tampil langsung di halaman utama Meja Kerja Finance; privat untuk tim F&amp;A)
        </span>
        <input
          type="text"
          maxLength={500}
          value={faNote}
          disabled={!migration092Ready || pending}
          onChange={(e) => setFaNote(e.target.value)}
          placeholder="Misal: Poin 3 sudah TF BCA, poin 1-2 tunggu nota asli / ikut batch Jumat"
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-brand-600"
        />
      </label>

      {msg && (
        <p className={`anim-pop-in rounded-lg px-2.5 py-1.5 font-medium ${msg.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-700"}`}>
          {msg.text}
        </p>
      )}

      {/* Tombol Simpan Progres & opsional Simpan + Tandai Lunas */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          disabled={!migration092Ready || pending}
          onClick={() => save(false)}
          className="rounded-lg bg-brand-700 px-3.5 py-1.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {pending ? "Menyimpan..." : "Simpan progres"}
        </button>

        {canMarkFullyPaid && !isAlreadyPaid && (
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="flex items-center gap-1 text-slate-600">
              Tgl Lunas:
              <input
                type="date"
                max={today}
                value={markPaidDate}
                onChange={(e) => setMarkPaidDate(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
              />
            </label>
            <button
              type="button"
              disabled={!migration092Ready || pending || !markPaidDate}
              onClick={() => save(true)}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {allChecked ? "✓ Semua poin TF — Tandai Lunas" : "Simpan & Tandai Lunas"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
