"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/format";
import { readStatusOf } from "@/lib/procedures";
import { markProcedureRead } from "../actions";

// Kartu konfirmasi "Saya sudah baca & paham" di bagian bawah halaman baca SOP.
export default function ReadAckCard({
  procedureId,
  revision,
  isMandatory,
  initialRead,
  readerStats,
}: {
  procedureId: string;
  revision: number;
  isMandatory: boolean;
  initialRead: { revision: number; read_at: string } | null;
  readerStats?: { readCount: number; totalActive: number } | null;
}) {
  const [readMark, setReadMark] = useState(initialRead);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const status = readStatusOf(revision, readMark);

  const handleConfirm = () => {
    setError(null);
    startTransition(async () => {
      const res = await markProcedureRead(procedureId);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setReadMark({ revision: res.revision, read_at: res.read_at });
    });
  };

  return (
    <section
      id="konfirmasi-baca"
      className={`scroll-mt-24 rounded-2xl border p-4 sm:p-5 print:hidden ${
        status === "read"
          ? "border-brand-200 bg-brand-50/60"
          : isMandatory
            ? "border-amber-300 bg-amber-50/70"
            : "border-slate-200 bg-white"
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-bold ${
              status === "read"
                ? "bg-brand-700 text-white"
                : isMandatory
                  ? "bg-amber-500 text-white"
                  : "bg-slate-100 text-slate-600"
            }`}
            aria-hidden
          >
            {status === "read" ? "✓" : isMandatory ? "!" : "📖"}
          </div>
          <div>
            {status === "read" ? (
              <>
                <p className="text-sm font-bold text-brand-950">Anda sudah membaca prosedur ini</p>
                <p className="mt-0.5 text-xs text-brand-800">
                  Tercatat pada {formatDateTime(readMark!.read_at)} (versi {readMark!.revision}).
                </p>
              </>
            ) : status === "outdated" ? (
              <>
                <p className="text-sm font-bold text-amber-950">Prosedur ini baru diperbarui (versi {revision})</p>
                <p className="mt-0.5 text-xs text-amber-900">
                  Terakhir Anda membaca versi {readMark!.revision}. Silakan baca ulang bagian yang diperbarui lalu konfirmasi lagi.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-slate-900">
                  {isMandatory ? "SOP Wajib Dibaca — Sudah selesai membaca?" : "Sudah selesai membaca prosedur ini?"}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {isMandatory
                    ? "Klik tombol di samping untuk mencatat bahwa Anda telah membaca dan memahami prosedur ini."
                    : "Tandai sudah dibaca agar mudah melacak SOP mana saja yang sudah Anda pahami."}
                </p>
              </>
            )}
          </div>
        </div>

        {status !== "read" && (
          <button
            type="button"
            disabled={pending}
            onClick={handleConfirm}
            className={`shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-xs disabled:opacity-60 ${
              isMandatory ? "bg-brand-700 hover:bg-brand-800" : "bg-brand-700 hover:bg-brand-800"
            }`}
          >
            {pending ? "Menyimpan..." : status === "outdated" ? "✓ Konfirmasi baca versi terbaru" : "✓ Saya sudah baca & paham"}
          </button>
        )}
      </div>

      {error && <p className="mt-2.5 text-xs font-medium text-red-700">{error}</p>}

      {readerStats && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-600">
          <span>
            Pantauan tim: <strong className="text-slate-900">{readerStats.readCount}</strong> dari{" "}
            <strong className="text-slate-900">{readerStats.totalActive}</strong> karyawan aktif sudah membaca versi {revision}.
          </span>
          <Link href="/prosedur?pantauan=1" className="font-semibold text-brand-700 hover:underline">
            Lihat rincian pembaca →
          </Link>
        </div>
      )}
    </section>
  );
}
