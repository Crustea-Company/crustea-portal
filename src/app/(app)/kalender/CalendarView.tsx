"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  DAY_HEADERS,
  dayLabel,
  dayNumber,
  groupByDay,
  kindStyle,
  type CalItem,
} from "@/lib/calendar";

const MAX_PER_CELL = 3;

// Satu item: tautan ke halaman asalnya (hari libur tidak punya halaman).
function ItemChip({ item, compact }: { item: CalItem; compact?: boolean }) {
  const st = kindStyle(item.kind);
  const tone = item.overdue ? "bg-red-50 text-red-700" : st.chip;
  const text = `${item.time ? `${item.time} ` : ""}${item.title}`;
  const cls = `block rounded-md px-1.5 ${compact ? "truncate py-0.5 text-[11px] leading-4" : "px-2.5 py-2 text-[15px] md:py-1.5 md:text-sm"} ${tone} ${
    item.done ? "line-through opacity-60" : ""
  }`;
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
  today,
}: {
  month: string;
  weeks: string[][];
  items: CalItem[];
  today: string;
}) {
  const range = useMemo(() => ({ from: weeks[0][0], to: weeks[weeks.length - 1][6] }), [weeks]);
  const byDay = useMemo(() => groupByDay(items, range), [items, range]);
  const [selected, setSelected] = useState<string | null>(null);

  // Agenda HP: hanya hari yang ada isinya; bila bulan ini, yang sudah lewat dilipat di bawah.
  const days = [...byDay.keys()].filter((d) => d.startsWith(month)).sort();
  const isCurrent = today.startsWith(month);
  const upcoming = isCurrent ? days.filter((d) => d >= today) : days;
  const past = isCurrent ? days.filter((d) => d < today) : [];
  const total = days.reduce((n, d) => n + (byDay.get(d)?.length ?? 0), 0);

  const selItems = selected ? (byDay.get(selected) ?? []) : [];

  return (
    <>
      {/* HP: daftar agenda per hari */}
      <div className="flex flex-col gap-4 md:hidden">
        {total === 0 && (
          <p className="rounded-2xl border border-slate-200 bg-white p-4 text-[15px] text-slate-500">
            Tidak ada jadwal di bulan ini.
          </p>
        )}
        {upcoming.map((d) => (
          <DayList key={d} date={d} items={byDay.get(d)!} today={today} />
        ))}
        {past.length > 0 && (
          <details className="rounded-2xl border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer text-[15px] font-medium text-brand-700">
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
      <div className="hidden md:block">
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
              <button type="button" onClick={() => setSelected(null)} className="text-xs font-medium text-brand-700 hover:underline">
                Tutup
              </button>
            </div>
            {selItems.length === 0 ? (
              <p className="text-sm text-slate-500">{dayLabel(selected)}: tidak ada jadwal.</p>
            ) : (
              <DayList date={selected} items={selItems} today={today} />
            )}
          </div>
        )}
      </div>
    </>
  );
}
