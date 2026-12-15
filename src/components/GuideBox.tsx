import { cache, Suspense } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { guideSteps } from "@/lib/guide";
import Markdown from "@/components/Markdown";

// Kotak buka-tutup "Cara mengisi" di halaman form/daftar. Langkahnya diambil dari prosedur panduan (kode APP-xx,
// tabel procedures), jadi tidak ada teks yang ditulis dua kali. Tidak tampil bila prosedurnya belum ada atau gagal dimuat.
// Halaman tidak menunggu kotak ini (Suspense): ia muncul menyusul.

const loadGuide = cache(async (code: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("procedures").select("id, title, body").eq("sop_code", code).maybeSingle();
  if (error || !data) return null;
  return data as { id: string; title: string; body: string };
});

type Props = {
  /** Kode panduan, mis. "APP-04". */
  code: string;
  /** Judul bagian prosedur yang dipakai (awalan, tanpa peduli huruf besar); bawaan: bagian "Langkah…". */
  section?: string;
  /** Judul kotak. */
  title?: string;
  className?: string;
};

async function GuideBoxInner({ code, section, title = "Cara mengisi", className = "" }: Props) {
  const guide = await loadGuide(code);
  if (!guide) return null;
  const steps = guideSteps(guide.body, { section });
  if (!steps) return null;

  return (
    <details className={`group rounded-2xl border border-brand-100 bg-brand-50/60 ${className}`}>
      <summary className="flex cursor-pointer select-none list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm hover:bg-brand-100/50 [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-brand-700" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
        </svg>
        <span className="font-semibold text-brand-900">{title}</span>
        <span className="ml-auto text-xs font-medium text-brand-700 group-open:hidden">Buka</span>
        <span className="hidden text-xs font-medium text-slate-500 group-open:inline">Tutup</span>
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4 shrink-0 text-brand-700 transition-transform duration-200 group-open:rotate-180"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="border-t border-brand-100 px-4 pb-3 pt-3">
        <Markdown>{steps.markdown}</Markdown>
        <Link href={`/prosedur/${guide.id}`} className="text-sm font-medium text-brand-700 hover:underline">
          Baca panduan lengkap{steps.more ? " (masih ada langkah lain)" : ""} →
        </Link>
      </div>
    </details>
  );
}

export default function GuideBox(props: Props) {
  return (
    <Suspense fallback={null}>
      <GuideBoxInner {...props} />
    </Suspense>
  );
}
