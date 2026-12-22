// Tampilan notifikasi yang dipakai bersama lonceng (NotificationBell) dan notifikasi perangkat (web push):
// label, kalimat, dan halaman tujuan. Murni (tanpa akses database), dites di notification-view.test.ts.
import { formatDate } from "@/lib/format";

export type NotificationKind =
  | "reminder"
  | "delegation"
  | "deadline"
  | "request"
  | "sla"
  | "sales"
  | "asset"
  | "aqua"
  | "feedback"
  | "comment"
  | "program"
  | "delivery"
  | "event"
  | "leave"
  | "mention"
  | "dm";

export type NotificationItem = {
  id: number;
  kind: NotificationKind;
  title: string;
  created_at: string;
  read_at: string | null;
  task_id: string | null;
  request_id: string | null;
  link: string | null; // halaman tujuan (penjualan, aset, acara, ...)
  task: { code: string | null; dept_code: string; deadline: string | null } | null;
  actor: { full_name: string } | null;
};

// Selisih hari antara tanggal notifikasi dibuat (WIB) dan deadline: H-3, H-2, H-1.
function daysBefore(deadline: string, createdAt: string): number {
  const created = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(createdAt));
  return Math.round((Date.parse(deadline) - Date.parse(created)) / 86_400_000);
}

const SIMPLE_LABEL: Partial<Record<NotificationKind, string>> = {
  request: "Pengajuan",
  sla: "Lewat SLA",
  sales: "Penjualan",
  asset: "Aset & stok",
  delivery: "Pengiriman",
  event: "Acara",
  aqua: "Project",
  feedback: "Masukan",
  program: "Program",
  leave: "Cuti & Izin",
  mention: "Sebutan (@)",
  dm: "Digital Marketing",
};

export function describeNotification(n: NotificationItem): { label: string; text: string } {
  const simple = SIMPLE_LABEL[n.kind];
  if (simple) return { label: simple, text: n.title };
  const code = n.task?.code ? `${n.task.code} ` : "";
  if (n.kind === "delegation") {
    return {
      label: "Delegasi",
      text: `${n.actor?.full_name ?? "Seseorang"} mendelegasikan tugas kepada Anda: ${code}${n.title}`,
    };
  }
  if (n.kind === "comment") {
    return { label: "Komentar", text: `${n.actor?.full_name ?? "Seseorang"} berkomentar di tugas Anda: ${code}${n.title}` };
  }
  if (n.kind === "deadline" && n.task?.deadline) {
    return {
      label: `Deadline H-${daysBefore(n.task.deadline, n.created_at)}`,
      text: `${code}${n.title} (deadline ${formatDate(n.task.deadline)})`,
    };
  }
  return { label: "Pengingat", text: `${code}${n.title}` };
}

// Halaman yang dibuka saat notifikasi diklik (alamat di dalam aplikasi, selalu diawali "/").
export function notificationPath(n: Pick<NotificationItem, "link" | "request_id" | "task_id" | "task">): string {
  if (n.link?.startsWith("/") && !n.link.startsWith("//")) return n.link;
  if (n.request_id) return `/pengajuan/${n.request_id}`;
  if (n.task_id && n.task) {
    const qs = new URLSearchParams({ dept: n.task.dept_code, sprint: "semua" });
    return `/tugas?${qs}#task-${n.task_id}`;
  }
  return "/";
}
