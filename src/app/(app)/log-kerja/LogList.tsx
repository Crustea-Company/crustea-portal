"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import { formatDate } from "@/lib/format";
import { formatDuration, formatHours } from "@/lib/ats";
import { isLegacyUrlCovered, type ModuleAttachmentRow } from "@/lib/module-attachments";
import { adminDeleteWorkLog, deleteWorkLog } from "./actions";
import { EditLogForm } from "./LogForm";
import { minutesByLink } from "@/lib/work-log-form";
import type { LogChoices } from "@/lib/work-log-choices";
import { taskPath } from "@/lib/tasks";

export type WorkLog = {
  id: string;
  log_date: string;
  activity: string;
  minutes: number;
  proof: string | null;
  is_correction: boolean;
  task_id?: string | null;
  project_id?: string | null;
  kpi_item_id?: number | null;
  task?: { code: string | null; title: string } | null;
  project?: { number: string | null; name: string } | null;
  kpi?: { dept_code: string; objective_code: string; item: string } | null;
};

const isUrl = (s: string) => /^https?:\/\//i.test(s);

export default function LogList({
  logs,
  employeeId,
  attachmentsByLog = {},
  locked,
  adminMode,
  today,
  choices,
}: {
  logs: WorkLog[];
  employeeId: string;
  attachmentsByLog?: Record<string, ModuleAttachmentRow[]>;
  choices?: LogChoices;
  locked: boolean;
  adminMode: boolean; // admin mengoreksi log orang lain / periode tertutup: wajib alasan
  today: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const closeEdit = useCallback(() => setEditingId(null), []);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<{ id: string; isNew: boolean } | null>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!flashId) return;
    const t = setTimeout(() => setFlashId(null), 950);
    return () => clearTimeout(t);
  }, [flashId]);

  // Sorot singkat bila ada log baru yang baru saja disimpan di periode yang sama.
  useEffect(() => {
    const currentIds = new Set(logs.map((l) => l.id));
    if (seenIdsRef.current !== null) {
      const added = logs.find((l) => !seenIdsRef.current!.has(l.id));
      if (added && logs.length === seenIdsRef.current.size + 1) {
        setFlashId({ id: added.id, isNew: true });
      }
    }
    seenIdsRef.current = currentIds;
  }, [logs]);

  // Link dari riwayat perubahan (#log-<id>): gulir ke log itu dan sorot sebentar.
  useEffect(() => {
    const match = window.location.hash.match(/^#log-(.+)$/);
    if (!match) return;
    const el = document.getElementById(`log-${match[1]}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(match[1]);
    const timer = setTimeout(() => setHighlightId(null), 4000);
    return () => clearTimeout(timer);
  }, [logs]);

  const total = logs.reduce((t, l) => t + l.minutes, 0);
  const byLink = minutesByLink(logs);

  const canModify = !locked || adminMode;

  function remove(log: WorkLog) {
    const label = `"${log.activity}" (${formatDate(log.log_date)})`;
    let reason = "";
    if (adminMode) {
      reason = window.prompt(`Alasan menghapus log ${label}? (wajib, tercatat di riwayat)`)?.trim() ?? "";
      if (!reason) return;
    } else if (!window.confirm(`Hapus log ${label}?`)) {
      return;
    }
    setMessage(null);
    setPendingId(log.id);
    startTransition(async () => {
      const result = adminMode ? await adminDeleteWorkLog(log.id, reason) : await deleteWorkLog(log.id);
      setPendingId(null);
      if (!result.ok) setMessage(result.message ?? "Gagal menghapus.");
    });
  }

  if (logs.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
        Belum ada log di periode ini.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-slate-600">
        {logs.length} catatan · total {formatHours(total)} jam
        {locked && " · periode sudah ditutup"}
      </p>
      {byLink.length > 0 && (
        <details className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-slate-700">Jam per tugas / KPI / proyek di periode ini</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {byLink.map((r) => (
              <li key={r.key} className="flex justify-between gap-3">
                <span className="min-w-0 truncate text-slate-700">{r.label}</span>
                <span className="shrink-0 font-semibold text-slate-900">{formatHours(r.minutes)} jam</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {message && (
        <p className="anim-pop-in rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{message}</p>
      )}
      {logs.map((log) => (
        <article
          key={log.id}
          id={`log-${log.id}`}
          className={`scroll-mt-20 rounded-xl border p-3 text-sm transition-colors duration-700 ${
            highlightId === log.id ? "border-amber-400 bg-amber-50 ring-2 ring-amber-300" : "border-slate-200 bg-white"
          } ${pendingId === log.id ? "opacity-50" : ""} ${
            flashId?.id === log.id ? (flashId.isNew ? "anim-page-in anim-flash" : "anim-flash") : ""
          }`}
        >
          {editingId === log.id ? (
            <EditLogForm
              id={log.id}
              today={today}
              employeeId={employeeId}
              defaults={log}
              initialAttachments={attachmentsByLog[log.id] ?? []}
              choices={choices}
              currentTask={log.task_id && log.task ? { id: log.task_id, label: `${log.task.code ? `${log.task.code} · ` : ""}${log.task.title}` } : null}
              currentProject={log.project_id && log.project ? { id: log.project_id, label: `${log.project.number ? `${log.project.number} · ` : ""}${log.project.name}` } : null}
              adminMode={adminMode}
              onDone={closeEdit}
              onSaved={() => setFlashId({ id: log.id, isNew: false })}
            />
          ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">
                {formatDate(log.log_date)} · {formatDuration(log.minutes)}
                {log.is_correction && (
                  <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">
                    Koreksi
                  </span>
                )}
              </p>
              <p className="mt-0.5 whitespace-pre-line text-slate-900">{log.activity}</p>
              {(log.task || log.kpi || log.project) && (
                <p className="mt-1 flex flex-wrap gap-1 text-xs">
                  {log.task && (
                    log.task_id ? (
                      <Link
                        href={taskPath(log.task_id, log.project_id)}
                        className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-800 hover:bg-brand-100 hover:underline"
                      >
                        Tugas: {log.task.code ? `${log.task.code} ` : ""}{log.task.title}
                      </Link>
                    ) : (
                      <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-800">
                        Tugas: {log.task.code ? `${log.task.code} ` : ""}{log.task.title}
                      </span>
                    )
                  )}
                  {log.kpi && (
                    <Link
                      href={`/kpi?dept=${log.kpi.dept_code}`}
                      className="rounded border border-brand-200 bg-brand-50 px-1.5 py-0.5 font-medium text-brand-900 hover:bg-brand-100 hover:underline"
                    >
                      KPI: {log.kpi.objective_code} · {log.kpi.item}
                    </Link>
                  )}
                  {log.project && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-800">
                      Proyek: {log.project.number ? `${log.project.number} ` : ""}{log.project.name}
                    </span>
                  )}
                </p>
              )}
              {(() => {
                const logAtts = attachmentsByLog[log.id] ?? [];
                const showTextProof = Boolean(log.proof && !isLegacyUrlCovered(log.proof, logAtts));
                if (!showTextProof && logAtts.length === 0) return null;
                return (
                  <div className="mt-1.5 flex flex-col gap-1">
                    {showTextProof && log.proof && (
                      <p className="truncate text-xs text-slate-500">
                        Bukti:{" "}
                        {isUrl(log.proof) ? (
                          <a href={log.proof} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                            {log.proof}
                          </a>
                        ) : (
                          log.proof
                        )}
                      </p>
                    )}
                    {logAtts.length > 0 && (
                      <ModuleAttachmentList
                        attachments={logAtts}
                        folderHref={`/log-kerja/${log.id}/lampiran`}
                        compact
                      />
                    )}
                  </div>
                );
              })()}
            </div>
            {canModify && (
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMessage(null);
                    setEditingId(log.id);
                  }}
                  disabled={pendingId === log.id}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                >
                  Ubah
                </button>
                <button
                  type="button"
                  onClick={() => remove(log)}
                  disabled={pendingId === log.id}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  Hapus
                </button>
              </div>
            )}
          </div>
          )}
        </article>
      ))}
    </div>
  );
}
