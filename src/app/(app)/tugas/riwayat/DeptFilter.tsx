"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";

const ACTION_OPTIONS = [
  { value: "remove_person", label: "Melepas orang" },
  { value: "add_person", label: "Menambah orang" },
  { value: "create", label: "Menambah tugas" },
  { value: "delete", label: "Menghapus tugas" },
  { value: "update", label: "Mengubah tugas" },
].sort((a, b) => a.label.localeCompare(b.label, "id"));

export default function DeptFilter({
  value,
  action = "",
  query = "",
  departments,
}: {
  value: string;
  action?: string;
  query?: string;
  departments: { code: string; name: string }[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState(query);

  const sortedDepartments = [...departments].sort((a, b) => a.name.localeCompare(b.name, "id"));

  const navigate = (next: { dept?: string; aksi?: string; q?: string }) => {
    const params = new URLSearchParams();
    const d = next.dept !== undefined ? next.dept : value;
    const a = next.aksi !== undefined ? next.aksi : action;
    const q = (next.q !== undefined ? next.q : search).trim();
    if (d) params.set("dept", d);
    if (a) params.set("aksi", a);
    if (q) params.set("q", q);
    const qs = params.toString();
    router.push(qs ? `/tugas/riwayat?${qs}` : "/tugas/riwayat");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        navigate({ q: search });
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Cari tugas atau pelaku…"
        aria-label="Cari riwayat tugas"
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-600 sm:w-56"
      />
      <SearchableSelect
        ariaLabel="Departemen"
        value={value}
        onChange={(v) => navigate({ dept: v })}
        options={[
          { value: "", label: "Semua departemen" },
          ...sortedDepartments.map((d) => ({ value: d.code, label: `${d.name} (${d.code})` })),
        ]}
        searchPlaceholder="Cari departemen…"
        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
      />
      <SearchableSelect
        ariaLabel="Jenis aksi"
        searchable={false}
        value={action}
        onChange={(v) => navigate({ aksi: v })}
        options={[{ value: "", label: "Semua aksi" }, ...ACTION_OPTIONS]}
        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
      />
      <button
        type="submit"
        className="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-800"
      >
        Cari
      </button>
      {(value || action || query) && (
        <button
          type="button"
          onClick={() => {
            setSearch("");
            router.push("/tugas/riwayat");
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
        >
          Reset
        </button>
      )}
    </form>
  );
}
