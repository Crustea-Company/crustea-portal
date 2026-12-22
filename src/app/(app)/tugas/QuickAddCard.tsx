"use client";

import { useRef, useState, useTransition } from "react";
import type { Task, TaskStatus } from "@/lib/tasks";
import { quickCreateTask } from "./actions";

// Tambah tugas cepat 1-baris langsung di bawah kolom papan (ala "+ Add a card" di Trello).
export default function QuickAddCard({
  deptCode,
  status = "not_started",
  workstream = null,
  sprintId = null,
  programId = null,
  isPriority = false,
  label = "+ Tambah tugas",
  onCreated,
  onOpenFullForm,
}: {
  deptCode: string;
  status?: TaskStatus;
  workstream?: string | null;
  sprintId?: number | null;
  programId?: string | null;
  isPriority?: boolean;
  label?: string;
  onCreated: (task: Task) => void;
  onOpenFullForm?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    const clean = title.trim();
    if (!clean || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await quickCreateTask({
        dept_code: deptCode,
        title: clean,
        status,
        workstream,
        sprint_id: sprintId,
        program_id: programId,
        is_priority: isPriority,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setTitle("");
      onCreated(res.task);
      inputRef.current?.focus();
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setError(null);
        }}
        className="flex w-full items-center gap-1.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800"
      >
        <span>{label}</span>
      </button>
    );
  }

  return (
    <div className="anim-page-in rounded-xl border border-brand-300 bg-white p-2 shadow-xs">
      <textarea
        ref={inputRef}
        autoFocus
        rows={2}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            setOpen(false);
            setError(null);
          }
        }}
        placeholder={`Tulis judul tugas (${deptCode})... Enter untuk simpan`}
        className="w-full resize-none rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-brand-600"
      />
      {error && <p className="mt-1 text-[11px] text-red-700">{error}</p>}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={pending || !title.trim()}
            onClick={submit}
            className="rounded-lg bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? "Menyimpan..." : "Tambah"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              setTitle("");
              setError(null);
            }}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100"
          >
            Batal
          </button>
        </div>
        {onOpenFullForm && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenFullForm();
            }}
            className="text-[11px] font-medium text-brand-700 hover:underline"
          >
            Form lengkap
          </button>
        )}
      </div>
    </div>
  );
}
