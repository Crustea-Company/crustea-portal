"use client";

import { useRouter } from "next/navigation";
import SearchableSelect from "@/components/SearchableSelect";

export default function DeptFilter({
  value,
  departments,
}: {
  value: string;
  departments: { code: string; name: string }[];
}) {
  const router = useRouter();
  return (
    <SearchableSelect
      ariaLabel="Departemen"
      value={value}
      onChange={(v) => router.push(v ? `/tugas/riwayat?dept=${v}` : "/tugas/riwayat")}
      options={[
        { value: "", label: "Semua departemen" },
        ...departments.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })),
      ]}
      searchPlaceholder="Cari departemen…"
      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
    />
  );
}
