"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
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
  const perMinute = Math.round(value / (monthlyExpectedHours(row.emp_status) * 60));

  const save = () => {
    if (row.salary && row.salary > 0 && value === 0) {
      if (
        !confirm(
          `Kosongkan dan hapus data gaji bulanan untuk ${row.full_name}? Tindakan ini akan menghapus nominal gaji tersimpan.`,
        )
      ) {
        return;
      }
    }
    startTransition(async () => {
      const res = await saveSalary(row.id, value || null);
      setMessage({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium text-slate-900">{row.full_name}</p>
        <p className="text-xs text-slate-500">
          {row.dept_code ?? "-"} · {row.emp_status} · {monthlyExpectedHours(row.emp_status)} jam/bulan
          {!row.ats_required && " · tidak wajib ATS"}
          {value > 0 && ` · Rp${formatNumber(perMinute)}/menit`}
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

export default function SalaryEditor({
  rows,
  departments = [],
}: {
  rows: SalaryRow[];
  departments?: { code: string; name: string }[];
}) {
  const [query, setQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (deptFilter !== "all" && (r.dept_code ?? "") !== deptFilter) return false;
      if (q && !r.full_name.toLowerCase().includes(q) && !(r.dept_code ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, query, deptFilter]);

  const deptOptions = useMemo(() => {
    const sorted = [...departments].sort((a, b) => a.code.localeCompare(b.code, "id"));
    return [
      { value: "all", label: "Semua departemen" },
      ...sorted.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })),
    ];
  }, [departments]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nama karyawan…"
          aria-label="Cari nama karyawan"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 sm:flex-1"
        />
        {departments.length > 0 && (
          <SearchableSelect
            value={deptFilter}
            onChange={setDeptFilter}
            ariaLabel="Filter departemen"
            searchPlaceholder="Cari departemen…"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:w-56"
            options={deptOptions}
          />
        )}
      </div>

      {(query.trim() || deptFilter !== "all") && (
        <p className="text-xs text-slate-500">
          Menampilkan {filtered.length} dari {rows.length} karyawan aktif.
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          Tidak ada karyawan yang cocok dengan pencarian atau filter departemen.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((r) => (
            <Row key={r.id} row={r} />
          ))}
        </ul>
      )}
    </div>
  );
}
