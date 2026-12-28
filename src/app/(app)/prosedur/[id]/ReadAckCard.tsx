"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/format";
import { readStatusOf } from "@/lib/procedures";
import { markProcedureRead } from "../actions";
import CollapsibleCard from "@/components/CollapsibleCard";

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

  const tone = status === "read" ? "brand" : isMandatory ? "amber" : "default";
  const heading =
    status === "read"
      ? "Anda sudah membaca prosedur ini"
      : status === "outdated"
        ? `Prosedur ini baru diperbarui (versi ${revision})`
        : isMandatory
          ? "SOP Wajib Dibaca — Sudah selesai membaca?"
          : "Sudah selesai membaca prosedur ini?";

  return (
    <CollapsibleCard
      id="konfirmasi-baca"
      tone={tone}
      className="scroll-mt-24 print:hidden"
      title={
        <span className="inline-flex items-center gap-2">
          <span
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
              status === "read"
                ? "bg-brand-700 text-white"
                : isMandatory
                  ? "bg-amber-500 text-white"
                  : "bg-slate-100 text-slate-600"
            }`}
            aria-hidden
          >
            {status === "read" ? "✓" : isMandatory ? "!" : "📖"}
          </span>
          <span>{heading}</span>
        </span>
      }
      titleClassName={`text-sm font-bold ${
        status === "read" ? "text-brand-950" : status === "outdated" ? "text-amber-950" : "text-slate-900"
      }`}
      actions={
        status !== "read" ? (
          <button
            type="button"
            disabled={pending}
            onClick={handleConfirm}
            className="shrink-0 rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-800 disabled:opacity-60"
          >
            {pending ? "Menyimpan..." : status === "outdated" ? "✓ Konfirmasi baca versi terbaru" : "✓ Saya sudah baca & paham"}
          </button>
        ) : undefined
      }
    >
      {status === "read" ? (
        <p className="text-xs text-brand-800">
          Tercatat pada {formatDateTime(readMark!.read_at)} (versi {readMark!.revision}).
        </p>
      ) : status === "outdated" ? (
        <p className="text-xs text-amber-900">
          Terakhir Anda membaca versi {readMark!.revision}. Silakan baca ulang bagian yang diperbarui lalu konfirmasi lagi.
        </p>
      ) : (
        <p className="text-xs text-slate-600">
          {isMandatory
            ? "Klik tombol di atas untuk mencatat bahwa Anda telah membaca dan memahami prosedur ini."
            : "Tandai sudah dibaca agar mudah melacak SOP mana saja yang sudah Anda pahami."}
        </p>
      )}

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
    </CollapsibleCard>
  );
}
