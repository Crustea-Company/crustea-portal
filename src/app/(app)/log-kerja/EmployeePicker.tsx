"use client";

import { useRouter } from "next/navigation";
import SearchableSelect from "@/components/SearchableSelect";

// Khusus admin: memilih karyawan yang log kerjanya ingin dilihat atau dikoreksi.
export default function EmployeePicker({
  value,
  period,
  options,
}: {
  value: string;
  period: string;
  options: { value: string; label: string }[];
}) {
  const router = useRouter();
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
      Lihat log karyawan
      <SearchableSelect
        ariaLabel="Lihat log karyawan"
        value={value}
        onChange={(val) =>
          router.push(`/log-kerja?${new URLSearchParams({ karyawan: val, periode: period })}`)
        }
        options={options}
        searchPlaceholder="Cari nama karyawan…"
        className="w-full min-w-[14rem] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 hover:border-brand-400"
      />
    </label>
  );
}
