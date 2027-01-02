"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import FormattedNumberInput from "@/components/FormattedNumberInput";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { formatHours } from "@/lib/ats";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { achievement, formatWeeks, type KpiItem, type KpiRealization, type Quarter } from "@/lib/kpi";
import type { KpiActivitySummary } from "@/lib/kpi-activity";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/tasks";
import { saveKpiAttachments, setKpiRealization, updateKpiItem } from "./actions";
import KpiItemForm, { type KpiFormOptions } from "./KpiItemForm";

const qLabel = (q: Quarter) => `Q${q.quarter} ${q.year}`;

function barTone(p: number) {
  if (p >= 100) return "bg-logo-leaf";
  if (p >= 50) return "bg-brand-600";
  return "bg-amber-500";
}

function pctTone(p: number) {
  if (p >= 100) return "text-logo-leaf";
  if (p >= 50) return "text-brand-700";
  return "text-amber-700";
}

/**
 * Satu baris item KPI dengan tampilan bersih dan panel "Update progres" terpadu
 * (menggabungkan angka realisasi kuartal, keterangan kuartal, status selesai, dan catatan umum).
 */
export default function KpiItemRow({
  item,
  isMine,
  canEdit,
  deptName,
  manage,
  quarter,
  today,
  real,
  history,
  activity,
  employeeId,
  attachments = [],
}: {
  item: KpiItem;
  isMine: boolean;
  canEdit: boolean;
  deptName: string;
  manage: KpiFormOptions | null;
  quarter: Quarter;
  today?: string;
  real: KpiRealization | null; // realisasi kuartal yang dilihat
  history: KpiRealization[]; // kuartal lain, terbaru dulu
  activity?: KpiActivitySummary;
  employeeId: string;
  attachments?: ModuleAttachmentRow[];
}) {
  const router = useRouter();
  const [editItemOpen, setEditItemOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [flashing, setFlashing] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    if (!flashing) return;
    const t = setTimeout(() => setFlashing(false), 950);
    return () => clearTimeout(t);
  }, [flashing]);

  useEffect(() => {
    if (!savedMsg) return;
    const t = setTimeout(() => setSavedMsg(""), 2600);
    return () => clearTimeout(t);
  }, [savedMsg]);

  function triggerSaved(msg?: string) {
    setFlashing(true);
    if (msg) setSavedMsg(msg);
  }

  // State untuk panel update terpadu
  const initialRealValue = real && !real.auto ? String(real.value) : "";
  const initialRealNote = real && !real.auto ? (real.note ?? "") : "";
  const [draftDone, setDraftDone] = useState(item.is_done);
  const [draftNote, setDraftNote] = useState(item.realization_note ?? "");
  const [draftValue, setDraftValue] = useState(initialRealValue);
  const [draftRealNote, setDraftRealNote] = useState(initialRealNote);
  const [draftAttachments, setDraftAttachments] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(attachments, employeeId),
  );
  const [uploading, setUploading] = useState(false);

  const unit = item.target_unit ? ` ${item.target_unit}` : "";
  const p = real ? achievement(real.value, item.target_value) : null;
  const needsFill = !item.is_done && item.target_value != null && !real;

  const targetParts = [
    item.target_value != null ? `${formatNumber(item.target_value)}${unit}` : null,
    item.target_period === "quarter" ? "per kuartal" : item.target_period === "year" ? "per tahun" : null,
    formatWeeks(item.target_weeks) || null,
  ].filter(Boolean);

  function openUpdatePanel() {
    setError("");
    setDraftDone(item.is_done);
    setDraftNote(item.realization_note ?? "");
    setDraftValue(real && !real.auto ? String(real.value) : "");
    setDraftRealNote(real && !real.auto ? (real.note ?? "") : "");
    setDraftAttachments(moduleAttachmentsToFormItems(attachments, employeeId));
    setUpdateOpen(true);
  }

  async function toggleDoneQuick(nextDone: boolean) {
    setError("");
    setPending(true);
    const res = await updateKpiItem(item.id, nextDone, item.realization_note ?? "");
    setPending(false);
    if (!res.ok) return setError(res.message);
    triggerSaved();
    router.refresh();
  }

  async function saveAll(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const trimmedVal = draftValue.trim();
    const trimmedRealNote = draftRealNote.trim();
    const trimmedNote = draftNote.trim();

    if (trimmedVal === "" && trimmedRealNote !== "") {
      setError("Isi angka realisasi terlebih dahulu bila ingin menambahkan keterangan kuartal.");
      return;
    }

    const parsedVal = trimmedVal === "" ? null : Number(trimmedVal);
    if (parsedVal != null && (!Number.isFinite(parsedVal) || parsedVal < 0)) {
      setError("Angka realisasi harus berupa angka 0 atau lebih.");
      return;
    }

    const prevManualVal = real && !real.auto ? real.value : null;
    const prevManualNote = real && !real.auto ? (real.note ?? "").trim() : "";
    const realChanged = parsedVal !== prevManualVal || trimmedRealNote !== prevManualNote;
    const itemChanged = draftDone !== item.is_done || trimmedNote !== (item.realization_note ?? "").trim();

    const nextAttInputs = formItemsToModuleAttachments(draftAttachments);
    const sigOf = (list: { kind: string; drive_upload_id?: string | null; url?: string | null }[]) =>
      list
        .map((x) => (x.kind === "gdrive" ? `g:${x.drive_upload_id ?? ""}` : `l:${(x.url ?? "").trim()}`))
        .join("|");
    const attChanged = sigOf(nextAttInputs) !== sigOf(attachments);

    if (uploading) {
      setError("Tunggu proses unggah file selesai terlebih dahulu.");
      return;
    }

    if (!realChanged && !itemChanged && !attChanged) {
      setUpdateOpen(false);
      return;
    }

    setPending(true);
    if (realChanged) {
      const r1 = await setKpiRealization(item.id, quarter.year, quarter.quarter, parsedVal, trimmedRealNote);
      if (!r1.ok) {
        setPending(false);
        return setError(r1.message);
      }
    }
    if (itemChanged) {
      const r2 = await updateKpiItem(item.id, draftDone, trimmedNote);
      if (!r2.ok) {
        setPending(false);
        return setError(r2.message);
      }
    }
    if (attChanged) {
      const r3 = await saveKpiAttachments(item.id, nextAttInputs);
      if (!r3.ok) {
        setPending(false);
        return setError(r3.message);
      }
    }
    setPending(false);
    setUpdateOpen(false);
    triggerSaved("Tersimpan");
    router.refresh();
  }

  async function clearManualRealization() {
    setError("");
    setPending(true);
    const res = await setKpiRealization(item.id, quarter.year, quarter.quarter, null, "");
    setPending(false);
    if (!res.ok) return setError(res.message);
    setDraftValue("");
    setDraftRealNote("");
    setUpdateOpen(false);
    triggerSaved("Angka dihapus");
    router.refresh();
  }

  if (editItemOpen && manage) {
    return (
      <li className="p-4">
        <KpiItemForm
          item={item}
          defaultDept={item.dept_code}
          options={manage}
          onDone={() => setEditItemOpen(false)}
          onSaved={(kind) => {
            if (kind === "update") triggerSaved("Detail disimpan");
          }}
        />
      </li>
    );
  }

  const previewVal = draftValue.trim() === "" ? null : Number(draftValue);
  const previewPct = previewVal != null && Number.isFinite(previewVal) ? achievement(previewVal, item.target_value) : null;

  return (
    <li
      className={`flex flex-col gap-3 px-4 py-3.5 transition-colors ${isMine ? "bg-brand-50/25" : "bg-white"} ${
        flashing ? "anim-flash" : ""
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        {/* Kiri: Checkbox + Informasi Utama */}
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <button
            type="button"
            role="checkbox"
            aria-checked={item.is_done}
            aria-label={item.is_done ? `Tandai "${item.item}" belum selesai` : `Tandai "${item.item}" selesai`}
            disabled={!canEdit || pending}
            onClick={() => toggleDoneQuick(!item.is_done)}
            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              item.is_done
                ? "border-logo-leaf bg-logo-leaf text-white"
                : canEdit
                  ? "border-slate-300 bg-white text-transparent hover:border-brand-600"
                  : "border-slate-200 bg-slate-50 text-transparent"
            }`}
          >
            <svg
              viewBox="0 0 16 16"
              className={`h-3.5 w-3.5 transition-transform duration-150 ${item.is_done ? "scale-100" : "scale-75"}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              aria-hidden
            >
              <path d="M3.5 8.5l3 3 6-6.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <div className="min-w-0 flex-1">
            <p className={`text-sm font-medium leading-snug ${item.is_done ? "text-slate-500 line-through" : "text-slate-900"}`}>
              <span className="mr-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 align-baseline text-[11px] font-semibold tabular-nums text-slate-600 no-underline">
                {item.objective_code}
              </span>
              {item.item}
            </p>

            {/* Baris metadata: PIC, Target, Program */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className={isMine ? "font-semibold text-brand-800" : ""}>
                PIC: {item.pic_type === "department" ? `Dept. ${deptName}` : (item.pic?.full_name ?? "-")}
                {isMine ? " (Anda)" : ""}
              </span>
              {targetParts.length > 0 && (
                <span className="tabular-nums text-slate-600">
                  Target: <span className="font-medium text-slate-800">{targetParts.join(" · ")}</span>
                </span>
              )}
              {item.program && (
                <span>
                  Proyek:{" "}
                  <Link href={`/projects?proyek=${item.program.id}`} className="font-medium text-brand-700 hover:underline">
                    {item.program.name}
                  </Link>
                </span>
              )}
            </div>

            {/* Blok Progres Realisasi Kuartal */}
            {(real != null || item.target_value != null) && (
              <div className="mt-2.5 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
                  <span className="text-slate-600">
                    Realisasi {qLabel(quarter)}
                    {real?.auto && (
                      <span className="text-slate-500">
                        {" "}
                        · otomatis dari{" "}
                        <Link
                          href={real.auto_source === "sales" ? "/penjualan" : "/kpi/target"}
                          className="font-medium text-brand-700 hover:underline"
                        >
                          {real.auto_source === "sales" ? "Pipeline penjualan" : "Target kuartal"}
                        </Link>
                      </span>
                    )}
                  </span>
                  {real ? (
                    <span className="tabular-nums font-semibold text-slate-900">
                      {formatNumber(real.value)}
                      {item.target_value != null ? (
                        <span className="font-normal text-slate-500"> / {formatNumber(item.target_value)}</span>
                      ) : null}
                      {unit}
                      {p != null && <span className={`ml-1.5 font-bold ${pctTone(p)}`}>{p}%</span>}
                    </span>
                  ) : (
                    <span className="font-medium text-amber-700">Belum diisi</span>
                  )}
                </div>
                {item.target_value != null && item.target_value > 0 && (
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${p != null ? barTone(p) : "bg-slate-200"}`}
                      style={{ width: `${Math.min(100, p ?? 0)}%` }}
                    />
                  </div>
                )}
                {real?.note && (!real.auto || real.auto_source === "sales") && (
                  <p className={`text-xs ${real.auto ? "text-slate-500" : "text-slate-600"}`}>{real.note}</p>
                )}
              </div>
            )}

            {/* Ringkasan Tugas Terkait & Total Jam Log Kerja (1 baris ringkas, tanpa kotak berlapis) */}
            {activity && (activity.totalTasks > 0 || activity.totalMinutes > 0) && (
              <div className="mt-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {activity.totalTasks > 0 && (
                    <button
                      type="button"
                      onClick={() => setTasksOpen((v) => !v)}
                      aria-expanded={tasksOpen}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium tabular-nums transition-colors ${
                        activity.doneTasks === activity.totalTasks
                          ? "border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100/70"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-800"
                      }`}
                    >
                      <span>
                        {activity.doneTasks}/{activity.totalTasks} tugas selesai
                      </span>
                      <svg
                        viewBox="0 0 16 16"
                        className={`h-3 w-3 text-slate-400 transition-transform duration-150 ${tasksOpen ? "rotate-180" : ""}`}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden
                      >
                        <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  )}
                  {activity.overdueTasks > 0 && (
                    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-medium tabular-nums text-rose-700">
                      {activity.overdueTasks} terlambat
                    </span>
                  )}
                  {activity.totalMinutes > 0 && (
                    <span
                      title="Total jam dihitung dari log kerja yang dapat Anda akses (tanpa hitung ganda)."
                      className="inline-flex items-center rounded-full border border-brand-200/80 bg-brand-50/70 px-2.5 py-0.5 font-medium tabular-nums text-brand-800"
                    >
                      {formatHours(activity.totalMinutes)} jam kerja ({activity.logCount} log)
                    </span>
                  )}
                </div>

                {tasksOpen && activity.totalTasks > 0 && (
                  <ul className="mt-2 space-y-1.5 border-l-2 border-brand-200 pl-3">
                    {activity.tasks.map((t) => {
                      const overdue = t.status !== "done" && Boolean(today && t.deadline && t.deadline < today);
                      return (
                        <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[t.status]}`}
                            >
                              {STATUS_LABEL[t.status]}
                            </span>
                            <Link
                              href={`/tugas?sprint=semua#task-${t.id}`}
                              className="min-w-0 truncate font-medium text-slate-800 hover:text-brand-800 hover:underline"
                              title={t.title}
                            >
                              {t.code ? <span className="mr-1 font-normal tabular-nums text-slate-500">{t.code}</span> : null}
                              {t.title}
                            </Link>
                          </div>
                          {t.deadline && (
                            <span
                              className={`shrink-0 tabular-nums text-[11px] ${
                                overdue ? "font-semibold text-rose-600" : "text-slate-500"
                              }`}
                            >
                              {overdue ? "Terlambat · " : ""}
                              {formatDate(t.deadline)}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* Catatan umum item & lampiran bukti */}
            {item.realization_note && !updateOpen && (
              <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                <span className="font-semibold text-slate-800">Catatan: </span>
                {item.realization_note}
              </p>
            )}
            {attachments.length > 0 && !updateOpen && (
              <div className="mt-2">
                <ModuleAttachmentList
                  attachments={attachments}
                  folderHref={`/kpi/${item.id}/lampiran`}
                  compact
                />
              </div>
            )}

            {/* Riwayat kuartal lain & info pembaruan terakhir */}
            {(history.length > 0 || item.updated_at) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                {history.length > 0 && (
                  <span className="tabular-nums">
                    Riwayat:{" "}
                    {history
                      .map((h) => {
                        const hp = achievement(h.value, item.target_value);
                        return `${qLabel(h)} ${formatNumber(h.value)}${hp != null ? ` (${hp}%)` : ""}`;
                      })
                      .join(" · ")}
                  </span>
                )}
                {item.updated_at && (
                  <span>
                    Diperbarui {item.editor?.full_name ?? ""} · {formatDateTime(item.updated_at)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Kanan: Aksi tunggal yang jelas */}
        {(canEdit || manage || savedMsg) && !updateOpen && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 pl-9 sm:shrink-0 sm:pl-0">
            {savedMsg && (
              <span className="anim-pop-in rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800">
                ✓ {savedMsg}
              </span>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={openUpdatePanel}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  needsFill
                    ? "bg-brand-700 text-white hover:bg-brand-800"
                    : "border border-brand-200 bg-brand-50/70 text-brand-800 hover:bg-brand-100"
                }`}
              >
                {needsFill ? "Isi realisasi" : "Update progres"}
              </button>
            )}
            {manage && (
              <button
                type="button"
                onClick={() => setEditItemOpen(true)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                Edit item
              </button>
            )}
          </div>
        )}
      </div>

      {/* Panel Update Progres Terpadu */}
      {updateOpen && (
        <form
          onSubmit={saveAll}
          className="anim-page-in ml-0 flex flex-col gap-3 rounded-xl border border-brand-200 bg-slate-50/90 p-3.5 sm:ml-9"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">Update progres · {qLabel(quarter)}</p>
            {item.target_value != null && item.target_value > 0 && (
              <button
                type="button"
                onClick={() => setDraftValue(String(item.target_value))}
                className="text-xs font-medium text-brand-700 hover:underline"
              >
                Isi sesuai target ({formatNumber(item.target_value)}
                {unit})
              </button>
            )}
          </div>

          {real?.auto && (
            <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900">
              Saat ini angka realisasi ({formatNumber(real.value)}
              {unit}) ditarik otomatis dari Target Kuartal. Isi angka di bawah hanya jika ingin menggantinya secara manual.
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[12rem_1fr]">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
              <span>
                Angka realisasi {qLabel(quarter)} {unit && <span className="font-normal text-slate-500">({unit.trim()})</span>}
              </span>
              <FormattedNumberInput
                allowDecimal
                ariaLabel={`Angka realisasi ${qLabel(quarter)}`}
                value={draftValue}
                onChange={setDraftValue}
                placeholder={item.target_value != null ? `Target: ${formatNumber(item.target_value)}` : "Masukkan angka"}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
              Keterangan realisasi kuartal (opsional)
              <input
                value={draftRealNote}
                onChange={(e) => setDraftRealNote(e.target.value)}
                placeholder="Mis. sumber data, alasan capaian, atau rincian angka"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
              />
            </label>
          </div>

          {/* Preview capaian langsung saat mengetik */}
          {previewPct != null && (
            <div className="anim-fade-in flex flex-col gap-1 rounded-lg bg-white px-3 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600">Pratinjau capaian {qLabel(quarter)}</span>
                <span className={`font-bold tabular-nums ${pctTone(previewPct)}`}>{previewPct}% dari target</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-200 ease-out ${barTone(previewPct)}`}
                  style={{ width: `${Math.min(100, previewPct)}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2.5 border-t border-slate-200/80 pt-3">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={draftDone}
                onChange={(e) => setDraftDone(e.target.checked)}
                className="h-4 w-4 accent-brand-700"
              />
              <span>Tandai item KPI ini sudah selesai</span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">
              Catatan umum / link bukti (opsional)
              <textarea
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                rows={2}
                placeholder="Mis. tautan dokumen bukti, progres terbaru, atau catatan penting"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
              />
            </label>

            <div className="flex flex-col gap-1 text-xs font-medium text-slate-700">
              <span>
                Lampiran file bukti KPI <span className="font-normal text-slate-500">(opsional · foto/PDF/Office/video ke Drive atau link)</span>
              </span>
              <FileOrLinkInput
                compact
                items={draftAttachments}
                onChange={setDraftAttachments}
                onUploadingChange={setUploading}
                uploadContext={{ module: "kpi", purpose: "proof", employeeId }}
              />
            </div>
          </div>

          {error && <p className="anim-pop-in rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="submit"
              disabled={pending || uploading}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Menyimpan..." : uploading ? "Menunggu unggahan..." : "Simpan perubahan"}
            </button>
            <button
              type="button"
              onClick={() => {
                setUpdateOpen(false);
                setError("");
              }}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              Batal
            </button>
            {real && !real.auto && (
              <button
                type="button"
                disabled={pending}
                onClick={clearManualRealization}
                className="ml-auto rounded-lg px-2.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-60"
              >
                Hapus angka {qLabel(quarter)}
              </button>
            )}
          </div>
        </form>
      )}

      {!updateOpen && error && <p className="anim-pop-in pl-9 text-xs text-red-600">{error}</p>}
    </li>
  );
}
