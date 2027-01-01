"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import CollapsibleCard from "@/components/CollapsibleCard";
import PayrollHistorySection, { PayrollDeltaBadge } from "@/components/payroll/PayrollHistorySection";
import PayrollExportButton from "@/app/(app)/admin/PayrollExportButton";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatHours, formatPercent, periodLabel as formatPeriodLabel } from "@/lib/ats";
import {
  ADJUSTMENT_LABEL,
  ATS_ADJUSTMENT_LABEL,
  PAYROLL_SORTS,
  atsTopUpAmount,
  hasChangesAfterApproval,
  shiftPeriodMonth,
  sortPayroll,
  type AdjustmentKind,
  type PayrollPeriodReview,
  type PayrollRow,
  type PayrollSort,
} from "@/lib/payroll";
import {
  addCeoPayrollAdjustment,
  deleteCeoPayrollAdjustment,
  saveCeoPayrollNote,
  saveCeoPeriodSummary,
  setCeoPeriodApproval,
} from "./actions";

const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(Math.round(n)))}`;
const inputClass =
  "rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

type Msg = { ok: boolean; text: string } | null;

function MsgLine({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p className={`text-xs ${msg.ok ? "text-brand-700" : "text-red-700"}`}>{msg.text}</p>;
}

function CeoAdjustmentEditor({
  row,
  period,
  canEdit,
}: {
  row: PayrollRow;
  period: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<AdjustmentKind>("addition");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  const topUp = atsTopUpAmount(row);

  const add = () =>
    start(async () => {
      const res = await addCeoPayrollAdjustment({
        employeeId: row.employeeId,
        periodMonth: period,
        kind,
        label,
        amount,
        note,
      });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) {
        setLabel("");
        setAmount(0);
        setNote("");
        router.refresh();
      }
    });

  const topUpToFull = () =>
    start(async () => {
      if (topUp <= 0) return;
      const res = await addCeoPayrollAdjustment({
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

  const remove = (id: number) =>
    start(async () => {
      const res = await deleteCeoPayrollAdjustment({ id, periodMonth: period });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-slate-100 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">Tambahan &amp; potongan periode ini</p>
        {canEdit && topUp > 0 && (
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
        <p className="text-xs text-slate-500">Belum ada tambahan/potongan.</p>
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
                {canEdit && !a.request_id && a.id && (
                  <button
                    type="button"
                    onClick={() => remove(a.id!)}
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

      {canEdit && (
        <div className="flex flex-wrap items-center gap-1.5">
          <SearchableSelect
            value={kind}
            onChange={(v) => setKind(v as AdjustmentKind)}
            searchable={false}
            className={inputClass}
            ariaLabel="Jenis"
            options={[
              { value: "addition", label: "Tambahan" },
              { value: "deduction", label: "Potongan" },
            ]}
          />
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={kind === "deduction" ? "mis. BPJS, kasbon" : "mis. Adjustment ATS, bonus"}
            maxLength={80}
            className={`${inputClass} w-44`}
            aria-label="Nama"
            list="ceo-payroll-adjustment-labels"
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
      )}
      <MsgLine msg={msg} />
    </div>
  );
}

function CeoEmployeeCard({
  row,
  period,
  canEdit,
}: {
  row: PayrollRow;
  period: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [ceoNote, setCeoNote] = useState(row.ceoNote ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    setCeoNote(row.ceoNote ?? "");
    setMsg(null);
  }, [period, row.ceoNote]);

  const dirty = ceoNote.trim() !== (row.ceoNote ?? "").trim();
  const value =
    row.net !== null ? rupiah(row.net) : row.kind === "nosnap" ? "belum dihitung" : "gaji belum diisi";
  const expectedPrevPeriod = shiftPeriodMonth(period, -1);
  const isOlderSlipComparison = Boolean(row.prevPeriod && row.prevPeriod !== expectedPrevPeriod);

  const saveNote = () =>
    start(async () => {
      const res = await saveCeoPayrollNote({ employeeId: row.employeeId, periodMonth: period, note: ceoNote });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  return (
    <li className="rounded-xl border border-slate-200 bg-white text-sm shadow-2xs">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-col gap-1.5 p-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span className="font-semibold text-slate-900">{row.name}</span>
              {!row.active && <span className="ml-1 text-xs font-normal text-slate-500">(nonaktif)</span>}
              {row.jobTitle && <span className="ml-2 text-xs text-slate-500">{row.jobTitle}</span>}
            </div>
            <p className={`text-base font-bold tabular-nums ${row.net === null ? "text-slate-400" : "text-slate-900"}`}>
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
                ? "belum ada snapshot"
                : `ATS ${formatPercent(row.achievement)} (${row.totalHours === null ? "jam tidak tercatat" : `${formatHours(row.totalHours * 60)} / ${formatNumber(row.expectedHours)} jam`})`}
            {row.adjustments.length > 0 &&
              ` · ${[row.additions && `+${rupiah(row.additions)}`, row.deductions && `-${rupiah(row.deductions)}`]
                .filter(Boolean)
                .join(" ")}`}
          </p>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {row.prevNet !== null && row.prevNet !== undefined ? (
              <span className="text-slate-500">
                {isOlderSlipComparison ? "Slip terakhir" : "Bln lalu"} ({row.prevPeriod ? formatPeriodLabel(row.prevPeriod) : "-"}):{" "}
                <span className="font-medium tabular-nums text-slate-700">{rupiah(row.prevNet)}</span>{" "}
                <PayrollDeltaBadge current={row.net} previous={row.prevNet} />
              </span>
            ) : (
              <span className="text-slate-400">Belum ada data bulan lalu</span>
            )}
            {row.ceoNote && (
              <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-800">
                Ada catatan CEO
              </span>
            )}
          </div>

          {row.hrNote && (
            <div className="mt-0.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 group-open:hidden">
              <span className="font-semibold text-slate-800">Catatan HR:</span>{" "}
              <span className="whitespace-pre-wrap">{row.hrNote}</span>
            </div>
          )}
        </summary>

        <div className="border-t border-slate-100 px-3.5 pb-3.5 pt-3">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-600 sm:grid-cols-4">
            <dt>Gaji pokok</dt>
            <dd className="text-right font-medium tabular-nums text-slate-900 sm:text-left">
              {row.salary === null ? "-" : rupiah(row.salary)}
            </dd>
            <dt>Dibayar sesuai ATS</dt>
            <dd className="text-right font-medium tabular-nums text-slate-900 sm:text-left">
              {row.paid === null ? "-" : rupiah(row.paid)}
            </dd>
            <dt>Tambahan</dt>
            <dd className="text-right font-medium tabular-nums text-brand-700 sm:text-left">
              +{rupiah(row.additions)}
            </dd>
            <dt>Potongan</dt>
            <dd className="text-right font-medium tabular-nums text-red-700 sm:text-left">
              -{rupiah(row.deductions)}
            </dd>
          </dl>

          {row.hrNote && (
            <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-700">Catatan HR</p>
                {(row.hrNoteBy || row.hrNoteAt) && (
                  <span className="text-[11px] text-slate-400">
                    {row.hrNoteBy ? `Oleh ${row.hrNoteBy}` : "Diperbarui"}
                    {row.hrNoteAt ? ` · ${formatDateTime(row.hrNoteAt)}` : ""}
                  </span>
                )}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap">{row.hrNote}</p>
            </div>
          )}

          <div className="mt-2.5 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`ceo-note-${row.employeeId}`} className="text-xs font-semibold text-brand-900">
                Catatan CEO
              </label>
              {(row.ceoNoteBy || row.ceoNoteAt) && (
                <span className="text-[11px] text-slate-400">
                  {row.ceoNoteBy ? `Oleh ${row.ceoNoteBy}` : "Diperbarui"}
                  {row.ceoNoteAt ? ` · ${formatDateTime(row.ceoNoteAt)}` : ""}
                </span>
              )}
            </div>
            {canEdit ? (
              <>
                <textarea
                  id={`ceo-note-${row.employeeId}`}
                  value={ceoNote}
                  onChange={(e) => setCeoNote(e.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder="Tulis balasan, pertanyaan, atau arahan untuk HR..."
                  className={`${inputClass} w-full resize-y`}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={saveNote}
                    disabled={pending || !dirty}
                    className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-40"
                  >
                    {pending ? "Menyimpan..." : "Simpan catatan CEO"}
                  </button>
                  <MsgLine msg={msg} />
                </div>
              </>
            ) : (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 whitespace-pre-wrap">
                {row.ceoNote || "Tidak ada catatan CEO."}
              </p>
            )}
          </div>

          <CeoAdjustmentEditor row={row} period={period} canEdit={canEdit} />
          <PayrollHistorySection history={row.history} />
        </div>
      </details>
    </li>
  );
}

export default function ReviewClient({
  periods,
  draftPeriods = [],
  selectedPeriod,
  periodLabel,
  periodRangeLabel,
  rows,
  periodReview,
  prevTotalNet,
  prevTotalPeriod,
  isDraftPeriod,
  isAdminActor,
  canEdit,
  readOnlyReason,
}: {
  periods: string[];
  draftPeriods?: string[];
  selectedPeriod: string;
  periodLabel: string;
  periodRangeLabel: string;
  rows: PayrollRow[];
  periodReview: PayrollPeriodReview | null;
  prevTotalNet: number | null;
  prevTotalPeriod: string | null;
  isDraftPeriod: boolean;
  isAdminActor: boolean;
  canEdit: boolean;
  readOnlyReason: string | null;
}) {
  const router = useRouter();
  const [sort, setSort] = useState<PayrollSort>("dept");
  const [query, setQuery] = useState("");
  const [ceoSummary, setCeoSummary] = useState(periodReview?.ceoSummary ?? "");
  const [summaryMsg, setSummaryMsg] = useState<Msg>(null);
  const [approvalMsg, setApprovalMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    setCeoSummary(periodReview?.ceoSummary ?? "");
    setSummaryMsg(null);
    setApprovalMsg(null);
  }, [selectedPeriod, periodReview?.ceoSummary]);

  const expectedPrevPeriod = shiftPeriodMonth(selectedPeriod, -1);
  const isOlderTotalComparison = Boolean(prevTotalPeriod && prevTotalPeriod !== expectedPrevPeriod);

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.dept.toLowerCase().includes(q) ||
            r.deptName.toLowerCase().includes(q) ||
            (r.hrNote ?? "").toLowerCase().includes(q) ||
            (r.ceoNote ?? "").toLowerCase().includes(q),
        )
      : rows;
    return sortPayroll(filtered, sort);
  }, [rows, sort, query]);

  const sum = (f: (r: PayrollRow) => number | null) => rows.reduce((t, r) => t + (f(r) ?? 0), 0);
  const totals = {
    salary: sum((r) => r.salary),
    paid: sum((r) => r.paid),
    additions: sum((r) => (r.paid === null ? 0 : r.additions)),
    deductions: sum((r) => (r.paid === null ? 0 : r.deductions)),
    net: sum((r) => r.net),
  };

  const labels = [...new Set(rows.flatMap((r) => r.adjustments.map((a) => a.label)))].sort();
  const summaryDirty = ceoSummary.trim() !== (periodReview?.ceoSummary ?? "").trim();
  const approved = Boolean(periodReview?.ceoApprovedAt);
  const changedAfter = hasChangesAfterApproval(periodReview);

  const onPeriodChange = (next: string) => {
    router.push(`/review-gaji?periode=${next}`);
  };

  const saveSummary = () =>
    start(async () => {
      const res = await saveCeoPeriodSummary({ periodMonth: selectedPeriod, summary: ceoSummary });
      setSummaryMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  const toggleApproval = (nextApproved: boolean) =>
    start(async () => {
      const res = await setCeoPeriodApproval({ periodMonth: selectedPeriod, approved: nextApproved });
      setApprovalMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Review Remunerasi</p>
          <h1 className="text-2xl font-bold text-slate-900">Rekap Gaji {periodLabel}</h1>
          <p className="text-xs text-slate-500">{periodRangeLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="review-period" className="text-slate-600">
            Periode
          </label>
          <SearchableSelect
            id="review-period"
            ariaLabel="Pilih periode"
            value={selectedPeriod}
            onChange={onPeriodChange}
            searchPlaceholder="Cari periode…"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            options={periods.map((p) => ({
              value: p,
              label: draftPeriods.includes(p) ? `${formatPeriodLabel(p)} (belum ditutup)` : formatPeriodLabel(p),
            }))}
          />
        </div>
      </div>

      {isDraftPeriod && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
          {isAdminActor ? (
            <p className="font-semibold">
              Periode ATS belum ditutup,{" "}
              <Link href="/admin?bagian=periode" className="text-amber-900 underline underline-offset-2 hover:text-brand-800">
                klik di sini untuk menutup periode ATS
              </Link>
              .
            </p>
          ) : (
            <p className="font-semibold">Periode ATS belum ditutup (draf sementara).</p>
          )}
          <p className="mt-0.5 text-xs text-amber-900/90">
            Angka ketercapaian ATS dan estimasi gaji masih sementara dari log kerja berjalan. Catatan CEO,
            tambahan/potongan, dan persetujuan sudah bisa diisi sekarang dan otomatis terbawa saat periode ATS ditutup.
          </p>
        </div>
      )}

      {readOnlyReason && (
        <p className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700">
          <span className="font-semibold text-slate-900">Mode hanya-baca.</span> {readOnlyReason}
        </p>
      )}

      {/* Kartu ringkasan total + perbandingan bulan sebelumnya */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3.5 sm:col-span-1">
          <p className="text-xs text-slate-500">Total gaji bersih</p>
          <p className="text-xl font-bold text-brand-700">{rupiah(totals.net)}</p>
          {prevTotalNet !== null && (
            <p className="mt-0.5 text-xs text-slate-500">
              {prevTotalPeriod
                ? `${isOlderTotalComparison ? "Slip terakhir " : ""}${formatPeriodLabel(prevTotalPeriod)}`
                : "Bln lalu"}
              : {rupiah(prevTotalNet)} <PayrollDeltaBadge current={totals.net} previous={prevTotalNet} />
              {isOlderTotalComparison && (
                <span className="block text-[11px] text-slate-400">
                  Pembanding memakai slip terakhir yang sudah diterbitkan.
                </span>
              )}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Dibayar sesuai ATS</p>
          <p className="text-xl font-bold text-slate-900">{rupiah(totals.paid)}</p>
          <p className="text-xs text-slate-500">dari gaji penuh {rupiah(totals.salary)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Tambahan / potongan</p>
          <p className="text-lg font-bold text-brand-700">+{rupiah(totals.additions)}</p>
          <p className="text-sm font-semibold text-red-700">-{rupiah(totals.deductions)}</p>
        </div>
      </div>

      {/* Status persetujuan CEO (non-mengunci) */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
          approved
            ? "border-brand-200 bg-brand-50 text-brand-950"
            : "border-slate-200 bg-white text-slate-800"
        }`}
      >
        <div className="min-w-0 text-sm">
          {approved ? (
            <>
              <p className="font-semibold text-brand-900">
                Rekap sudah disetujui CEO ({periodReview?.ceoApprovedLabel || "CEO"}) pada{" "}
                {formatDateTime(periodReview!.ceoApprovedAt!)}
              </p>
              {changedAfter ? (
                <p className="mt-0.5 text-xs text-amber-800">
                  Ada perubahan tambahan/potongan setelah disetujui ({formatDateTime(periodReview!.lastAdjustedAt!)}).
                  Anda bisa menekan tombol di samping untuk memperbarui tanda persetujuan.
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-brand-800/80">
                  Persetujuan ini menandai rekap telah direview dan tidak mengunci penyesuaian angka.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold text-slate-900">Menunggu persetujuan CEO</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Klik tombol di samping jika rekap sudah selesai direview (tidak mengunci angka gaji).
              </p>
            </>
          )}
          <MsgLine msg={approvalMsg} />
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {(!approved || changedAfter) && (
              <button
                type="button"
                onClick={() => toggleApproval(true)}
                disabled={pending}
                className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
              >
                {pending ? "Menyimpan..." : changedAfter ? "Perbarui persetujuan CEO" : "Setujui rekap periode ini"}
              </button>
            )}
            {approved && (
              <button
                type="button"
                onClick={() => toggleApproval(false)}
                disabled={pending}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Batalkan persetujuan
              </button>
            )}
          </div>
        )}
      </div>

      {/* Catatan umum periode (HR & CEO) */}
      <CollapsibleCard
        title={`Catatan umum periode ${periodLabel}`}
        size="sm"
        defaultOpen={Boolean(periodReview?.hrSummary || periodReview?.ceoSummary)}
        bodyClassName="flex flex-col gap-3 text-sm"
      >
        {periodReview?.hrSummary ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-800">
            <p className="font-semibold text-slate-700">
              Catatan umum HR
              {periodReview.hrUpdatedAt && (
                <span className="ml-1.5 font-normal text-slate-400">
                  · {formatDateTime(periodReview.hrUpdatedAt)}
                </span>
              )}
            </p>
            <p className="mt-1 whitespace-pre-wrap">{periodReview.hrSummary}</p>
          </div>
        ) : (
          <p className="text-xs text-slate-400">Belum ada catatan umum dari HR untuk periode ini.</p>
        )}

        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="ceo-period-summary" className="text-xs font-semibold text-brand-900">
              Catatan umum CEO
            </label>
            {(periodReview?.ceoUpdatedLabel || periodReview?.ceoUpdatedAt) && (
              <span className="text-[11px] text-slate-400">
                {periodReview.ceoUpdatedLabel ? `Oleh ${periodReview.ceoUpdatedLabel}` : "Diperbarui"}
                {periodReview.ceoUpdatedAt ? ` · ${formatDateTime(periodReview.ceoUpdatedAt)}` : ""}
              </span>
            )}
          </div>
          {canEdit ? (
            <>
              <textarea
                id="ceo-period-summary"
                value={ceoSummary}
                onChange={(e) => setCeoSummary(e.target.value)}
                rows={2}
                maxLength={3000}
                placeholder="Tulis catatan atau arahan umum untuk HR pada periode ini..."
                className={`${inputClass} w-full resize-y`}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={saveSummary}
                  disabled={pending || !summaryDirty}
                  className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-40"
                >
                  {pending ? "Menyimpan..." : "Simpan catatan umum"}
                </button>
                <MsgLine msg={summaryMsg} />
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 whitespace-pre-wrap">
              {periodReview?.ceoSummary || "Tidak ada catatan umum CEO."}
            </p>
          )}
        </div>
      </CollapsibleCard>

      {/* Filter, urutkan, dan ekspor Excel */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nama, departemen, atau catatan..."
          className={`${inputClass} min-w-48 flex-1`}
          aria-label="Cari karyawan"
        />
        <SearchableSelect
          ariaLabel="Urutkan"
          searchable={false}
          value={sort}
          onChange={(v) => setSort(v as PayrollSort)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          options={PAYROLL_SORTS.map((s) => ({ value: s.key, label: s.label }))}
        />
        <PayrollExportButton
          rows={sorted}
          periodLabel={periodLabel}
          periodMonth={selectedPeriod}
          periodReview={periodReview}
        />
      </div>

      <datalist id="ceo-payroll-adjustment-labels">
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
          Tidak ada karyawan yang cocok.
        </p>
      ) : (
        <>
          <p className="text-xs text-slate-500">
            Klik nama karyawan untuk mengisi catatan CEO, mengubah tambahan/potongan, atau melihat riwayat gaji 12 bulan
            terakhir.
          </p>
          <ul className="flex flex-col gap-2">
            {sorted.map((r) => (
              <CeoEmployeeCard
                key={`${selectedPeriod}-${r.employeeId}`}
                row={r}
                period={selectedPeriod}
                canEdit={canEdit}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
