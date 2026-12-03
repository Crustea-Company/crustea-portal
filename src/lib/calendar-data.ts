// Pemuat data Kalender. Memakai client pengguna, jadi aturan akses (RLS) tetap berlaku.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Employee } from "@/lib/auth";
import type { RequestRow } from "@/lib/requests";
import { SHIPMENT_STAGE_LABEL, type ShipmentStage } from "@/lib/shipments";
import { addDays } from "@/lib/reminder-brief";
import { formatDateTime } from "@/lib/format";
import {
  OPEN_PROGRAM,
  requestWaitingOn,
  slaDate,
  waitingOnMe,
  type FlashScope,
} from "@/lib/reminder-brief-data";
import { eventItem, isOverdue, type CalEvent, type CalItem, type CalKind, type EventVisibility } from "@/lib/calendar";

type Empty = { data: [] };
const none: Empty = { data: [] };

type TaskRow = {
  id: string;
  dept_code: string;
  title: string;
  deadline: string;
  status: string;
  task_people: { employee_id: string; role: "pic" | "support" }[];
};

type MilestoneRow = {
  id: number;
  program_id: string;
  title: string;
  due_date: string;
  done_at: string | null;
  pic_id: string | null;
  programs: { name: string; status: string } | null;
};

type ProgramRow = {
  id: string;
  name: string;
  end_date: string;
  program_people: { employee_id: string }[];
};

type ShipmentRow = {
  id: string;
  number: string | null;
  purpose: string;
  stage: ShipmentStage;
  ship_date: string | null;
  received_on: string | null;
  requested_by: string | null;
};

type HolidayRow = { date: string; name: string };

type EventRow = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  meet_url: string | null;
  note: string | null;
  visibility: EventVisibility;
  dept_code: string | null;
  created_by: string;
  creator: { full_name: string } | null;
  calendar_event_people: { employee_id: string; employees: { full_name: string } | null }[];
};

export const EVENT_SELECT =
  "id, title, starts_at, ends_at, all_day, location, meet_url, note, visibility, dept_code, created_by, " +
  "creator:employees!calendar_events_created_by_fkey(full_name), calendar_event_people(employee_id, employees(full_name))";

/** Baris acara dari database -> CalEvent (canEdit = pembuat, admin, CEO; database tetap memeriksa). */
export function toCalEvent(r: EventRow, me: Employee): CalEvent {
  return {
    id: r.id,
    title: r.title,
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    all_day: r.all_day,
    location: r.location,
    meet_url: r.meet_url,
    note: r.note,
    visibility: r.visibility,
    dept_code: r.dept_code,
    created_by: r.created_by,
    creator_name: r.creator?.full_name ?? null,
    people: r.calendar_event_people
      .map((p) => ({ id: p.employee_id, full_name: p.employees?.full_name ?? "?" }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, "id")),
    canEdit: r.created_by === me.id || me.app_role === "admin" || me.app_role === "ceo",
  };
}
type EmpLite = { id: string; dept_code: string | null };

/** Batas waktu (UTC) untuk tanggal Jakarta: awal hari 00.00 WIB. */
function jakartaStart(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 7 * 3_600_000).toISOString();
}

/**
 * Kalender terbuka untuk semua karyawan (keputusan Athar, 3 Des 2026): siapa pun boleh melihat
 * cakupan "saya", departemennya sendiri, atau "semua". Yang tetap dijaga: cakupan "saya" selalu
 * milik pemanggil, dan data yang dilindungi RLS (mis. pengajuan orang lain) tidak muncul bila tidak boleh.
 */
function effectiveScope(me: Employee, scope: FlashScope): FlashScope {
  if (scope === "all") return "all";
  if ("dept" in scope) return me.dept_code ? { dept: me.dept_code } : { mine: me.id };
  return { mine: me.id };
}

/**
 * Semua item kalender dalam rentang from..to (tanggal YYYY-MM-DD, termasuk).
 * Satu Promise.all; jenis yang tidak dipilih tidak di-query. Pengajuan hanya memuat
 * nomor + tahap, tanpa judul bebas dan tanpa rupiah (sama aturan Reminder).
 */
export async function loadCalendar(
  supabase: SupabaseClient,
  {
    me,
    today,
    from,
    to,
    scope,
    kinds,
  }: { me: Employee; today: string; from: string; to: string; scope: FlashScope; kinds: CalKind[] },
): Promise<{ items: CalItem[]; events: CalEvent[] }> {
  const eff = effectiveScope(me, scope);
  const mineId = typeof eff === "object" && "mine" in eff ? eff.mine : null;
  const deptOnly = typeof eff === "object" && "dept" in eff ? eff.dept : null;
  const want = (k: CalKind) => kinds.includes(k);

  // Daftar karyawan hanya perlu bila memfilter menurut departemen orang lain (milestone, program, pengiriman, pengajuan).
  const needEmps = deptOnly !== null && (want("milestone") || want("program") || want("shipment") || want("request"));

  const [tasksRes, msRes, progRes, reqRes, shipRes, holRes, empRes, evRes] = await Promise.all([
    want("task")
      ? supabase
          .from("tasks")
          .select("id, dept_code, title, deadline, status, task_people(employee_id, role)")
          .gte("deadline", from)
          .lte("deadline", to)
      : none,
    want("milestone")
      ? supabase
          .from("program_milestones")
          .select("id, program_id, title, due_date, done_at, pic_id, programs(name, status)")
          .gte("due_date", from)
          .lte("due_date", to)
      : none,
    want("program")
      ? supabase
          .from("programs")
          .select("id, name, end_date, program_people(employee_id)")
          .in("status", OPEN_PROGRAM)
          .gte("end_date", from)
          .lte("end_date", to)
      : none,
    want("request")
      ? supabase
          .from("requests")
          .select("id, kind, number, requester_id, dept_code, status, sla_due, assigner_id") // tanpa data/rupiah
          .not("status", "in", "(draft,completed,rejected)")
          .gte("sla_due", jakartaStart(from))
          .lt("sla_due", jakartaStart(addDays(to, 1)))
      : none,
    want("shipment")
      ? supabase
          .from("shipments")
          .select("id, number, purpose, stage, ship_date, received_on, requested_by")
          .neq("stage", "cancelled")
          .or(`and(ship_date.gte.${from},ship_date.lte.${to}),and(received_on.gte.${from},received_on.lte.${to})`)
      : none,
    want("holiday") ? supabase.from("holidays").select("date, name").gte("date", from).lte("date", to) : none,
    needEmps ? supabase.from("employees").select("id, dept_code") : none,
    // Acara yang bersinggungan dengan rentang: mulai sebelum akhir rentang, berakhir (atau mulai) sesudah awalnya.
    // Siapa boleh melihat acara mana dijaga RLS (migrasi 041).
    want("event")
      ? supabase
          .from("calendar_events")
          .select(EVENT_SELECT)
          .lt("starts_at", jakartaStart(addDays(to, 1)))
          .or(`ends_at.gte."${jakartaStart(from)}",and(ends_at.is.null,starts_at.gte."${jakartaStart(from)}")`)
          .order("starts_at")
      : none,
  ]);

  // Kegagalan satu sumber tidak boleh menjatuhkan halaman, tapi harus terlihat di log server.
  for (const [name, res] of Object.entries({ tasksRes, msRes, progRes, reqRes, shipRes, holRes, empRes, evRes })) {
    const err = (res as { error?: { message: string } | null }).error;
    if (err) console.error(`[kalender] gagal memuat ${name}: ${err.message}`);
  }

  const deptOf = new Map<string, string | null>(
    ((empRes.data ?? []) as EmpLite[]).map((e) => [e.id, e.dept_code]),
  );
  const items: CalItem[] = [];

  // ----- Tugas (tenggat) -----
  for (const t of (tasksRes.data ?? []) as unknown as TaskRow[]) {
    if (mineId && !t.task_people.some((p) => p.employee_id === mineId)) continue;
    if (deptOnly && t.dept_code !== deptOnly) continue;
    const done = t.status === "done";
    items.push({
      id: `task-${t.id}`,
      kind: "task",
      date: t.deadline,
      allDay: true,
      title: t.title,
      href: `/tugas?${new URLSearchParams({ dept: t.dept_code, sprint: "semua" })}#task-${t.id}`,
      overdue: isOverdue(t.deadline, today, done),
      done,
      dept: t.dept_code,
    });
  }

  // ----- Milestone program -----
  for (const m of (msRes.data ?? []) as unknown as MilestoneRow[]) {
    if (!m.programs || !OPEN_PROGRAM.includes(m.programs.status)) continue;
    if (mineId && m.pic_id !== mineId) continue;
    const dept = m.pic_id ? (deptOf.get(m.pic_id) ?? null) : null;
    if (deptOnly && dept !== deptOnly) continue;
    const done = m.done_at !== null;
    items.push({
      id: `ms-${m.id}`,
      kind: "milestone",
      date: m.due_date,
      allDay: true,
      title: `${m.title} (${m.programs.name})`,
      href: `/program/${m.program_id}`,
      overdue: isOverdue(m.due_date, today, done),
      done,
      dept,
    });
  }

  // ----- Program (tanggal selesai) -----
  for (const p of (progRes.data ?? []) as unknown as ProgramRow[]) {
    const members = p.program_people.map((x) => x.employee_id);
    if (mineId && !members.includes(mineId)) continue;
    const dept = members.map((id) => deptOf.get(id)).find((d) => d) ?? null;
    if (deptOnly && !members.some((id) => deptOf.get(id) === deptOnly)) continue;
    items.push({
      id: `pg-${p.id}`,
      kind: "program",
      date: p.end_date,
      allDay: true,
      title: `Selesai: ${p.name}`,
      href: `/program/${p.id}`,
      overdue: isOverdue(p.end_date, today),
      dept,
    });
  }

  // ----- Pengajuan (tenggat = batas SLA; hanya nomor + tahap) -----
  for (const r of (reqRes.data ?? []) as unknown as RequestRow[]) {
    if (!r.sla_due) continue;
    const date = slaDate(r.sla_due);
    if (date < from || date > to) continue;
    const dept = r.dept_code ?? deptOf.get(r.requester_id) ?? null;
    if (mineId && r.requester_id !== mineId && !waitingOnMe(me, r)) continue;
    if (deptOnly && dept !== deptOnly) continue;
    items.push({
      id: `req-${r.id}`,
      kind: "request",
      date,
      allDay: true,
      title: `${r.number} · ${requestWaitingOn(r)}`,
      href: `/pengajuan/${r.id}`,
      overdue: Date.parse(r.sla_due) < Date.now(), // SLA berupa waktu, bukan hanya tanggal
      dept,
    });
  }

  // ----- Pengiriman (tanggal kirim dan tanggal diterima) -----
  for (const s of (shipRes.data ?? []) as unknown as ShipmentRow[]) {
    if (mineId && s.requested_by !== mineId) continue;
    const dept = s.requested_by ? (deptOf.get(s.requested_by) ?? null) : null;
    if (deptOnly && dept !== deptOnly) continue;
    const base = [s.number, SHIPMENT_STAGE_LABEL[s.stage]].filter(Boolean).join(" · ");
    for (const [label, date] of [["Kirim", s.ship_date], ["Diterima", s.received_on]] as const) {
      if (!date || date < from || date > to) continue;
      items.push({
        id: `ship-${s.id}-${label}`,
        kind: "shipment",
        date,
        allDay: true,
        title: `${label} ${base}`,
        href: `/pengiriman/${s.id}`,
        overdue: false,
        dept,
      });
    }
  }

  // ----- Hari libur (untuk semua orang) -----
  for (const h of (holRes.data ?? []) as unknown as HolidayRow[]) {
    items.push({
      id: `hol-${h.date}`,
      kind: "holiday",
      date: h.date,
      allDay: true,
      title: h.name,
      href: "/kalender",
      overdue: false,
    });
  }

  // ----- Acara -----
  // Saya = acara untuk semua karyawan + yang saya buat/diundang; Departemen = itu + acara departemen saya;
  // Semua = semua yang boleh saya lihat.
  const events: CalEvent[] = [];
  for (const r of (evRes.data ?? []) as unknown as EventRow[]) {
    const ev = toCalEvent(r, me);
    const involved = ev.created_by === me.id || ev.people.some((p) => p.id === me.id);
    if (mineId && !(ev.visibility === "company" || involved)) continue;
    if (deptOnly && !(ev.visibility === "company" || involved || ev.dept_code === deptOnly)) continue;
    events.push(ev);
    items.push(eventItem(ev));
  }

  return { items, events };
}

/** Status langganan kalender saya (tanpa kode). ready = false bila migrasi 042 belum dijalankan. */
export type FeedStatus = { ready: boolean; active: { created_at: string; last_used_at: string | null } | null };

export async function loadFeedStatus(supabase: SupabaseClient, meId: string): Promise<FeedStatus> {
  const { data, error } = await supabase
    .from("calendar_feeds")
    .select("created_at, last_used_at")
    .eq("employee_id", meId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) return { ready: false, active: null };
  return { ready: true, active: data ?? null };
}

/** Status langganan untuk komponen CalendarFeed (tanggal sudah diformat WIB). */
export function feedView(s: FeedStatus): { ready: boolean; active: { since: string; lastUsed: string | null } | null } {
  return {
    ready: s.ready,
    active: s.active
      ? { since: formatDateTime(s.active.created_at), lastUsed: s.active.last_used_at ? formatDateTime(s.active.last_used_at) : null }
      : null,
  };
}
