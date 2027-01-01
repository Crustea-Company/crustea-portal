// Pemuat data rekap gaji satu periode (khusus admin; RLS migrasi 038 & 039 membatasi gaji/potongan ke admin).
// Dipakai halaman Admin > Rekap gaji dan server action "Terbitkan slip" agar angka slip dihitung di server.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Employee } from "@/lib/auth";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { monthlyExpectedHours, paidSalary } from "@/lib/ats";
import {
  commissionsFor,
  netPay,
  onPayroll,
  shiftPeriodMonth,
  slipFingerprint,
  slipOf,
  sumAdjustments,
  type Adjustment,
  type AdjustmentKind,
  type CommissionClaim,
  rowFromSlip,
  type PayrollHistoryItem,
  type PayrollPeriodReview,
  type PayrollRow,
  type SlipData,
} from "@/lib/payroll";

type Supabase = SupabaseClient;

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
  isDraftPeriod: boolean; // periode belum ditutup (belum ada snapshot): % ATS dihitung sementara dari work_logs berjalan
  commissionsReady: boolean; // false = migrasi 083 belum dijalankan (komisi tidak dimuat)
  reviewReady: boolean; // false = migrasi 126 belum dijalankan (catatan HR/CEO & persetujuan belum aktif)
  periodReview: PayrollPeriodReview | null;
  prevTotalNet: number | null; // total gaji bersih seluruh tim di periode terakhir sebelum periode ini
  prevTotalPeriod: string | null;
  error: string | null;
}> {
  const historyStart = shiftPeriodMonth(period, -12);
  const [
    empRes,
    snapRes,
    salaryRes,
    corrections,
    adjRes,
    slipRes,
    deptRes,
    commRes,
    bankRes,
    notesRes,
    periodReviewRes,
    historySlipsRes,
  ] = await Promise.all([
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
      // select("*") agar tetap jalan sebelum migrasi 127 (kolom created_by_label) dijalankan.
      .select("*")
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
    // Catatan HR & CEO per karyawan (migrasi 126/127; diabaikan bila migrasi belum dijalankan).
    supabase
      .from("payroll_review_notes")
      .select("*")
      .eq("period_month", period),
    // Catatan umum & persetujuan CEO periode ini (migrasi 126/127).
    supabase
      .from("payroll_period_reviews")
      .select("*")
      .eq("period_month", period)
      .maybeSingle(),
    // Riwayat slip gaji 12 bulan terakhir sebelum periode ini (untuk perbandingan bulan lalu & histori).
    supabase
      .from("payroll_slips")
      .select("employee_id, period_month, net, data")
      .gte("period_month", historyStart)
      .lt("period_month", period)
      .order("period_month", { ascending: false }),
  ]);

  const error =
    empRes.error ?? snapRes.error ?? salaryRes.error ?? corrections.error;
  if (error)
    return {
      rows: [],
      published: [],
      adjustmentsReady: false,
      importedPeriod: false,
      isDraftPeriod: false,
      commissionsReady: false,
      reviewReady: false,
      periodReview: null,
      prevTotalNet: null,
      prevTotalPeriod: null,
      error: error.message,
    };
  const adjustmentsReady = !adjRes.error && !slipRes.error;
  const reviewReady = !notesRes.error && !periodReviewRes.error;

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
      createdByLabel:
        (a.created_by_label as string | null | undefined) ??
        (a.created_by ? (empById.get(a.created_by as string)?.full_name ?? null) : null),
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

  const noteOf = new Map(
    (reviewReady ? (notesRes.data ?? []) : []).map((n) => [
      n.employee_id as string,
      {
        hrNote: (n.hr_note as string | null) ?? null,
        hrNoteAt: (n.hr_updated_at as string | null) ?? null,
        hrNoteBy:
          (n.hr_updated_label as string | null | undefined) ??
          (n.hr_updated_by ? (empById.get(n.hr_updated_by as string)?.full_name ?? null) : null),
        ceoNote: (n.ceo_note as string | null) ?? null,
        ceoNoteAt: (n.ceo_updated_at as string | null) ?? null,
        ceoNoteBy:
          (n.ceo_updated_label as string | null | undefined) ??
          (n.ceo_updated_by ? (empById.get(n.ceo_updated_by as string)?.full_name ?? null) : null),
      },
    ]),
  );

  // Riwayat slip 12 bulan terakhir per karyawan & total tim bulan sebelumnya.
  const historyByEmp = new Map<string, PayrollHistoryItem[]>();
  const totalByPrevPeriod = new Map<string, number>();
  for (const h of !historySlipsRes.error ? (historySlipsRes.data ?? []) : []) {
    const empId = h.employee_id as string;
    const pm = h.period_month as string;
    const net = Number(h.net);
    const d = (h.data as Partial<SlipData> | null) ?? null;
    const list = historyByEmp.get(empId) ?? [];
    list.push({
      periodMonth: pm,
      net,
      paid: typeof d?.paid === "number" ? d.paid : null,
      salary: typeof d?.salary === "number" ? d.salary : null,
      achievement: typeof d?.achievement === "number" ? d.achievement : null,
      source: d?.source === "import" ? "import" : "slip",
    });
    historyByEmp.set(empId, list);
    totalByPrevPeriod.set(pm, (totalByPrevPeriod.get(pm) ?? 0) + net);
  }
  const prevTotalPeriod = [...totalByPrevPeriod.keys()].sort((a, b) => b.localeCompare(a))[0] ?? null;
  const prevTotalNet = prevTotalPeriod ? (totalByPrevPeriod.get(prevTotalPeriod) ?? null) : null;

  const enrichRow = (r: PayrollRow): PayrollRow => {
    const note = noteOf.get(r.employeeId);
    const history = historyByEmp.get(r.employeeId) ?? [];
    const prev = history[0] ?? null;
    return {
      ...r,
      hrNote: note?.hrNote ?? null,
      hrNoteAt: note?.hrNoteAt ?? null,
      hrNoteBy: note?.hrNoteBy ?? null,
      ceoNote: note?.ceoNote ?? null,
      ceoNoteAt: note?.ceoNoteAt ?? null,
      ceoNoteBy: note?.ceoNoteBy ?? null,
      prevNet: prev ? prev.net : null,
      prevPeriod: prev ? prev.periodMonth : null,
      history,
    };
  };

  const finish = (
    r: Omit<PayrollRow, "adjustments" | "additions" | "deductions" | "net">,
  ): PayrollRow => {
    const adjustments = [...(adjOf.get(r.employeeId) ?? []), ...(commOf.get(r.employeeId) ?? [])];
    return enrichRow({
      ...r,
      bankAccount: bankOf.get(r.employeeId) ?? null,
      adjustments,
      ...sumAdjustments(adjustments),
      net: netPay(r.paid, adjustments),
    });
  };

  const snapIds = new Set(
    (snapRes.data ?? []).map((s) => s.employee_id as string),
  );
  const importedSlips = adjustmentsReady
    ? (slipRes.data ?? []).filter((s) => (s.data as SlipData | null)?.source === "import")
    : [];
  const importedPeriod = importedSlips.length > 0;
  const isDraftPeriod = snapIds.size === 0 && !importedPeriod;

  // Periode belum ditutup (draf): hitung sementara % ATS dari work_logs berjalan agar bisa direview lebih awal.
  const draftMin = new Map<string, number>();
  if (isDraftPeriod) {
    const draftLogsRes = await fetchAll<{ employee_id: string; minutes: number }>(() =>
      supabase.from("work_logs").select("employee_id, minutes").eq("period_month", period),
    );
    if (!draftLogsRes.error) {
      for (const l of draftLogsRes.data) {
        draftMin.set(l.employee_id, (draftMin.get(l.employee_id) ?? 0) + l.minutes);
      }
    }
  }

  let rows: PayrollRow[] = isDraftPeriod
    ? employees
        .filter((e) => onPayroll(e, period))
        .map((e) => {
          const salary = salaryOf.get(e.id) ?? null;
          const expectedHours = monthlyExpectedHours(e.emp_status);
          if (!e.ats_required) {
            return finish({
              employeeId: e.id,
              kind: "noats",
              name: e.full_name,
              dept: e.dept_code ?? "-",
              deptName: deptOf(e.dept_code),
              jobTitle: e.job_title ?? null,
              status: e.emp_status,
              active: e.is_active,
              totalHours: null,
              expectedHours,
              achievement: 1,
              imported: false,
              salary,
              paid: salary,
              correctionHours: 0,
            });
          }
          const totalHours = (draftMin.get(e.id) ?? 0) / 60;
          const achievement = expectedHours > 0 ? totalHours / expectedHours : 0;
          return finish({
            employeeId: e.id,
            kind: "ats",
            name: e.full_name,
            dept: e.dept_code ?? "-",
            deptName: deptOf(e.dept_code),
            jobTitle: e.job_title ?? null,
            status: e.emp_status,
            active: e.is_active,
            totalHours,
            expectedHours,
            achievement,
            imported: false,
            salary,
            paid: salary === null ? null : paidSalary(salary, achievement),
            correctionHours: 0,
          });
        })
    : [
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
  if (importedPeriod) {
    rows = importedSlips.map((s) =>
      enrichRow({
        ...rowFromSlip(s.employee_id as string, s.data as SlipData, empById.get(s.employee_id as string)?.is_active ?? false),
        bankAccount: bankOf.get(s.employee_id as string) ?? null,
      }),
    );
  }

  const pr = reviewReady && periodReviewRes.data ? periodReviewRes.data : null;
  const periodReview: PayrollPeriodReview | null = pr
    ? {
        hrSummary: (pr.hr_summary as string | null) ?? null,
        hrUpdatedAt: (pr.hr_updated_at as string | null) ?? null,
        ceoSummary: (pr.ceo_summary as string | null) ?? null,
        ceoUpdatedAt: (pr.ceo_updated_at as string | null) ?? null,
        ceoUpdatedLabel:
          (pr.ceo_updated_label as string | null | undefined) ??
          (pr.ceo_updated_by ? (empById.get(pr.ceo_updated_by as string)?.full_name ?? null) : null),
        ceoApprovedAt: (pr.ceo_approved_at as string | null) ?? null,
        ceoApprovedLabel: (pr.ceo_approved_label as string | null) ?? null,
        lastAdjustedAt: (pr.last_adjusted_at as string | null) ?? null,
      }
    : null;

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

  return {
    rows,
    published,
    adjustmentsReady,
    importedPeriod,
    isDraftPeriod,
    commissionsReady,
    reviewReady,
    periodReview,
    prevTotalNet,
    prevTotalPeriod,
    error: null,
  };
}
