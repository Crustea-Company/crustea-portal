"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";

export type AuditViewItem = {
  id: number;
  action: string;
  actionLabel: string;
  title: string;
  atLabel: string;
  actorName: string;
  reason: string | null;
  detailText: string | null;
  detailChanges: { label: string; from: string; to: string }[];
  linkHref: string | null;
  linkLabel: string | null;
  searchText: string;
};

export default function AuditLogList({ items }: { items: AuditViewItem[] }) {
  const [query, setQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("all");

  const actionOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      if (!map.has(item.action)) map.set(item.action, item.actionLabel);
    }
    const sorted = [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
    return [
      { value: "all", label: "Semua jenis aksi" },
      ...sorted.map(([value, label]) => ({ value, label })),
    ];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (actionFilter !== "all" && item.action !== actionFilter) return false;
      if (q && !item.searchText.includes(q)) return false;
      return true;
    });
  }, [items, query, actionFilter]);

  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
        Belum ada perubahan yang tercatat.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nama, aktor, alasan, atau detail perubahan…"
          aria-label="Cari riwayat perubahan"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 sm:flex-1"
        />
        <SearchableSelect
          value={actionFilter}
          onChange={setActionFilter}
          ariaLabel="Filter jenis aksi"
          searchPlaceholder="Cari jenis aksi…"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:w-56"
          options={actionOptions}
        />
      </div>

      {(query.trim() || actionFilter !== "all") && (
        <p className="text-xs text-slate-500">
          Menampilkan {filtered.length} dari {items.length} riwayat terbaru.
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Tidak ada riwayat perubahan yang cocok dengan filter.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((item) => (
            <li key={item.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold text-slate-900">{item.title}</p>
                <p className="text-xs text-slate-500">{item.atLabel}</p>
              </div>
              {item.detailText && <p className="mt-0.5 text-xs text-slate-700">{item.detailText}</p>}
              {item.detailChanges.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                  {item.detailChanges.map((ch) => (
                    <li key={ch.label}>
                      <span className="font-semibold">{ch.label}:</span> {ch.from} → {ch.to}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <p>
                  Oleh: {item.actorName}
                  {item.reason && ` · Alasan: ${item.reason}`}
                </p>
                {item.linkHref && item.linkLabel && (
                  <Link
                    href={item.linkHref}
                    className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
                  >
                    {item.linkLabel} →
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
