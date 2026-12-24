"use client";

import { STATUS_LABEL, STATUS_ORDER, STATUS_STYLE, type TaskStatus } from "@/lib/tasks";

function StatusIcon({ status }: { status: TaskStatus }) {
  if (status === "not_started") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" strokeDasharray="3.5 3" />
      </svg>
    );
  }
  if (status === "on_going") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M10 8.5l5.5 3.5L10 15.5V8.5z" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (status === "pending") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M10 9v6M14 9v6" />
      </svg>
    );
  }
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5l2.3 2.3 4.7-5.1" />
    </svg>
  );
}

const INACTIVE_HOVER: Record<TaskStatus, string> = {
  not_started: "text-slate-400 hover:bg-slate-100 hover:text-slate-700",
  on_going: "text-slate-400 hover:bg-sky-50 hover:text-sky-700",
  pending: "text-slate-400 hover:bg-violet-50 hover:text-violet-700",
  done: "text-slate-400 hover:bg-brand-50 hover:text-brand-700",
};

export default function TaskStatusFilterButtons({
  value,
  onChange,
  size = "md",
}: {
  value: "" | TaskStatus;
  onChange: (next: "" | TaskStatus) => void;
  size?: "sm" | "md";
}) {
  const heightCls = size === "sm" ? "h-8" : "h-9";
  const btnCls = size === "sm" ? "h-7 w-7" : "h-7.5 w-8";

  return (
    <div
      role="group"
      aria-label="Filter status tugas"
      className={`inline-flex ${heightCls} shrink-0 items-center gap-0.5 rounded-lg border border-slate-300 bg-white p-0.5`}
    >
      {STATUS_ORDER.map((s) => {
        const active = value === s;
        return (
          <button
            key={s}
            type="button"
            aria-label={STATUS_LABEL[s]}
            aria-pressed={active}
            title={active ? `${STATUS_LABEL[s]} (klik lagi untuk semua status)` : `Filter: ${STATUS_LABEL[s]}`}
            onClick={() => onChange(active ? "" : s)}
            className={`inline-flex ${btnCls} items-center justify-center rounded-md border transition-colors ${
              active ? `${STATUS_STYLE[s]} shadow-2xs` : `border-transparent ${INACTIVE_HOVER[s]}`
            }`}
          >
            <StatusIcon status={s} />
          </button>
        );
      })}
    </div>
  );
}
