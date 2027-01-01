import Link from "next/link";
import type { Employee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { weekRange } from "@/lib/ats";
import type { TaskStatus } from "@/lib/tasks";
import AttentionTabs from "./AttentionTabs";
import CollapsibleCard from "@/components/CollapsibleCard";
import CollapsibleSection from "@/components/CollapsibleSection";
import { KIND_LABEL, isArchived, isOverdue, requestActionFor, statusLabel, type RequestRow } from "@/lib/requests";
import { getCachedDueTasks, getCachedOpenRequests, homeDueTaskBound } from "@/lib/home-queries";
import { LEAVE_TYPE_LABEL, leaveActionFor, type LeaveType } from "@/lib/leave";
import {
  DATA_PLAN_PAYERS,
  dataPlanAlertOf,
  shouldSeeDataPlanAlert,
  shouldSeeWarrantyAlert,
  warrantyAlertOf,
  type DataPlanPayer,
} from "@/lib/asset-iot";
import {
  TICKET_PRIORITIES,
  ticketActionFor,
  ticketSlaAlertOf,
  type TicketLevel,
  type TicketPriority,
  type TicketSlaCategory,
  type TicketStatus,
  type WarrantyDecision,
} from "@/lib/after-sales";
import {
  assetItems,
  byWaitingLongest,
  feedbackItems,
  leadItems,
  projectIncomeItems,
  queuesFor,
  shipmentItems,
  type AssetLite,
  type AttentionItem,
  type FeedbackLite,
  type LeadLite,
  type ProjectLite,
  type ShipmentLite,
} from "@/lib/attention";

const LIMIT = 5;
const WAITING_LIMIT = 8;

// Hindari pengulangan judul bila kategori & deskripsi sama persis (mis. "BPJS Ketenagakerjaan: BPJS Ketenagakerjaan").
function dedupeRequestTitle(title: string): string {
  const idx = title.indexOf(":");
  if (idx === -1) return title;
  const left = title.slice(0, idx).trim();
  const right = title.slice(idx + 1).trim();
  return left && left.toLowerCase() === right.toLowerCase() ? left : title;
}

type MyTask = { id: string; code: string | null; dept_code: string; title: string; status: TaskStatus; deadline: string };

// "Perlu perhatian saya" di Beranda: tugas saya yang terlambat / jatuh tempo minggu ini,
// semua antrian yang menunggu tindakan saya (pengajuan, ongkir, usul hapus aset, masukan, langkah lead, dana masuk proyek;
// aturannya di src/lib/requests.ts dan src/lib/attention.ts), dan pengajuan saya yang masih berjalan.
export default async function AttentionPanel({ me, today }: { me: Employee; today: string }) {
  const supabase = await createClient();
  const week = weekRange(today);

  const q = queuesFor(me);
  const none = Promise.resolve({ data: [] as unknown[], error: null });
  const [{ data: dueTaskRows }, { data: requestRows }, ship, asset, fb, lead, proj, leaveRes, iotPlanRes, warrantyRes, ticketRes] = await Promise.all([
    // Berbagi query tasks & requests dengan ReminderBrief dalam 1 request halaman (React cache).
    getCachedDueTasks(homeDueTaskBound(today)),
    getCachedOpenRequests(),
    q.shipments
      ? supabase.from("shipments").select("id, number, purpose, stage_since, receiver_name, paid_by").eq("stage", "requested").order("stage_since").limit(50)
      : none,
    q.assets
      ? supabase.from("assets").select("id, code, name, status_since, disposal_ceo_at, disposal_fa_at").eq("status", "disposal_proposed").limit(50)
      : none,
    q.feedback
      ? supabase.from("feedback_items").select("id, number, category, status_since").eq("status", "new").order("status_since").limit(50)
      : none,
    q.leadStages.length
      ? supabase.from("sales_leads").select("id, number, customer, stage, stage_since").in("stage", q.leadStages).order("stage_since").limit(50)
      : none,
    q.projects
      ? supabase
          .from("aqua_projects")
          .select("id, number, name, type, stage_since, revenues(id), capital:project_transactions(id)")
          .eq("stage", "execution")
          .eq("capital.kind", "capital_in")
          .order("stage_since")
          .limit(50)
      : none,
    supabase
      .from("leave_requests")
      .select("id, number, employee_id, dept_code, leave_type, start_date, end_date, work_days, approver_id, status, status_since, employee:employees!leave_requests_employee_id_fkey(full_name)")
      .in("status", ["submitted", "head_approved"])
      .order("status_since")
      .limit(50),
    // Paket C (migrasi 111): pengingat paket data IoT H-7 / H-2 / habis.
    supabase
      .from("assets")
      .select("id, code, name, location, data_plan_expires_on, data_plan_payer")
      .neq("status", "disposed")
      .not("data_plan_expires_on", "is", null)
      .order("data_plan_expires_on")
      .limit(50),
    // Migrasi 124: pengingat masa garansi perangkat H-14 / H-7 / habis.
    shouldSeeWarrantyAlert(me)
      ? supabase
          .from("assets")
          .select("id, code, name, location, warranty_expires_on, vendor_name")
          .neq("status", "disposed")
          .not("warranty_expires_on", "is", null)
          .order("warranty_expires_on")
          .limit(50)
      : none,
    // Paket D (migrasi 111 & 124): tiket after sales terbuka.
    supabase
      .from("after_sales_tickets")
      .select("id, number, lead_id, opened_by, customer_name, priority, level, status, title, opened_at, sla_due_on, sla_category, warranty_decision, service_paid_at, lead:sales_leads(customer, sales_id)")
      .neq("status", "closed")
      .order("opened_at")
      .limit(50),
  ]);
  // Galat tidak boleh tampil sebagai "tidak ada yang menunggu" (audit Kelompok S).
  const queueFailed = [ship, asset, fb, lead, proj].some((r) => r.error);
  const tasks: MyTask[] = (dueTaskRows ?? [])
    .filter(
      (t) =>
        t.deadline !== null &&
        t.deadline <= week.end &&
        t.task_people.some((p) => p.employee_id === me.id && p.role === "pic"),
    )
    .map((t) => ({
      id: t.id,
      code: t.code,
      dept_code: t.dept_code,
      title: t.title,
      status: t.status,
      deadline: t.deadline as string,
    }));
  const late = tasks.filter((t) => t.deadline < today);
  const requests = (requestRows ?? []) as unknown as RequestRow[];
  const requestItems: AttentionItem[] = requests.flatMap((r) => {
    const action = requestActionFor(me, r);
    if (!action) return [];
    return [
      {
        key: `req-${r.id}`,
        href: `/pengajuan/${r.id}`,
        title: dedupeRequestTitle(r.title),
        meta: `${r.number} · ${KIND_LABEL[r.kind]}${r.requester ? ` · ${r.requester.full_name}` : ""}`,
        badge: isOverdue(r) ? `${action} · lewat SLA` : action,
        since: r.status_since,
        late: isOverdue(r),
      },
    ];
  });
  const leaveRows = leaveRes.error
    ? []
    : ((leaveRes.data ?? []) as unknown as {
        id: string;
        number: string;
        employee_id: string;
        dept_code: string | null;
        leave_type: LeaveType;
        start_date: string;
        end_date: string;
        work_days: number;
        approver_id: string | null;
        status: "submitted" | "head_approved";
        status_since: string;
        employee: { full_name: string } | null;
      }[]);
  const leaveItems: AttentionItem[] = leaveRows.flatMap((lr) => {
    const action = leaveActionFor(me, lr);
    if (!action) return [];
    return [
      {
        key: `leave-${lr.id}`,
        href: `/cuti-lembur?tab=tinjau&id=${lr.id}`,
        title: `${LEAVE_TYPE_LABEL[lr.leave_type]} (${lr.work_days} hari kerja)`,
        meta: `${lr.number}${lr.employee ? ` · ${lr.employee.full_name}` : ""}`,
        badge: action,
        since: lr.status_since,
        late: false,
      },
    ];
  });
  const iotPlanItems: AttentionItem[] = iotPlanRes.error
    ? []
    : ((iotPlanRes.data ?? []) as {
        id: string;
        code: string | null;
        name: string;
        location: string | null;
        data_plan_expires_on: string | null;
        data_plan_payer: DataPlanPayer | null;
      }[]).flatMap((a) => {
        const alert = dataPlanAlertOf(a.data_plan_expires_on, today);
        if (!alert.needsAction || !shouldSeeDataPlanAlert(me, a.data_plan_payer)) return [];
        return [
          {
            key: `iot-${a.id}`,
            href: `/aset/${a.id}`,
            title: `Perpanjang paket data: ${a.name}`,
            meta: [a.code, a.location, a.data_plan_payer ? DATA_PLAN_PAYERS[a.data_plan_payer] : null]
              .filter(Boolean)
              .join(" · "),
            badge: alert.label,
            since: `${a.data_plan_expires_on}T00:00:00Z`,
            late: alert.level === "expired" || alert.level === "h2",
          },
        ];
      });

  const warrantyItems: AttentionItem[] = warrantyRes.error
    ? []
    : ((warrantyRes.data ?? []) as {
        id: string;
        code: string | null;
        name: string;
        location: string | null;
        warranty_expires_on: string | null;
        vendor_name: string | null;
      }[]).flatMap((a) => {
        const alert = warrantyAlertOf(a.warranty_expires_on, today);
        if (!alert.needsAction) return [];
        return [
          {
            key: `war-${a.id}`,
            href: `/aset/${a.id}`,
            title: `Masa garansi: ${a.name}`,
            meta: [a.code, a.location, a.vendor_name ? `Vendor ${a.vendor_name}` : null].filter(Boolean).join(" · "),
            badge: alert.label,
            since: `${a.warranty_expires_on}T00:00:00Z`,
            late: alert.level === "expired" || alert.level === "h7",
          },
        ];
      });

  const ticketItems: AttentionItem[] = ticketRes.error
    ? []
    : ((ticketRes.data ?? []) as unknown as {
        id: string;
        number: string;
        lead_id: string | null;
        opened_by: string | null;
        customer_name?: string | null;
        priority: TicketPriority;
        level: TicketLevel;
        status: TicketStatus;
        title: string;
        opened_at: string;
        sla_due_on?: string | null;
        sla_category?: TicketSlaCategory;
        warranty_decision?: WarrantyDecision;
        service_paid_at?: string | null;
        lead: { customer: string; sales_id: string } | { customer: string; sales_id: string }[] | null;
      }[]).flatMap((t) => {
        const ld = Array.isArray(t.lead) ? t.lead[0] : t.lead;
        const action = ticketActionFor(me, {
          status: t.status,
          level: t.level,
          priority: t.priority,
          lead_sales_id: ld?.sales_id ?? null,
          opened_by: t.opened_by ?? null,
        });
        if (!action) return [];
        const slaAlert = ticketSlaAlertOf(
          {
            status: t.status,
            sla_due_on: t.sla_due_on ?? null,
            sla_category: t.sla_category ?? "non_plts",
            warranty_decision: t.warranty_decision ?? "pending",
            service_paid_at: t.service_paid_at ?? null,
          },
          today,
        );
        return [
          {
            key: `tk-${t.id}`,
            href: `/penjualan/tiket/${t.id}`,
            title: `${t.number} · ${t.title}`,
            meta: [TICKET_PRIORITIES[t.priority].label, ld?.customer || t.customer_name].filter(Boolean).join(" · "),
            badge: slaAlert.state === "overdue" ? `${action} · ${slaAlert.label}` : action,
            since: t.opened_at,
            late: t.priority === "p1" || t.level === "l3" || slaAlert.state === "overdue",
          },
        ];
      });

  const waiting = [
    ...ticketItems,
    ...warrantyItems,
    ...iotPlanItems,
    ...requestItems,
    ...leaveItems,
    ...byWaitingLongest([
      ...shipmentItems(me, (ship.data ?? []) as ShipmentLite[]),
      ...assetItems(me, (asset.data ?? []) as AssetLite[]),
      ...feedbackItems(me, (fb.data ?? []) as FeedbackLite[]),
      ...leadItems(me, (lead.data ?? []) as LeadLite[]),
      ...projectIncomeItems(me, (proj.data ?? []) as unknown as ProjectLite[]),
    ]).map((i) => ({ ...i, late: i.late === true })),
  ];
  const mine = requests
    .filter((r) => r.requester_id === me.id && !isArchived(r))
    .sort((a, b) => Number(b.status === "needs_revision") - Number(a.status === "needs_revision"));

  return (
    <section className="lg:col-span-3">
      <CollapsibleSection
        title="Perlu perhatian saya"
        summary={`${tasks.length} tugas · ${waiting.length} menunggu · ${mine.length} pengajuan`}
      >
        <AttentionTabs
          tabs={[
            {
              key: "tugas",
              label: "Tugas saya",
              count: tasks.length,
              content: (
                <Card
                  title="Tugas saya"
                  sub={late.length > 0 ? `${late.length} terlambat · ${tasks.length - late.length} jatuh tempo minggu ini` : `${tasks.length} jatuh tempo minggu ini`}
                  more={{ href: "/tugas?pic=saya", label: "Semua tugas saya" }}
                  empty="Tidak ada tugas yang terlambat atau jatuh tempo minggu ini."
                  count={tasks.length}
                  plain
                >
                  <p className="text-[15px] text-slate-600 md:text-sm">
                    {tasks.length} tugas terlambat atau jatuh tempo minggu ini. Yang paling mendesak ada di Reminder di atas.
                  </p>
                </Card>
              ),
            },
            {
              key: "menunggu",
              label: "Menunggu saya",
              count: waiting.length,
              content: (
                <Card
                  title="Menunggu tindakan saya"
                  sub={`${waiting.length} hal`}
                  more={me.dept_code === "FA" || me.app_role === "ceo" ? { href: "/pengajuan/review", label: "Buka Review" } : undefined}
                  empty={queueFailed ? "Sebagian antrian gagal dimuat. Muat ulang halaman." : "Tidak ada yang menunggu tindakan Anda."}
                  count={waiting.length}
                >
                  {waiting.slice(0, WAITING_LIMIT).map((i) => (
                    <Item key={i.key} href={i.href} title={i.title} meta={i.meta} badge={i.badge} alert={i.late === true} />
                  ))}
                  {waiting.length > WAITING_LIMIT && (
                    <li className="py-2 text-[13px] text-slate-500 md:text-xs">
                      dan {waiting.length - WAITING_LIMIT} lainnya. Buka menu terkait untuk melihat semuanya.
                    </li>
                  )}
                  {queueFailed && (
                    <li className="py-2 text-[13px] text-red-700 md:text-xs">Sebagian antrian gagal dimuat; daftar ini mungkin belum lengkap.</li>
                  )}
                </Card>
              ),
            },
            {
              key: "pengajuan",
              label: "Pengajuan saya",
              count: mine.length,
              content: (
                <Card
                  title="Pengajuan saya"
                  sub={`${mine.length} sedang berjalan`}
                  more={{ href: "/pengajuan", label: "Semua pengajuan saya" }}
                  empty="Tidak ada pengajuan Anda yang sedang berjalan."
                  count={mine.length}
                >
                  {mine.slice(0, LIMIT).map((r) => (
                    <Item
                      key={r.id}
                      href={`/pengajuan/${r.id}`}
                      title={dedupeRequestTitle(r.title)}
                      meta={`${r.number} · ${KIND_LABEL[r.kind]}`}
                      badge={statusLabel(r.status, r.kind)}
                      alert={r.status === "needs_revision"}
                    />
                  ))}
                </Card>
              ),
            },
          ]}
        />
      </CollapsibleSection>
    </section>
  );
}

function Card({
  title,
  sub,
  more,
  empty,
  count,
  plain = false,
  children,
}: {
  title: string;
  sub: string;
  more?: { href: string; label: string };
  empty: string;
  count: number;
  plain?: boolean;
  children: React.ReactNode;
}) {
  return (
    <CollapsibleCard
      title={title}
      subtitle={count > 0 ? sub : undefined}
      bodyClassName="flex flex-col gap-2"
    >
      {count === 0 ? (
        <p className="py-2 text-[15px] text-slate-500 md:text-sm">{empty}</p>
      ) : plain ? (
        children
      ) : (
        <ul className="flex flex-col divide-y divide-slate-100">{children}</ul>
      )}
      {more && (
        <Link
          href={more.href}
          className="mt-1 inline-flex items-center text-[13px] font-medium text-brand-700 hover:underline md:text-xs"
        >
          {count > LIMIT ? `${more.label} (${count}) →` : `${more.label} →`}
        </Link>
      )}
    </CollapsibleCard>
  );
}

function Item({ href, title, meta, badge, alert }: { href: string; title: string; meta: string; badge: string; alert: boolean }) {
  return (
    <li>
      <Link href={href} className="-mx-2 flex flex-col gap-0.5 rounded-lg px-2 py-2 hover:bg-slate-50">
        <span className="line-clamp-2 text-[15px] font-medium text-slate-800 md:text-sm">{title}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-500 md:text-xs">
          <span>{meta}</span>
          <span className={`rounded-full px-2 py-0.5 font-medium ${alert ? "bg-red-50 text-red-700" : "bg-brand-50 text-brand-800"}`}>
            {badge}
          </span>
        </span>
      </Link>
    </li>
  );
}
