import type { Metadata } from "next";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee, type Employee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayJakarta } from "@/lib/format";
import {
  formatHours,
  formatPercent,
  periodLabel,
  periodLabelWithRange,
  periodOf,
  weekRange,
} from "@/lib/ats";
import LogForm from "./LogForm";
import LogList, { type WorkLog } from "./LogList";
import PeriodPicker from "./PeriodPicker";
import LogSummaryCards from "./LogSummaryCards";
import SalaryEstimateCard from "./SalaryEstimateCard";
import PayslipList from "./PayslipList";
import type { SlipData } from "@/lib/payroll";
import ExportPanel from "./ExportPanel";
import { exportableEmployees } from "@/lib/access";
import EmployeePicker from "./EmployeePicker";
import { loadLogChoices, EMPTY_CHOICES } from "@/lib/work-log-choices";
import { loadActivityShortcuts } from "@/lib/work-timer-server";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { MODULE_ATTACHMENT_COLUMNS, groupAttachmentsByRecord } from "@/lib/module-attachments-server";

export const metadata: Metadata = { title: "Log Kerja - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const sumMinutes = (rows: { minutes: number }[] | null) =>
  (rows ?? []).reduce((total, r) => total + r.minutes, 0);

export default async function LogKerjaPage({ searchParams }: { searchParams: SearchParams }) {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();
  const currentPeriod = periodOf(today);
  const week = weekRange(today);

  const params = await searchParams;
  const requested = typeof params.periode === "string" ? params.periode : "";
  const selectedPeriod = /^\d{4}-\d{2}-01$/.test(requested) ? requested : currentPeriod;

  // Admin boleh membuka log karyawan lain (untuk koreksi). Selain admin selalu log sendiri.
  const isAdmin = me.app_role === "admin";
  const requestedEmployee = typeof params.karyawan === "string" ? params.karyawan : "";
  let viewed: Pick<Employee, "id" | "full_name" | "emp_status" | "ats_required"> = me;
  if (isAdmin && requestedEmployee && requestedEmployee !== me.id) {
    const { data } = await supabase
      .from("employees")
      .select("id, full_name, emp_status, ats_required")
      .eq("id", requestedEmployee)
      .maybeSingle();
    if (data) viewed = data as typeof viewed;
  }
  const viewingOther = viewed.id !== me.id;

  // Dimulai bersamaan dengan permintaan log di bawah.
  const exportEmployeesPromise = exportableEmployees(me);
  // Pilihan tugas/KPI/proyek & pintasan aktivitas untuk form (hanya untuk catatan sendiri).
  const choicesPromise = viewingOther ? Promise.resolve(EMPTY_CHOICES) : loadLogChoices(supabase, me.id, me.dept_code).catch(() => EMPTY_CHOICES);
  const shortcutsPromise = viewingOther ? Promise.resolve([]) : loadActivityShortcuts(supabase, me.id).catch(() => []);

  // Batas 6 bulan terakhir untuk mendeteksi periode terbuka yang sudah punya log (periode lama
  // yang sudah ditutup otomatis tersedia dari `period_snapshots` & `periods` tanpa menyedot ribuan baris).
  const recentMonthStart = (() => {
    const d = new Date(`${currentPeriod}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 6);
    return d.toISOString().slice(0, 10);
  })();

  // Selalu batasi ke satu karyawan: admin, CEO, dan head juga boleh membaca log orang lain.
  // Lampiran log kerja ikut dimuat paralel di ronde yang sama agar tidak antre ronde ekstra (~200 ms).
  const [periodRes, weekRes, listRes, monthsRes, lockedRes, snapshotRes, salaryRes, slipsRes, attRes] = await Promise.all([
    supabase.from("work_logs").select("minutes").eq("employee_id", viewed.id).eq("period_month", currentPeriod),
    supabase
      .from("work_logs")
      .select("minutes")
      .eq("employee_id", viewed.id)
      .gte("log_date", week.start)
      .lte("log_date", week.end),
    supabase
      .from("work_logs")
      .select("id, log_date, activity, minutes, proof, is_correction, task_id, project_id, kpi_item_id, task:tasks(code, title), project:aqua_projects(number, name), kpi:kpi_items(dept_code, objective_code, item)")
      .eq("employee_id", viewed.id)
      .eq("period_month", selectedPeriod)
      .order("log_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("work_logs")
      .select("period_month")
      .eq("employee_id", viewed.id)
      .gte("period_month", recentMonthStart)
      .limit(1000),
    supabase.from("periods").select("period_month").not("locked_at", "is", null),
    supabase
      .from("period_snapshots")
      .select("period_month, emp_status, total_hours, expected_hours, achievement, source, locked_at")
      .eq("employee_id", viewed.id)
      .order("period_month", { ascending: false }),
    // Gaji hanya milik sendiri: tidak dimuat saat admin membuka log orang lain.
    viewingOther
      ? Promise.resolve({ data: null })
      : supabase.from("employee_salaries").select("monthly_salary").eq("employee_id", me.id).maybeSingle(),
    // Slip gaji yang sudah diterbitkan admin (migrasi 039), hanya milik sendiri.
    viewingOther
      ? Promise.resolve({ data: null })
      : supabase
          .from("payroll_slips")
          .select("*") // termasuk verify_code bila migrasi 040 sudah dijalankan
          .eq("employee_id", me.id)
          .order("period_month", { ascending: false }),
    supabase
      .from("module_attachments")
      .select(MODULE_ATTACHMENT_COLUMNS)
      .eq("module", "work_log")
      .eq("purpose", "proof")
      .order("created_at"),
  ]);

  const error =
    periodRes.error ?? weekRes.error ?? listRes.error ?? monthsRes.error ?? lockedRes.error ?? snapshotRes.error;
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat log kerja: {error.message}
        </p>
      </main>
    );
  }

  // Pilihan periode untuk unduhan: Jan 2025 s.d. periode berjalan, terbaru di atas.
  const exportPeriods: string[] = [];
  for (let d = new Date(`${currentPeriod}T00:00:00Z`); d >= new Date("2025-01-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1)) {
    exportPeriods.push(d.toISOString().slice(0, 10));
  }
  const logs = (listRes.data ?? []) as unknown as WorkLog[];
  const [exportEmployees, choices, shortcuts] = await Promise.all([
    exportEmployeesPromise,
    choicesPromise,
    shortcutsPromise,
  ]);
  const logIdSet = new Set(logs.map((l) => l.id));
  const rawLogAttachments = !attRes.error
    ? ((attRes.data ?? []) as unknown as ModuleAttachmentRow[]).filter((a) => logIdSet.has(a.record_id))
    : [];
  const attachmentsByLog = groupAttachmentsByRecord(rawLogAttachments);

  const lockedPeriods = new Set((lockedRes.data ?? []).map((p) => p.period_month as string));
  const periodOptions = [
    ...new Set([
      currentPeriod,
      selectedPeriod,
      ...(monthsRes.data ?? []).map((r) => r.period_month as string),
      ...(snapshotRes.data ?? []).map((s) => s.period_month as string),
      ...(viewed.ats_required ? [] : [...lockedPeriods]),
    ]),
  ].sort((a, b) => b.localeCompare(a));

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold text-slate-900">
          Log Kerja{viewingOther && <span className="text-slate-500">: {viewed.full_name}</span>}
        </h1>
        {isAdmin && (
          <EmployeePicker
            value={viewed.id}
            period={selectedPeriod}
            options={exportEmployees.map((e) => ({
              value: e.id,
              label: `${e.full_name}${e.dept_code ? ` (${e.dept_code})` : ""}${e.is_active ? "" : " - nonaktif"}`,
            }))}
          />
        )}
        {viewingOther && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Anda melihat log karyawan lain sebagai admin. Setiap perubahan wajib disertai alasan dan
            tercatat di riwayat perubahan.
          </p>
        )}
        {!viewed.ats_required && (
          <p className="text-sm text-slate-500">
            {viewingOther ? "Karyawan ini" : "Posisi Anda"} tidak wajib ATS dan tidak masuk laporan
            ketercapaian, tetapi tetap bisa mencatat.
          </p>
        )}
      </div>

      {!viewingOther && <GuideBox code="APP-01" />}

      <LogSummaryCards
        empStatus={viewed.emp_status}
        weekMinutes={sumMinutes(weekRes.data)}
        periodMinutes={sumMinutes(periodRes.data)}
        today={today}
        currentPeriod={currentPeriod}
      />

      {/* Muncul setelah ada log di periode berjalan. Galat (mis. migrasi 038 belum dijalankan) diabaikan. */}
      {!viewingOther && viewed.ats_required && salaryRes.data && sumMinutes(periodRes.data) > 0 && (
        <SalaryEstimateCard
          salary={Number(salaryRes.data.monthly_salary)}
          empStatus={viewed.emp_status}
          periodMinutes={sumMinutes(periodRes.data)}
          currentPeriod={currentPeriod}
        />
      )}

      {!viewingOther && (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 font-semibold text-slate-900">Catat pekerjaan</h2>
          <LogForm today={today} employeeId={me.id} choices={choices} shortcuts={shortcuts} />
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">{viewingOther ? "Daftar log" : "Log saya"}</h2>
          <PeriodPicker
            employeeId={viewingOther ? viewed.id : null}
            value={selectedPeriod}
            options={periodOptions.map((p) => ({ value: p, label: periodLabelWithRange(p) }))}
          />
        </div>
        <LogList
          logs={logs}
          employeeId={me.id}
          attachmentsByLog={attachmentsByLog}
          locked={lockedPeriods.has(selectedPeriod)}
          adminMode={isAdmin && (viewingOther || lockedPeriods.has(selectedPeriod))}
          today={today}
          choices={viewingOther ? undefined : choices}
        />
      </section>

      <ExportPanel
        employees={exportEmployees}
        meId={viewed.id}
        periods={exportPeriods.map((p) => ({ value: p, label: periodLabelWithRange(p) }))}
        defaultPeriod={selectedPeriod}
        today={today}
      />

      {/* Galat (mis. migrasi 039 belum dijalankan) diabaikan: bagian ini tidak tampil. */}
      {!viewingOther && (slipsRes.data ?? []).length > 0 && (
        <PayslipList
          slips={(slipsRes.data ?? []).map((s) => ({
            data: s.data as SlipData,
            publishedAt: s.published_at as string,
            verifyCode: (s.verify_code as string | null | undefined) ?? null,
          }))}
        />
      )}

      <section>
        <h2 className="mb-3 font-semibold text-slate-900">Riwayat ketercapaian (periode ditutup)</h2>
        {(snapshotRes.data ?? []).length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Belum ada periode yang ditutup.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Periode</th>
                  <th className="px-3 py-2 font-medium">Ketercapaian</th>
                  <th className="px-3 py-2 font-medium">Jam</th>
                  <th className="px-3 py-2 font-medium">Sumber</th>
                </tr>
              </thead>
              <tbody>
                {(snapshotRes.data ?? []).map((s) => (
                  <tr key={s.period_month} className="border-t border-slate-100">
                    <td className="px-3 py-2">{periodLabel(s.period_month)}</td>
                    <td className="px-3 py-2 font-semibold">{formatPercent(Number(s.achievement))}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {s.total_hours == null
                        ? "-"
                        : `${formatHours(Number(s.total_hours) * 60)} / ${formatHours(Number(s.expected_hours) * 60)}`}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {s.source === "import" ? "Data impor" : `Ditutup ${formatDate(String(s.locked_at).slice(0, 10))}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
