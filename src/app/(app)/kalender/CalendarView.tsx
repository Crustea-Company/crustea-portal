"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useState } from "react";
import type { Employee } from "@/lib/auth";
import type { EmployeeLite } from "@/lib/tasks";
import {
  DAY_HEADERS,
  dayLabel,
  dayNumber,
  groupByDay,
  kindStyle,
  type CalEvent,
  type CalItem,
} from "@/lib/calendar";
import EventForm from "./EventForm";
import EventPanel from "./EventPanel";

// Klik acara membuka panel detail (bukan pindah halaman).
const OpenEventContext = createContext<(id: string) => void>(() => {});

const MAX_PER_CELL = 3;

// Satu item: tautan ke halaman asalnya (hari libur tidak punya halaman).
function ItemChip({ item, compact }: { item: CalItem; compact?: boolean }) {
  const st = kindStyle(item.kind);
  const tone = item.overdue ? "bg-red-50 text-red-700" : st.chip;
  const text = `${item.time ? `${item.time} ` : ""}${item.title}`;
  const cls = `block rounded-md ${compact ? "truncate px-1.5 py-0.5 text-[11px] leading-4" : "px-2.5 py-2 text-[15px] md:py-1.5 md:text-sm"} ${tone} ${
    item.done ? "line-through opacity-60" : ""
  }`;
  const openEvent = useContext(OpenEventContext);
  if (item.kind === "event") {
    return (
      <button
        type="button"
        onClick={() => openEvent(item.id.slice(3))}
        className={`${cls} w-full text-left hover:brightness-95`}
        title={`${st.label}: ${text}`}
      >
        {text}
      </button>
    );
  }
  if (item.kind === "holiday") {
    return (
      <span className={cls} title={text}>
        {text}
      </span>
    );
  }
  return (
    <Link href={item.href} className={`${cls} hover:brightness-95`} title={`${st.label}: ${text}`}>
      {text}
    </Link>
  );
}

function DayList({ date, items, today }: { date: string; items: CalItem[]; today: string }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className={`text-[15px] font-bold md:text-sm ${date === today ? "text-brand-700" : "text-slate-900"}`}>
        {dayLabel(date)}
        {date === today && <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">Hari ini</span>}
      </h3>
      <ul className="flex flex-col gap-1">
        {items.map((it) => (
          <li key={`${it.id}-${date}`} className="flex items-start gap-2">
            <span className={`mt-2.5 h-2 w-2 shrink-0 rounded-full md:mt-2 ${kindStyle(it.kind).dot}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <ItemChip item={it} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function CalendarView({
  month,
  weeks,
  items,
  events,
  focusId,
  focusEvent,
  today,
  me,
  employees,
  departments,
}: {
  month: string;
  weeks: string[][];
  items: CalItem[];
  events: CalEvent[];
  focusId: string | null; // ?acara= (mis. dari notifikasi)
  focusEvent: CalEvent | null; // acaranya, bila ada dan boleh dilihat
  today: string;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  employees: EmployeeLite[];
  departments: { code: string; name: string }[];
}) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(focusId);
  // form: null = tertutup; { event: null } = acara baru
  const [form, setForm] = useState<{ event: CalEvent | null; date: string } | null>(null);
  const openEv = openId ? (events.find((e) => e.id === openId) ?? (focusEvent?.id === openId ? focusEvent : null)) : null;

  const closePanel = () => {
    setOpenId(null);
    // Buang ?acara= dari alamat supaya muat ulang tidak membuka panel lagi.
    if (focusId) {
      const url = new URL(window.location.href);
      url.searchParams.delete("acara");
      // Tetap di bulan acara yang sedang dibuka.
      if (!url.searchParams.has("bulan") && month !== today.slice(0, 7)) url.searchParams.set("bulan", month);
      router.replace(url.pathname + url.search, { scroll: false });
    }
  };

  const range = useMemo(() => ({ from: weeks[0][0], to: weeks[weeks.length - 1][6] }), [weeks]);
  const byDay = useMemo(() => groupByDay(items, range), [items, range]);
  const [selected, setSelected] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"month" | "list">("month");

  // Agenda HP: hanya hari yang ada isinya; bila bulan ini, yang sudah lewat dilipat di bawah.
  const days = [...byDay.keys()].filter((d) => d.startsWith(month)).sort();
  const isCurrent = today.startsWith(month);
  const upcoming = isCurrent ? days.filter((d) => d >= today) : days;
  const past = isCurrent ? days.filter((d) => d < today) : [];
  const total = days.reduce((n, d) => n + (byDay.get(d)?.length ?? 0), 0);

  const selItems = selected ? (byDay.get(selected) ?? []) : [];

  return (
    <OpenEventContext.Provider value={setOpenId}>
      <div className="flex flex-wrap items-center justify-between gap-2 md:-mt-2">
        <div className="hidden gap-1 rounded-lg bg-slate-100 p-1 text-sm md:inline-flex" role="group" aria-label="Mode tampilan kalender">
          <button
            type="button"
            aria-pressed={viewMode === "month"}
            onClick={() => setViewMode("month")}
            className={`rounded-md px-3 py-1 font-medium transition-colors ${
              viewMode === "month" ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Bulanan
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            onClick={() => setViewMode("list")}
            className={`rounded-md px-3 py-1 font-medium transition-colors ${
              viewMode === "list" ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Daftar
          </button>
        </div>
        <button
          type="button"
          onClick={() => setForm({ event: null, date: selected ?? (today.startsWith(month) ? today : `${month}-01`) })}
          className="ml-auto rounded-lg bg-brand-700 px-4 py-2 text-[15px] font-semibold text-white hover:bg-brand-800 md:text-sm"
        >
          + Tambah acara
        </button>
      </div>

      {/* Tampilan daftar agenda per hari (selalu aktif di HP, atau saat mode Daftar dipilih di Desktop) */}
      <div className={`flex flex-col gap-4 ${viewMode === "list" ? "" : "md:hidden"}`}>
        {total === 0 && (
          <p className="rounded-2xl border border-slate-200 bg-white p-4 text-[15px] text-slate-500 md:text-sm">
            Tidak ada jadwal di bulan ini.
          </p>
        )}
        {upcoming.map((d) => (
          <DayList key={d} date={d} items={byDay.get(d)!} today={today} />
        ))}
        {past.length > 0 && (
          <details className="rounded-2xl border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer text-[15px] font-medium text-brand-700 md:text-sm">
              Sudah lewat bulan ini ({past.length} hari)
            </summary>
            <div className="mt-3 flex flex-col gap-4">
              {past.map((d) => (
                <DayList key={d} date={d} items={byDay.get(d)!} today={today} />
              ))}
            </div>
          </details>
        )}
      </div>

      {/* Desktop: grid bulan */}
      <div className={viewMode === "month" ? "hidden md:block" : "hidden"}>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-600">
            {DAY_HEADERS.map((h, i) => (
              <div key={h} className={`py-2 ${i >= 5 ? "text-rose-600" : ""}`}>
                {h}
              </div>
            ))}
          </div>
          {weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7 border-b border-slate-100 last:border-0">
              {week.map((d, di) => {
                const inMonth = d.startsWith(month);
                const list = byDay.get(d) ?? [];
                const shown = list.slice(0, MAX_PER_CELL);
                const more = list.length - shown.length;
                const isToday = d === today;
                const isSel = d === selected;
                return (
                  <div
                    key={d}
                    className={`flex min-h-28 min-w-0 flex-col gap-0.5 border-r border-slate-100 p-1 last:border-0 ${
                      inMonth ? "" : "bg-slate-50/70"
                    } ${isSel ? "ring-2 ring-inset ring-brand-500" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelected(isSel ? null : d)}
                      className={`self-start rounded-full px-1.5 text-xs font-semibold ${
                        isToday
                          ? "bg-brand-800 text-white"
                          : !inMonth
                            ? "text-slate-400"
                            : di >= 5
                              ? "text-rose-600"
                              : "text-slate-700"
                      } hover:bg-brand-100 hover:text-brand-900`}
                      aria-label={`Lihat jadwal ${dayLabel(d)}`}
                    >
                      {dayNumber(d)}
                    </button>
                    {shown.map((it) => (
                      <ItemChip key={`${it.id}-${d}`} item={it} compact />
                    ))}
                    {more > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelected(d)}
                        className="self-start px-1 text-[11px] font-medium text-brand-700 hover:underline"
                      >
                        +{more} lagi
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {selected && (
          <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Jadwal terpilih</span>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setForm({ event: null, date: selected })}
                  className="text-xs font-medium text-brand-700 hover:underline"
                >
                  + Acara di tanggal ini
                </button>
                <button type="button" onClick={() => setSelected(null)} className="text-xs font-medium text-brand-700 hover:underline">
                  Tutup
                </button>
              </div>
            </div>
            {selItems.length === 0 ? (
              <p className="text-sm text-slate-500">{dayLabel(selected)}: tidak ada jadwal.</p>
            ) : (
              <DayList date={selected} items={selItems} today={today} />
            )}
          </div>
        )}
      </div>

      {openEv && !form && (
        <EventPanel
          event={openEv}
          onClose={closePanel}
          onEdit={() => setForm({ event: openEv, date: today })}
          onDeleted={() => {
            closePanel();
            router.refresh();
          }}
        />
      )}
      {openId && openId === focusId && !focusEvent && !form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={closePanel}>
          <p className="rounded-2xl bg-white p-4 text-[15px] text-slate-700 shadow-xl md:text-sm">
            Acara tidak ditemukan, sudah dihapus, atau Anda tidak berhak melihatnya.
          </p>
        </div>
      )}
      {form && (
        <EventForm
          event={form.event}
          me={me}
          employees={employees}
          departments={departments}
          defaultDate={form.date}
          onClose={() => setForm(null)}
          onSaved={(id, startMonth) => {
            setForm(null);
            setOpenId(id);
            // Buka bulan acara itu dengan panel detailnya (cakupan & jenis tetap).
            const url = new URL(window.location.href);
            url.searchParams.set("acara", id);
            if (startMonth === today.slice(0, 7)) url.searchParams.delete("bulan");
            else url.searchParams.set("bulan", startMonth);
            router.replace(url.pathname + url.search, { scroll: false });
            router.refresh();
          }}
        />
      )}
    </OpenEventContext.Provider>
  );
}
