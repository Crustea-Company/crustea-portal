"use client";

import { useState } from "react";

// Tiga kelompok "Perlu perhatian saya" memakai tab terpadu di semua ukuran layar
// agar judul tidak pecah 3 baris dan tinggi kartu tetap seimbang di kolom kiri Beranda.
export default function AttentionTabs({
  tabs,
}: {
  tabs: { key: string; label: string; count: number; content: React.ReactNode }[];
}) {
  const [active, setActive] = useState(tabs[0]?.key);
  const current = tabs.find((t) => t.key === active) ?? tabs[0];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === current?.key}
            onClick={() => setActive(t.key)}
            className={`flex-1 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
              t.key === current?.key ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label} <span className="text-xs tabular-nums text-slate-500">({t.count})</span>
          </button>
        ))}
      </div>
      <div>{current?.content}</div>
    </div>
  );
}
