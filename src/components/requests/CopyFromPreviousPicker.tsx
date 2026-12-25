"use client";

import { useRouter } from "next/navigation";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatNumber } from "@/lib/format";
import { showToast } from "@/lib/toast";

export type CopyCandidate = {
  id: string;
  number: string;
  title: string;
  amount: number;
  created_at: string;
};

/**
 * Pemilih cepat "Buat pengajuan serupa" di halaman formulir baru.
 * Memuat pengajuan milik sendiri sebelumnya lalu mengisi otomatis formulir baru (tanpa tanggal & bukti).
 */
export default function CopyFromPreviousPicker({
  basePath,
  candidates,
  selectedId,
}: {
  basePath: string;
  candidates: CopyCandidate[];
  selectedId?: string | null;
}) {
  const router = useRouter();
  if (candidates.length === 0) return null;

  const options = candidates.map((c) => {
    const shortTitle = c.title.length > 44 ? `${c.title.slice(0, 43).trimEnd()}…` : c.title;
    return {
      value: c.id,
      label: `${c.number} · ${shortTitle} (Rp${formatNumber(c.amount)} · ${formatDate(c.created_at.slice(0, 10))})`,
    };
  });

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex shrink-0 items-center gap-2 text-sm font-semibold text-slate-800">
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4 shrink-0 text-brand-700"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <rect x="9" y="9" width="13" height="13" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
        <span>Buat pengajuan serupa</span>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-md">
        <SearchableSelect
          value={selectedId ?? ""}
          onChange={(val) => {
            if (!val) {
              router.replace(basePath);
              showToast("Formulir dikosongkan", { variant: "info" });
              return;
            }
            router.replace(`${basePath}?salin=${val}`);
            showToast("Isian disalin dari pengajuan sebelumnya");
          }}
          placeholder="Salin dari pengajuan sebelumnya…"
          ariaLabel="Salin dari pengajuan sebelumnya"
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
          options={[{ value: "", label: "— Kosongkan formulir —" }, ...options]}
        />
      </div>
    </div>
  );
}
