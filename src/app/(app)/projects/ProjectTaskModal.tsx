"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import MentionText from "@/components/MentionText";
import MentionTextarea from "@/components/MentionTextarea";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import type { Employee } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import type { MentionPerson } from "@/lib/mentions";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentInput,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_STYLE,
  canDeleteTask,
  canEditTask,
  isOverdue,
  type EmployeeLite,
  type Sprint,
  type Task,
  type TaskNote,
  type TaskStatus,
} from "@/lib/tasks";
import { findSprintForDate } from "./sprint-utils";
import type { AquaProject } from "@/lib/aquaculture";
import TaskChecklistPanel from "@/app/(app)/tugas/TaskChecklistPanel";
import {
  addProjectTaskComment,
  deleteProjectTaskComment,
  inlineDeleteProjectTask,
  inlineSetTaskPeople,
  inlineUpdateProjectTask,
  saveProjectTaskAttachments,
} from "./workspace-actions";

export default function ProjectTaskModal({
  task,
  notes,
  attachments = [],
  projects,
  sprints,
  employees,
  me,
  today,
  memberProjectIds,
  leadProjectIds,
  onClose,
  onTaskUpdated,
  onTaskDeleted,
  onNotesUpdated,
  onAttachmentsUpdated,
}: {
  task: Task | null;
  notes: TaskNote[];
  attachments?: ModuleAttachmentRow[];
  projects: AquaProject[];
  sprints: Sprint[];
  employees: EmployeeLite[];
  me: Pick<Employee, "id" | "app_role" | "dept_code">;
  today: string;
  memberProjectIds: Set<string>;
  leadProjectIds: Set<string>;
  onClose: () => void;
  onTaskUpdated: (updated: Task) => void;
  onTaskDeleted: (taskId: string) => void;
  onNotesUpdated: (taskId: string, nextNotes: TaskNote[]) => void;
  onAttachmentsUpdated?: (taskId: string, nextAttachments: ModuleAttachmentRow[]) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [title, setTitle] = useState("");
  const [notesText, setNotesText] = useState("");
  const [outputText, setOutputText] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [showPeoplePicker, setShowPeoplePicker] = useState(false);
  const [pickedPics, setPickedPics] = useState<string[]>([]);
  const [pickedSupports, setPickedSupports] = useState<string[]>([]);
  const [editingTaskAttachments, setEditingTaskAttachments] = useState(false);
  const [taskAttachmentItems, setTaskAttachmentItems] = useState<AttachmentItem[]>([]);
  const [uploadingTaskFiles, setUploadingTaskFiles] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const activeEmployees = useMemo(
    () => [...employees].filter((e) => e.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name, "id")),
    [employees],
  );
  const mentionPeople = useMemo<MentionPerson[]>(
    () => activeEmployees.map((e) => ({ id: e.id, full_name: e.full_name, dept_code: e.dept_code })),
    [activeEmployees],
  );
  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => a.name.localeCompare(b.name, "id")),
    [projects],
  );
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.full_name ?? "Karyawan";

  const taskLevelAttachments = useMemo(
    () => attachments.filter((a) => a.purpose === "task_attachment"),
    [attachments],
  );
  const subtaskAttachments = useMemo(() => {
    const map: Record<string, ModuleAttachmentRow[]> = {};
    const prefix = "task_subtask:";
    for (const a of attachments) {
      if (!a.purpose.startsWith(prefix)) continue;
      const subId = a.purpose.slice(prefix.length);
      if (!subId) continue;
      if (map[subId]) map[subId].push(a);
      else map[subId] = [a];
    }
    return map;
  }, [attachments]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (task) {
      setTitle(task.title);
      setNotesText(task.notes ?? "");
      setOutputText(task.output ?? "");
      setPickedPics(task.task_people.filter((p) => p.role === "pic").map((p) => p.employee_id));
      setPickedSupports(task.task_people.filter((p) => p.role === "support").map((p) => p.employee_id));
      setShowPeoplePicker(false);
      setEditingTaskAttachments(false);
      setConfirmDelete(false);
      setErr(null);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [task]);

  if (!task) {
    return (
      <dialog
        ref={dialogRef}
        aria-label="Detail tugas"
        className="m-auto w-[min(96vw,64rem)] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      />
    );
  }

  const editable = canEditTask(task, me, memberProjectIds);
  const deletable = canDeleteTask(task, me, leadProjectIds);
  const overdue = isOverdue(task, today);
  const currentProject = projects.find((p) => p.id === task.project_id) ?? null;

  const patchTask = (patch: Parameters<typeof inlineUpdateProjectTask>[1]) => {
    if (!editable) return;
    setErr(null);
    start(async () => {
      const res = await inlineUpdateProjectTask(task.id, patch);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onTaskUpdated(res.task);
    });
  };

  const savePeople = () => {
    if (!editable) return;
    setErr(null);
    start(async () => {
      const res = await inlineSetTaskPeople(task.id, pickedPics, pickedSupports);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onTaskUpdated(res.task);
      setShowPeoplePicker(false);
    });
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setErr(null);
    start(async () => {
      const res = await addProjectTaskComment(task.id, commentBody);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      setCommentBody("");
      onNotesUpdated(task.id, [...notes, res.note]);
    });
  };

  const handleDeleteComment = (noteId: string) => {
    start(async () => {
      const res = await deleteProjectTaskComment(noteId);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onNotesUpdated(
        task.id,
        notes.filter((n) => n.id !== noteId),
      );
    });
  };

  const handleDeleteTask = () => {
    start(async () => {
      const res = await inlineDeleteProjectTask(task.id, task.project_id);
      if (!res.ok) {
        setErr(res.message);
        return;
      }
      onTaskDeleted(task.id);
      onClose();
    });
  };

  const togglePic = (empId: string) => {
    setPickedPics((cur) => (cur.includes(empId) ? cur.filter((x) => x !== empId) : [...cur, empId]));
    setPickedSupports((cur) => cur.filter((x) => x !== empId));
  };

  const toggleSupport = (empId: string) => {
    setPickedSupports((cur) => (cur.includes(empId) ? cur.filter((x) => x !== empId) : [...cur, empId]));
    setPickedPics((cur) => cur.filter((x) => x !== empId));
  };

  const pics = task.task_people.filter((p) => p.role === "pic");
  const supports = task.task_people.filter((p) => p.role === "support");

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="anim-modal m-auto w-[min(96vw,64rem)] max-h-[92dvh] overflow-hidden overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-900/45 backdrop:backdrop-blur-[1px]"
    >
      {/* Header tipis ala ClickUp */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className="rounded bg-slate-200/70 px-2 py-0.5 font-mono font-semibold text-slate-700">
            {task.code ?? "TUGAS"}
          </span>
          {currentProject && (
            <span className="font-medium text-slate-800">{currentProject.name}</span>
          )}
          <span className="text-slate-400">·</span>
          <span>Dept {task.dept_code}</span>
          {pending && <span className="text-brand-700">Menyimpan...</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail tugas"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            ✕
          </button>
        </div>
      </div>

      {err && (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2 text-xs text-red-700">
          {err}
        </div>
      )}

      {/* 2 Kolom ala ClickUp: Kiri = Isi Tugas + Subtasks, Kanan = Komentar */}
      <div className="grid max-h-[calc(92dvh-56px)] grid-cols-1 overflow-y-auto lg:grid-cols-[1fr_20rem]">
        {/* Kolom Kiri */}
        <div className="flex flex-col gap-5 p-5 lg:overflow-y-auto">
          {/* Judul besar (klik/edit langsung) */}
          <div>
            {editable ? (
              <input
                id={titleId}
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => {
                  if (title.trim() && title.trim() !== task.title) patchTask({ title: title.trim() });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className="w-full rounded-lg border border-transparent px-1.5 py-1 text-xl font-bold text-slate-900 outline-none hover:border-slate-200 focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
              />
            ) : (
              <h1 id={titleId} className="text-xl font-bold text-slate-900">
                {task.title}
              </h1>
            )}
          </div>

          {/* Grid properti utama ala ClickUp (Status, Tanggal, PIC, Prioritas, Proyek) */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-xs sm:grid-cols-2">
            {/* Status + tombol centang cepat */}
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 font-medium text-slate-500">Status</span>
              <div className="flex flex-1 items-center gap-1.5">
                {editable ? (
                  <>
                    <select
                      aria-label="Status tugas"
                      value={task.status}
                      onChange={(e) => patchTask({ status: e.target.value as TaskStatus })}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[task.status]}`}
                    >
                      {STATUS_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      title={task.status === "done" ? "Buka kembali" : "Tandai Selesai"}
                      onClick={() => patchTask({ status: task.status === "done" ? "on_going" : "done" })}
                      className={`rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                        task.status === "done"
                          ? "border-brand-600 bg-brand-600 text-white"
                          : "border-slate-300 bg-white text-slate-600 hover:border-brand-600 hover:text-brand-700"
                      }`}
                    >
                      ✓
                    </button>
                  </>
                ) : (
                  <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[task.status]}`}>
                    {STATUS_LABEL[task.status]}
                  </span>
                )}
              </div>
            </div>

            {/* Prioritas */}
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 font-medium text-slate-500">Prioritas</span>
              {editable ? (
                <button
                  type="button"
                  onClick={() => patchTask({ is_priority: !task.is_priority })}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                    task.is_priority
                      ? "border-amber-300 bg-amber-100 text-amber-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {task.is_priority ? "⚑ Prioritas Tinggi" : "⚐ Normal"}
                </button>
              ) : (
                <span className="text-slate-700">{task.is_priority ? "⚑ Prioritas Tinggi" : "Normal"}</span>
              )}
            </div>

            {/* Tanggal Mulai -> Deadline */}
            <div className="flex items-center gap-2 sm:col-span-2">
              <span className="w-20 shrink-0 font-medium text-slate-500">Tanggal</span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  aria-label="Tanggal mulai"
                  disabled={!editable}
                  value={task.start_date ?? ""}
                  onChange={(e) => patchTask({ start_date: e.target.value || null })}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 disabled:bg-slate-100"
                />
                <span className="text-slate-400">→</span>
                <input
                  type="date"
                  aria-label="Tanggal deadline"
                  disabled={!editable}
                  value={task.deadline ?? ""}
                  onChange={(e) => {
                    const nextDeadline = e.target.value || null;
                    const matchedSprint = findSprintForDate(sprints, nextDeadline);
                    patchTask(
                      matchedSprint
                        ? { deadline: nextDeadline, sprint_id: matchedSprint.id }
                        : { deadline: nextDeadline },
                    );
                  }}
                  className={`rounded-lg border bg-white px-2 py-1 text-xs disabled:bg-slate-100 ${
                    overdue ? "border-red-300 font-semibold text-red-700" : "border-slate-200 text-slate-800"
                  }`}
                />
                {overdue && (
                  <span className="rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">
                    Terlambat
                  </span>
                )}
              </div>
            </div>

            {/* PIC & Support */}
            <div className="flex items-start gap-2 sm:col-span-2">
              <span className="w-20 shrink-0 pt-1 font-medium text-slate-500">PIC / Tim</span>
              <div className="flex flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {pics.map((p) => (
                    <span key={p.employee_id} className="rounded-full bg-brand-100 px-2.5 py-0.5 font-semibold text-brand-800">
                      {nameOf(p.employee_id)}
                    </span>
                  ))}
                  {supports.map((p) => (
                    <span key={p.employee_id} className="rounded-full bg-slate-200 px-2.5 py-0.5 text-slate-700">
                      {nameOf(p.employee_id)} (support)
                    </span>
                  ))}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => setShowPeoplePicker((v) => !v)}
                      className="rounded-full border border-dashed border-slate-300 px-2.5 py-0.5 font-medium text-slate-600 hover:border-brand-600 hover:text-brand-700"
                    >
                      {showPeoplePicker ? "Tutup" : "+ Ubah PIC"}
                    </button>
                  )}
                </div>

                {showPeoplePicker && editable && (
                  <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                    <div className="max-h-44 overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 text-left text-slate-500">
                            <th className="py-1 font-medium">Nama</th>
                            <th className="w-16 py-1 text-center font-medium">PIC</th>
                            <th className="w-16 py-1 text-center font-medium">Support</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeEmployees.map((emp) => (
                            <tr key={emp.id}>
                              <td className="py-1 text-slate-800">
                                {emp.full_name}{" "}
                                {emp.dept_code && <span className="text-slate-400">({emp.dept_code})</span>}
                              </td>
                              <td className="py-1 text-center">
                                <input
                                  type="checkbox"
                                  checked={pickedPics.includes(emp.id)}
                                  onChange={() => togglePic(emp.id)}
                                  className="h-3.5 w-3.5 accent-brand-700"
                                />
                              </td>
                              <td className="py-1 text-center">
                                <input
                                  type="checkbox"
                                  checked={pickedSupports.includes(emp.id)}
                                  onChange={() => toggleSupport(emp.id)}
                                  className="h-3.5 w-3.5 accent-slate-600"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-2 flex justify-end gap-2 border-t border-slate-100 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowPeoplePicker(false)}
                        className="rounded-lg px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={pending || pickedPics.length === 0}
                        onClick={savePeople}
                        className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                      >
                        Simpan PIC
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Ruang Kerja / Proyek */}
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 font-medium text-slate-500">Proyek</span>
              <select
                aria-label="Ruang kerja atau proyek"
                disabled={!editable}
                value={task.project_id ?? ""}
                onChange={(e) => patchTask({ project_id: e.target.value || null })}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 disabled:bg-slate-100"
              >
                <option value="">Tanpa proyek</option>
                {sortedProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Periode / Sprint */}
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 font-medium text-slate-500">Periode</span>
              <select
                aria-label="Periode sprint"
                disabled={!editable}
                value={task.sprint_id != null ? String(task.sprint_id) : ""}
                onChange={(e) => patchTask({ sprint_id: e.target.value ? Number(e.target.value) : null })}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 disabled:bg-slate-100"
              >
                <option value="">Tanpa periode</option>
                {sprints.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Deskripsi / Objective & Output */}
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Deskripsi / Objective</span>
              <textarea
                rows={3}
                disabled={!editable}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                onBlur={() => {
                  if (notesText.trim() !== (task.notes ?? "").trim()) {
                    patchTask({ notes: notesText.trim() || null });
                  }
                }}
                placeholder="Tulis latar belakang, objective, atau rincian pekerjaan..."
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal text-slate-800 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-50"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Target Output</span>
              <input
                type="text"
                disabled={!editable}
                value={outputText}
                onChange={(e) => setOutputText(e.target.value)}
                onBlur={() => {
                  if (outputText.trim() !== (task.output ?? "").trim()) {
                    patchTask({ output: outputText.trim() || null });
                  }
                }}
                placeholder="Mis. Pitch Deck, Dokumen PKS, Katalog Produk..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-50"
              />
            </label>
          </div>

          {/* Sub-tugas (Checklist) + lampiran bukti opsional per sub-tugas */}
          <TaskChecklistPanel
            task={task}
            today={today}
            editable={editable}
            employeeId={me.id}
            subtaskAttachments={subtaskAttachments}
            onSaveSubtaskAttachments={async (subtaskId: string, list: ModuleAttachmentInput[]) => {
              const res = await saveProjectTaskAttachments(task.id, `task_subtask:${subtaskId}`, list);
              if (!res.ok) return res;
              onAttachmentsUpdated?.(task.id, res.attachments);
              return { ok: true as const };
            }}
            onSaved={(nextChecklist) => onTaskUpdated({ ...task, checklist: nextChecklist })}
          />

          {/* Lampiran Tugas (Multi-file Google Drive & tautan folder/dokumen) */}
          <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">Lampiran Tugas</h3>
                {taskLevelAttachments.length > 0 && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
                    {taskLevelAttachments.length}
                  </span>
                )}
              </div>
              {editable && !editingTaskAttachments && (
                <button
                  type="button"
                  onClick={() => {
                    setTaskAttachmentItems(moduleAttachmentsToFormItems(taskLevelAttachments, me.id));
                    setEditingTaskAttachments(true);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {taskLevelAttachments.length > 0 ? "Ubah Lampiran" : "+ Tambah Lampiran"}
                </button>
              )}
            </div>

            {editingTaskAttachments && editable ? (
              <div className="flex flex-col gap-2.5">
                <FileOrLinkInput
                  compact
                  items={taskAttachmentItems}
                  onChange={setTaskAttachmentItems}
                  onUploadingChange={setUploadingTaskFiles}
                  uploadContext={{
                    module: "project_report",
                    purpose: "task_attachment",
                    recordId: task.id,
                    employeeId: me.id,
                  }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pending || uploadingTaskFiles}
                    onClick={() => {
                      setErr(null);
                      start(async () => {
                        const list = formItemsToModuleAttachments(taskAttachmentItems);
                        const res = await saveProjectTaskAttachments(task.id, "task_attachment", list);
                        if (!res.ok) {
                          setErr(res.message);
                          return;
                        }
                        onAttachmentsUpdated?.(task.id, res.attachments);
                        setEditingTaskAttachments(false);
                      });
                    }}
                    className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    {uploadingTaskFiles ? "Mengunggah..." : "Simpan Lampiran"}
                  </button>
                  <button
                    type="button"
                    disabled={pending || uploadingTaskFiles}
                    onClick={() => setEditingTaskAttachments(false)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                </div>
              </div>
            ) : (
              <ModuleAttachmentList
                compact
                attachments={taskLevelAttachments}
                emptyText="Belum ada lampiran file atau link Google Drive."
              />
            )}
          </section>

          {/* Aksi Hapus (Admin, Head dept, atau Ketua Proyek) */}
          {deletable && (
            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Hapus tugas ini
                </button>
              ) : (
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-red-700">Hapus permanen tugas ini?</span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={handleDeleteTask}
                    className="rounded-lg bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
                  >
                    Ya, hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="text-slate-600 hover:underline"
                  >
                    Batal
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Kolom Kanan: Komentar (ala ClickUp) */}
        <aside className="flex flex-col border-t border-slate-200 bg-slate-50/70 lg:border-t-0 lg:border-l">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Komentar ({notes.length})
            </h2>
          </div>

          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
            {notes.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada komentar. Ketik <code className="rounded bg-slate-200/80 px-1">@nama</code> untuk menyebut rekan tim.
              </p>
            ) : (
              notes.map((n) => (
                <div key={n.id} className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{nameOf(n.author_id)}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">{formatDateTime(n.created_at)}</span>
                      {(n.author_id === me.id || me.app_role === "admin") && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(n.id)}
                          className="text-slate-400 hover:text-red-600"
                          title="Hapus komentar"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-slate-700">
                    <MentionText text={n.body} />
                  </p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddComment} className="border-t border-slate-200 bg-white p-3">
            <MentionTextarea
              rows={2}
              value={commentBody}
              onChange={setCommentBody}
              people={mentionPeople}
              placeholder="Tulis komentar... (pakai @ untuk mention)"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
            />
            <div className="mt-2 flex justify-end">
              <button
                type="submit"
                disabled={pending || !commentBody.trim()}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                Kirim komentar
              </button>
            </div>
          </form>
        </aside>
      </div>
    </dialog>
  );
}
