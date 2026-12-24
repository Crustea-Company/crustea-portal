"use client";

import { useState, type ReactNode } from "react";

type Props = {
  /** Nama PIC / Pemohon / Pemegang. */
  name: string;
  /** Kode departemen opsional, tampil di samping nama (mis. BDS, TO). */
  deptCode?: string | null;
  /** Keterangan tambahan di bawah nama PIC (mis. info rekening, peran, atau ringkasan status). */
  subtitle?: ReactNode;
  /** Label jumlah item di kanan atas (mis. "3 pengajuan", "5 lead"). */
  countLabel: string;
  /** Angka ringkasan utama di kanan atas (mis. "Rp12.500.000", "78% rata-rata"). */
  metric?: ReactNode;
  /** Label kecil di bawah angka ringkasan (opsional). */
  metricSub?: ReactNode;
  /** Elemen di kiri nama (mis. checkbox pilih semua grup). */
  leading?: ReactNode;
  /** Tandai bila grup ini adalah item tanpa PIC (gaya sedikit lebih netral). */
  unassigned?: boolean;
  /** Bawaan terbuka; pengguna bisa klik header untuk melipat/membuka kartu PIC. */
  defaultOpen?: boolean;
  children: ReactNode;
};

// Kartu pengelompokan "Per PIC" bergaya Review F&A: header ringkas + daftar item di dalamnya.
export default function PicGroupCard({
  name,
  deptCode,
  subtitle,
  countLabel,
  metric,
  metricSub,
  leading,
  unassigned = false,
  defaultOpen = true,
  children,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${
        unassigned ? "border-dashed border-slate-300" : "border-slate-200"
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 ${
          open ? "border-b border-slate-200" : ""
        } ${unassigned ? "bg-slate-50/70" : "bg-slate-50"}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {leading && <div className="shrink-0">{leading}</div>}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex min-w-0 items-center gap-2 text-left"
          >
            <span
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white font-mono text-xs text-slate-600"
              aria-hidden
            >
              {open ? "−" : "+"}
            </span>
            <div className="min-w-0">
              <p className={`truncate font-bold ${unassigned ? "text-slate-600" : "text-slate-900"}`}>
                {name}{" "}
                {deptCode && <span className="text-xs font-normal text-slate-500">({deptCode})</span>}
              </p>
              {subtitle && <div className="mt-0.5 text-xs text-slate-500">{subtitle}</div>}
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-right"
          aria-label={`${open ? "Lipat" : "Buka"} kartu ${name}`}
        >
          <p className="text-xs text-slate-500">{countLabel}</p>
          {metric && <p className="text-base font-bold tabular-nums text-brand-800">{metric}</p>}
          {metricSub && <p className="text-[11px] text-slate-500">{metricSub}</p>}
        </button>
      </div>

      {open && children}
    </div>
  );
}
