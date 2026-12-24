"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentInput,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import {
  MAX_CHECKLIST_ITEMS,
  checklistProgress,
  newChecklistItemId,
  normalizeChecklist,
  parseChecklistFromNotes,
  type TaskChecklistItem,
} from "@/lib/task-checklist";
import type { Task } from "@/lib/tasks";
import { saveTaskChecklist } from "./actions";

export default function TaskChecklistPanel({
  task,
  today,
  editable,
  employeeId,
  subtaskAttachments,
  onSaveSubtaskAttachments,
  onSaved,
}: {
  task: Task;
  today: string;
  editable: boolean;
  employeeId?: string;
  subtaskAttachments?: Record<string, ModuleAttachmentRow[]>;
  onSaveSubtaskAttachments?: (
    subtaskId: string,
    list: ModuleAttachmentInput[],
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  onSaved: (nextChecklist: TaskChecklistItem[]) => void;
}) {
  const [items, setItems] = useState<TaskChecklistItem[]>(() => normalizeChecklist(task.checklist));
  const [newText, setNewText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [openAttachId, setOpenAttachId] = useState<string | null>(null);
  const [attachDraft, setAttachDraft] = useState<AttachmentItem[]>([]);
  const [attachUploading, setAttachUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const supportsAttachments = Boolean(employeeId && onSaveSubtaskAttachments);

  useEffect(() => {
    setItems(normalizeChecklist(task.checklist));
    setNewText("");
    setEditingId(null);
    setOpenAttachId(null);
    setErr(null);
  }, [task.id, task.checklist]);

  const progress = useMemo(() => checklistProgress(items), [items]);
  const importable = useMemo(
    () => (items.length === 0 ? parseChecklistFromNotes(task.notes) : []),
    [items.length, task.notes],
  );

  const commit = (next: TaskChecklistItem[]) => {
    const prev = items;
    setErr(null);
    setItems(next);
    onSaved(next);
    start(async () => {
      const res = await saveTaskChecklist(task.id, next);
      if (!res.ok) {
        setItems(prev);
        onSaved(prev);
        setErr(res.message);
        return;
      }
      setItems(res.checklist);
      onSaved(res.checklist);
    });
  };

  const toggleItem = (id: string) => {
    if (!editable) return;
    const next = items.map((it) =>
      it.id === id ? { ...it, done: !it.done, done_at: !it.done ? today : null } : it,
    );
    commit(next);
  };

  const addItem = () => {
    const text = newText.trim();
    if (!editable || !text || items.length >= MAX_CHECKLIST_ITEMS) return;
    const next: TaskChecklistItem[] = [
      ...items,
      { id: newChecklistItemId(), text, done: false, done_at: null },
    ];
    setNewText("");
    commit(next);
  };

  const saveEdit = (id: string) => {
    const text = editText.trim();
    if (!editable || !text) return;
    const next = items.map((it) => (it.id === id ? { ...it, text } : it));
    setEditingId(null);
    commit(next);
  };

  const removeItem = (id: string) => {
    if (!editable) return;
    commit(items.filter((it) => it.id !== id));
  };

  return (
    <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900">Sub-tugas (Checklist)</h3>
          {progress.total > 0 && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                progress.done === progress.total
                  ? "bg-brand-100 text-brand-800"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              {progress.done}/{progress.total} selesai ({progress.pct}%)
            </span>
          )}
        </div>
        {pending && <span className="text-[11px] text-slate-400">Menyimpan...</span>}
      </div>

      {progress.total > 0 && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-brand-600 transition-all duration-300"
            style={{ width: `${progress.pct}%` }}
          />
        </div>
      )}

      {err && <p className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{err}</p>}

      {items.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {items.map((it) => {
            const subRows = subtaskAttachments?.[it.id] ?? [];
            const attachOpen = openAttachId === it.id;
            return (
              <li
                key={it.id}
                className="group flex flex-col gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-xs"
              >
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={it.done}
                    disabled={!editable}
                    onChange={() => toggleItem(it.id)}
                    aria-label={`Tandai sub-tugas ${it.text}`}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-brand-700 disabled:cursor-default"
                  />
                  {editingId === it.id ? (
                    <div className="flex flex-1 flex-col gap-1.5">
                      <input
                        type="text"
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveEdit(it.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        autoFocus
                        className="w-full rounded border border-brand-500 bg-white px-2 py-1 text-xs text-slate-900 outline-none"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => saveEdit(it.id)}
                          className="rounded bg-brand-700 px-2 py-0.5 text-[11px] font-semibold text-white"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <span
                        onDoubleClick={() => {
                          if (!editable) return;
                          setEditingId(it.id);
                          setEditText(it.text);
                        }}
                        className={`min-w-0 flex-1 leading-relaxed ${
                          it.done ? "text-slate-400 line-through" : "text-slate-800"
                        }`}
                      >
                        {it.text}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {supportsAttachments && (editable || subRows.length > 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (attachOpen) {
                                setOpenAttachId(null);
                              } else {
                                setAttachDraft(moduleAttachmentsToFormItems(subRows, employeeId!));
                                setOpenAttachId(it.id);
                              }
                            }}
                            title={
                              subRows.length > 0
                                ? `${subRows.length} lampiran bukti (klik untuk lihat/ubah)`
                                : "Lampirkan file atau link Drive sebagai bukti sub-tugas"
                            }
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
                              attachOpen || subRows.length > 0
                                ? "bg-brand-50 text-brand-800 hover:bg-brand-100"
                                : "text-slate-400 opacity-70 hover:bg-slate-200 hover:text-slate-700 group-hover:opacity-100"
                            }`}
                          >
                            📎{subRows.length > 0 ? ` ${subRows.length}` : ""}
                          </button>
                        )}
                        {editable && (
                          <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(it.id);
                                setEditText(it.text);
                              }}
                              title="Ubah teks sub-tugas"
                              className="rounded px-1 py-0.5 text-[11px] text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() => removeItem(it.id)}
                              title="Hapus sub-tugas"
                              aria-label={`Hapus sub-tugas ${it.text}`}
                              className="rounded px-1.5 py-0.5 text-sm leading-none text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              ×
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {attachOpen && supportsAttachments && (
                  <div className="ml-6 flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                    {editable ? (
                      <>
                        <FileOrLinkInput
                          compact
                          items={attachDraft}
                          onChange={setAttachDraft}
                          onUploadingChange={setAttachUploading}
                          uploadContext={{
                            module: "project_report",
                            purpose: `task_subtask:${it.id}`,
                            recordId: task.id,
                            employeeId: employeeId!,
                          }}
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={pending || attachUploading}
                            onClick={() => {
                              setErr(null);
                              start(async () => {
                                const list = formItemsToModuleAttachments(attachDraft);
                                const res = await onSaveSubtaskAttachments!(it.id, list);
                                if (!res.ok) {
                                  setErr(res.message);
                                  return;
                                }
                                setOpenAttachId(null);
                              });
                            }}
                            className="rounded bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                          >
                            {attachUploading ? "Mengunggah..." : "Simpan Bukti"}
                          </button>
                          <button
                            type="button"
                            disabled={pending || attachUploading}
                            onClick={() => setOpenAttachId(null)}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                          >
                            Tutup
                          </button>
                        </div>
                      </>
                    ) : (
                      <ModuleAttachmentList
                        compact
                        attachments={subRows}
                        emptyText="Belum ada lampiran bukti."
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-slate-500">
            {editable
              ? "Belum ada sub-tugas. Tambahkan langkah-langkah kecil agar progres mudah dipantau."
              : "Belum ada sub-tugas untuk tugas ini."}
          </p>
          {editable && importable.length > 0 && (
            <button
              type="button"
              onClick={() => commit(importable)}
              className="self-start rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100"
            >
              + Impor {importable.length} sub-tugas dari Keterangan
            </button>
          )}
        </div>
      )}

      {editable && items.length < MAX_CHECKLIST_ITEMS && (
        <div className="flex gap-1.5 pt-0.5">
          <input
            type="text"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addItem();
              }
            }}
            placeholder="Tambah sub-tugas baru..."
            aria-label="Tambah sub-tugas baru"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-brand-600"
          />
          <button
            type="button"
            disabled={!newText.trim() || pending}
            onClick={addItem}
            className="shrink-0 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
          >
            + Tambah
          </button>
        </div>
      )}
    </section>
  );
}
