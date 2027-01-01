import Link from "next/link";
import GuideBox from "@/components/GuideBox";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { deptShort } from "@/lib/reminder-brief";
import { type FlashScope } from "@/lib/reminder-brief-data";
import { EVENT_SELECT, feedView, loadCalendar, loadFeedStatus, toCalEvent } from "@/lib/calendar-data";
import CalendarFeed from "@/components/calendar/CalendarFeed";
import type { EmployeeLite } from "@/lib/tasks";
import {
  CAL_KINDS,
  jakartaParts,
  kindStyle,
  kindsParam,
  monthGrid,
  monthLabel,
  parseKinds,
  parseEventId,
  parseMonth,
  parseScope,
  shiftMonth,
  type CalEvent,
  type CalKind,
  type CalScopeRequest,
} from "@/lib/calendar";
import CalendarView from "./CalendarView";

export const metadata = { title: "Kalender" };

type SP = { bulan?: string | string[]; cakupan?: string | string[]; jenis?: string | string[]; acara?: string | string[] };

// Kalender gabungan: tenggat tugas, milestone, program, pengajuan, pengiriman, hari libur, dan acara.
export default async function KalenderPage({ searchParams }: { searchParams: Promise<SP> }) {
  const me = (await getCurrentEmployee())!;
  const sp = await searchParams;
  const today = todayJakarta();
  const kinds = parseKinds(sp.jenis);
  const supabase = await createClient();

  // ?acara=<id> (dari notifikasi): muat acaranya lebih dulu supaya bulan yang dibuka = bulan acara.
  const focusId = parseEventId(sp.acara);
  let focusEvent: CalEvent | null = null;
  if (focusId) {
    const { data } = await supabase.from("calendar_events").select(EVENT_SELECT).eq("id", focusId).maybeSingle();
    if (data) focusEvent = toCalEvent(data as unknown as Parameters<typeof toCalEvent>[0], me);
  }
  const month = sp.bulan || !focusEvent ? parseMonth(sp.bulan, today) : jakartaParts(focusEvent.starts_at).date.slice(0, 7);

  // Kalender terbuka untuk semua karyawan; "dept" selalu departemen pemanggil sendiri.
  const requested = parseScope(sp.cakupan);
  const scope: FlashScope =
    requested === "semua" ? "all" : requested === "dept" && me.dept_code ? { dept: me.dept_code } : { mine: me.id };
  const active: CalScopeRequest = scope === "all" ? "semua" : "dept" in scope ? "dept" : "saya";

  const grid = monthGrid(month);
  const [{ items, events }, empRes, deptRes, feed] = await Promise.all([
    loadCalendar(supabase, { me, today, from: grid.from, to: grid.to, scope, kinds }),
    supabase.from("employees").select("id, full_name, dept_code, is_active").eq("is_active", true).order("full_name"),
    supabase.from("departments").select("code, name").order("code"),
    loadFeedStatus(supabase, me.id),
  ]);

  const tabs: { key: CalScopeRequest; label: string }[] = [{ key: "saya", label: "Saya" }];
  if (me.dept_code) tabs.push({ key: "dept", label: deptShort(me.dept_code) });
  tabs.push({ key: "semua", label: "Semua" });

  const href = (over: { bulan?: string; cakupan?: CalScopeRequest; jenis?: CalKind[] }) => {
    const q = new URLSearchParams();
    const b = over.bulan ?? month;
    if (b !== today.slice(0, 7)) q.set("bulan", b);
    const c = over.cakupan ?? active;
    if (c !== "saya") q.set("cakupan", c);
    const j = kindsParam(over.jenis ?? kinds);
    if (j) q.set("jenis", j);
    const s = q.toString();
    return s ? `/kalender?${s}` : "/kalender";
  };

  const toggle = (k: CalKind): CalKind[] => {
    const has = kinds.includes(k);
    // Mengosongkan semua jenis tidak berguna: kembali ke semua jenis.
    const next = has ? kinds.filter((x) => x !== k) : [...kinds, k];
    return next.length === 0 ? CAL_KINDS : CAL_KINDS.filter((x) => next.includes(x));
  };

  const nav = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[15px] font-medium text-slate-700 hover:bg-slate-50 md:text-sm";

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-900">Kalender</h1>
        <div className="flex items-center gap-1.5">
          <Link href={href({ bulan: shiftMonth(month, -1) })} className={nav} aria-label="Bulan sebelumnya">
            ‹
          </Link>
          <span className="min-w-[8.5rem] text-center text-[15px] font-semibold text-slate-900 md:text-sm">{monthLabel(month)}</span>
          <Link href={href({ bulan: shiftMonth(month, 1) })} className={nav} aria-label="Bulan berikutnya">
            ›
          </Link>
          {month !== today.slice(0, 7) && (
            <Link href={href({ bulan: today.slice(0, 7) })} className={`${nav} ml-1`}>
              Hari ini
            </Link>
          )}
        </div>
      </header>

      <GuideBox code="APP-16" title="Cara memakai kalender" />
      {tabs.length > 1 && (
        <nav className="flex gap-1 rounded-lg bg-slate-100 p-1 text-[15px] md:w-fit md:text-sm" aria-label="Cakupan kalender">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={href({ cakupan: t.key })}
              aria-current={t.key === active ? "page" : undefined}
              className={`flex-1 rounded-md px-4 py-1.5 text-center font-medium ${
                t.key === active ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}

      {active === "semua" && (
        <p className="text-xs text-slate-500">
          Catatan: Pengingat pribadi hanya tampil di cakupan <b>Saya</b>.
        </p>
      )}

      <nav className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0" aria-label="Jenis">
        {[...CAL_KINDS]
          .sort((a, b) => kindStyle(a).label.localeCompare(kindStyle(b).label, "id"))
          .map((k) => {
            const on = kinds.includes(k);
            const st = kindStyle(k);
            return (
              <Link
                key={k}
                href={href({ jenis: toggle(k) })}
                aria-pressed={on}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-[13px] font-medium ${
                  on ? "border-slate-300 bg-white text-slate-800" : "border-slate-200 bg-slate-50 text-slate-400 line-through"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${on ? st.dot : "bg-slate-300"}`} />
                {st.label}
              </Link>
            );
          })}
      </nav>

      <CalendarView
        key={month}
        month={month}
        weeks={grid.weeks}
        items={items}
        events={events}
        focusId={focusId}
        focusEvent={focusEvent}
        today={today}
        me={{ id: me.id, app_role: me.app_role, dept_code: me.dept_code }}
        employees={(empRes.data ?? []) as EmployeeLite[]}
        departments={deptRes.data ?? []}
      />

      <p className="text-[13px] text-slate-500 md:text-xs">
        Menampilkan tenggat dan jadwal dari semua modul. Mengubah tanggal dilakukan di halaman asalnya (klik itemnya). Acara dibuat dan diubah langsung di sini.
      </p>

      <CalendarFeed feed={feedView(feed)} collapsible />
    </main>
  );
}
