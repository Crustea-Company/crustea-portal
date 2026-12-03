// Isi langganan kalender (.ics) dari hasil fungsi database calendar_feed_items (migrasi 042).
// Murni: data -> daftar IcsEvent. Hanya kolom yang dikirim fungsi itu (tanpa rupiah/catatan).
import { jakartaParts } from "@/lib/calendar";
import type { IcsEvent } from "@/lib/ics";

export type FeedData = {
  owner: string;
  tasks: { id: string; title: string; deadline: string; status: string; dept_code: string }[];
  milestones: { id: number; program_id: string; title: string; program: string; due_date: string; done: boolean }[];
  events: {
    id: string;
    title: string;
    starts_at: string;
    ends_at: string | null;
    all_day: boolean;
    location: string | null;
    meet_url: string | null;
    updated_at: string | null;
  }[];
  holidays: { date: string; name: string }[];
};

const UID_DOMAIN = "crustea-portal";

export function feedEvents(d: FeedData, base: string): IcsEvent[] {
  const out: IcsEvent[] = [];

  for (const t of d.tasks ?? []) {
    const done = t.status === "done";
    const url = `${base}/tugas?${new URLSearchParams({ dept: t.dept_code, sprint: "semua" })}#task-${t.id}`;
    out.push({
      uid: `task-${t.id}@${UID_DOMAIN}`,
      title: done ? `✓ ${t.title}` : `Tenggat: ${t.title}`,
      allDay: true,
      date: t.deadline,
      url,
      description: `Tugas di Crustea Portal: ${url}`,
    });
  }

  for (const m of d.milestones ?? []) {
    const url = `${base}/program/${m.program_id}`;
    out.push({
      uid: `ms-${m.id}@${UID_DOMAIN}`,
      title: `${m.done ? "✓ " : ""}Milestone: ${m.title} (${m.program})`,
      allDay: true,
      date: m.due_date,
      url,
      description: `Milestone program di Crustea Portal: ${url}`,
    });
  }

  for (const e of d.events ?? []) {
    const url = `${base}/kalender?acara=${e.id}`;
    const desc = [e.meet_url ? `Link meeting: ${e.meet_url}` : null, `Detail di Crustea Portal: ${url}`]
      .filter(Boolean)
      .join("\n");
    const common = {
      uid: `ev-${e.id}@${UID_DOMAIN}`,
      title: e.title,
      location: e.location || e.meet_url,
      url,
      description: desc,
      updated: e.updated_at,
    };
    if (e.all_day) {
      out.push({
        ...common,
        allDay: true,
        date: jakartaParts(e.starts_at).date,
        endDate: e.ends_at ? jakartaParts(e.ends_at).date : undefined,
      });
    } else {
      out.push({ ...common, allDay: false, start: e.starts_at, end: e.ends_at });
    }
  }

  for (const h of d.holidays ?? []) {
    out.push({ uid: `hol-${h.date}@${UID_DOMAIN}`, title: `Libur: ${h.name}`, allDay: true, date: h.date });
  }

  return out;
}
