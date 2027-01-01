"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import PicGroupCard from "@/components/PicGroupCard";
import SearchableSelect from "@/components/SearchableSelect";
import { formatNumber } from "@/lib/format";
import { groupItemsByPic } from "@/lib/group-by-pic";
import {
  DEPT_ORDER,
  achievement,
  canEditKpi,
  canManageKpi,
  isMyKpi,
  pct,
  type KpiItem,
  type KpiRealization,
  type Quarter,
} from "@/lib/kpi";
import type { KpiActivitySummary } from "@/lib/kpi-activity";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import BulkKpiSheet from "./BulkKpiSheet";
import KpiItemForm, { type KpiFormOptions } from "./KpiItemForm";
import KpiItemRow from "./KpiItemRow";

type StatusFilter = "semua" | "belum" | "selesai";
type ScopeFilter = "semua" | "saya" | "perlu_isi";

type Props = {
  me: { id: string; full_name: string; dept_code: string | null; app_role: string };
  allItems: KpiItem[];
  deptNames: Record<string, string>;
  quarter: Quarter;
  today: string;
  /** Realisasi kuartal berjalan (termasuk angka otomatis dari Target kuartal). */
  realNowById: Record<number, KpiRealization | null>;
  /** Realisasi manual kuartal berjalan (untuk ekspor Excel). */
  manualNowById: Record<number, KpiRealization | null>;
  /** Riwayat realisasi kuartal lain per item. */
  historyById: Record<number, KpiRealization[]>;
  /** Ringkasan tugas terkait & total jam log kerja per item KPI. */
  activityById?: Record<number, KpiActivitySummary>;
  /** Lampiran bukti file Google Drive / link per item KPI. */
  attachmentsByKpiId?: Record<number, ModuleAttachmentRow[]>;
  formOptions: KpiFormOptions | null;
  initialDept: string;
  initialStatus: StatusFilter;
  initialPic: string;
};

function calcAvgAchievement(items: KpiItem[], realNowById: Record<number, KpiRealization | null>) {
  const xs: number[] = [];
  for (const k of items) {
    const r = realNowById[k.id];
    const a = r ? achievement(r.value, k.target_value) : null;
    if (a != null) xs.push(Math.min(a, 100));
  }
  return xs.length ? { pct: Math.round(xs.reduce((s, x) => s + x, 0) / xs.length), n: xs.length } : null;
}

export default function KpiWorkspace({
  me,
  allItems,
  deptNames,
  quarter,
  today,
  realNowById,
  manualNowById,
  historyById,
  activityById,
  attachmentsByKpiId,
  formOptions,
  initialDept,
  initialStatus,
  initialPic,
}: Props) {
  const [dept, setDept] = useState(initialDept);
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [scope, setScope] = useState<ScopeFilter>(initialPic === "saya" ? "saya" : "semua");
  const [pic, setPic] = useState(initialPic === "saya" ? "" : initialPic);
  const [query, setQuery] = useState("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [showExcel, setShowExcel] = useState(false);
  const [groupMode, setGroupMode] = useState<"dept" | "pic">("dept");
  const [expandMode, setExpandMode] = useState<"auto" | "all" | "none">("auto");
  const [expandEpoch, setExpandEpoch] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const qTitle = `Q${quarter.quarter} ${quarter.year}`;

  const needsFillItem = useCallback(
    (k: KpiItem) => !k.is_done && (k.target_value != null ? !realNowById[k.id] : true),
    [realNowById],
  );

  // Ringkasan global & pribadi (selalu merujuk ke seluruh KPI perusahaan agar karyawan langsung tahu posisinya)
  const myItems = useMemo(() => allItems.filter((k) => isMyKpi(me, k)), [allItems, me]);
  const myDone = useMemo(() => myItems.filter((k) => k.is_done).length, [myItems]);
  const myPending = useMemo(() => myItems.filter((k) => !k.is_done).length, [myItems]);
  const myMissingReal = useMemo(
    () => myItems.filter((k) => !k.is_done && k.target_value != null && !realNowById[k.id]).length,
    [myItems, realNowById],
  );

  const allDone = useMemo(() => allItems.filter((k) => k.is_done).length, [allItems]);
  const allAvg = useMemo(() => calcAvgAchievement(allItems, realNowById), [allItems, realNowById]);
  const numericTargetCount = useMemo(() => allItems.filter((k) => k.target_value != null && k.target_value > 0).length, [allItems]);
  const missingRealAll = useMemo(
    () => allItems.filter((k) => !k.is_done && k.target_value != null && !realNowById[k.id]).length,
    [allItems, realNowById],
  );
  const needsFillCount = useMemo(() => allItems.filter(needsFillItem).length, [allItems, needsFillItem]);

  const sortedDeptOrder = useMemo(() => [...DEPT_ORDER].sort((a, b) => a.localeCompare(b, "id")), []);

  // Scorecard per departemen (berdasarkan seluruh item agar bisa dibandingkan antar departemen)
  const deptCards = useMemo(() => {
    return sortedDeptOrder.map((code) => {
      const items = allItems.filter((k) => k.dept_code === code);
      const done = items.filter((k) => k.is_done).length;
      return {
        code,
        name: deptNames[code] ?? code,
        total: items.length,
        done,
        pctDone: pct(done, items.length),
        avg: calcAvgAchievement(items, realNowById),
      };
    }).filter((d) => d.total > 0);
  }, [allItems, deptNames, realNowById, sortedDeptOrder]);

  // Pilihan PIC
  const picOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const k of allItems) {
      if (k.pic_id && k.pic?.full_name) map.set(k.pic_id, k.pic.full_name);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
  }, [allItems]);

  // Daftar terfilter
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allItems.filter((k) => {
      if (dept && k.dept_code !== dept) return false;
      if (scope === "saya" && !isMyKpi(me, k)) return false;
      if (scope === "perlu_isi" && !needsFillItem(k)) return false;
      if (pic === "departemen" && k.pic_type !== "department") return false;
      if (pic && pic !== "departemen" && k.pic_id !== pic) return false;
      if (status === "selesai" && !k.is_done) return false;
      if (status === "belum" && k.is_done) return false;
      if (q) {
        const hay = [
          k.item,
          k.objective_code,
          k.objective,
          k.dept_code,
          deptNames[k.dept_code] ?? "",
          k.pic?.full_name ?? "",
          k.program?.name ?? "",
          k.realization_note ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allItems, dept, scope, pic, status, query, me, deptNames, needsFillItem]);

  // Kelompokkan hasil filter per departemen -> pilar (nama objective), urut alami berdasarkan kode KPI
  const grouped = useMemo(() => {
    const byCodeNum = (a: KpiItem, b: KpiItem) =>
      a.objective_code.localeCompare(b.objective_code, "id", { numeric: true }) || a.id - b.id;

    return sortedDeptOrder.map((code) => {
      const items = [...filtered.filter((k) => k.dept_code === code)].sort(byCodeNum);
      const objMap = new Map<string, KpiItem[]>();
      for (const k of items) {
        const key = (k.objective || k.objective_code).trim();
        objMap.set(key, [...(objMap.get(key) ?? []), k]);
      }
      return {
        code,
        name: deptNames[code] ?? code,
        items,
        done: items.filter((k) => k.is_done).length,
        avg: calcAvgAchievement(items, realNowById),
        objectives: [...objMap.entries()],
      };
    }).filter((d) => d.items.length > 0);
  }, [filtered, deptNames, realNowById, sortedDeptOrder]);

  const groupedByPic = useMemo(() => {
    if (groupMode !== "pic") return [];
    const sorted = [...filtered].sort(
      (a, b) => a.objective_code.localeCompare(b.objective_code, "id", { numeric: true }) || a.id - b.id,
    );
    return groupItemsByPic(sorted, {
      getPic: (k) =>
        k.pic_type === "department"
          ? {
              key: `dept:${k.dept_code}`,
              name: `KPI Departemen ${deptNames[k.dept_code] ?? k.dept_code}`,
              deptCode: k.dept_code,
            }
          : {
              key: k.pic_id,
              name: k.pic?.full_name ?? null,
              deptCode: k.dept_code,
            },
      unassignedLabel: "Belum ada PIC KPI",
      sort: "count_desc",
    });
  }, [groupMode, filtered, deptNames]);

  const hasActiveFilter = Boolean(dept || scope !== "semua" || status !== "semua" || pic || query.trim());

  function resetFilters() {
    setDept("");
    setScope("semua");
    setStatus("semua");
    setPic("");
    setQuery("");
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Ringkasan cepat (Above-the-fold) */}
      <section aria-label="Ringkasan KPI" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Item selesai (semua dept)</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900">{pct(allDone, allItems.length)}%</span>
            <span className="text-xs tabular-nums text-slate-500">
              {formatNumber(allDone)}/{formatNumber(allItems.length)} item
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${pct(allDone, allItems.length) >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
              style={{ width: `${pct(allDone, allItems.length)}%` }}
            />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Capaian angka {qTitle}</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900">{allAvg ? `${allAvg.pct}%` : "—"}</span>
            <span className="text-xs tabular-nums text-slate-500">
              {allAvg ? `${formatNumber(allAvg.n)}/${formatNumber(numericTargetCount)} terisi` : "belum ada angka"}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${(allAvg?.pct ?? 0) >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
              style={{ width: `${allAvg?.pct ?? 0}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setScope(scope === "saya" ? "semua" : "saya");
            setPic("");
          }}
          className={`card-hover flex flex-col justify-between rounded-2xl border p-4 text-left transition-colors ${
            scope === "saya"
              ? "border-brand-600 bg-brand-50/70 ring-1 ring-brand-600/20"
              : "border-slate-200/90 bg-white hover:border-brand-300 hover:bg-brand-50/30"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-brand-800">KPI saya</p>
            <span className="text-xs font-semibold text-brand-700">{scope === "saya" ? "Aktif" : "Filter →"}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900">
              {formatNumber(myDone)}/{formatNumber(myItems.length)}
            </span>
            <span className="text-xs text-slate-600">selesai</span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {myItems.length === 0
              ? "Tidak ada item KPI dengan PIC Anda"
              : myMissingReal > 0
                ? `${formatNumber(myMissingReal)} item belum diisi angkanya di ${qTitle}`
                : myPending > 0
                  ? `${formatNumber(myPending)} item masih berjalan`
                  : "Semua KPI Anda sudah selesai"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setScope(scope === "perlu_isi" ? "semua" : "perlu_isi")}
          className={`card-hover flex flex-col justify-between rounded-2xl border p-4 text-left transition-colors ${
            scope === "perlu_isi"
              ? "border-amber-500 bg-amber-50/70 ring-1 ring-amber-500/20"
              : "border-slate-200/90 bg-white hover:border-amber-300 hover:bg-amber-50/30"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600">Belum diisi ({qTitle})</p>
            <span className="text-xs font-semibold text-amber-700">{scope === "perlu_isi" ? "Aktif" : "Lihat →"}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900">{formatNumber(missingRealAll)}</span>
            <span className="text-xs text-slate-500">item bertarget angka</span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {missingRealAll === 0
              ? "Semua item bertarget angka sudah terisi"
              : "Klik untuk menyaring item yang perlu diperbarui"}
          </p>
        </button>
      </section>

      {/* 2. Peta cepat progres per departemen (Scorecard) */}
      {deptCards.length > 0 && (
        <CollapsibleCard
          title="Progres per departemen"
          ariaLabel="Progres per departemen"
          titleClassName="text-sm font-semibold text-slate-900"
          actions={
            dept ? (
              <button
                type="button"
                onClick={() => setDept("")}
                className="text-xs font-medium text-brand-700 hover:underline"
              >
                Tampilkan semua departemen
              </button>
            ) : undefined
          }
        >
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {deptCards.map((d, i) => {
              const active = dept === d.code;
              return (
                <button
                  key={d.code}
                  type="button"
                  onClick={() => setDept(active ? "" : d.code)}
                  className={`card-hover flex flex-col justify-between gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? "border-brand-700 bg-brand-800 text-white"
                      : "border-slate-200 bg-white text-slate-800 hover:border-brand-300 hover:bg-brand-50/40"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-sm font-bold">{d.code}</span>
                    <span className={`text-xs font-semibold tabular-nums ${active ? "text-brand-100" : "text-brand-700"}`}>
                      {d.pctDone}%
                    </span>
                  </div>
                  <p className={`line-clamp-2 text-xs leading-snug ${active ? "text-brand-100" : "text-slate-500"}`} title={d.name}>
                    {d.name}
                  </p>
                  <div className={`h-1.5 w-full overflow-hidden rounded-full ${active ? "bg-brand-950/40" : "bg-slate-100"}`}>
                    <div
                      className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${active ? "bg-logo-lime" : d.pctDone >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
                      style={{
                        width: `${d.pctDone}%`,
                        animationDelay: `${Math.min(i * 25, 175)}ms`,
                        animationFillMode: "backwards",
                      }}
                    />
                  </div>
                  <div className={`flex items-center justify-between text-[11px] tabular-nums ${active ? "text-brand-100" : "text-slate-500"}`}>
                    <span>
                      {d.done}/{d.total} item
                    </span>
                    {d.avg && <span>angka {d.avg.pct}%</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </CollapsibleCard>
      )}

      {/* 3. Bilah kontrol filter, pencarian, tambah KPI, & Excel */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Segmented filter ruang lingkup */}
          <div className="inline-flex w-full rounded-xl bg-slate-100 p-1 sm:w-auto" role="group" aria-label="Pilih cakupan KPI">
            {(
              [
                ["semua", `Semua (${formatNumber(allItems.length)})`],
                ["saya", `KPI saya (${formatNumber(myItems.length)})`],
                ["perlu_isi", `Perlu update (${formatNumber(needsFillCount)})`],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setScope(val);
                  if (val === "saya") setPic("");
                }}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-initial sm:text-sm ${
                  scope === val ? "bg-white text-brand-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Aksi pengelola & Excel */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowExcel((v) => !v)}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                showExcel
                  ? "border-brand-600 bg-brand-50 text-brand-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Isi massal lewat Excel
            </button>
            {formOptions && (
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800 sm:text-sm"
              >
                {showNewForm ? "Tutup form" : "+ Tambah item KPI"}
              </button>
            )}
          </div>
        </div>

        {/* Baris pencarian + status + PIC */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto_auto]">
          <div className="relative">
            <svg
              viewBox="0 0 20 20"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden
            >
              <circle cx="9" cy="9" r="6" />
              <path d="M13.5 13.5L17 17" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari item KPI, objective, PIC, atau program..."
              aria-label="Cari item KPI"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
            />
          </div>

          <SearchableSelect
            value={status}
            onChange={(v) => setStatus(v as StatusFilter)}
            searchable={false}
            ariaLabel="Filter status selesai"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-600"
            options={[
              { value: "semua", label: "Status: Semua" },
              { value: "belum", label: "Status: Belum selesai" },
              { value: "selesai", label: "Status: Selesai" },
            ]}
          />

          <SearchableSelect
            value={pic}
            onChange={(v) => {
              setPic(v);
              if (v) setScope("semua");
            }}
            ariaLabel="Filter PIC"
            searchPlaceholder="Cari PIC…"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-600"
            options={[
              { value: "", label: "PIC: Semua orang" },
              { value: "departemen", label: "PIC: Departemen" },
              ...picOptions.map(([id, name]) => ({ value: id, label: name })),
            ]}
          />
        </div>

        {/* Info hasil filter + kontrol buka/tutup semua */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Menampilkan <strong className="tabular-nums text-slate-900">{formatNumber(filtered.length)}</strong> dari{" "}
              <span className="tabular-nums">{formatNumber(allItems.length)}</span> item KPI
              {dept ? ` · Dept. ${dept}` : ""}
            </span>
            {hasActiveFilter && (
              <button type="button" onClick={resetFilters} className="font-semibold text-brand-700 hover:underline">
                Reset filter
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setGroupMode("dept")}
                aria-pressed={groupMode === "dept"}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  groupMode === "dept" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Per Dept
              </button>
              <button
                type="button"
                onClick={() => setGroupMode("pic")}
                aria-pressed={groupMode === "pic"}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  groupMode === "pic" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Per PIC
              </button>
            </div>
            {groupMode === "dept" && grouped.length > 0 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setExpandMode("all");
                    setExpandEpoch((n) => n + 1);
                  }}
                  className="font-medium text-slate-600 hover:text-brand-700"
                >
                  Buka semua
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpandMode("none");
                    setExpandEpoch((n) => n + 1);
                  }}
                  className="font-medium text-slate-600 hover:text-brand-700"
                >
                  Ringkas semua
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Panel Excel (buka saat diklik) */}
        {showExcel && (
          <div className="anim-page-in flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
            <p className="text-xs leading-relaxed text-slate-600">
              Ekspor <strong className="text-slate-900">{formatNumber(filtered.length)} item</strong> yang sedang tampil untuk{" "}
              <strong className="text-slate-900">{qTitle}</strong>, isi di Excel, lalu impor kembali. Perubahan akan dipratinjau dulu
              dan belum tersimpan sebelum Anda menekan <em>Terapkan</em>.
            </p>
            <BulkKpiSheet
              rows={filtered.map((k) => ({ item: k, real: manualNowById[k.id] ?? null }))}
              quarter={quarter}
              exportedBy={me.full_name}
            />
          </div>
        )}

        {/* Form tambah item KPI (buka saat diklik) */}
        {showNewForm && formOptions && (
          <KpiItemForm
            item={null}
            defaultDept={dept || me.dept_code || ""}
            options={formOptions}
            onDone={() => setShowNewForm(false)}
            onSaved={(kind) => {
              if (kind === "create") setNotice("Item KPI baru berhasil ditambahkan.");
            }}
          />
        )}
      </section>

      {notice && (
        <div className="anim-pop-in flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm font-medium text-brand-900">
          <span>✓ {notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold text-brand-700 hover:underline">
            Tutup
          </button>
        </div>
      )}

      {/* 4. Daftar KPI per Departemen & Objective */}
      {grouped.length === 0 ? (
        <div
          key={`empty-${dept}-${scope}-${status}-${pic}`}
          className="anim-fade-in flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center"
        >
          <p className="text-sm font-medium text-slate-700">Tidak ada item KPI yang cocok dengan filter saat ini.</p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Tampilkan semua KPI
            </button>
          )}
        </div>
      ) : groupMode === "pic" ? (
        <div key={`pic-${dept}-${scope}-${status}-${pic}`} className="anim-page-in flex flex-col gap-3">
          {groupedByPic.map((g) => {
            const doneCount = g.items.filter((k) => k.is_done).length;
            const donePct = pct(doneCount, g.items.length);
            const avg = calcAvgAchievement(g.items, realNowById);
            return (
              <PicGroupCard
                key={g.key}
                name={g.name}
                deptCode={g.deptCode}
                unassigned={g.isUnassigned}
                countLabel={`${formatNumber(doneCount)}/${formatNumber(g.items.length)} selesai`}
                metric={`${donePct}%`}
                metricSub={avg ? `capaian angka ${avg.pct}%` : undefined}
              >
                <ul className="divide-y divide-slate-100">
                  {g.items.map((k) => (
                    <KpiItemRow
                      key={`${k.id}-${quarter.year}-${quarter.quarter}`}
                      item={k}
                      isMine={isMyKpi(me, k)}
                      canEdit={canEditKpi(me, k)}
                      deptName={deptNames[k.dept_code] ?? k.dept_code}
                      manage={formOptions && canManageKpi(me, k.dept_code) ? formOptions : null}
                      quarter={quarter}
                      today={today}
                      real={realNowById[k.id] ?? null}
                      history={historyById[k.id] ?? []}
                      activity={activityById?.[k.id]}
                      employeeId={me.id}
                      attachments={attachmentsByKpiId?.[k.id] ?? []}
                    />
                  ))}
                </ul>
              </PicGroupCard>
            );
          })}
        </div>
      ) : (
        <div key={`list-${dept}-${scope}-${status}-${pic}`} className="anim-page-in flex flex-col gap-5">
          {grouped.map((d) => {
            const pctDone = pct(d.done, d.items.length);
            return (
              <CollapsibleCard
                key={d.code}
                title={`${d.code} · ${d.name}`}
                titleClassName="text-base font-bold text-slate-900"
                className="overflow-hidden"
                badge={
                  <span className="text-xs font-normal tabular-nums text-slate-600 sm:text-sm">
                    <strong className="text-slate-900">
                      {formatNumber(d.done)}/{formatNumber(d.items.length)}
                    </strong>{" "}
                    selesai (<strong className="text-brand-800">{pctDone}%</strong>)
                    {d.avg && (
                      <>
                        {" "}
                        · capaian angka <strong className="text-slate-900">{d.avg.pct}%</strong>
                      </>
                    )}
                  </span>
                }
              >
                <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${pctDone >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
                    style={{ width: `${pctDone}%` }}
                  />
                </div>

                {/* Daftar Objective di dalam departemen */}
                <div className="-mx-4 -mb-4 divide-y divide-slate-200/80 border-t border-slate-200/80">
                  {d.objectives.map(([pillarTitle, items]) => {
                    const od = items.filter((k) => k.is_done).length;
                    const objPct = pct(od, items.length);
                    const objAvg = calcAvgAchievement(items, realNowById);
                    const defaultOpen = expandMode === "all" ? true : expandMode === "none" ? false : od < items.length;
                    return (
                      <details key={`${d.code}-${pillarTitle}-${expandEpoch}`} open={defaultOpen} className="group/obj">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <svg
                              viewBox="0 0 16 16"
                              className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-open/obj:rotate-90"
                              fill="currentColor"
                              aria-hidden
                            >
                              <path d="M5.5 3.5l5 4.5-5 4.5V3.5z" />
                            </svg>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-slate-900">{pillarTitle}</p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-3 text-xs tabular-nums text-slate-600">
                            {objAvg && <span className="hidden text-slate-500 sm:inline">angka {objAvg.pct}%</span>}
                            <span className="font-semibold text-slate-800">
                              {od}/{items.length}
                            </span>
                            <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:block">
                              <div
                                className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${objPct >= 100 ? "bg-logo-leaf" : "bg-brand-600"}`}
                                style={{ width: `${objPct}%` }}
                              />
                            </div>
                          </div>
                        </summary>

                        <ul className="divide-y divide-slate-100 border-t border-slate-100">
                          {items.map((k) => (
                            <KpiItemRow
                              key={`${k.id}-${quarter.year}-${quarter.quarter}`}
                              item={k}
                              isMine={isMyKpi(me, k)}
                              canEdit={canEditKpi(me, k)}
                              deptName={deptNames[k.dept_code] ?? k.dept_code}
                              manage={formOptions && canManageKpi(me, k.dept_code) ? formOptions : null}
                              quarter={quarter}
                              today={today}
                              real={realNowById[k.id] ?? null}
                              history={historyById[k.id] ?? []}
                              activity={activityById?.[k.id]}
                              employeeId={me.id}
                              attachments={attachmentsByKpiId?.[k.id] ?? []}
                            />
                          ))}
                        </ul>
                      </details>
                    );
                  })}
                </div>
              </CollapsibleCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
