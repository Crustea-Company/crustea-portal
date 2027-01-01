// Rekap gaji & slip gaji (Admin > Rekap gaji, Log Kerja > Slip gaji). Logika murni, tanpa database.
// Gaji dibayar dari ATS = gaji bulanan x ketercapaian snapshot (maks. gaji penuh; tidak wajib ATS = penuh),
// lalu ditambah tambahan dan dikurangi potongan per periode (migrasi 039).

import { periodOf } from "./ats";

export type AdjustmentKind = "deduction" | "addition";
export const ADJUSTMENT_LABEL: Record<AdjustmentKind, string> = {
  deduction: "Potongan",
  addition: "Tambahan",
};

export type Adjustment = {
  id?: number;
  kind: AdjustmentKind;
  label: string;
  amount: number;
  note?: string | null;
  request_id?: string; // baris komisi otomatis dari klaim komisi (audit I-12), bukan dari payroll_adjustments
  createdByLabel?: string | null; // jejak pembuat (nama / label + …XXXX kode akses, migrasi 127)
};

export type PayrollHistoryItem = {
  periodMonth: string;
  net: number;
  paid: number | null;
  salary: number | null;
  achievement: number | null;
  source: "slip" | "import";
};

export type PayrollAccessMode = "read_only" | "review";
export const PAYROLL_ACCESS_MODE_LABEL: Record<PayrollAccessMode, string> = {
  read_only: "Hanya baca",
  review: "Review & setujui",
};

export type PayrollPeriodReview = {
  hrSummary: string | null;
  hrUpdatedAt: string | null;
  ceoSummary: string | null;
  ceoUpdatedAt: string | null;
  ceoUpdatedLabel?: string | null;
  ceoApprovedAt: string | null;
  ceoApprovedLabel: string | null;
  lastAdjustedAt: string | null;
};

export type PayrollAccessCodeInfo = {
  id: string;
  label: string;
  codeHint: string;
  accessMode: PayrollAccessMode;
  expiresOn: string | null;
  revokedAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  useCount: number;
};

// Jenis baris rekap: dari snapshot / tidak wajib ATS (gaji penuh) / wajib ATS tanpa snapshot (belum dihitung).
export type PayrollKind = "ats" | "noats" | "nosnap";

export type PayrollRow = {
  employeeId: string;
  kind: PayrollKind;
  name: string;
  dept: string;
  deptName: string; // nama departemen lengkap (untuk slip)
  jobTitle: string | null;
  status: string;
  active: boolean;
  totalHours: number | null;
  expectedHours: number;
  achievement: number; // 1.0 = 100%
  imported: boolean;
  salary: number | null;
  paid: number | null; // gaji dibayar dari ATS
  correctionHours: number;
  adjustments: Adjustment[];
  additions: number;
  deductions: number;
  net: number | null; // gaji bersih = paid + additions - deductions
  bankAccount?: { bank_name: string; account_number: string; account_holder: string } | null; // rekening bank (migrasi 092; tidak masuk slip PDF)
  hrNote?: string | null;
  hrNoteAt?: string | null;
  hrNoteBy?: string | null;
  ceoNote?: string | null;
  ceoNoteAt?: string | null;
  ceoNoteBy?: string | null;
  prevNet?: number | null; // gaji bersih 1 periode sebelumnya (dari slip/impor terakhir sebelum periode ini)
  prevPeriod?: string | null;
  history?: PayrollHistoryItem[]; // riwayat hingga 12 bulan terakhir sebelum periode ini
};

// Apakah karyawan tanpa snapshot tetap masuk rekap gaji periode ini?
// Belum masuk kerja di periode itu (tanggal masuk jatuh di periode sesudahnya) = tidak (audit P-1).
// Masih aktif = ya. Sudah nonaktif = ya bila tanggal keluarnya jatuh di periode ini atau sesudahnya
// (gaji terakhir orang yang keluar di tengah periode tidak boleh hilang; audit K-2).
// Tanggal masuk kosong (karyawan lama) = dianggap sudah bekerja sejak awal.
export function onPayroll(
  e: { is_active: boolean; left_at: string | null; joined_at?: string | null },
  periodMonth: string,
): boolean {
  if (e.joined_at && periodOf(e.joined_at) > periodMonth) return false;
  if (e.is_active) return true;
  return e.left_at !== null && periodOf(e.left_at) >= periodMonth;
}

export function sumAdjustments(list: Adjustment[]) {
  let additions = 0;
  let deductions = 0;
  for (const a of list) {
    if (a.kind === "addition") additions += a.amount;
    else deductions += a.amount;
  }
  return { additions, deductions };
}

export function netPay(paid: number | null, list: Adjustment[]): number | null {
  if (paid === null) return null;
  const { additions, deductions } = sumAdjustments(list);
  return paid + additions - deductions;
}

export const ATS_ADJUSTMENT_LABEL = "Adjustment ATS";

// Nominal tambahan untuk membulatkan gaji ATS (<100%) ke gaji pokok penuh.
// Mengurangi tambahan berlabel "Adjustment ATS" yang sudah ada agar tidak dobel.
export function atsTopUpAmount(
  row: Pick<PayrollRow, "kind" | "salary" | "paid" | "adjustments">,
): number {
  if (row.kind !== "ats" || row.salary === null || row.paid === null) return 0;
  if (row.paid >= row.salary) return 0;
  const existing = row.adjustments
    .filter(
      (a) =>
        a.kind === "addition" &&
        a.label.trim().toLowerCase() === ATS_ADJUSTMENT_LABEL.toLowerCase(),
    )
    .reduce((sum, a) => sum + a.amount, 0);
  const diff = Math.round(row.salary - row.paid - existing);
  return diff > 0 ? diff : 0;
}

// Geser periode YYYY-MM-01 mundur N bulan.
export function shiftPeriodMonth(periodMonth: string, deltaMonths: number): string {
  const [y, m] = periodMonth.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return d.toISOString().slice(0, 10);
}

// True bila ada perubahan potongan/tambahan setelah CEO menyetujui rekap periode ini.
export function hasChangesAfterApproval(review: PayrollPeriodReview | null): boolean {
  if (!review?.ceoApprovedAt || !review.lastAdjustedAt) return false;
  return review.lastAdjustedAt > review.ceoApprovedAt;
}

// ---------- Komisi lewat slip gaji (audit I-12, migrasi 083) ----------
export type CommissionClaim = {
  id: string;
  number: string | null;
  requester_id: string;
  amount: number;
  status: string;
  payroll_period: string | null;
  approved_at: string | null; // waktu terakhir diterima F&A (request_events)
};

// Tanggal WIB dari timestamptz.
const jakartaDate = (iso: string) =>
  new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10);

// Komisi yang masuk slip periode ini: yang sudah tercatat di periode ini, plus klaim Diterima yang belum masuk slip
// dan diterima di periode ini atau sebelumnya (masuk slip pertama yang diterbitkan setelah diterima).
export function commissionsFor(claims: CommissionClaim[], periodMonth: string): Map<string, Adjustment[]> {
  const out = new Map<string, Adjustment[]>();
  for (const c of claims) {
    const settledHere = c.payroll_period === periodMonth;
    const waiting =
      c.status === "approved" && c.payroll_period === null && c.approved_at !== null && periodOf(jakartaDate(c.approved_at)) <= periodMonth;
    if (!settledHere && !waiting) continue;
    if (!(c.amount > 0)) continue;
    const list = out.get(c.requester_id) ?? [];
    list.push({ kind: "addition", label: `Komisi ${c.number ?? ""}`.trim(), amount: c.amount, note: null, request_id: c.id });
    out.set(c.requester_id, list);
  }
  return out;
}

// Klaim komisi di slip yang diterbitkan (untuk settle_payroll_commissions).
export function commissionIdsOf(slips: Pick<SlipData, "adjustments">[]): string[] {
  return [...new Set(slips.flatMap((s) => s.adjustments.flatMap((a) => (a.request_id ? [a.request_id] : []))))];
}

// ---------- Urutkan ----------
export const PAYROLL_SORTS = [
  { key: "dept", label: "Departemen" },
  { key: "nama", label: "Nama (A-Z)" },
  { key: "bersih", label: "Gaji bersih terbesar" },
  { key: "dibayar", label: "Gaji dibayar terbesar" },
  { key: "gaji", label: "Gaji bulanan terbesar" },
  { key: "capaian-rendah", label: "Ketercapaian terendah" },
  { key: "capaian-tinggi", label: "Ketercapaian tertinggi" },
  { key: "potongan", label: "Potongan terbesar" },
] as const;
export type PayrollSort = (typeof PAYROLL_SORTS)[number]["key"];

const byName = (a: PayrollRow, b: PayrollRow) =>
  a.name.localeCompare(b.name, "id");
// Angka kosong (gaji belum diisi / belum dihitung) selalu di bawah.
const desc =
  (f: (r: PayrollRow) => number | null) => (a: PayrollRow, b: PayrollRow) =>
    (f(b) ?? -Infinity) - (f(a) ?? -Infinity) || byName(a, b);
// Ketercapaian hanya bermakna untuk baris dari snapshot; lainnya di bawah.
const achievementOf = (r: PayrollRow) =>
  r.kind === "ats" ? r.achievement : null;

export function sortPayroll(
  rows: PayrollRow[],
  sort: PayrollSort,
): PayrollRow[] {
  const list = [...rows];
  switch (sort) {
    case "nama":
      return list.sort(byName);
    case "bersih":
      return list.sort(desc((r) => r.net));
    case "dibayar":
      return list.sort(desc((r) => r.paid));
    case "gaji":
      return list.sort(desc((r) => r.salary));
    case "potongan":
      return list.sort(desc((r) => r.deductions));
    case "capaian-tinggi":
      return list.sort(desc(achievementOf));
    case "capaian-rendah":
      return list.sort(
        (a, b) =>
          (achievementOf(a) ?? Infinity) - (achievementOf(b) ?? Infinity) ||
          byName(a, b),
      );
    default:
      return list.sort((a, b) => a.dept.localeCompare(b.dept) || byName(a, b));
  }
}

// ---------- Slip ----------
// Isi slip yang dibekukan di payroll_slips.data saat diterbitkan.
export type SlipData = {
  period_month: string;
  name: string;
  dept: string;
  dept_name?: string; // slip lama (sebelum 2 Des 2026) belum punya
  source?: "import"; // slip hasil impor Excel Remunerasi (Jul-Okt 2026): angka apa adanya, tidak dihitung ulang
  job_title: string | null;
  emp_status: string;
  ats: "ats" | "noats";
  total_hours: number | null;
  expected_hours: number;
  achievement: number;
  salary: number;
  paid: number;
  adjustments: Adjustment[];
  additions: number;
  deductions: number;
  net: number;
};

// Baris yang bisa dibuatkan slip: sudah ada gaji dan sudah dihitung.
// Belum ada lembur: di slip ketercapaian dibatasi 100% dan jam tercatat dibatasi jam ekspektasi
// (gaji dibayar memang sudah maksimal gaji penuh).
export function slipOf(row: PayrollRow, periodMonth: string): SlipData | null {
  if (
    row.kind === "nosnap" ||
    row.salary === null ||
    row.paid === null ||
    row.net === null
  )
    return null;
  return {
    period_month: periodMonth,
    name: row.name,
    dept: row.dept,
    dept_name: row.deptName,
    job_title: row.jobTitle,
    emp_status: row.status,
    ats: row.kind,
    total_hours:
      row.totalHours === null ? null : Math.min(row.totalHours, row.expectedHours),
    expected_hours: row.expectedHours,
    achievement: Math.min(Math.max(row.achievement, 0), 1),
    salary: row.salary,
    paid: row.paid,
    adjustments: row.adjustments.map(({ kind, label, amount, note, request_id }) => ({
      kind,
      label,
      amount,
      note: note ?? null,
      ...(request_id ? { request_id } : {}),
    })),
    additions: row.additions,
    deductions: row.deductions,
    net: row.net,
  };
}

// Sidik angka slip untuk mendeteksi "berubah sejak diterbitkan" (urutan kunci jsonb tidak berpengaruh).
export function slipFingerprint(s: SlipData): string {
  return [
    s.salary,
    s.achievement,
    s.paid,
    s.net,
    ...s.adjustments.map(
      (a) => `${a.kind}:${a.label}:${a.amount}:${a.note ?? ""}`,
    ),
  ].join("|");
}

// Baris rekap dari slip hasil impor (angka diambil apa adanya).
export function rowFromSlip(employeeId: string, d: SlipData, active: boolean): PayrollRow {
  return {
    employeeId,
    kind: d.ats,
    name: d.name,
    dept: d.dept,
    deptName: d.dept_name ?? d.dept,
    jobTitle: d.job_title,
    status: d.emp_status,
    active,
    totalHours: d.total_hours,
    expectedHours: d.expected_hours,
    achievement: d.achievement,
    imported: true,
    salary: d.salary,
    paid: d.paid,
    correctionHours: 0,
    adjustments: d.adjustments,
    additions: d.additions,
    deductions: d.deductions,
    net: d.net,
  };
}
