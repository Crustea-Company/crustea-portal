import { redirect } from "next/navigation";
import { getActivePreviewRole, getCurrentEmployee, getRealCurrentEmployee } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import { WorkTimerProvider } from "@/components/WorkTimerProvider";
import { canSeeAllRequests } from "@/lib/requests";
import { isFeedbackReviewer } from "@/lib/feedback";
import { pushPublicKey } from "@/lib/push";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { loadActiveWorkTimer } from "@/lib/work-timer-server";

// Semua halaman di dalam folder (app) hanya untuk karyawan aktif.
export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabase = await createClient();
  // Jalankan pengecekan karyawan dan muat timer aktif secara paralel (hemat ~200 ms latensi Sydney
  // di seluruh halaman internal; RLS work_log_timers sudah membatasi ke karyawan yang login).
  const [realEmployee, employee, activePreview, rawTimer] = await Promise.all([
    getRealCurrentEmployee(),
    getCurrentEmployee(),
    getActivePreviewRole(),
    loadActiveWorkTimer(supabase),
  ]);
  if (!realEmployee || !employee) redirect("/akses-ditolak");

  const activeTimer = rawTimer && rawTimer.employee_id === employee.id ? rawTimer : null;
  const today = todayJakarta();

  return (
    <WorkTimerProvider initialTimer={activeTimer} employeeId={employee.id} today={today}>
      <AppShell
        employeeId={employee.id}
        fullName={employee.full_name}
        role={employee.app_role}
        isAdmin={employee.app_role === "admin"}
        isRealAdmin={realEmployee.app_role === "admin"}
        activePreviewKey={activePreview?.key ?? null}
        canSeeReview={canSeeAllRequests(employee)}
        canReviewFeedback={isFeedbackReviewer(employee)}
        pushKey={pushPublicKey()}
        today={today}
      >
        {children}
      </AppShell>
    </WorkTimerProvider>
  );
}
