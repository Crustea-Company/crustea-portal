import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentEmployee, type Employee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatDate, formatNumber, todayJakarta } from "@/lib/format";
import {
  formatHours,
  formatPercent,
  monthlyExpectedHours,
  periodLabel,
  periodLabelWithRange,
  periodOf,
  weekRange,
  weeklyHours,
} from "@/lib/ats";
import { TASK_SELECT, type Task } from "@/lib/tasks";
import CollapsibleSection from "@/components/CollapsibleSection";

export const metadata: Metadata = { title: "Dashboard Tim - Crustea Portal" };

type DashEmployee = Pick<Employee, "id" | "full_name" | "dept_code" | "emp_status" | "app_role">;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rawDept = typeof sp.dept === "string" ? sp.dept.trim().toUpperCase() : "";
  const supabase = await createClient();
  const today = todayJakarta();
  const week = weekRange(today);
  const currentPeriod = periodOf(today);
  const weekCrossesPeriod = periodOf(week.start) !== periodOf(week.end);

  // Jalankan cek karyawan bersamaan dengan seluruh query utama (hemat ~200 ms latensi Sydney);
  // penyaringan daftar karyawan ATS menurut peran dilakukan setelahnya di memori.
  const [
    meRes,
    tasksRes,
    departmentsRes,
    employeesRes,
    periodLogsRes,
    weekLogsRes,
    lockedRes,
  ] = await Promise.all([
    getCurrentEmployee(),
    fetchAll<Task>(() => supabase.from("tasks").select(TASK_SELECT).neq("status", "done").order("id")),
    supabase.from("departments").select("code, name").order("code"),
    supabase
      .from("employees")
      .select("id, full_name, dept_code, emp_status, app_role")
      .eq("is_active", true)
      .eq("ats_required", true)
      .order("full_name"),
    fetchAll<{ employee_id: string; minutes: number }>(() =>
      supabase.from("work_logs").select("employee_id, minutes").eq("period_month", currentPeriod),
    ),
    fetchAll<{ employee_id: string; minutes: number }>(() =>
      supabase
        .from("work_logs")
        .select("employee_id, minutes")
        .gte("log_date", week.start)
        .lte("log_date", week.end),
    ),
    supabase
      .from("periods")
      .select("period_month")
      .not("locked_at", "is", null)
      .order("period_month", { ascending: false })
      .limit(1),
  ]);
  const me = meRes!;
  // Hak akses ATS (sama dengan aturan database): admin & CEO semua karyawan,
  // head karyawan departemennya, lainnya hanya diri sendiri.
  const scopedEmployees = ((employeesRes.data ?? []) as DashEmployee[]).filter((e) => {
    if (me.app_role === "head") return e.dept_code === (me.dept_code ?? "");
    if (me.app_role === "staff") return e.id === me.id;
    return true;
  });

  const lastLocked = (lockedRes.data?.[0]?.period_month as string | undefined) ?? null;
  const snapshotsRes = lastLocked
    ? await supabase
        .from("period_snapshots")
        .select("employee_id, achievement")
        .eq("period_month", lastLocked)
    : { data: [], error: null };

  const error =
    tasksRes.error ??
    departmentsRes.error ??
    employeesRes.error ??
    periodLogsRes.error ??
    weekLogsRes.error ??
    lockedRes.error ??
    snapshotsRes.error;
  if (error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat dashboard: {error.message}
        </p>
      </main>
    );
  }

  const allDepts = (departmentsRes.data ?? []).map((d) => ({ code: d.code as string, name: d.name as string }));
  const selectedDept = rawDept && allDepts.some((d) => d.code === rawDept) ? rawDept : "";

  // ---------- Tugas per departemen ----------
  // Terlambat = deadline sebelum hari ini; jatuh tempo minggu ini = deadline hari ini s.d. Minggu.
  const taskRows = allDepts
    .filter((d) => !selectedDept || d.code === selectedDept)
    .map((d) => {
      const open = tasksRes.data.filter((t) => t.dept_code === d.code);
      return {
        code: d.code,
        name: d.name,
        overdue: open.filter((t) => t.deadline && t.deadline < today).length,
        dueThisWeek: open.filter((t) => t.deadline && t.deadline >= today && t.deadline <= week.end).length,
      };
    });
  const totalOverdue = taskRows.reduce((t, r) => t + r.overdue, 0);
  const totalDue = taskRows.reduce((t, r) => t + r.dueThisWeek, 0);

  // ---------- ATS per karyawan ----------
  const sumBy = (rows: { employee_id: string; minutes: number }[]) => {
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.employee_id, (map.get(r.employee_id) ?? 0) + r.minutes);
    return map;
  };
  const periodMinutes = sumBy(periodLogsRes.data);
  const weekMinutes = sumBy(weekLogsRes.data);
  const lastAchievement = new Map(
    (snapshotsRes.data ?? []).map((s) => [s.employee_id as string, Number(s.achievement)]),
  );

  const employees = scopedEmployees;
  const atsRows = employees.map((e) => {
    const minutes = periodMinutes.get(e.id) ?? 0;
    return {
      ...e,
      achievement: minutes / (monthlyExpectedHours(e.emp_status) * 60),
      periodMinutes: minutes,
      weekMinutes: weekMinutes.get(e.id) ?? 0,
      last: lastAchievement.get(e.id),
    };
  });
  const atsByDept = allDepts
    .filter((d) => !selectedDept || d.code === selectedDept)
    .map((d) => ({ code: d.code, name: d.name, rows: atsRows.filter((r) => r.dept_code === d.code) }))
    .filter((g) => g.rows.length > 0);

  const canOpenLogs = me.app_role === "admin";
  const atsScope = selectedDept
    ? `Departemen ${selectedDept}`
    : me.app_role === "admin" || me.app_role === "ceo"
      ? "Semua karyawan"
      : me.app_role === "head"
        ? `Departemen ${me.dept_code}`
        : "Anda";

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-6">
      <div className="flex flex-col gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard Tim</h1>
          <p className="text-sm text-slate-600">
            Minggu ini: {formatDate(week.start)} - {formatDate(week.end)}
          </p>
        </div>
        {allDepts.length > 1 && (
          <nav aria-label="Filter departemen" className="flex flex-wrap items-center gap-1.5 text-xs">
            <Link
              href="/dashboard"
              className={`rounded-full border px-3 py-1 font-medium transition ${
                !selectedDept
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              Semua departemen
            </Link>
            {allDepts.map((d) => (
              <Link
                key={d.code}
                href={`/dashboard?dept=${encodeURIComponent(d.code)}`}
                title={d.name}
                className={`rounded-full border px-3 py-1 font-medium transition ${
                  selectedDept === d.code
                    ? "border-brand-700 bg-brand-700 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {d.code}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <CollapsibleSection
        title="Tugas per departemen"
        summary={`${formatNumber(totalOverdue)} terlambat · ${formatNumber(totalDue)} minggu ini`}
      >
        <div className="mb-3 grid grid-cols-2 gap-2.5">
          <div className="flex items-baseline justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 sm:block sm:py-3">
            <p className="text-xs font-medium text-red-800 sm:text-sm">Terlambat</p>
            <p className="text-xl font-bold tabular-nums text-red-700 sm:mt-0.5 sm:text-2xl">{formatNumber(totalOverdue)}</p>
          </div>
          <div className="flex items-baseline justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 sm:block sm:py-3">
            <p className="text-xs font-medium text-amber-800 sm:text-sm">
              <span className="sm:hidden">Minggu ini</span>
              <span className="hidden sm:inline">Jatuh tempo minggu ini</span>
            </p>
            <p className="text-xl font-bold tabular-nums text-amber-700 sm:mt-0.5 sm:text-2xl">{formatNumber(totalDue)}</p>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Departemen</th>
                <th className="px-3 py-2 text-right font-medium">Terlambat</th>
                <th className="px-3 py-2 text-right font-medium">Minggu ini</th>
              </tr>
            </thead>
            <tbody>
              {taskRows.map((r) => (
                <tr key={r.code} className="border-t border-slate-100">
                  <td className="px-3 py-2">
                    <Link
                      href={`/tugas?${new URLSearchParams({ dept: r.code, sprint: "semua" })}`}
                      className="font-medium text-slate-900 hover:text-brand-700"
                    >
                      {r.code}
                    </Link>{" "}
                    <span className="hidden text-slate-500 sm:inline">{r.name}</span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.overdue > 0 ? (
                      <Link
                        href={`/tugas?${new URLSearchParams({ dept: r.code, sprint: "semua", terlambat: "1" })}`}
                        className="font-semibold text-red-700 underline underline-offset-2"
                      >
                        {formatNumber(r.overdue)}
                      </Link>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.dueThisWeek > 0 ? (
                      <span className="font-semibold text-amber-700">{formatNumber(r.dueThisWeek)}</span>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title="Ketercapaian ATS"
        summary={`${atsScope} · ${periodLabelWithRange(currentPeriod)}`}
      >
        {weekCrossesPeriod ? (
          <details className="group/note mb-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <summary className="flex cursor-pointer select-none list-none items-center justify-between gap-2 font-medium text-slate-700 [&::-webkit-details-marker]:hidden">
              <span>Info peralihan periode &amp; karyawan wajib ATS</span>
              <span className="shrink-0 text-[11px] text-brand-700 group-open/note:hidden">Lihat</span>
              <span className="hidden shrink-0 text-[11px] text-slate-500 group-open/note:inline">Tutup</span>
            </summary>
            <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-2 leading-relaxed">
              <p>
                <span className="font-semibold text-slate-800">Peralihan periode:</span> Rentang minggu ini (
                {formatDate(week.start)} – {formatDate(week.end)}) melintasi tgl 28; jam kerja sebelum tgl 29 masuk ke
                periode sebelumnya.
              </p>
              <p>Daftar ini hanya menampilkan karyawan yang wajib mengisi ATS.</p>
            </div>
          </details>
        ) : (
          <p className="mb-3 text-xs text-slate-500">Hanya menampilkan karyawan yang wajib mengisi ATS.</p>
        )}
        {atsByDept.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Tidak ada karyawan wajib ATS yang bisa Anda lihat.
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            {atsByDept.map((g) => (
              <div key={g.code}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {g.code} · {g.name}
                </h3>
                <ul className="flex flex-col gap-2">
                  {g.rows.map((r) => (
                    <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        {canOpenLogs ? (
                          <Link
                            href={`/log-kerja?karyawan=${r.id}`}
                            className="font-medium text-slate-900 hover:text-brand-700 hover:underline"
                          >
                            {r.full_name}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-900">{r.full_name}</span>
                        )}
                        <span
                          className={`text-lg font-bold ${r.achievement >= 1 ? "text-brand-700" : "text-slate-900"}`}
                        >
                          {formatPercent(r.achievement)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${r.achievement >= 1 ? "bg-brand-600" : "bg-brand-400"}`}
                          style={{ width: `${Math.min(r.achievement, 1) * 100}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-600">
                        <span>{r.emp_status}</span>
                        <span>
                          Periode: {formatHours(r.periodMinutes)} / {monthlyExpectedHours(r.emp_status)} jam
                        </span>
                        <span>
                          Minggu ini: {formatHours(r.weekMinutes)} / {weeklyHours(r.emp_status)} jam
                        </span>
                        {lastLocked && (
                          <span>
                            {periodLabel(lastLocked)}: {r.last == null ? "-" : formatPercent(r.last)}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </CollapsibleSection>
    </main>
  );
}
