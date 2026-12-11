// Pemuat data rekap gaji satu periode (khusus admin; RLS migrasi 038 & 039 membatasi gaji/potongan ke admin).
// Dipakai halaman Admin > Rekap gaji dan server action "Terbitkan slip" agar angka slip dihitung di server.
import type { createClient } from "@/lib/supabase/server";
import type { Employee } from "@/lib/auth";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { monthlyExpectedHours, paidSalary } from "@/lib/ats";
import {
  commissionsFor,
  netPay,
  onPayroll,
  slipFingerprint,
  slipOf,
  sumAdjustments,
  type Adjustment,
  type AdjustmentKind,
  type CommissionClaim,
  rowFromSlip,
  type PayrollRow,
  type SlipData,
} from "@/lib/payroll";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// changed = angka rekap sekarang berbeda dari slip yang sudah diterbitkan (perlu terbitkan ulang).
export type PublishedSlip = {
  employeeId: string;
  publishedAt: string;
  changed: boolean;
  verifyCode: string | null; // kode verifikasi (migrasi 040; kosong bila belum dijalankan)
};

export async function loadPayroll(
  supabase: Supabase,
  period: string,
): Promise<{
  rows: PayrollRow[];
  published: PublishedSlip[];
  adjustmentsReady: boolean; // false = migrasi 039 belum dijalankan
  importedPeriod: boolean; // periode hasil impor Excel: baris dari slip impor, tidak bisa diubah/diterbitkan ulang
  commissionsReady: boolean; // false = migrasi 083 belum dijalankan (komisi tidak dimuat)
  error: string | null;
}> {
  const [empRes, snapRes, salaryRes, corrections, adjRes, slipRes, deptRes, commRes, bankRes] =
    await Promise.all([
      supabase
        .from("employees")
        // select("*") agar tetap jalan sebelum migrasi 091 (kolom joined_at, audit P-1) dijalankan.
        .select("*"),
      supabase
        .from("period_snapshots")
        .select(
          "employee_id, emp_status, total_hours, expected_hours, achievement, source",
        )
        .eq("period_month", period),
      supabase.from("employee_salaries").select("employee_id, monthly_salary"),
      fetchAll<{ employee_id: string; minutes: number }>(() =>
        supabase
          .from("work_logs")
          .select("employee_id, minutes")
          .eq("period_month", period)
          .eq("is_correction", true),
      ),
      supabase
        .from("payroll_adjustments")
        .select("id, employee_id, kind, label, amount, note")
        .eq("period_month", period)
        .order("id"),
      // select("*") agar tetap jalan sebelum migrasi 040 (kolom verify_code) dijalankan.
      supabase.from("payroll_slips").select("*").eq("period_month", period),
      supabase.from("departments").select("code, name"),
      // Klaim komisi Diterima (menunggu slip) + yang sudah dibayar lewat slip periode ini (audit I-12, migrasi 083).
      fetchAll<{
        id: string;
        number: string | null;
        requester_id: string;
        amount: number;
        status: string;
        payroll_period: string | null;
        events: { to_status: string; at: string }[];
      }>(() =>
        supabase
          .from("requests")
          .select("id, number, requester_id, amount, status, payroll_period, events:request_events(to_status, at)")
          .eq("kind", "commission")
          .or(`status.eq.approved,payroll_period.eq.${period}`)
          .order("id"),
      ),
      // Rekening bank karyawan (migrasi 092; diabaikan bila migrasi belum dijalankan).
      supabase.from("employee_bank_accounts").select("employee_id, bank_name, account_number, account_holder"),
    ]);

  const error =
    empRes.error ?? snapRes.error ?? salaryRes.error ?? corrections.error;
  if (error)
    return {
      rows: [],
      published: [],
      adjustmentsReady: false,
      importedPeriod: false,
      commissionsReady: false,
      error: error.message,
    };
  const adjustmentsReady = !adjRes.error && !slipRes.error;

  const employees = empRes.data ?? [];
  const deptName = new Map((deptRes.data ?? []).map((d) => [d.code as string, d.name as string]));
  const deptOf = (code: string | null | undefined) => (code ? (deptName.get(code) ?? code) : "-");
  const empById = new Map(employees.map((e) => [e.id as string, e]));
  const salaryOf = new Map(
    (salaryRes.data ?? []).map((s) => [
      s.employee_id as string,
      Number(s.monthly_salary),
    ]),
  );
  const bankOf = new Map(
    (!bankRes.error ? (bankRes.data ?? []) : []).map((b) => [
      b.employee_id as string,
      {
        bank_name: b.bank_name as string,
        account_number: b.account_number as string,
        account_holder: b.account_holder as string,
      },
    ]),
  );
  const correctionMin = new Map<string, number>();
  for (const c of corrections.data)
    correctionMin.set(
      c.employee_id,
      (correctionMin.get(c.employee_id) ?? 0) + c.minutes,
    );
  const adjOf = new Map<string, Adjustment[]>();
  for (const a of adjustmentsReady ? (adjRes.data ?? []) : []) {
    const list = adjOf.get(a.employee_id) ?? [];
    list.push({
      id: a.id,
      kind: a.kind as AdjustmentKind,
      label: a.label,
      amount: Number(a.amount),
      note: a.note,
    });
    adjOf.set(a.employee_id, list);
  }

  const commissionsReady = !commRes.error;
  const claims: CommissionClaim[] = (commissionsReady ? commRes.data : []).map((c) => ({
    id: c.id,
    number: c.number,
    requester_id: c.requester_id,
    amount: Number(c.amount),
    status: c.status,
    payroll_period: c.payroll_period,
    approved_at:
      (c.events ?? [])
        .filter((e) => e.to_status === "approved")
        .map((e) => e.at)
        .sort()
        .at(-1) ?? null,
  }));
  const commOf = commissionsFor(claims, period);

  const finish = (
    r: Omit<PayrollRow, "adjustments" | "additions" | "deductions" | "net">,
  ): PayrollRow => {
    const adjustments = [...(adjOf.get(r.employeeId) ?? []), ...(commOf.get(r.employeeId) ?? [])];
    return {
      ...r,
      bankAccount: bankOf.get(r.employeeId) ?? null,
      adjustments,
      ...sumAdjustments(adjustments),
      net: netPay(r.paid, adjustments),
    };
  };

  const snapIds = new Set(
    (snapRes.data ?? []).map((s) => s.employee_id as string),
  );
  let rows: PayrollRow[] = [
    ...(snapRes.data ?? []).map((s) => {
      const id = s.employee_id as string;
      const e = empById.get(id);
      const status = s.emp_status as Employee["emp_status"];
      const salary = salaryOf.get(id) ?? null;
      const achievement = Number(s.achievement);
      return finish({
        employeeId: id,
        kind: "ats",
        name: e?.full_name ?? "(karyawan tidak dikenal)",
        dept: e?.dept_code ?? "-",
        deptName: deptOf(e?.dept_code),
        jobTitle: e?.job_title ?? null,
        status,
        active: e?.is_active ?? false,
        totalHours: s.total_hours === null ? null : Number(s.total_hours),
        expectedHours:
          s.expected_hours === null
            ? monthlyExpectedHours(status)
            : Number(s.expected_hours),
        achievement,
        imported: s.source === "import",
        salary,
        paid: salary === null ? null : paidSalary(salary, achievement),
        correctionHours: (correctionMin.get(id) ?? 0) / 60,
      });
    }),
    // Karyawan tanpa snapshot: yang aktif, plus yang keluar di periode ini atau sesudahnya (onPayroll).
    // Tidak wajib ATS (CEO, CTO, Head CA, dll.) = gaji penuh; wajib ATS = belum bisa dihitung.
    ...employees
      .filter((e) => onPayroll(e, period) && !snapIds.has(e.id))
      .map((e) => {
        const salary = salaryOf.get(e.id) ?? null;
        return finish({
          employeeId: e.id,
          kind: e.ats_required ? "nosnap" : "noats",
          name: e.full_name,
          dept: e.dept_code ?? "-",
          deptName: deptOf(e.dept_code),
          jobTitle: e.job_title ?? null,
          status: e.emp_status,
          active: e.is_active,
          totalHours: null,
          expectedHours: monthlyExpectedHours(e.emp_status),
          achievement: e.ats_required ? 0 : 1,
          imported: false,
          salary,
          paid: e.ats_required || salary === null ? null : salary,
          correctionHours: 0,
        });
      }),
  ];

  // Periode hasil impor Excel Remunerasi: angka diambil apa adanya dari slip impor, tidak dihitung ulang.
  const importedSlips = adjustmentsReady
    ? (slipRes.data ?? []).filter((s) => (s.data as SlipData | null)?.source === "import")
    : [];
  const importedPeriod = importedSlips.length > 0;
  if (importedPeriod) {
    rows = importedSlips.map((s) => ({
      ...rowFromSlip(s.employee_id as string, s.data as SlipData, empById.get(s.employee_id as string)?.is_active ?? false),
      bankAccount: bankOf.get(s.employee_id as string) ?? null,
    }));
  }

  const rowOf = new Map(rows.map((r) => [r.employeeId, r]));
  const published = adjustmentsReady
    ? (slipRes.data ?? []).map((s): PublishedSlip => {
        const row = rowOf.get(s.employee_id as string);
        const now = row ? slipOf(row, period) : null;
        return {
          employeeId: s.employee_id as string,
          publishedAt: s.published_at as string,
          verifyCode: (s.verify_code as string | null | undefined) ?? null,
          // Slip milik orang yang kini tidak bisa dihitung (mis. gaji dihapus) tetap berlaku apa adanya:
          // tidak ada angka baru untuk dibandingkan, jadi tidak ditandai berubah (audit K-3).
          changed:
            !importedPeriod && !!now && slipFingerprint(now) !== slipFingerprint(s.data as SlipData),
        };
      })
    : [];

  return { rows, published, adjustmentsReady, importedPeriod, commissionsReady, error: null };
}
