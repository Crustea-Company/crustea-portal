"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatNumber } from "@/lib/format";
import { monthlyExpectedHours } from "@/lib/ats";
import type { Employee } from "@/lib/auth";
import { saveSalary } from "./actions";

export type SalaryRow = {
  id: string;
  full_name: string;
  dept_code: string | null;
  emp_status: Employee["emp_status"];
  ats_required: boolean;
  salary: number | null;
};

const inputClass =
  "w-36 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

function Row({ row }: { row: SalaryRow }) {
  const router = useRouter();
  const [value, setValue] = useState(row.salary ?? 0);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const changed = value !== (row.salary ?? 0);
  const perMinute = value / (monthlyExpectedHours(row.emp_status) * 60);

  const save = () =>
    startTransition(async () => {
      const res = await saveSalary(row.id, value || null);
      setMessage({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium text-slate-900">{row.full_name}</p>
        <p className="text-xs text-slate-500">
          {row.dept_code ?? "-"} · {row.emp_status} · {monthlyExpectedHours(row.emp_status)} jam/bulan
          {!row.ats_required && " · tidak wajib ATS"}
          {value > 0 && ` · Rp${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(perMinute)}/menit`}
        </p>
        {message && <p className={`text-xs ${message.ok ? "text-brand-700" : "text-red-700"}`}>{message.text}</p>}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-slate-500">Rp</span>
        <input
          type="text"
          inputMode="numeric"
          aria-label={`Gaji ${row.full_name}`}
          placeholder="belum diisi"
          value={value ? formatNumber(value) : ""}
          onChange={(e) => setValue(Number(e.target.value.replace(/\D/g, "")) || 0)}
          className={inputClass}
        />
        <button
          type="button"
          onClick={save}
          disabled={!changed || pending}
          className="rounded-lg bg-brand-700 px-3 py-1.5 font-medium text-white hover:bg-brand-800 disabled:opacity-40"
        >
          {pending ? "..." : "Simpan"}
        </button>
      </div>
    </li>
  );
}

export default function SalaryEditor({ rows }: { rows: SalaryRow[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <Row key={r.id} row={r} />
      ))}
    </ul>
  );
}
