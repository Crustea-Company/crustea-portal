"use client";

import { useRouter } from "next/navigation";
import SearchableSelect from "@/components/SearchableSelect";

export default function PeriodPicker({
  value,
  options,
  employeeId,
}: {
  value: string;
  options: { value: string; label: string }[];
  employeeId: string | null; // diisi saat admin melihat log karyawan lain
}) {
  const router = useRouter();
  return (
    <SearchableSelect
      ariaLabel="Periode"
      value={value}
      onChange={(val) => {
        const qs = new URLSearchParams({ periode: val });
        if (employeeId) qs.set("karyawan", employeeId);
        router.push(`/log-kerja?${qs}`);
      }}
      options={options}
      searchPlaceholder="Cari periode…"
      className="min-w-[11rem] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 hover:border-brand-400"
    />
  );
}
