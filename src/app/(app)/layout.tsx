import { redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import { canSeeAllRequests } from "@/lib/requests";
import { isFeedbackReviewer } from "@/lib/feedback";
import { pushPublicKey } from "@/lib/push";

// Semua halaman di dalam folder (app) hanya untuk karyawan aktif.
export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const employee = await getCurrentEmployee();
  if (!employee) redirect("/akses-ditolak");

  return (
    <AppShell
      fullName={employee.full_name}
      role={employee.app_role}
      isAdmin={employee.app_role === "admin"}
      canSeeReview={canSeeAllRequests(employee)}
      canReviewFeedback={isFeedbackReviewer(employee)}
      pushKey={pushPublicKey()}
    >
      {children}
    </AppShell>
  );
}
