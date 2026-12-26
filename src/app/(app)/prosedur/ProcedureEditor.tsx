"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { VISUAL_BLOCK_TEMPLATES } from "@/lib/procedure-visuals";
import { saveProcedure, type ProcedureInput } from "./actions";

// Muat pratinjau Markdown (~146 KB) hanya saat admin benar-benar mengklik tab "Pratinjau".
const ProcedureReader = dynamic(() => import("@/components/ProcedureReader"), { ssr: false });

const fieldBase =
  "w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const field = `${fieldBase} h-10`;
const textareaField = `${fieldBase} py-2.5 font-mono text-xs leading-relaxed`;

// Form tambah/ubah prosedur (khusus Admin, CEO, dan Corporate Affairs) dengan pratinjau tampilan modern.
export default function ProcedureEditor({
  id,
  initial,
  currentRevision = 1,
  departments,
}: {
  id: string | null;
  initial: ProcedureInput;
  currentRevision?: number;
  departments: { code: string; name: string }[];
}) {
  const router = useRouter();
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const [input, setInput] = useState<ProcedureInput>({ ...initial, bump_revision: false });
  const [tab, setTab] = useState<"tulis" | "pratinjau">("tulis");
  const [insertedTip, setInsertedTip] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof ProcedureInput>(k: K, v: ProcedureInput[K]) => setInput((c) => ({ ...c, [k]: v }));

  const insertSnippet = (label: string, snippet: string) => {
    const el = bodyRef.current;
    if (!el) {
      set("body", `${input.body.trimEnd()}${input.body.trim() ? "\n" : ""}${snippet}`);
    } else {
      const start = el.selectionStart ?? input.body.length;
      const end = el.selectionEnd ?? input.body.length;
      const next = `${input.body.slice(0, start)}${snippet}${input.body.slice(end)}`;
      set("body", next);
      requestAnimationFrame(() => {
        el.focus();
        const cursor = start + snippet.length;
        el.setSelectionRange(cursor, cursor);
      });
    }
    setInsertedTip(`Blok "${label}" disisipkan! Ubah teks contohnya lalu lihat hasilnya di tab Pratinjau.`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveProcedure(input, id);
      if (!res.ok) return setError(res.message);
      router.push(`/prosedur/${res.id}`);
      router.refresh();
    });
  };

  const previewSummaryLines = input.summary
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Judul
        <input
          required
          value={input.title}
          onChange={(e) => set("title", e.target.value)}
          placeholder="Mis. SOP Pengajuan Reimburse & Pembayaran"
          className={field}
        />
      </label>

      <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
          Kode SOP
          <input
            value={input.sop_code}
            onChange={(e) => set("sop_code", e.target.value)}
            placeholder="Mis. SOP-CA-09 atau FAQ"
            className={field}
          />
          <span className="text-xs font-normal text-slate-500">Boleh kosong (mis. SOP-CA-09, APP-01, atau FAQ).</span>
        </label>
        <div className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
          <span>Departemen</span>
          <SearchableSelect
            value={input.dept_code}
            onChange={(v) => set("dept_code", v)}
            ariaLabel="Departemen"
            searchPlaceholder="Cari departemen..."
            className={field}
            options={[
              { value: "", label: "Umum (semua departemen)" },
              ...departments.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })),
            ]}
          />
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
          Urutan tampil
          <input
            type="number"
            value={input.sort_order}
            onChange={(e) => set("sort_order", Number(e.target.value))}
            className={field}
          />
          <span className="text-xs font-normal text-slate-500">Angka lebih kecil tampil lebih atas.</span>
        </label>
      </div>

      {/* Pengaturan sorotan & wajib baca */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Prioritas &amp; Pantauan Baca</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800 hover:border-brand-300">
            <input
              type="checkbox"
              checked={input.is_pinned}
              onChange={(e) => set("is_pinned", e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              <strong className="block text-sm font-semibold">Sematkan sebagai SOP Unggulan</strong>
              <span className="text-xs text-slate-500">Tampil menonjol di bagian atas halaman Prosedur.</span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800 hover:border-amber-300">
            <input
              type="checkbox"
              checked={input.is_mandatory}
              onChange={(e) => set("is_mandatory", e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              <strong className="block text-sm font-semibold">Tandai sebagai SOP Wajib Dibaca</strong>
              <span className="text-xs text-slate-500">Muncul di pengingat Beranda &amp; masuk Pantauan Baca tim.</span>
            </span>
          </label>
        </div>

        {id && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-950">
            <input
              type="checkbox"
              checked={Boolean(input.bump_revision)}
              onChange={(e) => set("bump_revision", e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              <strong className="font-semibold">
                Minta karyawan membaca ulang (naikkan versi {currentRevision} → {currentRevision + 1})
              </strong>
              <span className="mt-0.5 block text-amber-900">
                Centang hanya bila ada perubahan aturan penting. Biarkan kosong jika sekadar memperbaiki salah ketik.
              </span>
            </span>
          </label>
        )}
      </div>

      {/* Ringkasan 30 Detik (TL;DR) */}
      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        <span>
          Ringkasan 30 Detik / Inti Prosedur <span className="font-normal text-slate-400">(opsional)</span>
        </span>
        <textarea
          value={input.summary}
          onChange={(e) => set("summary", e.target.value)}
          rows={3}
          placeholder={"Tulis 2–3 poin paling penting (satu poin per baris), misalnya:\n- Pengajuan reimburse wajib melampirkan nota maksimal H+7.\n- Review Finance maks. 2 hari kerja; nilai ≥ Rp5 jt butuh persetujuan CEO."}
          className={`${fieldBase} py-2.5 text-sm leading-relaxed`}
        />
        <span className="text-xs font-normal text-slate-500">
          Ditampilkan dalam kotak sorotan di paling atas halaman baca dan sebagai cuplikan kartu di daftar Prosedur.
        </span>
      </label>

      {/* Isi prosedur */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-700">Isi prosedur</p>
          <div className="flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs">
            {(["tulis", "pratinjau"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1 font-medium transition-colors ${tab === t ? "bg-brand-700 text-white shadow-xs" : "text-slate-700 hover:text-slate-900"}`}
              >
                {t === "tulis" ? "Tulis" : "Pratinjau"}
              </button>
            ))}
          </div>
        </div>
        {tab === "tulis" ? (
          <>
            {/* Toolbar 1-klik sisipkan blok visual interaktif */}
            <div className="mb-2.5 rounded-xl border border-brand-200/80 bg-brand-50/40 p-2.5">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-900">
                ✨ Sisipkan Blok Visual Interaktif (1 klik)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {VISUAL_BLOCK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    title={tpl.hint}
                    onClick={() => insertSnippet(tpl.label, tpl.snippet)}
                    className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-brand-900 hover:border-brand-400 hover:bg-brand-50"
                  >
                    <span aria-hidden>{tpl.icon}</span>
                    <span>{tpl.label}</span>
                  </button>
                ))}
              </div>
              {insertedTip && <p className="mt-1.5 text-xs font-medium text-brand-800">{insertedTip}</p>}
            </div>

            <textarea
              ref={bodyRef}
              value={input.body}
              onChange={(e) => set("body", e.target.value)}
              rows={18}
              placeholder="Tulis isi prosedur atau klik tombol Blok Visual di atas..."
              className={textareaField}
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Tips agar enak dibaca: pecah bab dengan <code>## Judul Bab</code> (otomatis jadi Daftar Isi), pakai{" "}
              <code>1.</code> untuk langkah berurutan, <code>&gt; Catatan penting</code> untuk kotak sorotan, atau
              sisipkan blok visual di atas (peran pada baris <code>pic:</code> otomatis menjadi tombol Filter Peran).
            </p>
          </>
        ) : (
          <div className="min-h-[20rem] rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            {previewSummaryLines.length > 0 && (
              <div className="mb-5 rounded-xl border border-brand-200 bg-brand-50/70 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-brand-800">⚡ Ringkasan 30 Detik</p>
                <ul className="mt-2 space-y-1 text-sm text-slate-800">
                  {previewSummaryLines.map((l, i) => (
                    <li key={i}>• {l}</li>
                  ))}
                </ul>
              </div>
            )}
            {input.body.trim() ? (
              <ProcedureReader body={input.body} canManage />
            ) : (
              <p className="text-sm text-slate-500">Belum ada isi.</p>
            )}
          </div>
        )}
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
        >
          {pending ? "Menyimpan..." : "Simpan prosedur"}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Batal
        </button>
      </div>
    </form>
  );
}
