"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import CollapsibleCard from "@/components/CollapsibleCard";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatHours, formatPercent, periodLabel as formatPeriodLabel } from "@/lib/ats";
import {
  ADJUSTMENT_LABEL,
  ATS_ADJUSTMENT_LABEL,
  PAYROLL_SORTS,
  atsTopUpAmount,
  hasChangesAfterApproval,
  slipOf,
  sortPayroll,
  type AdjustmentKind,
  type PayrollAccessCodeInfo,
  type PayrollPeriodReview,
  type PayrollRow,
  type PayrollSort,
} from "@/lib/payroll";
import type { PublishedSlip } from "@/lib/payroll-data";
import { downloadSlips, type SlipItem } from "@/lib/payslip-pdf";
import PayrollHistorySection, { PayrollDeltaBadge } from "@/components/payroll/PayrollHistorySection";
import {
  addPayrollAdjustment,
  deletePayrollAdjustment,
  publishPayslips,
  saveHrPayrollNote,
  saveHrPeriodSummary,
  unpublishPayslips,
} from "./actions";
import PayrollAccessCodeCard from "./PayrollAccessCodeCard";
import PayrollExportButton from "./PayrollExportButton";

// Slip resmi (dengan kode verifikasi) hanya bila sudah terbit dan angkanya belum berubah; selain itu DRAF.
function slipItem(data: NonNullable<ReturnType<typeof slipOf>>, slip: PublishedSlip | undefined): SlipItem {
  return slip && !slip.changed && slip.verifyCode
    ? { data, verifyCode: slip.verifyCode, publishedAt: slip.publishedAt }
    : { data };
}

const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(Math.round(n)))}`;
const inputClass =
  "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const btnLight =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40";

type Msg = { ok: boolean; text: string } | null;

function MsgLine({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p className={`text-xs ${msg.ok ? "text-brand-700" : "text-red-700"}`}>{msg.text}</p>;
}

function AdjustmentEditor({ row, period }: { row: PayrollRow; period: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<AdjustmentKind>("deduction");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  const add = () =>
    start(async () => {
      const res = await addPayrollAdjustment({ employeeId: row.employeeId, periodMonth: period, kind, label, amount, note });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) {
        setLabel("");
        setAmount(0);
        setNote("");
        router.refresh();
      }
    });
  const remove = (id: number) =>
    start(async () => {
      const res = await deletePayrollAdjustment(id);
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  const topUp = atsTopUpAmount(row);
  const topUpToFull = () =>
    start(async () => {
      if (topUp <= 0) return;
      const res = await addPayrollAdjustment({
        employeeId: row.employeeId,
        periodMonth: period,
        kind: "addition",
        label: ATS_ADJUSTMENT_LABEL,
        amount: topUp,
        note: "Pembulatan ke gaji pokok penuh",
      });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-slate-100 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">Potongan & tambahan periode ini</p>
        {topUp > 0 && (
          <button
            type="button"
            onClick={topUpToFull}
            disabled={pending}
            className="rounded-lg border border-brand-600 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-100 disabled:opacity-40"
          >
            {pending ? "..." : `Bulatkan ke gaji penuh (+${rupiah(topUp)})`}
          </button>
        )}
      </div>
      {row.adjustments.length === 0 ? (
        <p className="text-xs text-slate-500">Belum ada.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {row.adjustments.map((a) => (
            <li key={a.id ?? a.request_id} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0">
                <span className={a.kind === "deduction" ? "text-red-700" : "text-brand-700"}>
                  {ADJUSTMENT_LABEL[a.kind]}
                </span>{" "}
                · <span className="font-medium text-slate-800">{a.label}</span>
                {a.note && <span className="text-slate-500"> · {a.note}</span>}
                {a.createdByLabel && (
                  <span className="text-slate-400"> · oleh {a.createdByLabel}</span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="tabular-nums">
                  {a.kind === "deduction" ? "-" : "+"}
                  {rupiah(a.amount)}
                </span>
                {a.request_id ? (
                  // Komisi otomatis dari klaim yang Diterima (audit I-12): diubah lewat klaimnya, bukan di sini.
                  <Link href={`/pengajuan/${a.request_id}`} className="text-brand-700 hover:underline">
                    Lihat klaim
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => a.id && remove(a.id)}
                    disabled={pending}
                    className="text-slate-400 hover:text-red-700"
                    aria-label={`Hapus ${a.label}`}
                  >
                    Hapus
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <SearchableSelect
          value={kind}
          onChange={(v) => setKind(v as AdjustmentKind)}
          searchable={false}
          className={inputClass}
          ariaLabel="Jenis"
          options={[
            { value: "deduction", label: "Potongan" },
            { value: "addition", label: "Tambahan" },
          ]}
        />
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={kind === "deduction" ? "mis. BPJS, kasbon" : "mis. tunjangan, bonus"}
          maxLength={80}
          className={`${inputClass} w-40`}
          aria-label="Nama"
          list="payroll-adjustment-labels"
        />
        <span className="text-sm text-slate-500">Rp</span>
        <input
          type="text"
          inputMode="numeric"
          value={amount ? formatNumber(amount) : ""}
          onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, "")) || 0)}
          placeholder="0"
          className={`${inputClass} w-28 text-right tabular-nums`}
          aria-label="Jumlah"
        />
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Keterangan (opsional)"
          maxLength={300}
          className={`${inputClass} min-w-0 flex-1`}
          aria-label="Keterangan"
        />
        <button
          type="button"
          onClick={add}
          disabled={pending || !label.trim() || amount <= 0}
          className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40"
        >
          {pending ? "..." : "Tambah"}
        </button>
      </div>
      <MsgLine msg={msg} />
    </div>
  );
}

function HrNoteEditor({ row, period }: { row: PayrollRow; period: string }) {
  const router = useRouter();
  const [note, setNote] = useState(row.hrNote ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  const dirty = note.trim() !== (row.hrNote ?? "").trim();

  const save = () =>
    start(async () => {
      const res = await saveHrPayrollNote({ employeeId: row.employeeId, periodMonth: period, note });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-slate-100 pt-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`hr-note-${row.employeeId}`} className="text-xs font-semibold text-slate-700">
          Catatan HR (internal HR &amp; CEO, tidak muncul di slip)
        </label>
        {row.hrNoteAt && (
          <span className="text-[11px] text-slate-400">Diperbarui {formatDateTime(row.hrNoteAt)}</span>
        )}
      </div>
      <textarea
        id={`hr-note-${row.employeeId}`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder="Tulis review kinerja, konteks penyesuaian, atau catatan untuk CEO..."
        className={`${inputClass} w-full resize-y`}
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={save}
          disabled={pending || !dirty}
          className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-40"
        >
          {pending ? "Menyimpan..." : "Simpan catatan HR"}
        </button>
        <MsgLine msg={msg} />
      </div>
      {row.ceoNote && (
        <div className="rounded-lg border border-brand-200 bg-brand-50/70 px-3 py-2 text-xs text-slate-800">
          <p className="font-semibold text-brand-900">
            Catatan CEO
            {row.ceoNoteBy && (
              <span className="ml-1.5 font-normal text-slate-600">oleh {row.ceoNoteBy}</span>
            )}
            {row.ceoNoteAt && (
              <span className="ml-1.5 font-normal text-slate-500">· {formatDateTime(row.ceoNoteAt)}</span>
            )}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap">{row.ceoNote}</p>
        </div>
      )}
    </div>
  );
}

function PeriodSummaryCard({
  period,
  periodLabel,
  review,
}: {
  period: string;
  periodLabel: string;
  review: PayrollPeriodReview | null;
}) {
  const router = useRouter();
  const [summary, setSummary] = useState(review?.hrSummary ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  const dirty = summary.trim() !== (review?.hrSummary ?? "").trim();

  const save = () =>
    start(async () => {
      const res = await saveHrPeriodSummary({ periodMonth: period, summary });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  return (
    <CollapsibleCard title={`Catatan umum periode ${periodLabel} (HR & CEO)`} size="sm" bodyClassName="flex flex-col gap-2.5 text-sm">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="hr-period-summary" className="text-xs font-semibold text-slate-700">
            Catatan umum HR
          </label>
          {review?.hrUpdatedAt && (
            <span className="text-[11px] text-slate-400">Diperbarui {formatDateTime(review.hrUpdatedAt)}</span>
          )}
        </div>
        <textarea
          id="hr-period-summary"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          rows={2}
          maxLength={3000}
          placeholder="Ringkasan umum periode ini untuk CEO (mis. penambahan personel, perubahan struktur gaji, dsb.)..."
          className={`${inputClass} w-full resize-y`}
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={pending || !dirty}
            className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-40"
          >
            {pending ? "Menyimpan..." : "Simpan catatan umum"}
          </button>
          <MsgLine msg={msg} />
        </div>
      </div>

      {review?.ceoSummary && (
        <div className="rounded-lg border border-brand-200 bg-brand-50/70 px-3 py-2 text-xs text-slate-800">
          <p className="font-semibold text-brand-900">
            Catatan umum CEO
            {review.ceoUpdatedLabel && (
              <span className="ml-1.5 font-normal text-slate-600">oleh {review.ceoUpdatedLabel}</span>
            )}
            {review.ceoUpdatedAt && (
              <span className="ml-1.5 font-normal text-slate-500">· {formatDateTime(review.ceoUpdatedAt)}</span>
            )}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap">{review.ceoSummary}</p>
        </div>
      )}
    </CollapsibleCard>
  );
}

function PayrollCard({
  row,
  period,
  slip,
  adjustmentsReady,
  importedPeriod,
  reviewReady,
}: {
  row: PayrollRow;
  period: string;
  slip: PublishedSlip | undefined;
  adjustmentsReady: boolean;
  importedPeriod: boolean;
  reviewReady: boolean;
}) {
  const data = slipOf(row, period);
  const [copiedAcc, setCopiedAcc] = useState(false);
  const value =
    row.net !== null ? rupiah(row.net) : row.kind === "nosnap" ? "belum dihitung" : "gaji belum diisi";

  const copyAcc = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!row.bankAccount) return;
    try {
      await navigator.clipboard.writeText(row.bankAccount.account_number);
      setCopiedAcc(true);
      setTimeout(() => setCopiedAcc(false), 1500);
    } catch {
      // Abaikan bila izin clipboard ditolak.
    }
  };

  return (
    <li className="rounded-xl border border-slate-200 bg-white text-sm">
      <details>
        <summary className="flex cursor-pointer list-none flex-col gap-1 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium text-slate-900">
              {row.name}
              {!row.active && <span className="ml-1 text-xs font-normal text-slate-500">(nonaktif)</span>}
            </p>
            <p className={`font-semibold tabular-nums ${row.net === null ? "text-slate-400" : "text-slate-900"}`}>
              {value}
            </p>
          </div>
          {row.kind === "ats" && (
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-brand-600"
                style={{ width: `${Math.min(row.achievement, 1) * 100}%` }}
              />
            </div>
          )}
          <p className="text-xs text-slate-600">
            {row.dept} · {row.status} ·{" "}
            {row.kind === "noats"
              ? "tidak wajib ATS, dibayar penuh"
              : row.kind === "nosnap"
                ? "belum ada snapshot periode ini"
                : `${row.totalHours === null ? "jam tidak tercatat" : `${formatHours(row.totalHours * 60)} jam`} dari ${formatNumber(row.expectedHours)} jam · ketercapaian ${formatPercent(row.achievement)}`}
            {row.imported && " · data impor"}
            {row.adjustments.length > 0 &&
              ` · ${[row.additions && `+${rupiah(row.additions)}`, row.deductions && `-${rupiah(row.deductions)}`]
                .filter(Boolean)
                .join(" ")}`}
            {slip && (
              <span className={slip.changed ? "text-amber-700" : "text-brand-700"}>
                {slip.changed ? " · slip perlu diterbitkan ulang" : " · slip terbit"}
              </span>
            )}
          </p>
          {(row.prevNet !== null && row.prevNet !== undefined) || row.hrNote || row.ceoNote ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              {row.prevNet !== null && row.prevNet !== undefined && (
                <span className="text-slate-500">
                  Bln lalu ({row.prevPeriod ? formatPeriodLabel(row.prevPeriod) : "-"}):{" "}
                  <span className="font-medium tabular-nums text-slate-700">{rupiah(row.prevNet)}</span>{" "}
                  <PayrollDeltaBadge current={row.net} previous={row.prevNet} />
                </span>
              )}
              {row.hrNote && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                  Ada catatan HR
                </span>
              )}
              {row.ceoNote && (
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-800">
                  Ada catatan CEO
                </span>
              )}
            </div>
          ) : null}
          {row.correctionHours > 0 && (
            <p className="text-xs text-amber-800">
              Ada {formatHours(row.correctionHours * 60)} jam log susulan setelah periode dikunci (tidak mengubah gaji).
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {row.bankAccount ? (
              <>
                <span className="text-slate-500">Rekening:</span>
                <span className="font-mono font-medium text-slate-800">
                  {row.bankAccount.bank_name} · {row.bankAccount.account_number}
                </span>
                <span className="text-slate-500">a.n. {row.bankAccount.account_holder}</span>
                <button
                  type="button"
                  onClick={copyAcc}
                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:border-brand-600 hover:text-brand-800"
                >
                  {copiedAcc ? "Tersalin" : "Salin"}
                </button>
              </>
            ) : (
              <span className="text-slate-400">Rekening belum diisi di Profil</span>
            )}
          </div>
        </summary>
        <div className="px-3 pb-3">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-slate-600 sm:grid-cols-4">
            <dt>Gaji bulanan</dt>
            <dd className="text-right tabular-nums sm:text-left">{row.salary === null ? "-" : rupiah(row.salary)}</dd>
            <dt>Dibayar sesuai ATS</dt>
            <dd className="text-right tabular-nums sm:text-left">{row.paid === null ? "-" : rupiah(row.paid)}</dd>
            <dt>Tambahan</dt>
            <dd className="text-right tabular-nums sm:text-left">{rupiah(row.additions)}</dd>
            <dt>Potongan</dt>
            <dd className="text-right tabular-nums sm:text-left">{rupiah(row.deductions)}</dd>
          </dl>
          {row.net !== null && row.net < 0 && (
            <p className="mt-1 text-xs text-red-700">Potongan lebih besar dari gaji; gaji bersih minus.</p>
          )}
          {adjustmentsReady && !importedPeriod && <AdjustmentEditor row={row} period={period} />}
          {reviewReady && <HrNoteEditor row={row} period={period} />}
          <PayrollHistorySection history={row.history} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!data}
              onClick={() => data && downloadSlips([slipItem(data, slip)])}
              className={btnLight}
            >
              Slip PDF
            </button>
            {!data && <span className="text-xs text-slate-500">Isi gaji dulu agar slip bisa dibuat.</span>}
            {row.salary === null && (
              <Link href="/admin?bagian=gaji" className="text-xs font-medium text-brand-700 underline underline-offset-2">
                Isi gaji
              </Link>
            )}
          </div>
        </div>
      </details>
    </li>
  );
}

export default function PayrollList({
  rows,
  published,
  period,
  periodLabel,
  sort,
  adjustmentsReady,
  importedPeriod,
  isDraftPeriod,
  reviewReady,
  periodReview,
  prevTotalNet,
  prevTotalPeriod,
  accessCodes,
}: {
  rows: PayrollRow[];
  published: PublishedSlip[];
  period: string;
  periodLabel: string;
  sort: PayrollSort;
  adjustmentsReady: boolean;
  importedPeriod: boolean;
  isDraftPeriod: boolean;
  reviewReady: boolean;
  periodReview: PayrollPeriodReview | null;
  prevTotalNet: number | null;
  prevTotalPeriod: string | null;
  accessCodes: PayrollAccessCodeInfo[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [msg, setMsg] = useState<Msg>(null);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [pending, start] = useTransition();

  const sorted = sortPayroll(rows, sort);
  const slipOfEmp = new Map(published.map((p) => [p.employeeId, p]));
  const slips = sorted.flatMap((r) => {
    const data = slipOf(r, period);
    return data ? [slipItem(data, slipOfEmp.get(r.employeeId))] : [];
  });
  const missing = rows.filter((r) => r.kind === "nosnap");
  const noSalary = rows.filter((r) => r.salary === null).length;
  const sum = (f: (r: PayrollRow) => number | null) => rows.reduce((t, r) => t + (f(r) ?? 0), 0);
  const totals = {
    salary: sum((r) => r.salary),
    paid: sum((r) => r.paid),
    additions: sum((r) => (r.paid === null ? 0 : r.additions)),
    deductions: sum((r) => (r.paid === null ? 0 : r.deductions)),
    net: sum((r) => r.net),
  };
  const lastPublished = published.map((p) => p.publishedAt).sort().at(-1) ?? null;
  // Slip yang angkanya berubah sejak terbit + karyawan yang kini bisa dibuatkan slip tetapi belum terbit.
  const changedCount =
    published.filter((p) => p.changed).length +
    rows.filter((r) => slipOf(r, period) && !slipOfEmp.has(r.employeeId)).length;
  const labels = [...new Set(rows.flatMap((r) => r.adjustments.map((a) => a.label)))].sort();

  const setSort = (key: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("urut", key);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  const publish = () =>
    start(async () => {
      const res = await publishPayslips(period);
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  const unpublish = () =>
    start(async () => {
      const res = await unpublishPayslips(period);
      setMsg({ ok: res.ok, text: res.message });
      setConfirmUnpublish(false);
      if (res.ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      {isDraftPeriod && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
          <p className="font-semibold">
            Periode ATS belum ditutup,{" "}
            <Link href="/admin?bagian=periode" className="text-amber-900 underline underline-offset-2 hover:text-brand-800">
              klik di sini untuk menutup periode ATS
            </Link>
            .
          </p>
          <p className="mt-0.5 text-xs text-amber-900/90">
            Angka ketercapaian ATS dan estimasi gaji di bawah masih sementara dari log kerja berjalan. Catatan HR/CEO dan
            tambahan/potongan sudah bisa diisi sekarang dan otomatis terbawa saat periode ditutup.
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3 sm:col-span-1">
          <p className="text-xs text-slate-500">Total gaji bersih</p>
          <p className="text-lg font-bold text-brand-700">{rupiah(totals.net)}</p>
          {prevTotalNet !== null && (
            <p className="mt-0.5 text-xs text-slate-500">
              {prevTotalPeriod ? formatPeriodLabel(prevTotalPeriod) : "Bln lalu"}: {rupiah(prevTotalNet)}{" "}
              <PayrollDeltaBadge current={totals.net} previous={prevTotalNet} />
            </p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-xs text-slate-500">Dibayar sesuai ATS</p>
          <p className="text-lg font-bold text-slate-900">{rupiah(totals.paid)}</p>
          <p className="text-xs text-slate-500">dari gaji penuh {rupiah(totals.salary)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-xs text-slate-500">Tambahan / potongan</p>
          <p className="text-lg font-bold text-slate-900">
            <span className="text-brand-700">+{rupiah(totals.additions)}</span>
          </p>
          <p className="text-sm font-semibold text-red-700">-{rupiah(totals.deductions)}</p>
        </div>
      </div>

      {reviewReady && periodReview?.ceoApprovedAt && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-sm text-brand-900">
          <p className="font-semibold">
            Sudah disetujui CEO ({periodReview.ceoApprovedLabel || "CEO"}) pada{" "}
            {formatDateTime(periodReview.ceoApprovedAt)}
          </p>
          {hasChangesAfterApproval(periodReview) && (
            <p className="mt-0.5 text-xs text-amber-800">
              Ada perubahan tambahan/potongan setelah disetujui CEO ({formatDateTime(periodReview.lastAdjustedAt!)}).
            </p>
          )}
        </div>
      )}

      {reviewReady && <PeriodSummaryCard period={period} periodLabel={periodLabel} review={periodReview} />}
      {reviewReady && <PayrollAccessCodeCard codes={accessCodes} period={period} />}

      {noSalary > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {noSalary} karyawan belum diisi gajinya, jadi tidak ikut dijumlah dan belum bisa dibuatkan slip. Isi di tab{" "}
          <Link href="/admin?bagian=gaji" className="font-medium underline underline-offset-2">
            Gaji
          </Link>
          .
        </p>
      )}
      {missing.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Wajib ATS tetapi belum punya snapshot periode ini: {missing.map((r) => r.name).join(", ")}. Gaji mereka belum
          dihitung. Untuk membuatnya, buka lalu kunci ulang periode di tab{" "}
          <Link href="/admin?bagian=periode" className="font-medium underline underline-offset-2">
            Periode ATS
          </Link>{" "}
          (snapshot yang sudah ada tidak berubah).
        </p>
      )}

      {importedPeriod && (
        <p className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-700">
          <span className="font-semibold text-slate-900">Periode hasil impor.</span> Angka {periodLabel} diambil apa
          adanya dari Excel Remunerasi 2026 (Final Salary) dan tidak dihitung ulang dari ATS. {published.length} slip sudah
          terbit dan bisa dilihat karyawan di Log Kerja; potongan, terbit ulang, dan tarik slip tidak tersedia untuk
          periode ini.
        </p>
      )}

      {/* Slip gaji: terbitkan agar karyawan bisa melihat slipnya sendiri di Log Kerja */}
      {adjustmentsReady && !importedPeriod && (
        <CollapsibleCard
          title={`Slip gaji ${periodLabel}`}
          size="sm"
          actions={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={publish}
                disabled={pending || slips.length === 0 || isDraftPeriod}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40"
              >
                {pending ? "..." : published.length ? "Terbitkan ulang" : "Terbitkan slip"}
              </button>
              {published.length > 0 && (
                <button type="button" onClick={() => setConfirmUnpublish(true)} disabled={pending} className={btnLight}>
                  Tarik slip
                </button>
              )}
            </div>
          }
          bodyClassName="flex flex-col gap-2 text-sm"
        >
          <p className="text-xs text-slate-600">
            {isDraftPeriod
              ? "Tutup periode ATS dulu di tab Periode ATS sebelum menerbitkan slip gaji resmi."
              : published.length === 0
                ? "Belum diterbitkan. Karyawan belum bisa melihat slipnya."
                : `${published.length} slip terbit, terakhir ${formatDateTime(lastPublished)}. Karyawan bisa melihatnya di Log Kerja.`}
            {published.length > 0 && changedCount > 0 && (
              <span className="text-amber-700">
                {" "}
                {changedCount} slip berbeda dengan angka sekarang; terbitkan ulang agar ikut berubah.
              </span>
            )}
          </p>
          {confirmUnpublish && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-900">
              Tarik semua slip {periodLabel}? Karyawan tidak lagi bisa melihatnya. Potongan & tambahan tetap tersimpan,
              dan slip bisa diterbitkan lagi.
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  onClick={unpublish}
                  disabled={pending}
                  className="rounded-lg bg-red-700 px-3 py-1 font-medium text-white hover:bg-red-800"
                >
                  Ya, tarik
                </button>
                <button type="button" onClick={() => setConfirmUnpublish(false)} className={btnLight}>
                  Batal
                </button>
              </div>
            </div>
          )}
          <MsgLine msg={msg} />
        </CollapsibleCard>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="urut" className="text-slate-600">
          Urutkan
        </label>
        <SearchableSelect
          id="urut"
          ariaLabel="Urutkan"
          searchable={false}
          value={sort}
          onChange={setSort}
          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
          options={PAYROLL_SORTS.map((s) => ({ value: s.key, label: s.label }))}
        />
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadSlips(slips)}
            disabled={slips.length === 0}
            className={btnLight}
          >
            Semua slip (PDF)
          </button>
          <PayrollExportButton
            rows={sorted}
            periodLabel={periodLabel}
            periodMonth={period}
            periodReview={periodReview}
          />
        </div>
      </div>

      <datalist id="payroll-adjustment-labels">
        {[
          ...new Set([
            ...labels,
            ATS_ADJUSTMENT_LABEL,
            "BPJS Kesehatan",
            "BPJS Ketenagakerjaan",
            "PPh 21",
            "Kasbon",
            "Tunjangan",
            "Bonus",
          ]),
        ].map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>

      {sorted.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Tidak ada data untuk periode ini.
        </p>
      ) : (
        <>
          <p className="text-xs text-slate-500">
            Klik nama untuk melihat rincian, menambah potongan/tambahan, mengisi catatan HR, atau melihat riwayat gaji.
          </p>
          <ul className="flex flex-col gap-2">
            {sorted.map((r) => (
              <PayrollCard
                key={r.employeeId}
                row={r}
                period={period}
                slip={slipOfEmp.get(r.employeeId)}
                adjustmentsReady={adjustmentsReady}
                importedPeriod={importedPeriod}
                reviewReady={reviewReady}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
