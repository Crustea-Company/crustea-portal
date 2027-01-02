"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DatePreview from "@/components/DatePreview";
import DraftBanner from "@/components/DraftBanner";
import PicGroupCard from "@/components/PicGroupCard";
import SearchableSelect from "@/components/SearchableSelect";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { groupItemsByPic } from "@/lib/group-by-pic";
import type { Employee } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  LEAVE_ACTION_LABEL,
  LEAVE_STATUS_LABEL,
  LEAVE_STATUS_STYLE,
  LEAVE_TYPES,
  LEAVE_TYPE_HINT,
  LEAVE_TYPE_LABEL,
  canCancelLeave,
  computeQuotaSummary,
  countLeaveWorkdays,
  defaultAnnualQuota,
  isHrReviewer,
  leaveActionFor,
  requiresMedicalNote,
  type LeaveEventRow,
  type LeaveRequestRow,
  type LeaveType,
} from "@/lib/leave";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { useFormDraft } from "@/lib/use-form-draft";
import {
  cancelLeaveAction,
  decideLeaveAction,
  saveLeaveQuotaAction,
  submitLeaveAction,
} from "./actions";

export type LeaveEmployeeLite = {
  id: string;
  full_name: string;
  dept_code: string | null;
  emp_status: string;
};

export type LeaveQuotaRow = {
  employee_id: string;
  year: number;
  annual_days: number;
  note: string | null;
};

type TabKey = "saya" | "tinjau" | "kuota";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 sm:text-sm";

export default function LeaveWorkspace({
  me,
  today,
  currentYear,
  requests,
  eventsByLeave,
  attachmentsByLeave,
  quotas,
  employees,
  holidays,
  initialTab,
  initialOpenId,
  migrationMissing,
}: {
  me: Pick<Employee, "id" | "full_name" | "app_role" | "dept_code" | "emp_status">;
  today: string;
  currentYear: number;
  requests: LeaveRequestRow[];
  eventsByLeave: Record<string, LeaveEventRow[]>;
  attachmentsByLeave: Record<string, ModuleAttachmentRow[]>;
  quotas: LeaveQuotaRow[];
  employees: LeaveEmployeeLite[];
  holidays: string[];
  initialTab?: string;
  initialOpenId?: string;
  migrationMissing: boolean;
}) {
  const router = useRouter();
  const isHr = isHrReviewer(me);
  const canReviewTab = isHr || me.app_role === "head" || me.app_role === "ceo";

  const holidaySet = useMemo(() => new Set(holidays), [holidays]);
  const quotaMap = useMemo(() => {
    const m = new Map<string, LeaveQuotaRow>();
    for (const q of quotas) m.set(q.employee_id, q);
    return m;
  }, [quotas]);

  const quotaOf = (empId: string, empStatus: string) =>
    quotaMap.get(empId)?.annual_days ?? defaultAnnualQuota(empStatus);

  const myRequests = useMemo(
    () => requests.filter((r) => r.employee_id === me.id),
    [requests, me.id],
  );
  const myQuota = useMemo(
    () => computeQuotaSummary(quotaOf(me.id, me.emp_status), myRequests, currentYear),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me.id, me.emp_status, myRequests, currentYear, quotaMap],
  );

  // Antrean tinjau: pengajuan orang lain (atau milik sendiri bila admin) yang bisa dilihat peninjau.
  const reviewableRequests = useMemo(
    () =>
      requests
        .filter((r) => r.employee_id !== me.id || me.app_role === "admin")
        .sort((a, b) => {
          const aTurn = leaveActionFor(me, a) ? 1 : 0;
          const bTurn = leaveActionFor(me, b) ? 1 : 0;
          if (aTurn !== bTurn) return bTurn - aTurn;
          return b.created_at.localeCompare(a.created_at);
        }),
    [requests, me],
  );

  const waitingForMeCount = useMemo(
    () => reviewableRequests.filter((r) => Boolean(leaveActionFor(me, r))).length,
    [reviewableRequests, me],
  );

  const defaultTab: TabKey =
    initialTab === "kuota" && isHr
      ? "kuota"
      : initialTab === "tinjau" && canReviewTab
        ? "tinjau"
        : "saya";

  const [tab, setTab] = useState<TabKey>(defaultTab);
  const [formOpen, setFormOpen] = useState(false);
  const [editingLeave, setEditingLeave] = useState<LeaveRequestRow | null>(null);
  const [openId, setOpenId] = useState<string | null>(initialOpenId ?? null);
  const [reviewGroupMode, setReviewGroupMode] = useState<"list" | "pic">("list");
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);

  const openNewForm = () => {
    setEditingLeave(null);
    setFormOpen(true);
    setTab("saya");
  };

  const openRevisionForm = (row: LeaveRequestRow) => {
    setEditingLeave(row);
    setFormOpen(true);
    setTab("saya");
  };

  return (
    <div className="flex flex-col gap-5">
      {migrationMissing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-bold">Tabel database Cuti &amp; Izin (migrasi 106) belum diaktifkan</p>
          <p className="mt-1 text-xs leading-relaxed">
            Jalankan file <code className="rounded bg-amber-100 px-1 py-0.5">migrations/106_cuti_dan_izin.sql</code> di{" "}
            <strong>Supabase → SQL Editor</strong> agar pengajuan, kuota cuti, dan tampilan Kalender aktif.
          </p>
        </div>
      )}

      {/* Ringkasan Kuota Cuti Tahunan Saya */}
      <CollapsibleCard
        title={`Jatah Cuti Tahunan ${currentYear}`}
        titleClassName="text-xs font-semibold uppercase tracking-wider text-brand-700"
        subtitle={
          <>
            Status kerja: <strong className="text-slate-900">{me.emp_status}</strong>
            {quotaMap.get(me.id)?.note ? ` · ${quotaMap.get(me.id)?.note}` : ""}
          </>
        }
        actions={
          <button
            type="button"
            onClick={openNewForm}
            disabled={migrationMissing}
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            + Ajukan Cuti / Izin
          </button>
        }
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <StatBox label="Jatah tahun ini" value={`${myQuota.quota} hari`} />
          <StatBox label="Sudah dipakai" value={`${myQuota.used} hari`} />
          <StatBox label="Sedang menunggu" value={`${myQuota.pending} hari`} muted={myQuota.pending === 0} />
          <StatBox label="Sisa tersedia" value={`${myQuota.availableForNew} hari`} accent />
        </div>

        {myQuota.quota === 0 && (
          <p className="mt-2.5 text-xs text-slate-500">
            Status <strong>{me.emp_status}</strong> memiliki jatah bawaan 0 hari untuk Cuti Tahunan (kecuali diatur khusus oleh Corporate Affairs). Pengajuan <strong>Sakit</strong>, <strong>Izin Khusus</strong>, dan <strong>Izin Pribadi</strong> tetap dapat diajukan kapan saja.
          </p>
        )}
      </CollapsibleCard>

      {flash && (
        <div
          role="status"
          className={`anim-pop-in flex items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-sm font-medium ${
            flash.ok ? "border border-brand-200 bg-brand-50 text-brand-900" : "border border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{flash.text}</span>
          <button type="button" onClick={() => setFlash(null)} className="text-xs underline">
            Tutup
          </button>
        </div>
      )}

      {/* Form Pengajuan / Perbaikan */}
      {formOpen && (
        <LeaveRequestForm
          me={me}
          today={today}
          currentYear={currentYear}
          myQuota={myQuota}
          holidays={holidaySet}
          employees={employees}
          editing={editingLeave}
          initialAttachments={editingLeave ? (attachmentsByLeave[editingLeave.id] ?? []) : []}
          onCancel={() => {
            setFormOpen(false);
            setEditingLeave(null);
          }}
          onSuccess={(msg, newId) => {
            setFormOpen(false);
            setEditingLeave(null);
            setFlash({ ok: true, text: msg });
            if (newId) setOpenId(newId);
            router.refresh();
          }}
        />
      )}

      {/* Tab Utama */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        <TabButton active={tab === "saya"} onClick={() => setTab("saya")}>
          Pengajuan Saya ({myRequests.length})
        </TabButton>
        {canReviewTab && (
          <TabButton active={tab === "tinjau"} onClick={() => setTab("tinjau")}>
            Tinjau Tim
            {waitingForMeCount > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-white">
                {waitingForMeCount}
              </span>
            )}
          </TabButton>
        )}
        {isHr && (
          <TabButton active={tab === "kuota"} onClick={() => setTab("kuota")}>
            Atur Kuota Cuti ({currentYear})
          </TabButton>
        )}
      </div>

      {/* Isi Tab: Pengajuan Saya */}
      {tab === "saya" && (
        <section className="flex flex-col gap-3">
          {myRequests.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
              Belum ada pengajuan Cuti, Izin, atau Sakit. Klik <strong>+ Ajukan Cuti / Izin</strong> di atas untuk membuat pengajuan baru.
            </div>
          ) : (
            myRequests.map((r) => (
              <LeaveCard
                key={r.id}
                row={r}
                me={me}
                today={today}
                expanded={openId === r.id}
                onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
                events={eventsByLeave[r.id] ?? []}
                attachments={attachmentsByLeave[r.id] ?? []}
                onRevise={() => openRevisionForm(r)}
                onChanged={(msg) => {
                  setFlash({ ok: true, text: msg });
                  router.refresh();
                }}
                onError={(msg) => setFlash({ ok: false, text: msg })}
              />
            ))
          )}
        </section>
      )}

      {/* Isi Tab: Tinjau Tim (Atasan / CEO / Corporate Affairs) */}
      {tab === "tinjau" && canReviewTab && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              Alur 2 tahap: <strong>Atasan / Head Departemen</strong> (atau CEO untuk Head) menyetujui lebih dulu, lalu{" "}
              <strong>Corporate Affairs (HR)</strong> memverifikasi akhir. Alasan &amp; surat dokter hanya terlihat oleh pihak yang berwenang.
            </p>
            {reviewableRequests.length > 0 && (
              <div className="inline-flex shrink-0 rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setReviewGroupMode("list")}
                  aria-pressed={reviewGroupMode === "list"}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    reviewGroupMode === "list" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Daftar
                </button>
                <button
                  type="button"
                  onClick={() => setReviewGroupMode("pic")}
                  aria-pressed={reviewGroupMode === "pic"}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    reviewGroupMode === "pic" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Per PIC / Karyawan
                </button>
              </div>
            )}
          </div>
          {reviewableRequests.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
              Belum ada pengajuan cuti/izin tim yang masuk.
            </div>
          ) : reviewGroupMode === "pic" ? (
            <div className="anim-page-in flex flex-col gap-3">
              {groupItemsByPic(reviewableRequests, {
                getPic: (r) => ({
                  key: r.employee_id,
                  name: r.employee?.full_name ?? null,
                  deptCode: r.employee?.dept_code ?? null,
                }),
                unassignedLabel: "Karyawan tidak dikenal",
                sort: "count_desc",
              }).map((g) => {
                const first = g.items[0];
                const empStatus = first.employee?.emp_status ?? "PKWTT";
                const empRows = requests.filter((x) => x.employee_id === first.employee_id);
                const empQuota = computeQuotaSummary(quotaOf(first.employee_id, empStatus), empRows, currentYear);
                const totalDays = g.items.reduce((sum, r) => sum + r.work_days, 0);
                return (
                  <PicGroupCard
                    key={g.key}
                    name={g.name}
                    deptCode={g.deptCode}
                    subtitle={`Status ${empStatus} · sisa cuti tahunan ${empQuota.availableForNew}/${empQuota.quota} hari`}
                    countLabel={`${g.items.length} pengajuan`}
                    metric={`${totalDays} hari`}
                  >
                    <div className="flex flex-col gap-2.5 p-3">
                      {g.items.map((r) => {
                        const rowQuota = computeQuotaSummary(
                          quotaOf(r.employee_id, empStatus),
                          empRows,
                          Number(r.start_date.slice(0, 4)),
                        );
                        return (
                          <LeaveCard
                            key={r.id}
                            row={r}
                            me={me}
                            today={today}
                            expanded={openId === r.id}
                            onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
                            events={eventsByLeave[r.id] ?? []}
                            attachments={attachmentsByLeave[r.id] ?? []}
                            showRequester={false}
                            requesterQuotaSummary={rowQuota}
                            onRevise={r.employee_id === me.id ? () => openRevisionForm(r) : undefined}
                            onChanged={(msg) => {
                              setFlash({ ok: true, text: msg });
                              router.refresh();
                            }}
                            onError={(msg) => setFlash({ ok: false, text: msg })}
                          />
                        );
                      })}
                    </div>
                  </PicGroupCard>
                );
              })}
            </div>
          ) : (
            reviewableRequests.map((r) => {
              const empStatus = r.employee?.emp_status ?? "PKWTT";
              const empRows = requests.filter((x) => x.employee_id === r.employee_id);
              const empQuota = computeQuotaSummary(
                quotaOf(r.employee_id, empStatus),
                empRows,
                Number(r.start_date.slice(0, 4)),
              );
              return (
                <LeaveCard
                  key={r.id}
                  row={r}
                  me={me}
                  today={today}
                  expanded={openId === r.id}
                  onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
                  events={eventsByLeave[r.id] ?? []}
                  attachments={attachmentsByLeave[r.id] ?? []}
                  showRequester
                  requesterQuotaSummary={empQuota}
                  onRevise={r.employee_id === me.id ? () => openRevisionForm(r) : undefined}
                  onChanged={(msg) => {
                    setFlash({ ok: true, text: msg });
                    router.refresh();
                  }}
                  onError={(msg) => setFlash({ ok: false, text: msg })}
                />
              );
            })
          )}
        </section>
      )}

      {/* Isi Tab: Atur Kuota Cuti (khusus HR / Corporate Affairs & Admin) */}
      {tab === "kuota" && isHr && (
        <QuotaManager
          year={currentYear}
          employees={employees}
          quotas={quotaMap}
          requests={requests}
          onSaved={(msg) => {
            setFlash({ ok: true, text: msg });
            router.refresh();
          }}
          onError={(msg) => setFlash({ ok: false, text: msg })}
        />
      )}

      {/* Bagian Klaim Lembur (tetap ditandai segera hadir sesuai kesepakatan Tahap 2) */}
      <CollapsibleCard
        tone="dashed"
        title="Klaim Lembur"
        titleClassName="font-semibold text-slate-800"
        badge={
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
            Segera hadir
          </span>
        }
      >
        <p className="text-xs text-slate-600">
          Akan dibuka setelah skema perhitungan lembur di Peraturan Perusahaan &amp; slip gaji ditetapkan.
        </p>
      </CollapsibleCard>
    </div>
  );
}

function StatBox({ label, value, accent = false, muted = false }: { label: string; value: string; accent?: boolean; muted?: boolean }) {
  return (
    <div
      className={`rounded-xl border px-3 py-2.5 ${
        accent ? "border-brand-300 bg-brand-50" : "border-slate-200 bg-slate-50/60"
      }`}
    >
      <p className={`text-[11px] font-medium ${accent ? "text-brand-800" : "text-slate-500"}`}>{label}</p>
      <p
        className={`mt-0.5 text-lg font-bold tabular-nums ${
          accent ? "text-brand-900" : muted ? "text-slate-400" : "text-slate-900"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ${
        active
          ? "bg-brand-700 text-white shadow-2xs"
          : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}

type LeaveDraftData = {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  backupId: string;
};

function LeaveRequestForm({
  me,
  today,
  currentYear,
  myQuota,
  holidays,
  employees,
  editing,
  initialAttachments,
  onCancel,
  onSuccess,
}: {
  me: Pick<Employee, "id" | "full_name">;
  today: string;
  currentYear: number;
  myQuota: { quota: number; used: number; pending: number; availableForNew: number };
  holidays: Set<string>;
  employees: LeaveEmployeeLite[];
  editing: LeaveRequestRow | null;
  initialAttachments: ModuleAttachmentRow[];
  onCancel: () => void;
  onSuccess: (msg: string, id?: string) => void;
}) {
  const [leaveType, setLeaveType] = useState<LeaveType>(editing?.leave_type ?? "annual");
  const [startDate, setStartDate] = useState(editing?.start_date ?? today);
  const [endDate, setEndDate] = useState(editing?.end_date ?? today);
  const [reason, setReason] = useState(editing?.reason ?? "");
  const [backupId, setBackupId] = useState(editing?.backup_id ?? "");
  const [attachments, setAttachments] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(initialAttachments, me.id),
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const draftValue = useMemo<LeaveDraftData>(
    () => ({ leaveType, startDate, endDate, reason, backupId }),
    [leaveType, startDate, endDate, reason, backupId],
  );
  const draft = useFormDraft<LeaveDraftData>({
    employeeId: me.id,
    formKey: "cuti-izin-baru",
    enabled: !editing,
    value: draftValue,
    hasContent: (d) => Boolean(d.reason.trim() || d.backupId || d.startDate !== today || d.endDate !== today),
    onRestore: (d) => {
      if (d.leaveType) setLeaveType(d.leaveType);
      if (d.startDate) setStartDate(d.startDate);
      if (d.endDate) setEndDate(d.endDate);
      if (typeof d.reason === "string") setReason(d.reason);
      if (typeof d.backupId === "string") setBackupId(d.backupId);
    },
  });

  const workDays = useMemo(
    () => countLeaveWorkdays(startDate, endDate, holidays),
    [startDate, endDate, holidays],
  );
  const needDoc = requiresMedicalNote(leaveType, workDays);
  const isSameYear = Number(startDate.slice(0, 4)) === currentYear;
  const overQuota = leaveType === "annual" && isSameYear && workDays > myQuota.availableForNew;
  const peers = useMemo(() => employees.filter((e) => e.id !== me.id), [employees, me.id]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    if (!startDate || !endDate || endDate < startDate) {
      return setError("Tanggal selesai tidak boleh sebelum tanggal mulai.");
    }
    if (workDays <= 0) {
      return setError("Rentang tanggal ini hanya jatuh pada akhir pekan / hari libur (0 hari kerja).");
    }
    if (needDoc && attachments.length === 0) {
      return setError("Izin Sakit lebih dari 1 hari kerja wajib melampirkan surat dokter.");
    }
    if (!reason.trim()) return setError("Alasan cuti/izin wajib diisi.");

    start(async () => {
      const res = await submitLeaveAction({
        leaveType,
        startDate,
        endDate,
        reason: reason.trim(),
        backupId: backupId || null,
        editId: editing?.id ?? null,
        attachments: formItemsToModuleAttachments(attachments),
      });
      if (!res.ok) return setError(res.message);
      if (!editing) draft.clear();
      onSuccess(res.message, res.id);
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="anim-page-in flex flex-col gap-4 rounded-2xl border border-brand-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {editing ? `Perbaiki Pengajuan ${editing.number}` : "Formulir Pengajuan Cuti / Izin"}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Alur persetujuan: Atasan / Head Departemen → Corporate Affairs (HR).
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg px-2 py-1 text-sm font-medium text-slate-500 hover:bg-slate-100"
        >
          Tutup
        </button>
      </div>

      {editing?.decision_note && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-950">
          <strong>Catatan perbaikan sebelumnya:</strong> {editing.decision_note}
        </div>
      )}

      {!editing && (
        <DraftBanner
          compact
          savedAt={draft.restoredAt}
          onDiscard={() =>
            draft.discard(() => {
              setLeaveType("annual");
              setStartDate(today);
              setEndDate(today);
              setReason("");
              setBackupId("");
            })
          }
        />
      )}

      {/* Pilih Jenis Cuti/Izin */}
      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-sm font-medium text-slate-700">Jenis pengajuan</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {LEAVE_TYPES.map((t) => {
            const active = leaveType === t;
            return (
              <label
                key={t}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm transition-colors ${
                  active ? "border-brand-600 bg-brand-50/70" : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="leave_type"
                  checked={active}
                  onChange={() => setLeaveType(t)}
                  className="mt-0.5 h-4 w-4 accent-brand-700"
                />
                <span>
                  <span className="block font-semibold text-slate-900">{LEAVE_TYPE_LABEL[t]}</span>
                  <span className="mt-0.5 block text-xs text-slate-600">{LEAVE_TYPE_HINT[t]}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {/* Rentang Tanggal + Pratinjau Hari Kerja */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Tanggal mulai
          <input
            type="date"
            required
            value={startDate}
            onChange={(e) => {
              const v = e.target.value;
              setStartDate(v);
              if (endDate < v) setEndDate(v);
            }}
            className={inputClass}
          />
          <DatePreview value={startDate} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Tanggal selesai
          <input
            type="date"
            required
            min={startDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
          />
          <DatePreview value={endDate} />
        </label>
      </div>

      <div
        className={`rounded-xl border px-3.5 py-2.5 text-xs ${
          workDays <= 0 || overQuota
            ? "border-red-200 bg-red-50 text-red-800"
            : "border-slate-200 bg-slate-50 text-slate-700"
        }`}
      >
        <p className="font-semibold">
          Durasi terhitung: <span className="text-sm">{workDays} hari kerja</span>{" "}
          <span className="font-normal">(otomatis melewati Sabtu–Minggu &amp; hari libur nasional)</span>
        </p>
        {leaveType === "annual" && isSameYear && (
          <p className="mt-1">
            Sisa jatah Cuti Tahunan Anda saat ini: <strong>{myQuota.availableForNew} hari</strong>
            {overQuota && " — jumlah yang diajukan melebihi sisa jatah."}
          </p>
        )}
      </div>

      {/* Alasan */}
      <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        Alasan / keterangan
        <span className="text-xs font-normal text-slate-500">
          Bersifat privat — hanya terlihat oleh Anda, Atasan peninjau, Corporate Affairs (HR), dan CEO. Tidak tampil di Kalender.
        </span>
        <textarea
          required
          rows={3}
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Contoh: Keperluan keluarga di Bandung / Demam tinggi sesuai anjuran dokter"
          className={inputClass}
        />
      </label>

      {/* Rekan Pengganti (Backup) */}
      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        <span>
          Rekan pengganti (backup) <span className="font-normal text-slate-500">(opsional · tampil di Kalender &amp; WA divisi)</span>
        </span>
        <SearchableSelect
          value={backupId}
          onChange={setBackupId}
          ariaLabel="Rekan pengganti (backup)"
          searchPlaceholder="Cari karyawan…"
          className={inputClass}
          options={[
            { value: "", label: "— Tidak ada / belum ditentukan —" },
            ...peers.map((e) => ({
              value: e.id,
              label: `${e.full_name}${e.dept_code ? ` (${e.dept_code})` : ""}`,
            })),
          ]}
        />
      </div>

      {/* Lampiran Surat Dokter / Pendukung (Google Drive Privat) */}
      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        <span>
          Lampiran dokumen / surat dokter{" "}
          {needDoc ? (
            <span className="font-semibold text-red-700">(Wajib untuk Sakit &gt; 1 hari kerja)</span>
          ) : (
            <span className="font-normal text-slate-500">(opsional · privat, tersimpan di Google Drive perusahaan)</span>
          )}
        </span>
        <FileOrLinkInput
          compact
          items={attachments}
          onChange={setAttachments}
          onUploadingChange={setUploading}
          uploadContext={{ module: "leave", purpose: "proof", employeeId: me.id }}
        />
      </div>

      {needDoc && attachments.length === 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          Pengajuan <strong>Sakit</strong> lebih dari 1 hari kerja ({workDays} hari) wajib melampirkan surat keterangan dokter sebelum dapat dikirim.
        </p>
      )}

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={pending || uploading || workDays <= 0 || overQuota}
          className="rounded-xl bg-brand-700 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {pending ? "Mengirim..." : uploading ? "Menunggu unggahan..." : editing ? "Kirim Ulang Pengajuan" : "Kirim Pengajuan"}
        </button>
      </div>
    </form>
  );
}

function LeaveCard({
  row,
  me,
  today,
  expanded,
  onToggle,
  events,
  attachments,
  showRequester = false,
  requesterQuotaSummary,
  onRevise,
  onChanged,
  onError,
}: {
  row: LeaveRequestRow;
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  today: string;
  expanded: boolean;
  onToggle: () => void;
  events: LeaveEventRow[];
  attachments: ModuleAttachmentRow[];
  showRequester?: boolean;
  requesterQuotaSummary?: { quota: number; used: number; pending: number; remaining: number };
  onRevise?: () => void;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();

  const myTurnLabel = leaveActionFor(me, row);
  const canCancel = canCancelLeave(me, row, today);
  const dateText =
    row.end_date > row.start_date
      ? `${formatDate(row.start_date)} – ${formatDate(row.end_date)}`
      : formatDate(row.start_date);

  const act = (nextStatus: "head_approved" | "approved" | "needs_revision" | "rejected") => {
    if ((nextStatus === "needs_revision" || nextStatus === "rejected") && !note.trim()) {
      onError("Tuliskan catatan/alasan terlebih dahulu sebelum meminta perbaikan atau menolak.");
      return;
    }
    start(async () => {
      const res = await decideLeaveAction({ leaveId: row.id, nextStatus, note: note.trim() });
      if (!res.ok) return onError(res.message);
      setNote("");
      onChanged(res.message);
    });
  };

  const handleCancel = () => {
    const isMine = row.employee_id === me.id;
    const reason = isMine
      ? window.prompt("Alasan pembatalan (opsional):", "")
      : window.prompt("Alasan pembatalan oleh HR (wajib diisi):", "");
    if (reason === null) return;
    if (!isMine && !reason.trim()) {
      onError("Alasan pembatalan wajib diisi oleh HR/Admin.");
      return;
    }
    start(async () => {
      const res = await cancelLeaveAction(row.id, reason);
      if (!res.ok) return onError(res.message);
      onChanged(res.message);
    });
  };

  return (
    <article
      className={`rounded-2xl border bg-white shadow-2xs transition-colors ${
        myTurnLabel ? "border-amber-300 ring-1 ring-amber-200/70" : "border-slate-200"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-slate-500">{row.number}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${LEAVE_STATUS_STYLE[row.status]}`}>
              {LEAVE_STATUS_LABEL[row.status]}
            </span>
            {myTurnLabel && (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
                Giliran Anda
              </span>
            )}
          </div>
          <p className="mt-1 text-sm font-bold text-slate-900">
            {showRequester && row.employee ? `${row.employee.full_name} · ` : ""}
            {LEAVE_TYPE_LABEL[row.leave_type]} ({row.work_days} hari kerja)
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            {dateText}
            {row.backup?.full_name ? ` · Pengganti: ${row.backup.full_name}` : ""}
            {attachments.length > 0 ? ` · 📎 ${attachments.length} lampiran` : ""}
          </p>
        </div>
        <span className="shrink-0 text-xs font-semibold text-brand-700">{expanded ? "Tutup ▲" : "Detail ▼"}</span>
      </button>

      {expanded && (
        <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3.5 text-sm">
          <div>
            <p className="text-xs font-semibold text-slate-500">Alasan</p>
            <p className="mt-0.5 whitespace-pre-line text-slate-800">{row.reason}</p>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
            {row.approver?.full_name && (
              <span>
                Atasan peninjau: <strong className="text-slate-800">{row.approver.full_name}</strong>
              </span>
            )}
            {row.backup?.full_name && (
              <span>
                Rekan pengganti: <strong className="text-slate-800">{row.backup.full_name}</strong>
              </span>
            )}
            {requesterQuotaSummary && row.leave_type === "annual" && (
              <span>
                Kuota tahun {row.start_date.slice(0, 4)} pemohon:{" "}
                <strong className="text-slate-800">
                  terpakai {requesterQuotaSummary.used}/{requesterQuotaSummary.quota} hari (sisa{" "}
                  {requesterQuotaSummary.remaining} hari)
                </strong>
              </span>
            )}
          </div>

          {row.decision_note && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800">
              <strong>Catatan keputusan terakhir:</strong> {row.decision_note}
            </div>
          )}

          {attachments.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-500">Lampiran dokumen (privat)</p>
              <ModuleAttachmentList
                attachments={attachments}
                folderHref={`/cuti-lembur/${row.id}/lampiran`}
                compact
              />
            </div>
          )}

          {/* Panel Persetujuan Atasan / Verifikasi HR */}
          {myTurnLabel && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-xs font-bold text-amber-950">{myTurnLabel}</p>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Catatan (opsional saat menyetujui, wajib saat minta perbaikan / menolak)..."
                className={inputClass}
              />
              <div className="flex flex-wrap gap-2">
                {row.status === "submitted" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act("head_approved")}
                    className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    {busy ? "Memproses..." : "Setujui & Teruskan ke HR"}
                  </button>
                )}
                {row.status === "head_approved" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act("approved")}
                    className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    {busy ? "Memproses..." : "Setujui Akhir (Masuk Kalender)"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("needs_revision")}
                  className="rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-semibold text-orange-800 hover:bg-orange-50 disabled:opacity-50"
                >
                  Minta Perbaikan
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("rejected")}
                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Tolak
                </button>
              </div>
            </div>
          )}

          {/* Aksi Pemohon / Pembatalan */}
          <div className="flex flex-wrap items-center gap-2">
            {row.status === "needs_revision" && onRevise && (
              <button
                type="button"
                onClick={onRevise}
                className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                Perbaiki &amp; Kirim Ulang
              </button>
            )}
            {canCancel && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCancel}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
              >
                Batalkan Pengajuan
              </button>
            )}
          </div>

          {/* Riwayat Persetujuan */}
          {events.length > 0 && (
            <div className="border-t border-slate-100 pt-2.5">
              <p className="mb-1.5 text-xs font-semibold text-slate-500">Riwayat proses</p>
              <ul className="space-y-1 text-xs text-slate-600">
                {events.map((ev) => (
                  <li key={ev.id}>
                    <span className="font-medium text-slate-800">{ev.actor?.full_name ?? "Sistem"}</span>{" "}
                    — {LEAVE_ACTION_LABEL[ev.action] ?? ev.action}
                    {ev.note ? ` ("${ev.note}")` : ""} ·{" "}
                    <span className="text-slate-400">{formatDateTime(ev.created_at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function QuotaManager({
  year,
  employees,
  quotas,
  requests,
  onSaved,
  onError,
}: {
  year: number;
  employees: LeaveEmployeeLite[];
  quotas: Map<string, LeaveQuotaRow>;
  requests: LeaveRequestRow[];
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [editEmpId, setEditEmpId] = useState<string | null>(null);
  const [days, setDays] = useState("12");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [busy, start] = useTransition();

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => {
      const hay = `${e.full_name} ${e.dept_code ?? ""} ${e.emp_status}`.toLowerCase();
      return hay.includes(q);
    });
  }, [employees, search]);

  const startEdit = (e: LeaveEmployeeLite) => {
    const q = quotas.get(e.id);
    setEditEmpId(e.id);
    setDays(String(q?.annual_days ?? defaultAnnualQuota(e.emp_status)));
    setNote(q?.note ?? "");
  };

  const save = (empId: string) => {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 60) {
      onError("Jatah hari harus bilangan bulat antara 0 sampai 60.");
      return;
    }
    start(async () => {
      const res = await saveLeaveQuotaAction({ employeeId: empId, year, annualDays: n, note });
      if (!res.ok) return onError(res.message);
      setEditEmpId(null);
      onSaved(res.message);
    });
  };

  return (
    <section className="flex flex-col gap-3">
      <p className="text-xs text-slate-600">
        Bawaan sistem: <strong>PKWTT = 12 hari/tahun</strong>, <strong>PKWT &amp; Intern = 0 hari</strong>. Corporate Affairs (HR) dapat menyesuaikan jatah manual per karyawan untuk tahun {year}.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="search"
          value={search}
          onChange={(ev) => setSearch(ev.target.value)}
          placeholder="Cari nama karyawan, divisi, atau status..."
          aria-label="Cari nama karyawan"
          className="w-full max-w-sm rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
        />
        <span className="text-xs text-slate-500">
          Menampilkan {filteredEmployees.length} dari {employees.length} karyawan
        </span>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2.5 font-semibold">Karyawan</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold">Jatah {year}</th>
              <th className="px-3 py-2.5 font-semibold">Terpakai</th>
              <th className="px-3 py-2.5 font-semibold">Sisa</th>
              <th className="px-3 py-2.5 font-semibold text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredEmployees.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-sm text-slate-500">
                  Tidak ada karyawan yang cocok dengan &ldquo;{search.trim()}&rdquo;.
                </td>
              </tr>
            ) : (
              filteredEmployees.map((e) => {
              const custom = quotas.get(e.id);
              const baseDays = custom?.annual_days ?? defaultAnnualQuota(e.emp_status);
              const empReqs = requests.filter((r) => r.employee_id === e.id);
              const sum = computeQuotaSummary(baseDays, empReqs, year);
              const isEditing = editEmpId === e.id;

              return (
                <tr key={e.id}>
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-slate-900">{e.full_name}</p>
                    <p className="text-xs text-slate-500">
                      {e.dept_code ?? "-"}
                      {custom?.note ? ` · ${custom.note}` : ""}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">{e.emp_status}</td>
                  <td className="px-3 py-2.5">
                    {isEditing ? (
                      <div className="flex flex-col gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={60}
                          value={days}
                          onChange={(ev) => setDays(ev.target.value)}
                          className="w-20 rounded-lg border border-brand-500 px-2 py-1 text-sm"
                        />
                        <input
                          type="text"
                          value={note}
                          onChange={(ev) => setNote(ev.target.value)}
                          placeholder="Catatan opsional (mis. pro-rata)"
                          className="w-44 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        />
                      </div>
                    ) : (
                      <span className="font-semibold text-slate-900">
                        {baseDays} hari
                        {custom && <span className="ml-1 text-[11px] font-normal text-brand-700">(diatur HR)</span>}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">
                    {sum.used} hari{sum.pending > 0 ? ` (+${sum.pending} menunggu)` : ""}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-brand-800">{sum.remaining} hari</td>
                  <td className="px-3 py-2.5 text-right">
                    {isEditing ? (
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => save(e.id)}
                          className="rounded-lg bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditEmpId(null)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startEdit(e)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Ubah
                      </button>
                    )}
                  </td>
                </tr>
              );
            })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
