import { redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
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
  const employee = await getCurrentEmployee();
  if (!employee) redirect("/akses-ditolak");

  const supabase = await createClient();
  const activeTimer = await loadActiveWorkTimer(supabase, employee.id);
  const today = todayJakarta();

  return (
    <WorkTimerProvider initialTimer={activeTimer} employeeId={employee.id} today={today}>
      <AppShell
        fullName={employee.full_name}
        role={employee.app_role}
        isAdmin={employee.app_role === "admin"}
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
