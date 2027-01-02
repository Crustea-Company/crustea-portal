"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlySupabaseError } from "@/lib/supabase-error";
import { TRAVEL_PARAM_KEYS, defaultGrade, type TravelParams, type TravelRate } from "@/lib/travel";
import { ADJUSTMENT_LABEL, commissionIdsOf, slipOf, type AdjustmentKind } from "@/lib/payroll";
import { loadPayroll } from "@/lib/payroll-data";
import { handoverSummary, isHandoverPart } from "@/lib/handover";

type Result = { ok: boolean; message: string };

const PERIOD_RE = /^\d{4}-\d{2}-01$/;

// Menutup periode (pertama kali) atau mengunci ulang periode yang pernah dibuka.
// Snapshot yang sudah ada tidak dihitung ulang (diatur oleh fungsi close_period di database).
export async function closePeriod(periodMonth: string, reason: string): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!PERIOD_RE.test(periodMonth)) return { ok: false, message: "Periode tidak valid." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("close_period", {
    p_month: periodMonth,
    p_reason: reason.trim() || null,
  });
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menutup periode.") };

  revalidatePath("/admin");
  revalidatePath("/log-kerja");
  return { ok: true, message: `Periode ditutup. Snapshot baru dibuat: ${data ?? 0}.` };
}

export async function reopenPeriod(periodMonth: string, reason: string): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!PERIOD_RE.test(periodMonth)) return { ok: false, message: "Periode tidak valid." };
  if (!reason.trim()) return { ok: false, message: "Alasan wajib diisi." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_period", { p_month: periodMonth, p_reason: reason.trim() });
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal membuka kembali periode.") };

  revalidatePath("/admin");
  revalidatePath("/log-kerja");
  return { ok: true, message: "Periode dibuka kembali. Snapshot lama tetap tersimpan." };
}

// ---------- Kelola karyawan ----------
// Tabel employees hanya boleh diubah admin (aturan database admin_employees).

export type EmployeeInput = {
  email: string;
  full_name: string;
  dept_code: string;
  job_title: string;
  emp_status: "PKWTT" | "PKWT" | "INTERN";
  app_role: "admin" | "ceo" | "head" | "staff";
  ats_required: boolean;
  grade: string; // golongan jabatan (tarif dinas)
  joined_at: string; // tanggal masuk kerja (YYYY-MM-DD) atau "" bila tidak diketahui (migrasi 091, audit P-1)
};

const EMP_STATUSES = ["PKWTT", "PKWT", "INTERN"];
const APP_ROLES = ["admin", "ceo", "head", "staff"];

export async function saveEmployee(input: EmployeeInput, id: string | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };

  const email = input.email.trim().toLowerCase();
  const fullName = input.full_name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "Format email tidak valid." };
  if (!fullName) return { ok: false, message: "Nama lengkap wajib diisi." };
  if (!input.dept_code) return { ok: false, message: "Departemen wajib dipilih." };
  if (!EMP_STATUSES.includes(input.emp_status)) return { ok: false, message: "Status kerja tidak dikenal." };
  if (!APP_ROLES.includes(input.app_role)) return { ok: false, message: "Peran tidak dikenal." };
  const joinedAt = input.joined_at.trim();
  if (joinedAt && !/^\d{4}-\d{2}-\d{2}$/.test(joinedAt)) return { ok: false, message: "Tanggal masuk tidak valid." };
  if (!id && !joinedAt) return { ok: false, message: "Tanggal masuk wajib diisi untuk karyawan baru." };
  // Mencegah admin mengunci dirinya sendiri dari halaman Admin.
  if (id === me.id && input.app_role !== "admin") {
    return { ok: false, message: "Anda tidak bisa mencabut peran admin dari akun Anda sendiri." };
  }

  const row = {
    email,
    full_name: fullName,
    dept_code: input.dept_code,
    job_title: input.job_title.trim() || null,
    emp_status: input.emp_status,
    app_role: input.app_role,
    ats_required: input.ats_required,
    grade: input.grade || defaultGrade(input.app_role, input.emp_status),
    joined_at: joinedAt || null,
  };

  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("employees").update(row).eq("id", id).select("id")
    : await supabase.from("employees").insert({ ...row, is_active: true }).select("id");
  if (error) {
    return {
      ok: false,
      message:
        error.code === "23505"
          ? "Email ini sudah terdaftar untuk karyawan lain."
          : friendlySupabaseError(error, "Gagal menyimpan data karyawan."),
    };
  }
  if (!data?.length) return { ok: false, message: "Data karyawan tidak ditemukan." };

  revalidatePath("/admin");
  return { ok: true, message: id ? `Data ${fullName} disimpan.` : `${fullName} ditambahkan dan sudah bisa login.` };
}

// Nonaktifkan: tidak bisa login lagi dan tidak tampil di laporan ATS. Data lama tetap tersimpan.
export async function setEmployeeActive(id: string, active: boolean, leftAt: string | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (id === me.id && !active) return { ok: false, message: "Anda tidak bisa menonaktifkan akun Anda sendiri." };
  if (!active && leftAt && !/^\d{4}-\d{2}-\d{2}$/.test(leftAt)) return { ok: false, message: "Tanggal keluar tidak valid." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .update({ is_active: active, left_at: active ? null : leftAt })
    .eq("id", id)
    .select("full_name");
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal memperbarui status karyawan.") };
  if (!data?.length) return { ok: false, message: "Data karyawan tidak ditemukan." };

  revalidatePath("/admin");
  return {
    ok: true,
    message: active ? `${data[0].full_name} diaktifkan kembali.` : `${data[0].full_name} dinonaktifkan.`,
  };
}

// Serah terima pekerjaan terbuka ke karyawan lain (audit I-10, migrasi 084): satu transaksi di database.
export async function handoverWork(fromId: string, toId: string, parts: string[]): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!toId) return { ok: false, message: "Pilih penerima." };
  if (fromId === toId) return { ok: false, message: "Pilih penerima yang berbeda." };
  const chosen = [...new Set(parts)].filter(isHandoverPart);
  if (chosen.length === 0) return { ok: false, message: "Centang minimal satu bagian." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("handover_work", { p_from: fromId, p_to: toId, p_parts: chosen });
  if (error) {
    return {
      ok: false,
      message:
        error.code === "PGRST202"
          ? "Jalankan dulu migrasi 084_serah_terima_karyawan.sql di Supabase."
          : friendlySupabaseError(error, "Gagal memindahkan pekerjaan."),
    };
  }
  for (const path of ["/admin", "/tugas", "/penjualan", "/projects", "/kpi", "/program", "/kalender", "/pengajuan", "/tanggung-jawab"]) {
    revalidatePath(path, "layout");
  }
  return { ok: true, message: `Dipindahkan: ${handoverSummary((data ?? {}) as Record<string, number>)}.` };
}

// Simpan tarif & parameter perjalanan dinas (tab Admin > Tarif dinas).
export async function saveTravelRates(rates: TravelRate[], params: TravelParams): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  const amounts = rates.flatMap((r) => [r.daily, r.hotel, r.local_transport, r.representation]);
  if (amounts.some((n) => !Number.isSafeInteger(n) || n < 0)) return { ok: false, message: "Tarif tidak boleh negatif." };
  if (TRAVEL_PARAM_KEYS.some((k) => !Number.isFinite(params[k]) || params[k] < 0)) {
    return { ok: false, message: "Parameter tidak boleh negatif." };
  }

  const supabase = await createClient();
  for (const r of rates) {
    const { error } = await supabase
      .from("travel_rates")
      .update({ daily: r.daily, hotel: r.hotel, local_transport: r.local_transport, representation: r.representation })
      .eq("grade", r.grade);
    if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menyimpan tarif dinas.") };
  }
  for (const k of TRAVEL_PARAM_KEYS) {
    const { error } = await supabase.from("travel_params").update({ value: params[k] }).eq("key", k);
    if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menyimpan parameter dinas.") };
  }
  revalidatePath("/admin");
  return { ok: true, message: "Tarif dinas disimpan." };
}

// Simpan gaji bulanan satu karyawan (tab Admin > Gaji). salary null/0 = hapus.
// Gaji hanya bisa dibaca pemiliknya dan admin (RLS migrasi 038).
export async function saveSalary(employeeId: string, salary: number | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (salary !== null && (!Number.isSafeInteger(salary) || salary < 0)) {
    return { ok: false, message: "Gaji tidak valid." };
  }

  const supabase = await createClient();
  const { error } = salary
    ? await supabase
        .from("employee_salaries")
        .upsert({ employee_id: employeeId, monthly_salary: salary, updated_by: me.id, updated_at: new Date().toISOString() })
    : await supabase.from("employee_salaries").delete().eq("employee_id", employeeId);
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menyimpan gaji.") };

  revalidatePath("/admin");
  revalidatePath("/log-kerja");
  return { ok: true, message: salary ? "Gaji disimpan." : "Gaji dihapus." };
}

// ---------- Rekap gaji: potongan/tambahan & slip (migrasi 039) ----------

const IMPORTED_PERIOD_MSG =
  "Periode ini hasil impor dari Excel Remunerasi; angkanya tidak bisa diubah, diterbitkan ulang, atau ditarik dari aplikasi.";

// Periode yang slipnya hasil impor Excel (data.source = 'import') dikunci dari aplikasi.
// Mengembalikan pesan penolakan, atau null bila boleh diubah. Gagal memeriksa = ditolak (audit S-7):
// pengaman ini tidak boleh terbuka hanya karena query-nya gagal.
async function importedPeriodBlock(
  supabase: Awaited<ReturnType<typeof createClient>>,
  periodMonth: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("payroll_slips")
    .select("employee_id")
    .eq("period_month", periodMonth)
    .eq("data->>source", "import")
    .limit(1);
  if (error) return friendlySupabaseError(error, "Gagal memeriksa status periode impor. Silakan coba lagi.");
  return (data ?? []).length > 0 ? IMPORTED_PERIOD_MSG : null;
}

// Pastikan baris periods(period_month) sudah ada (dengan locked_at = null) sebelum menulis catatan/penyesuaian
// pada periode berjalan yang belum ditutup agar foreign key tidak ditolak.
async function ensurePeriodRow(
  supabase: Awaited<ReturnType<typeof createClient>>,
  periodMonth: string,
): Promise<string | null> {
  const { error } = await supabase
    .from("periods")
    .upsert({ period_month: periodMonth }, { onConflict: "period_month", ignoreDuplicates: true });
  return error ? friendlySupabaseError(error, "Gagal menyiapkan periode.") : null;
}

export type AdjustmentInput = {
  employeeId: string;
  periodMonth: string;
  kind: AdjustmentKind;
  label: string;
  amount: number;
  note: string;
};

export async function addPayrollAdjustment(input: AdjustmentInput): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!PERIOD_RE.test(input.periodMonth)) return { ok: false, message: "Periode tidak valid." };
  if (input.kind !== "deduction" && input.kind !== "addition") return { ok: false, message: "Jenis tidak valid." };
  const label = input.label.trim();
  if (!label || label.length > 80) return { ok: false, message: "Nama potongan/tambahan wajib diisi (maks. 80 huruf)." };
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) return { ok: false, message: "Jumlah harus lebih dari 0." };
  const note = input.note.trim().slice(0, 300) || null;

  const supabase = await createClient();
  const blocked = await importedPeriodBlock(supabase, input.periodMonth);
  if (blocked) return { ok: false, message: blocked };
  const periodErr = await ensurePeriodRow(supabase, input.periodMonth);
  if (periodErr) return { ok: false, message: periodErr };
  const { error } = await supabase.from("payroll_adjustments").insert({
    employee_id: input.employeeId,
    period_month: input.periodMonth,
    kind: input.kind,
    label,
    amount: input.amount,
    note,
    created_by: me.id,
  });
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menyimpan potongan/tambahan.") };

  revalidatePath("/admin");
  revalidatePath("/review-gaji");
  return { ok: true, message: `${ADJUSTMENT_LABEL[input.kind]} disimpan.` };
}

export async function deletePayrollAdjustment(id: number): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };

  const supabase = await createClient();
  const { error } = await supabase.from("payroll_adjustments").delete().eq("id", id);
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menghapus potongan/tambahan.") };

  revalidatePath("/admin");
  revalidatePath("/review-gaji");
  return { ok: true, message: "Dihapus." };
}

// Terbitkan (atau terbitkan ulang) slip semua karyawan yang sudah bisa dihitung di periode ini.
// Angka dihitung ulang di server dari data terbaru, lalu disalin beku ke payroll_slips.
export async function publishPayslips(periodMonth: string): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!PERIOD_RE.test(periodMonth)) return { ok: false, message: "Periode tidak valid." };

  const supabase = await createClient();
  const blocked = await importedPeriodBlock(supabase, periodMonth);
  if (blocked) return { ok: false, message: blocked };
  const { rows, error: loadError, adjustmentsReady, isDraftPeriod } = await loadPayroll(supabase, periodMonth);
  if (loadError) return { ok: false, message: loadError };
  if (!adjustmentsReady) return { ok: false, message: "Jalankan dulu migrasi 039_potongan_dan_slip_gaji.sql di Supabase." };
  if (isDraftPeriod) {
    return { ok: false, message: "Periode ATS belum ditutup. Tutup periode dulu di tab Periode ATS sebelum menerbitkan slip." };
  }

  const now = new Date().toISOString();
  const slips = rows.flatMap((r) => {
    const data = slipOf(r, periodMonth);
    return data
      ? [{ employee_id: r.employeeId, period_month: periodMonth, data, net: data.net, published_by: me.id, published_at: now }]
      : [];
  });
  if (slips.length === 0) return { ok: false, message: "Belum ada slip yang bisa diterbitkan (gaji belum diisi)." };

  const { error } = await supabase.from("payroll_slips").upsert(slips);
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menerbitkan slip gaji.") };
  // Komisi yang ikut slip: klaimnya menjadi Ditransfer lewat slip gaji periode ini (audit I-12, migrasi 083).
  const commissionIds = commissionIdsOf(slips.map((x) => x.data));
  let commissionNote = "";
  if (commissionIds.length) {
    const { data: settled, error: commError } = await supabase.rpc("settle_payroll_commissions", {
      p_period: periodMonth,
      p_ids: commissionIds,
    });
    commissionNote = commError
      ? ` Slip terbit, tetapi status klaim komisi gagal diperbarui (${friendlySupabaseError(commError, "kendala sistem")}). Terbitkan ulang untuk mencoba lagi.`
      : settled
        ? ` ${settled} klaim komisi dibayar lewat slip ini.`
        : "";
  }
  // Slip yang sudah terbit untuk orang yang kini tidak ikut dihitung (mis. sudah nonaktif, gaji dihapus)
  // TIDAK dihapus: slip itu dokumen resmi yang mungkin sudah dicetak dan diverifikasi lewat QR (audit K-3).
  // Bila memang harus dibatalkan, admin memakai "Tarik semua slip" lalu terbitkan ulang.
  const ids = slips.map((s) => s.employee_id);
  const { count: kept } = await supabase
    .from("payroll_slips")
    .select("employee_id", { count: "exact", head: true })
    .eq("period_month", periodMonth)
    .not("employee_id", "in", `(${ids.join(",")})`);

  revalidatePath("/admin");
  revalidatePath("/log-kerja");
  revalidatePath("/pengajuan", "layout");
  const skipped = rows.length - slips.length;
  return {
    ok: true,
    message:
      `${slips.length} slip diterbitkan.` +
      (skipped ? ` ${skipped} karyawan dilewati (gaji belum diisi / belum dihitung).` : "") +
      (kept ? ` ${kept} slip lama milik karyawan yang kini tidak dihitung dibiarkan apa adanya.` : "") +
      commissionNote,
  };
}

// Tarik semua slip periode ini: karyawan tidak lagi bisa melihatnya. Potongan/tambahan tidak ikut terhapus.
export async function unpublishPayslips(periodMonth: string): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!PERIOD_RE.test(periodMonth)) return { ok: false, message: "Periode tidak valid." };

  const supabase = await createClient();
  const blocked = await importedPeriodBlock(supabase, periodMonth);
  if (blocked) return { ok: false, message: blocked };
  const { error } = await supabase.from("payroll_slips").delete().eq("period_month", periodMonth);
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menarik slip gaji.") };
  // Komisi yang dibayar lewat slip periode ini kembali menunggu slip (audit I-12). Sebelum migrasi 083 = dilewati.
  const { data: released, error: relError } = await supabase.rpc("release_payroll_commissions", { p_period: periodMonth });
  const relNote = relError
    ? relError.code === "PGRST202"
      ? ""
      : ` Status klaim komisi gagal dikembalikan (${friendlySupabaseError(relError, "kendala sistem")}).`
    : released
      ? ` ${released} klaim komisi kembali menunggu slip.`
      : "";

  revalidatePath("/admin");
  revalidatePath("/log-kerja");
  revalidatePath("/review-gaji");
  return { ok: true, message: "Slip ditarik. Karyawan tidak lagi bisa melihatnya." + relNote };
}

// ---------- Review gaji HR & kode akses CEO (migrasi 126) ----------

export async function saveHrPayrollNote(input: {
  employeeId: string;
  periodMonth: string;
  note: string;
}): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!PERIOD_RE.test(input.periodMonth)) return { ok: false, message: "Periode tidak valid." };
  const hrNote = input.note.trim().slice(0, 2000) || null;

  const supabase = await createClient();
  const periodErr = await ensurePeriodRow(supabase, input.periodMonth);
  if (periodErr) return { ok: false, message: periodErr };
  const { error } = await supabase.from("payroll_review_notes").upsert(
    {
      period_month: input.periodMonth,
      employee_id: input.employeeId,
      hr_note: hrNote,
      hr_updated_by: me.id,
      hr_updated_at: new Date().toISOString(),
    },
    { onConflict: "period_month,employee_id" },
  );
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menyimpan catatan HR.") };

  revalidatePath("/admin");
  revalidatePath("/review-gaji");
  return { ok: true, message: hrNote ? "Catatan HR disimpan." : "Catatan HR dikosongkan." };
}

export async function saveHrPeriodSummary(input: {
  periodMonth: string;
  summary: string;
}): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!PERIOD_RE.test(input.periodMonth)) return { ok: false, message: "Periode tidak valid." };
  const hrSummary = input.summary.trim().slice(0, 3000) || null;

  const supabase = await createClient();
  const periodErr = await ensurePeriodRow(supabase, input.periodMonth);
  if (periodErr) return { ok: false, message: periodErr };
  const { error } = await supabase.from("payroll_period_reviews").upsert(
    {
      period_month: input.periodMonth,
      hr_summary: hrSummary,
      hr_updated_by: me.id,
      hr_updated_at: new Date().toISOString(),
    },
    { onConflict: "period_month" },
  );
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal menyimpan catatan umum HR.") };

  revalidatePath("/admin");
  revalidatePath("/review-gaji");
  return { ok: true, message: hrSummary ? "Catatan umum HR disimpan." : "Catatan umum HR dikosongkan." };
}

export async function createPayrollAccessCode(input: {
  label: string;
  expiresOn: string | null;
  accessMode: "read_only" | "review";
}): Promise<Result & { code?: string }> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  const label = input.label.trim();
  if (!label || label.length > 80) return { ok: false, message: "Isi label kode akses (maks. 80 huruf)." };
  const expiresOn = input.expiresOn?.trim() || null;
  const accessMode = input.accessMode === "read_only" ? "read_only" : "review";

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_payroll_access_code", {
    p_label: label,
    p_expires: expiresOn,
    p_mode: accessMode,
  });
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal membuat kode akses.") };

  revalidatePath("/admin");
  return { ok: true, message: "Kode akses berhasil dibuat. Salin sekarang karena tidak tampil lagi.", code: String(data) };
}

export async function revokePayrollAccessCode(id: string): Promise<Result> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_payroll_access_code", { p_id: id });
  if (error) return { ok: false, message: friendlySupabaseError(error, "Gagal mencabut kode akses.") };

  revalidatePath("/admin");
  revalidatePath("/review-gaji");
  return { ok: true, message: "Kode akses dicabut." };
}
