"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { formatDateTime } from "@/lib/format";
import {
  readStatusOf,
  type BannerTheme,
  type HomeBannerConfig,
} from "@/lib/procedures";
import { saveHomeBanner } from "./actions";

export type MonitorProcedure = {
  id: string;
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  is_mandatory: boolean;
  revision: number;
};

export type MonitorEmployee = {
  id: string;
  full_name: string;
  dept_code: string | null;
};

export type MonitorRead = {
  procedure_id: string;
  employee_id: string;
  revision: number;
  read_at: string;
};

const THEME_CHOICES: { value: BannerTheme; label: string; preview: string }[] = [
  {
    value: "brand",
    label: "Teal Crustea (Utama)",
    preview: "bg-gradient-to-r from-brand-800 via-brand-700 to-brand-900 text-white",
  },
  {
    value: "lime",
    label: "Hijau Segar",
    preview: "bg-gradient-to-r from-logo-leaf via-brand-700 to-brand-800 text-white",
  },
  {
    value: "amber",
    label: "Kuning Hangat (Sorotan)",
    preview: "bg-gradient-to-r from-amber-500 via-amber-600 to-orange-600 text-white",
  },
];

// Tombol & modal khusus pengelola Prosedur (Admin, CEO, Corporate Affairs):
// 1. Pantauan baca SOP wajib (siapa sudah / belum baca)
// 2. Pengaturan Banner Beranda dengan pratinjau langsung
export default function ManagerTools({
  procedures,
  employees,
  reads,
  banner,
  migrationReady,
  initialModal,
}: {
  procedures: MonitorProcedure[];
  employees: MonitorEmployee[];
  reads: MonitorRead[];
  banner: HomeBannerConfig;
  migrationReady: boolean;
  initialModal?: "pantauan" | "banner" | null;
}) {
  const router = useRouter();
  const [modal, setModal] = useState<"pantauan" | "banner" | null>(initialModal ?? null);

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setModal("pantauan")}
          disabled={!migrationReady}
          title={!migrationReady ? "Jalankan migrasi 109 dulu untuk mengaktifkan pantauan baca" : undefined}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:text-sm"
        >
          📊 Pantauan baca
        </button>
        <button
          type="button"
          onClick={() => setModal("banner")}
          disabled={!migrationReady}
          title={!migrationReady ? "Jalankan migrasi 109 dulu untuk mengatur banner Beranda" : undefined}
          className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50 sm:text-sm"
        >
          ✨ Atur banner Beranda
        </button>
        <Link
          href="/prosedur/baru"
          className="rounded-xl bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-brand-800 sm:text-sm"
        >
          + Tambah prosedur
        </Link>
      </div>

      {modal === "pantauan" && (
        <ReadMonitorModal
          procedures={procedures}
          employees={employees}
          reads={reads}
          onClose={() => setModal(null)}
        />
      )}

      {modal === "banner" && (
        <BannerEditorModal
          initial={banner}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

function ReadMonitorModal({
  procedures,
  employees,
  reads,
  onClose,
}: {
  procedures: MonitorProcedure[];
  employees: MonitorEmployee[];
  reads: MonitorRead[];
  onClose: () => void;
}) {
  const mandatoryProcs = useMemo(() => procedures.filter((p) => p.is_mandatory), [procedures]);
  const [selectedId, setSelectedId] = useState<string>(mandatoryProcs[0]?.id ?? procedures[0]?.id ?? "");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [showAllProcs, setShowAllProcs] = useState(mandatoryProcs.length === 0);

  const listProcs = showAllProcs ? procedures : mandatoryProcs;
  const activeProc = listProcs.find((p) => p.id === selectedId) ?? listProcs[0] ?? null;

  const readMap = useMemo(() => {
    const map = new Map<string, Map<string, MonitorRead>>();
    for (const r of reads) {
      let inner = map.get(r.procedure_id);
      if (!inner) {
        inner = new Map();
        map.set(r.procedure_id, inner);
      }
      inner.set(r.employee_id, r);
    }
    return map;
  }, [reads]);

  const deptList = useMemo(() => {
    const set = new Set(employees.map((e) => e.dept_code).filter((d): d is string => Boolean(d)));
    return [...set].sort();
  }, [employees]);

  const filteredEmployees = useMemo(
    () => (deptFilter === "all" ? employees : employees.filter((e) => e.dept_code === deptFilter)),
    [employees, deptFilter],
  );

  const breakdown = useMemo(() => {
    if (!activeProc) return { read: [], unread: [] as { emp: MonitorEmployee; outdated: boolean }[] };
    const procReads = readMap.get(activeProc.id);
    const read: { emp: MonitorEmployee; read_at: string }[] = [];
    const unread: { emp: MonitorEmployee; outdated: boolean }[] = [];
    for (const emp of filteredEmployees) {
      const mark = procReads?.get(emp.id);
      const st = readStatusOf(activeProc.revision, mark);
      if (st === "read" && mark) read.push({ emp, read_at: mark.read_at });
      else unread.push({ emp, outdated: st === "outdated" });
    }
    read.sort((a, b) => b.read_at.localeCompare(a.read_at));
    unread.sort((a, b) => a.emp.full_name.localeCompare(b.emp.full_name, "id"));
    return { read, unread };
  }, [activeProc, filteredEmployees, readMap]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Pantauan baca SOP"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Pantauan Baca SOP Karyawan</h2>
            <p className="text-xs text-slate-500">
              Cek siapa saja yang sudah mengonfirmasi baca SOP wajib (total {employees.length} karyawan aktif).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowAllProcs(false);
                  if (mandatoryProcs[0]) setSelectedId(mandatoryProcs[0].id);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  !showAllProcs ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                SOP Wajib ({mandatoryProcs.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAllProcs(true);
                  if (!activeProc && procedures[0]) setSelectedId(procedures[0].id);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  showAllProcs ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                Semua Prosedur ({procedures.length})
              </button>
            </div>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter departemen karyawan"
              className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-brand-600"
            >
              <option value="all">Semua departemen ({employees.length})</option>
              {deptList.map((d) => (
                <option key={d} value={d}>
                  Dept {d}
                </option>
              ))}
            </select>
          </div>

          {listProcs.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
              Belum ada SOP yang ditandai <strong>Wajib dibaca</strong>. Buka salah satu SOP lalu klik{" "}
              <strong>Ubah</strong> dan centang <em>Tandai sebagai SOP Wajib Dibaca</em>.
            </div>
          ) : (
            <>
              {/* Pilih prosedur */}
              <div className="mt-4">
                <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
                  Pilih SOP yang dipantau
                  <select
                    value={activeProc?.id ?? ""}
                    onChange={(e) => setSelectedId(e.target.value)}
                    className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-brand-600"
                  >
                    {listProcs.map((p) => {
                      const pReads = readMap.get(p.id);
                      const count = employees.filter(
                        (e) => readStatusOf(p.revision, pReads?.get(e.id)) === "read",
                      ).length;
                      return (
                        <option key={p.id} value={p.id}>
                          {p.sop_code ? `[${p.sop_code}] ` : ""}
                          {p.title} — {count}/{employees.length} sudah baca
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>

              {activeProc && (
                <div className="mt-4 flex flex-col gap-4">
                  {/* Ringkasan bar */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-bold text-slate-900">
                        {breakdown.read.length} dari {filteredEmployees.length} karyawan sudah membaca (versi{" "}
                        {activeProc.revision})
                      </span>
                      <span className="font-bold text-brand-700">
                        {filteredEmployees.length > 0
                          ? Math.round((breakdown.read.length / filteredEmployees.length) * 100)
                          : 0}
                        %
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-brand-600 transition-all"
                        style={{
                          width: `${
                            filteredEmployees.length > 0
                              ? Math.round((breakdown.read.length / filteredEmployees.length) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Daftar Belum & Sudah */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-amber-900">
                        Belum membaca ({breakdown.unread.length})
                      </h3>
                      {breakdown.unread.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-500">Semua karyawan sudah membaca!</p>
                      ) : (
                        <ul className="mt-2 max-h-60 divide-y divide-amber-100 overflow-y-auto text-xs">
                          {breakdown.unread.map(({ emp, outdated }) => (
                            <li key={emp.id} className="flex items-center justify-between gap-2 py-1.5">
                              <span className="font-medium text-slate-800">{emp.full_name}</span>
                              <span className="flex shrink-0 items-center gap-1">
                                {outdated && (
                                  <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                                    Baca ulang
                                  </span>
                                )}
                                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                  {emp.dept_code ?? "-"}
                                </span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-3.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-brand-900">
                        Sudah membaca ({breakdown.read.length})
                      </h3>
                      {breakdown.read.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-500">Belum ada yang mengonfirmasi baca.</p>
                      ) : (
                        <ul className="mt-2 max-h-60 divide-y divide-brand-100 overflow-y-auto text-xs">
                          {breakdown.read.map(({ emp, read_at }) => (
                            <li key={emp.id} className="flex items-center justify-between gap-2 py-1.5">
                              <div className="min-w-0">
                                <p className="truncate font-medium text-slate-800">{emp.full_name}</p>
                                <p className="text-[10px] text-slate-500">{formatDateTime(read_at)}</p>
                              </div>
                              <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                {emp.dept_code ?? "-"}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function BannerEditorModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: HomeBannerConfig;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [isActive, setIsActive] = useState(initial.is_active);
  const [badge, setBadge] = useState(initial.badge);
  const [title, setTitle] = useState(initial.title);
  const [message, setMessage] = useState(initial.message);
  const [ctaLabel, setCtaLabel] = useState(initial.cta_label);
  const [ctaHref, setCtaHref] = useState(initial.cta_href);
  const [theme, setTheme] = useState<BannerTheme>(initial.theme);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const activeThemeClass =
    THEME_CHOICES.find((t) => t.value === theme)?.preview ?? THEME_CHOICES[0].preview;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveHomeBanner({
        is_active: isActive,
        badge,
        title,
        message,
        cta_label: ctaLabel,
        cta_href: ctaHref,
        theme,
      });
      if (!res.ok) return setError(res.message);
      onSaved();
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Atur banner Beranda"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Atur Banner Beranda</h2>
            <p className="text-xs text-slate-500">
              Banner tampil mencolok di bagian atas Beranda seluruh karyawan untuk mengajak membaca SOP.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            ✕
          </button>
        </div>

        <form onSubmit={submit} className="flex-1 overflow-y-auto p-5">
          {/* Pratinjau langsung */}
          <div className="mb-5">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Pratinjau di Beranda
            </p>
            <div className={`relative overflow-hidden rounded-2xl p-4 shadow-sm ${activeThemeClass} ${!isActive ? "opacity-50" : ""}`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold">
                    ✨ {badge.trim() || "Panduan Kerja"}
                  </span>
                  <p className="mt-1.5 text-base font-bold leading-snug">
                    {title.trim() || "Judul banner di sini"}
                  </p>
                  {message.trim() && <p className="mt-1 text-xs text-white/90">{message.trim()}</p>}
                </div>
                <span className="inline-flex shrink-0 self-start rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-brand-900 shadow-xs sm:self-center">
                  {ctaLabel.trim() || "Buka Prosedur"} →
                </span>
              </div>
              {!isActive && (
                <p className="mt-2 text-[11px] font-semibold text-white/90">
                  (Sedang nonaktif — tidak tampil di Beranda karyawan)
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-brand-700"
              />
              <span>Tampilkan banner ini di halaman Beranda</span>
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Label kecil (Badge)
                <input
                  value={badge}
                  onChange={(e) => setBadge(e.target.value)}
                  maxLength={40}
                  placeholder="Mis. Pembaruan SOP"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal outline-none focus:border-brand-600"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Tema warna
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as BannerTheme)}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal outline-none focus:border-brand-600"
                >
                  {THEME_CHOICES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Judul banner
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="Mis. SOP & Panduan Kerja Crustea Kini Lebih Ringkas!"
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal outline-none focus:border-brand-600"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Pesan singkat (maks. 2 baris)
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={2}
                maxLength={280}
                placeholder="Kalimat ajakan singkat untuk karyawan..."
                className="rounded-lg border border-slate-300 bg-white p-3 text-sm font-normal outline-none focus:border-brand-600"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Teks tombol aksi
                <input
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  maxLength={40}
                  placeholder="Buka Prosedur"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal outline-none focus:border-brand-600"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Alamat tujuan tombol
                <input
                  value={ctaHref}
                  onChange={(e) => setCtaHref(e.target.value)}
                  placeholder="/prosedur"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal outline-none focus:border-brand-600"
                />
              </label>
            </div>

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={pending}
                className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                {pending ? "Menyimpan..." : "Simpan banner"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
