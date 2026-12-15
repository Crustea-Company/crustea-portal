import Link from "next/link";
import type { Employee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { weekRange } from "@/lib/ats";
import type { TaskStatus } from "@/lib/tasks";
import AttentionTabs from "./AttentionTabs";
import { KIND_LABEL, REQUEST_COLUMNS, isOverdue, requestActionFor, statusLabel, type RequestRow } from "@/lib/requests";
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

type MyTask = { id: string; code: string | null; dept_code: string; title: string; status: TaskStatus; deadline: string };

// "Perlu perhatian saya" di Beranda: tugas saya yang terlambat / jatuh tempo minggu ini,
// semua antrian yang menunggu tindakan saya (pengajuan, ongkir, usul hapus aset, masukan, langkah lead, dana masuk proyek;
// aturannya di src/lib/requests.ts dan src/lib/attention.ts), dan pengajuan saya yang masih berjalan.
export default async function AttentionPanel({ me, today }: { me: Employee; today: string }) {
  const supabase = await createClient();
  const week = weekRange(today);

  const q = queuesFor(me);
  const none = Promise.resolve({ data: [] as unknown[], error: null });
  const [{ data: taskRows }, { data: requestRows }, ship, asset, fb, lead, proj] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, code, dept_code, title, status, deadline, task_people!inner(employee_id, role)")
      .eq("task_people.employee_id", me.id)
      .eq("task_people.role", "pic")
      .neq("status", "done")
      .not("deadline", "is", null)
      .lte("deadline", week.end)
      .order("deadline"),
    supabase.from("requests").select(REQUEST_COLUMNS).not("status", "in", "(draft,completed,rejected)").order("status_since"),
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
  ]);
  // Galat tidak boleh tampil sebagai "tidak ada yang menunggu" (audit Kelompok S).
  const queueFailed = [ship, asset, fb, lead, proj].some((r) => r.error);
  const tasks = (taskRows ?? []) as unknown as MyTask[];
  const late = tasks.filter((t) => t.deadline < today);
  const requests = (requestRows ?? []) as unknown as RequestRow[];
  const requestItems: AttentionItem[] = requests.flatMap((r) => {
    const action = requestActionFor(me, r);
    if (!action) return [];
    return [
      {
        key: `req-${r.id}`,
        href: `/pengajuan/${r.id}`,
        title: r.title,
        meta: `${r.number} · ${KIND_LABEL[r.kind]}${r.requester ? ` · ${r.requester.full_name}` : ""}`,
        badge: isOverdue(r) ? `${action} · lewat SLA` : action,
        since: r.status_since,
        late: isOverdue(r),
      },
    ];
  });
  const waiting = [
    ...requestItems,
    ...byWaitingLongest([
      ...shipmentItems(me, (ship.data ?? []) as ShipmentLite[]),
      ...assetItems(me, (asset.data ?? []) as AssetLite[]),
      ...feedbackItems(me, (fb.data ?? []) as FeedbackLite[]),
      ...leadItems(me, (lead.data ?? []) as LeadLite[]),
      ...projectIncomeItems(me, (proj.data ?? []) as unknown as ProjectLite[]),
    ]).map((i) => ({ ...i, late: i.late === true })),
  ];
  const mine = requests
    .filter((r) => r.requester_id === me.id)
    .sort((a, b) => Number(b.status === "needs_revision") - Number(a.status === "needs_revision"));

  return (
    <section className="flex flex-col gap-3 lg:col-span-3">
      <h2 className="text-lg font-bold text-slate-900">Perlu perhatian saya</h2>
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
                    title={r.title}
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
    <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="font-semibold text-slate-900">{title}</p>
        {count > 0 && <p className="text-[13px] text-slate-500 md:text-xs">{sub}</p>}
      </div>
      {count === 0 ? (
        <p className="py-2 text-[15px] text-slate-500 md:text-sm">{empty}</p>
      ) : (
        plain ? children : <ul className="flex flex-col divide-y divide-slate-100">{children}</ul>
      )}
      {more && (
        <Link href={more.href} className="mt-auto self-start text-[13px] font-medium md:text-xs text-brand-700 hover:underline">
          {count > LIMIT ? `${more.label} (${count}) →` : `${more.label} →`}
        </Link>
      )}
    </div>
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
