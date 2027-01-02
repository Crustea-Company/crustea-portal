"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const REQUEST_OPTIONS = [
  {
    href: "/pengajuan/reimburse/baru",
    label: "Reimburse",
    hint: "Penggantian biaya yang sudah dibayarkan",
  },
  {
    href: "/pengajuan/pembayaran/baru",
    label: "Permintaan pembayaran",
    hint: "Transfer ke vendor, invoice, atau tagihan",
  },
  {
    href: "/pengajuan/pengadaan/baru",
    label: "Pengadaan barang/jasa",
    hint: "Permohonan pembelian (PR) baru",
  },
  {
    href: "/pengajuan/dinas/baru",
    label: "Perjalanan dinas",
    hint: "Penugasan luar kota & uang harian",
  },
  {
    href: "/pengajuan/komisi/baru",
    label: "Klaim komisi",
    hint: "Komisi penjualan yang sudah closing",
  },
] as const;

export default function NewRequestMenu() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-800"
      >
        <span>+ Buat pengajuan</span>
        <svg
          viewBox="0 0 24 24"
          className={`h-4 w-4 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Pilih jenis pengajuan"
          className="anim-pop-in absolute right-0 top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
        >
          {REQUEST_OPTIONS.map((opt) => (
            <Link
              key={opt.href}
              href={opt.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="block border-b border-slate-100 px-3.5 py-2.5 transition-colors last:border-0 hover:bg-brand-50"
            >
              <span className="block text-sm font-semibold text-slate-900">{opt.label}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{opt.hint}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
