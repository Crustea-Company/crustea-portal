"use client";

import { useMemo, useRef, useState } from "react";
import {
  filterMentionCandidates,
  findActiveMentionQuery,
  insertMention,
  type ActiveMentionMatch,
  type MentionPerson,
} from "@/lib/mentions";

/**
 * Kotak komentar/catatan bersama yang mendukung ketik `@Nama` untuk menyebut rekan kerja.
 * Ramah sentuhan di HP maupun navigasi keyboard (panah atas/bawah, Enter/Tab, Escape) di laptop.
 */
export default function MentionTextarea({
  value,
  onChange,
  people,
  excludeEmployeeId,
  rows = 2,
  maxLength,
  placeholder,
  ariaLabel,
  className,
  disabled = false,
  hint,
}: {
  value: string;
  onChange: (next: string) => void;
  people: MentionPerson[];
  excludeEmployeeId?: string | null;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  hint?: string;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [match, setMatch] = useState<ActiveMentionMatch | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  const candidates = useMemo(
    () => (match ? filterMentionCandidates(people, match.query, excludeEmployeeId, 6) : []),
    [people, match, excludeEmployeeId],
  );

  const updateMatchFromEl = (el: HTMLTextAreaElement, nextVal: string) => {
    const pos = el.selectionStart ?? nextVal.length;
    const found = findActiveMentionQuery(nextVal, pos);
    setMatch(found);
    setActiveIdx(0);
  };

  const pickPerson = (person: MentionPerson) => {
    if (!match) return;
    const { nextText, nextCursor } = insertMention(value, match, person);
    onChange(nextText);
    setMatch(null);
    setActiveIdx(0);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!match || candidates.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % candidates.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + candidates.length) % candidates.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pickPerson(candidates[activeIdx] ?? candidates[0]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setMatch(null);
    }
  };

  return (
    <div className="relative flex flex-col gap-1">
      <textarea
        ref={textareaRef}
        rows={rows}
        maxLength={maxLength}
        disabled={disabled}
        value={value}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          updateMatchFromEl(e.target, next);
        }}
        onClick={(e) => updateMatchFromEl(e.currentTarget, value)}
        onKeyUp={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) return;
          updateMatchFromEl(e.currentTarget, value);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          window.setTimeout(() => setMatch(null), 160);
        }}
        className={className}
      />

      {match && candidates.length > 0 && (
        <ul
          role="listbox"
          aria-label="Pilih rekan kerja untuk disebut"
          className="anim-pop-in absolute bottom-full left-0 z-40 mb-1 max-h-52 w-full max-w-sm overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl"
        >
          <li className="border-b border-slate-100 px-3 py-1 text-[11px] font-medium text-slate-400">
            Sebut rekan kerja (@)
          </li>
          {candidates.map((p, idx) => {
            const focused = idx === activeIdx;
            return (
              <li key={p.id} role="option" aria-selected={focused}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickPerson(p);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                    focused ? "bg-brand-50 text-brand-900" : "text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  <span className="truncate font-semibold">{p.full_name}</span>
                  {p.dept_code && (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {p.dept_code}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {people.length > 0 && (
        <p className="text-[11px] text-slate-400">
          {hint ?? "Ketik @ diikuti nama untuk menyebut rekan kerja."}
        </p>
      )}
    </div>
  );
}
