"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  buildOnboardingSchedule,
  type BenefitStatus,
  type MilestoneScheduleState,
  type OnboardingChecks,
  type OnboardingKey,
} from "@/lib/sales-order";
import { saveLeadOnboarding } from "../actions";

const STATE_BADGE: Record<MilestoneScheduleState, { label: string; style: string }> = {
  done: { label: "✓ Selesai", style: "bg-brand-100 text-brand-900" },
  overdue: { label: "Terlewat", style: "bg-red-100 text-red-800" },
  due_today: { label: "Hari ini", style: "bg-amber-200 text-amber-950" },
  upcoming: { label: "Terjadwal", style: "bg-slate-100 text-slate-600" },
  flexible: { label: "Akhir siklus", style: "bg-slate-100 text-slate-600" },
};

// Kartu progres Onboarding & Pemastian Manfaat pasca instalasi (H+1, H+7, H+30, Akhir Siklus).
export default function OnboardingPanel({
  leadId,
  installedOn,
  initialChecks,
  today,
  canUpdate,
  migrationReady,
}: {
  leadId: string;
  installedOn: string | null;
  initialChecks: OnboardingChecks;
  today: string;
  canUpdate: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [checks, setChecks] = useState<OnboardingChecks>(initialChecks);
  const [editingKey, setEditingKey] = useState<OnboardingKey | null>(null);
  const [note, setNote] = useState("");
  const [benefit, setBenefit] = useState<BenefitStatus | "">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const items = buildOnboardingSchedule(installedOn, checks, today);
  const doneCount = items.filter((i) => i.state === "done").length;

  const openForm = (key: OnboardingKey) => {
    const existing = checks[key];
    setEditingKey(key);
    setNote(existing?.note ?? "");
    setBenefit(existing?.benefit_status ?? "");
    setError(null);
  };

  const submit = (key: OnboardingKey, done: boolean) => {
    setError(null);
    startTransition(async () => {
      const res = await saveLeadOnboarding(leadId, key, done, done ? note : "", done ? benefit : "");
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setChecks(res.checks);
      setEditingKey(null);
      setNote("");
      setBenefit("");
      router.refresh();
    });
  };

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-brand-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900">Onboarding &amp; Pemastian Manfaat</h2>
          <p className="text-xs text-slate-500">
            Jadwal pengecekan proaktif pasca instalasi{installedOn ? ` (BAST ${formatDate(installedOn)})` : ""}.
          </p>
        </div>
        <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-800">
          {doneCount} / {items.length} selesai
        </span>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-brand-600 transition-all duration-300"
          style={{ width: `${Math.round((doneCount / items.length) * 100)}%` }}
        />
      </div>

      {!migrationReady && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Jalankan migrasi <code>110_penjualan_order_owner_dan_onboarding.sql</code> di Supabase untuk menyimpan progres onboarding.
        </p>
      )}

      <ol className="flex flex-col gap-2.5">
        {items.map((m) => {
          const badge = STATE_BADGE[m.state];
          const isEditing = editingKey === m.key;
          return (
            <li
              key={m.key}
              className={`rounded-xl border p-3 ${
                m.state === "done"
                  ? "border-brand-200 bg-brand-50/40"
                  : m.state === "overdue"
                    ? "border-red-200 bg-red-50/30"
                    : m.state === "due_today"
                      ? "border-amber-300 bg-amber-50/50"
                      : "border-slate-200 bg-slate-50/40"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.style}`}>
                      {badge.label}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{m.title}</span>
                    {m.dueDate && (
                      <span className="text-xs text-slate-500">· target {formatDate(m.dueDate)}</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{m.description}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">PIC: {m.picLabel}</p>
                </div>

                {canUpdate && migrationReady && !isEditing && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    {m.entry ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openForm(m.key)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Ubah catatan
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => submit(m.key, false)}
                          className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          Batalkan
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openForm(m.key)}
                        className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                      >
                        ✓ Catat selesai
                      </button>
                    )}
                  </div>
                )}
              </div>

              {m.entry && !isEditing && (
                <div className="mt-2 rounded-lg border border-brand-100 bg-white px-3 py-2 text-xs text-slate-700">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-brand-900">
                      Dicatat oleh {m.entry.done_by_name ?? "Tim"} · {formatDateTime(m.entry.done_at)}
                    </span>
                    {m.entry.benefit_status === "terbukti" && (
                      <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-900">
                        Manfaat: Terbukti
                      </span>
                    )}
                    {m.entry.benefit_status === "belum_terbukti" && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                        Manfaat: Belum terbukti (perlu tindak lanjut)
                      </span>
                    )}
                  </div>
                  {m.entry.note && <p className="mt-1 whitespace-pre-wrap text-slate-700">{m.entry.note}</p>}
                </div>
              )}

              {isEditing && (
                <div className="mt-2.5 flex flex-col gap-2 rounded-lg border border-brand-200 bg-white p-3">
                  {m.supportsBenefit && (
                    <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                      <span>Status pemastian manfaat (opsional)</span>
                      <SearchableSelect
                        value={benefit}
                        onChange={(v) => setBenefit(v as BenefitStatus | "")}
                        searchable={false}
                        ariaLabel="Status pemastian manfaat"
                        className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-normal outline-none focus:border-brand-600"
                        options={[
                          { value: "", label: "Belum ditetapkan" },
                          { value: "terbukti", label: "Terbukti (ada perbaikan vs baseline)" },
                          { value: "belum_terbukti", label: "Belum terbukti (perlu kalibrasi/pelatihan ulang)" },
                        ]}
                      />
                    </div>
                  )}
                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    Catatan hasil pengecekan
                    <textarea
                      rows={2}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="mis. Data sensor masuk normal, dashboard sudah dibuka petambak, hemat listrik ±20%"
                      className="rounded-lg border border-slate-300 bg-white p-2 text-xs font-normal outline-none focus:border-brand-600"
                    />
                  </label>
                  {error && <p className="text-xs font-medium text-red-700">{error}</p>}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => submit(m.key, true)}
                      className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
                    >
                      {pending ? "Menyimpan..." : "Simpan"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
