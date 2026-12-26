import type { Metadata } from "next";
import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { LeaveEventRow, LeaveRequestRow } from "@/lib/leave";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { MODULE_ATTACHMENT_COLUMNS, groupAttachmentsByRecord } from "@/lib/module-attachments-server";
import LeaveWorkspace, { type LeaveEmployeeLite, type LeaveQuotaRow } from "./LeaveWorkspace";

export const metadata: Metadata = { title: "Cuti & Izin - Crustea Portal" };

type SearchParams = Promise<{ tab?: string; id?: string }>;

export default async function CutiLemburPage({ searchParams }: { searchParams: SearchParams }) {
  const supabase = await createClient();
  const today = todayJakarta();
  const currentYear = Number(today.slice(0, 4));
  const sp = await searchParams;

  // Muat seluruh data (termasuk cek karyawan & lampiran cuti) paralel dalam satu Promise.all
  // agar memangkas 2 ronde antrean (~400 ms latensi Sydney).
  const [meRes, reqRes, evRes, quotaRes, empRes, holRes, attRes] = await Promise.all([
    getCurrentEmployee(),
    supabase
      .from("leave_requests")
      .select(
        "id, number, employee_id, dept_code, leave_type, start_date, end_date, work_days, reason, backup_id, approver_id, status, status_since, head_decided_by, head_decided_at, hr_decided_by, hr_decided_at, decision_note, created_at, employee:employees!leave_requests_employee_id_fkey(full_name, emp_status, dept_code), backup:employees!leave_requests_backup_id_fkey(full_name), approver:employees!leave_requests_approver_id_fkey(full_name)",
      )
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("leave_request_events")
      .select("id, leave_id, actor_id, action, note, created_at, actor:employees!leave_request_events_actor_id_fkey(full_name)")
      .order("created_at", { ascending: true })
      .limit(1000),
    supabase
      .from("leave_quotas")
      .select("employee_id, year, annual_days, note")
      .eq("year", currentYear),
    supabase
      .from("employees")
      .select("id, full_name, dept_code, emp_status")
      .eq("is_active", true)
      .order("full_name"),
    supabase
      .from("holidays")
      .select("date")
      .gte("date", `${currentYear}-01-01`)
      .lte("date", `${currentYear + 1}-12-31`),
    supabase
      .from("module_attachments")
      .select(MODULE_ATTACHMENT_COLUMNS)
      .eq("module", "leave")
      .eq("purpose", "proof")
      .order("created_at"),
  ]);
  const me = meRes!;

  const migrationMissing = Boolean(
    reqRes.error &&
      (reqRes.error.code === "42P01" ||
        reqRes.error.code === "PGRST205" ||
        reqRes.error.message.includes("leave_requests")),
  );

  const requests = migrationMissing ? [] : ((reqRes.data ?? []) as unknown as LeaveRequestRow[]);
  const eventsByLeave: Record<string, LeaveEventRow[]> = {};
  if (!migrationMissing && !evRes.error) {
    for (const ev of (evRes.data ?? []) as unknown as LeaveEventRow[]) {
      (eventsByLeave[ev.leave_id] ??= []).push(ev);
    }
  }

  const requestIdSet = new Set(requests.map((r) => r.id));
  const rawAtts =
    !migrationMissing && !attRes.error
      ? ((attRes.data ?? []) as unknown as ModuleAttachmentRow[]).filter((a) => requestIdSet.has(a.record_id))
      : [];
  const attachmentsByLeave = groupAttachmentsByRecord(rawAtts);

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Pengajuan HR</p>
        <h1 className="text-2xl font-bold text-slate-900">Cuti, Izin, &amp; Sakit</h1>
        <p className="mt-1 text-sm text-slate-600">
          Ajukan cuti tahunan, sakit, atau izin lainnya. Pengajuan yang disetujui otomatis tampil di Kalender tanpa alasan pribadi.
        </p>
      </div>

      <LeaveWorkspace
        me={me}
        today={today}
        currentYear={currentYear}
        requests={requests}
        eventsByLeave={eventsByLeave}
        attachmentsByLeave={attachmentsByLeave}
        quotas={migrationMissing || quotaRes.error ? [] : ((quotaRes.data ?? []) as LeaveQuotaRow[])}
        employees={(empRes.data ?? []) as LeaveEmployeeLite[]}
        holidays={(holRes.data ?? []).map((h) => String(h.date))}
        initialTab={sp.tab}
        initialOpenId={sp.id}
        migrationMissing={migrationMissing}
      />
    </main>
  );
}
