"use client";

import { useMemo, useState } from "react";
import Markdown from "@/components/Markdown";
import { createHeadingSlugger } from "@/lib/procedures";
import {
  extractProcedureRoles,
  parseProcedureVisuals,
  type CardColor,
  type CardsBlock,
  type ChecklistBlock,
  type FlowBlock,
  type InternalNoteBlock,
  type TabsBlock,
} from "@/lib/procedure-visuals";

const CARD_THEMES: Record<CardColor, { box: string; badge: string; sla: string }> = {
  merah: {
    box: "border-red-200 bg-red-50/60",
    badge: "bg-red-600 text-white",
    sla: "bg-red-100/80 text-red-900",
  },
  kuning: {
    box: "border-amber-200 bg-amber-50/60",
    badge: "bg-amber-500 text-white",
    sla: "bg-amber-100/90 text-amber-950",
  },
  biru: {
    box: "border-sky-200 bg-sky-50/60",
    badge: "bg-sky-600 text-white",
    sla: "bg-sky-100/80 text-sky-900",
  },
  hijau: {
    box: "border-brand-200 bg-brand-50/60",
    badge: "bg-brand-700 text-white",
    sla: "bg-brand-100 text-brand-900",
  },
  abu: {
    box: "border-slate-200 bg-slate-50/70",
    badge: "bg-slate-700 text-white",
    sla: "bg-slate-200/70 text-slate-800",
  },
};

function matchesRole(pics: string[], activeRole: string | null): boolean {
  if (!activeRole) return true;
  const target = activeRole.toLowerCase();
  return pics.some((p) => p.toLowerCase() === target);
}

// Perender utama halaman baca SOP:
// Menggabungkan Markdown rapi + 5 blok visual interaktif + filter global "Peran Saya".
export default function ProcedureReader({
  body,
  canManage = false,
  showRoleFilter = true,
}: {
  body: string;
  canManage?: boolean;
  showRoleFilter?: boolean;
}) {
  const segments = useMemo(() => parseProcedureVisuals(body), [body]);
  const roles = useMemo(() => extractProcedureRoles(segments), [segments]);
  const [activeRole, setActiveRole] = useState<string | null>(null);

  // Satu slugger bersama untuk seluruh dokumen agar ID heading cocok 100% dengan Daftar Isi (TOC).
  const slugger = createHeadingSlugger();

  return (
    <div className="flex flex-col gap-5">
      {/* Bar filter peran otomatis (muncul jika SOP punya >= 2 peran di blok alur/kartu) */}
      {showRoleFilter && roles.length >= 2 && (
        <div className="rounded-xl border border-brand-200/80 bg-brand-50/50 p-3.5 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-brand-950">
              👤 Sorot bagian untuk peran saya:
            </p>
            {activeRole && (
              <button
                type="button"
                onClick={() => setActiveRole(null)}
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                Tampilkan semua peran
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveRole(null)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                activeRole === null
                  ? "bg-brand-700 text-white shadow-2xs"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Semua Peran
            </button>
            {roles.map((r) => {
              const selected = activeRole === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => setActiveRole(selected ? null : r)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    selected
                      ? "bg-brand-700 text-white shadow-2xs"
                      : "border border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50/50"
                  }`}
                >
                  {r}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {segments.map((seg, idx) => {
        if (seg.type === "markdown") {
          return <Markdown key={idx} mode="reader" slugger={slugger}>{seg.content}</Markdown>;
        }
        if (seg.type === "flow") {
          return <FlowBlockView key={idx} block={seg} activeRole={activeRole} />;
        }
        if (seg.type === "tabs") {
          return <TabsBlockView key={idx} block={seg} />;
        }
        if (seg.type === "cards") {
          return <CardsBlockView key={idx} block={seg} activeRole={activeRole} />;
        }
        if (seg.type === "checklist") {
          return <ChecklistBlockView key={idx} block={seg} />;
        }
        if (seg.type === "internal") {
          return canManage ? <InternalNoteView key={idx} block={seg} /> : null;
        }
        return null;
      })}
    </div>
  );
}

// ---------- 1. Peta Alur Interaktif Klik-Buka (crustea-flow) ----------
function FlowBlockView({ block, activeRole }: { block: FlowBlock; activeRole: string | null }) {
  const [manualIdx, setManualIdx] = useState(0);
  const [showAll, setShowAll] = useState(false);

  // Bila peran dipilih, otomatis arahkan ke tahap pertama yang sesuai bila tahap aktif saat ini bukan milik peran itu.
  const matchedIndices = useMemo(
    () =>
      block.steps
        .map((s, i) => (matchesRole(s.pics, activeRole) ? i : -1))
        .filter((i) => i >= 0),
    [block.steps, activeRole],
  );

  const safeIdx =
    manualIdx < block.steps.length &&
    (!activeRole || matchedIndices.length === 0 || matchedIndices.includes(manualIdx))
      ? manualIdx
      : (matchedIndices[0] ?? 0);

  const activeStep = block.steps[safeIdx] ?? block.steps[0];

  return (
    <section className="my-2 overflow-hidden rounded-2xl border-2 border-brand-200 bg-gradient-to-b from-brand-50/60 via-white to-white p-4 shadow-2xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          {block.title && <h3 className="text-base font-bold text-brand-950">{block.title}</h3>}
          {block.rule && (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-brand-100/90 px-2.5 py-0.5 text-xs font-semibold text-brand-900">
              <span aria-hidden>★</span>
              <span>{block.rule}</span>
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 print:hidden"
        >
          {showAll ? "Mode klik per tahap" : "Lihat semua tahap"}
        </button>
      </div>

      {/* Peta kotak tahapan visual */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 print:hidden">
        {block.steps.map((step, i) => {
          const selected = !showAll && i === safeIdx;
          const roleMatch = matchesRole(step.pics, activeRole);
          return (
            <button
              key={i}
              type="button"
              onClick={() => {
                setShowAll(false);
                setManualIdx(i);
              }}
              className={`relative flex flex-col justify-between rounded-xl border p-3 text-left transition-all ${
                selected
                  ? "border-brand-600 bg-brand-700 text-white shadow-sm ring-2 ring-brand-600/25"
                  : activeRole && roleMatch
                    ? "border-brand-400 bg-brand-50/90 text-slate-900 ring-1 ring-brand-300 hover:bg-brand-100/70"
                    : "border-slate-200 bg-white text-slate-800 hover:border-brand-300 hover:bg-slate-50"
              } ${activeRole && !roleMatch ? "opacity-45" : ""}`}
            >
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${
                      selected ? "bg-white/20 text-white" : "bg-brand-100 text-brand-800"
                    }`}
                  >
                    {i + 1}
                  </span>
                  {step.status && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        selected
                          ? "bg-white/20 text-white"
                          : step.status === "berlaku"
                            ? "bg-brand-100 text-brand-800"
                            : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {step.status === "berlaku" ? "Berlaku" : "Usulan"}
                    </span>
                  )}
                </div>
                <p className={`mt-2 text-xs font-bold leading-snug ${selected ? "text-white" : "text-slate-900"}`}>
                  {step.title.replace(/^\d+\.\s*/, "")}
                </p>
              </div>
              {step.pics.length > 0 && (
                <p className={`mt-1.5 line-clamp-1 text-[11px] ${selected ? "text-brand-100" : "text-slate-500"}`}>
                  {step.pics.join(", ")}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {/* Panel detail tahap terpilih (atau semua tahap saat mode lihat semua / cetak) */}
      {!showAll && activeStep && (
        <div className="mt-4 rounded-xl border border-brand-200 bg-white p-4 shadow-2xs print:hidden">
          <StepDetailContent step={activeStep} index={safeIdx} activeRole={activeRole} />

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => setManualIdx(Math.max(0, safeIdx - 1))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ← Tahap sebelumnya
            </button>
            <span className="text-xs font-medium text-slate-400">
              {safeIdx + 1} / {block.steps.length}
            </span>
            <button
              type="button"
              disabled={safeIdx >= block.steps.length - 1}
              onClick={() => setManualIdx(Math.min(block.steps.length - 1, safeIdx + 1))}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
            >
              Tahap berikutnya →
            </button>
          </div>
        </div>
      )}

      {/* Tampilan lengkap untuk "Lihat semua tahap" dan untuk Cetak/PDF */}
      <div className={showAll ? "mt-4 flex flex-col gap-3" : "mt-4 hidden flex-col gap-3 print:flex"}>
        {block.steps.map((step, i) => {
          const roleMatch = matchesRole(step.pics, activeRole);
          return (
            <div
              key={i}
              className={`rounded-xl border bg-white p-4 ${
                activeRole && roleMatch ? "border-brand-300 ring-1 ring-brand-200" : "border-slate-200"
              } ${activeRole && !roleMatch ? "opacity-50" : ""}`}
            >
              <StepDetailContent step={step} index={i} activeRole={activeRole} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

function StepDetailContent({
  step,
  index,
  activeRole,
}: {
  step: FlowBlock["steps"][number];
  index: number;
  activeRole: string | null;
}) {
  const highlightRole = Boolean(activeRole && matchesRole(step.pics, activeRole));
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-700 px-2 text-xs font-bold text-white">
          {index + 1}
        </span>
        <h4 className="text-sm font-bold text-slate-900 sm:text-base">
          {step.title.replace(/^\d+\.\s*/, "")}
        </h4>
        {step.status && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              step.status === "berlaku" ? "bg-brand-100 text-brand-800" : "bg-amber-100 text-amber-900"
            }`}
          >
            {step.status === "berlaku" ? "SOP berlaku" : "Masih usulan"}
          </span>
        )}
        {highlightRole && (
          <span className="rounded-full bg-logo-lime/35 px-2 py-0.5 text-[11px] font-bold text-brand-950">
            ★ Peran Anda
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {step.pics.length > 0 && (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
            <p className="font-semibold uppercase tracking-wide text-slate-500">PIC / Peran</p>
            <p className="mt-0.5 font-semibold text-slate-900">{step.pics.join(", ")}</p>
          </div>
        )}
        {step.sla && (
          <div className="rounded-lg bg-brand-50/70 px-3 py-2 text-xs">
            <p className="font-semibold uppercase tracking-wide text-brand-800">⏱ Batas Waktu (SLA)</p>
            <p className="mt-0.5 font-semibold text-brand-950">{step.sla}</p>
          </div>
        )}
        {step.output && (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
            <p className="font-semibold uppercase tracking-wide text-slate-500">📄 Output Wajib</p>
            <p className="mt-0.5 font-semibold text-slate-900">{step.output}</p>
          </div>
        )}
      </div>

      {step.body && (
        <div className="mt-3 text-sm text-slate-700">
          <Markdown mode="reader">{step.body}</Markdown>
        </div>
      )}
    </div>
  );
}

// ---------- 2. Tab Pilihan (crustea-tabs) ----------
function TabsBlockView({ block }: { block: TabsBlock }) {
  const [active, setActive] = useState(0);
  const current = block.items[active] ?? block.items[0];

  return (
    <section className="my-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
      {block.title && <h3 className="mb-3 text-base font-bold text-slate-900">{block.title}</h3>}

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2 print:hidden" role="tablist">
        {block.items.map((item, i) => {
          const isActive = i === active;
          return (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActive(i)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors sm:text-sm ${
                isActive
                  ? "bg-brand-700 text-white shadow-2xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {current && (
        <div className="mt-2 rounded-xl border border-slate-100 bg-slate-50/60 p-4 print:hidden">
          <Markdown mode="reader">{current.body}</Markdown>
        </div>
      )}

      {/* Saat dicetak, tampilkan semua tab agar tidak ada isi tersembunyi */}
      <div className="hidden flex-col gap-3 print:flex">
        {block.items.map((item, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-3">
            <p className="mb-1.5 text-sm font-bold text-brand-900">{item.label}</p>
            <Markdown mode="reader">{item.body}</Markdown>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------- 3. Kartu Warna / Prioritas / SLA (crustea-cards) ----------
function CardsBlockView({ block, activeRole }: { block: CardsBlock; activeRole: string | null }) {
  const cols = block.items.length === 3 ? "md:grid-cols-3" : block.items.length >= 2 ? "md:grid-cols-2" : "grid-cols-1";
  return (
    <section className="my-2 flex flex-col gap-3">
      {block.title && <h3 className="text-base font-bold text-slate-900">{block.title}</h3>}
      <div className={`grid grid-cols-1 gap-3 ${cols}`}>
        {block.items.map((card, i) => {
          const style = CARD_THEMES[card.color] ?? CARD_THEMES.abu;
          const roleMatch = matchesRole(card.pics, activeRole);
          return (
            <div
              key={i}
              className={`flex flex-col justify-between rounded-2xl border p-4 transition-opacity ${style.box} ${
                activeRole && !roleMatch ? "opacity-45" : ""
              } ${activeRole && roleMatch && card.pics.length > 0 ? "ring-2 ring-brand-500/40" : ""}`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {card.badge && (
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${style.badge}`}>
                      {card.badge}
                    </span>
                  )}
                  {activeRole && roleMatch && card.pics.length > 0 && (
                    <span className="rounded-full bg-logo-lime/40 px-2 py-0.5 text-[10px] font-bold text-brand-950">
                      ★ Peran Anda
                    </span>
                  )}
                </div>
                <h4 className="mt-2 text-sm font-bold text-slate-900">{card.title}</h4>
                {card.sla && (
                  <p className={`mt-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${style.sla}`}>
                    ⏱ {card.sla}
                  </p>
                )}
                {card.body && (
                  <div className="mt-2.5 text-xs leading-relaxed text-slate-700 sm:text-[13px]">
                    <Markdown mode="reader">{card.body}</Markdown>
                  </div>
                )}
              </div>
              {card.pics.length > 0 && (
                <p className="mt-3 border-t border-black/5 pt-2 text-[11px] font-medium text-slate-600">
                  PIC: <strong className="text-slate-800">{card.pics.join(", ")}</strong>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------- 4. Checklist Cepat Interaktif (crustea-checklist) ----------
function ChecklistBlockView({ block }: { block: ChecklistBlock }) {
  const [checked, setChecked] = useState<Set<number>>(new Set());

  const toggle = (idx: number) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  return (
    <section className="my-2 rounded-2xl border border-brand-200 bg-white p-4 shadow-2xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 sm:text-base">
          ☑️ {block.title || "Daftar Periksa Cepat"}
        </h3>
        <div className="flex items-center gap-2 text-xs print:hidden">
          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-800">
            {checked.size} / {block.items.length} dicek
          </span>
          {checked.size > 0 && (
            <button
              type="button"
              onClick={() => setChecked(new Set())}
              className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <ol className="mt-3 flex flex-col gap-2">
        {block.items.map((item, i) => {
          const done = checked.has(i);
          return (
            <li key={i}>
              <button
                type="button"
                onClick={() => toggle(i)}
                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-sm transition-colors ${
                  done
                    ? "border-brand-200 bg-brand-50/70 text-slate-500 line-through"
                    : "border-slate-200 bg-slate-50/50 text-slate-800 hover:border-brand-300 hover:bg-white"
                }`}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-xs font-bold ${
                    done ? "bg-brand-700 text-white" : "border border-slate-300 bg-white text-slate-500"
                  }`}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span className="leading-snug">{item}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {block.note && (
        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
          <strong>Catatan penting:</strong> {block.note}
        </p>
      )}
    </section>
  );
}

// ---------- 5. Catatan Internal Khusus Pengelola (crustea-internal) ----------
function InternalNoteView({ block }: { block: InternalNoteBlock }) {
  return (
    <details className="my-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 p-4 print:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-slate-700 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <span aria-hidden>🔒</span>
          <span>{block.title}</span>
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
            Khusus Admin, CEO, &amp; CA
          </span>
        </span>
        <span className="text-slate-400">Buka / tutup ▾</span>
      </summary>
      <div className="mt-3 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-700">
        <Markdown mode="reader">{block.body}</Markdown>
      </div>
    </details>
  );
}
