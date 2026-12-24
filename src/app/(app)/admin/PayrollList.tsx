"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatHours, formatPercent } from "@/lib/ats";
import {
  ADJUSTMENT_LABEL,
  PAYROLL_SORTS,
  slipOf,
  sortPayroll,
  type AdjustmentKind,
  type PayrollRow,
  type PayrollSort,
} from "@/lib/payroll";
import type { PublishedSlip } from "@/lib/payroll-data";
import { downloadSlips, type SlipItem } from "@/lib/payslip-pdf";

// Slip resmi (dengan kode verifikasi) hanya bila sudah terbit dan angkanya belum berubah; selain itu DRAF.
function slipItem(data: NonNullable<ReturnType<typeof slipOf>>, slip: PublishedSlip | undefined): SlipItem {
  return slip && !slip.changed && slip.verifyCode
    ? { data, verifyCode: slip.verifyCode, publishedAt: slip.publishedAt }
    : { data };
}
import { addPayrollAdjustment, deletePayrollAdjustment, publishPayslips, unpublishPayslips } from "./actions";
import PayrollExportButton from "./PayrollExportButton";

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

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-slate-100 pt-2">
      <p className="text-xs font-semibold text-slate-700">Potongan & tambahan periode ini</p>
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

function PayrollCard({
  row,
  period,
  slip,
  adjustmentsReady,
  importedPeriod,
}: {
  row: PayrollRow;
  period: string;
  slip: PublishedSlip | undefined;
  adjustmentsReady: boolean;
  importedPeriod: boolean;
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
}: {
  rows: PayrollRow[];
  published: PublishedSlip[];
  period: string;
  periodLabel: string;
  sort: PayrollSort;
  adjustmentsReady: boolean;
  importedPeriod: boolean;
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
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3 sm:col-span-1">
          <p className="text-xs text-slate-500">Total gaji bersih</p>
          <p className="text-lg font-bold text-brand-700">{rupiah(totals.net)}</p>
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
        <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-slate-900">Slip gaji {periodLabel}</p>
              <p className="text-xs text-slate-600">
                {published.length === 0
                  ? "Belum diterbitkan. Karyawan belum bisa melihat slipnya."
                  : `${published.length} slip terbit, terakhir ${formatDateTime(lastPublished)}. Karyawan bisa melihatnya di Log Kerja.`}
                {published.length > 0 && changedCount > 0 && (
                  <span className="text-amber-700">
                    {" "}
                    {changedCount} slip berbeda dengan angka sekarang; terbitkan ulang agar ikut berubah.
                  </span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={publish}
                disabled={pending || slips.length === 0}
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
          </div>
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
        </section>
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
          <PayrollExportButton rows={sorted} periodLabel={periodLabel} periodMonth={period} />
        </div>
      </div>

      <datalist id="payroll-adjustment-labels">
        {[...new Set([...labels, "BPJS Kesehatan", "BPJS Ketenagakerjaan", "PPh 21", "Kasbon", "Tunjangan", "Bonus"])].map(
          (l) => (
            <option key={l} value={l} />
          ),
        )}
      </datalist>

      {sorted.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Tidak ada data untuk periode ini.
        </p>
      ) : (
        <>
          <p className="text-xs text-slate-500">Klik nama untuk melihat rincian, menambah potongan/tambahan, atau mengunduh slip.</p>
          <ul className="flex flex-col gap-2">
            {sorted.map((r) => (
              <PayrollCard
                key={r.employeeId}
                row={r}
                period={period}
                slip={slipOfEmp.get(r.employeeId)}
                adjustmentsReady={adjustmentsReady}
                importedPeriod={importedPeriod}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
