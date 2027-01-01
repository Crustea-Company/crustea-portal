"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { CATEGORY_LABEL, TARGET_LABEL, type FeedbackCategory, type FeedbackTarget } from "@/lib/feedback";
import { submitFeedback } from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";

export default function FeedbackForm({
  employees,
  departments,
}: {
  employees: { id: string; full_name: string; dept_code: string | null }[];
  departments: { code: string; name: string }[];
}) {
  const router = useRouter();
  const [targetKind, setTargetKind] = useState<FeedbackTarget>("dept");
  const [targetEmployee, setTargetEmployee] = useState("");
  const [targetDept, setTargetDept] = useState("");
  const [category, setCategory] = useState<FeedbackCategory>("saran");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setPending(true);
    const res = await submitFeedback({
      target_kind: targetKind,
      target_employee: targetEmployee,
      target_dept: targetDept,
      category,
      subject,
      body,
      anonymous,
    });
    if (!res.ok) {
      setPending(false);
      return setError(res.message);
    }
    router.push(`/komunitas/masukan/${res.id}`);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-slate-700">Masukan ini tentang</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(Object.keys(TARGET_LABEL) as FeedbackTarget[]).map((k) => (
            <label
              key={k}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${
                targetKind === k ? "border-brand-600 bg-brand-50 font-semibold text-brand-900" : "border-slate-300 text-slate-700"
              }`}
            >
              <input type="radio" name="target" checked={targetKind === k} onChange={() => setTargetKind(k)} className="accent-brand-700" />
              {TARGET_LABEL[k]}
            </label>
          ))}
        </div>
      </fieldset>

      {targetKind === "person" && (
        <div className={labelClass}>
          <span>Karyawan</span>
          <SearchableSelect
            value={targetEmployee}
            onChange={setTargetEmployee}
            ariaLabel="Karyawan"
            searchPlaceholder="Cari karyawan…"
            className={inputClass}
            options={[
              { value: "", label: "— Pilih karyawan —" },
              ...employees.map((emp) => ({
                value: emp.id,
                label: `${emp.full_name}${emp.dept_code ? ` (${emp.dept_code})` : ""}`,
              })),
            ]}
          />
        </div>
      )}
      {targetKind === "dept" && (
        <div className={labelClass}>
          <span>Departemen</span>
          <SearchableSelect
            value={targetDept}
            onChange={setTargetDept}
            ariaLabel="Departemen"
            searchPlaceholder="Cari departemen…"
            className={inputClass}
            options={[
              { value: "", label: "— Pilih departemen —" },
              ...departments.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })),
            ]}
          />
        </div>
      )}

      <div className={labelClass}>
        <span>Kategori</span>
        <SearchableSelect
          value={category}
          onChange={(v) => setCategory(v as FeedbackCategory)}
          searchable={false}
          ariaLabel="Kategori"
          className={inputClass}
          options={(["apresiasi", "keluhan", "saran", "lainnya"] as FeedbackCategory[]).map((c) => ({
            value: c,
            label: CATEGORY_LABEL[c],
          }))}
        />
      </div>

      <label className={labelClass}>
        Judul singkat
        <input type="text" value={subject} maxLength={150} onChange={(e) => setSubject(e.target.value)} className={inputClass} />
      </label>

      <label className={labelClass}>
        Isi masukan
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={6}
          placeholder="Ceritakan situasinya, dampaknya, dan saran Anda."
          className={inputClass}
        />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-slate-700">Identitas pengirim</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label
            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${
              !anonymous ? "border-brand-600 bg-brand-50 text-brand-950" : "border-slate-200 bg-slate-50 text-slate-700"
            }`}
          >
            <input
              type="radio"
              name="anonymity"
              checked={!anonymous}
              onChange={() => setAnonymous(false)}
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              <span className="font-semibold">Kirim dengan nama saya</span>
              <span className="mt-0.5 block text-xs text-slate-600">
                Nama Anda terlihat oleh Corporate Affairs agar mudah dihubungi jika butuh klarifikasi.
              </span>
            </span>
          </label>
          <label
            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${
              anonymous ? "border-brand-600 bg-brand-50 text-brand-950" : "border-slate-200 bg-slate-50 text-slate-700"
            }`}
          >
            <input
              type="radio"
              name="anonymity"
              checked={anonymous}
              onChange={() => setAnonymous(true)}
              className="mt-0.5 h-4 w-4 accent-brand-700"
            />
            <span>
              <span className="font-semibold">Kirim sebagai anonim</span>
              <span className="mt-0.5 block text-xs text-slate-600">
                Nama Anda tidak terlihat oleh Corporate Affairs. Anda tetap bisa memantau status di &quot;Masukan saya&quot;.
                Hindari menulis petunjuk identitas di isi masukan.
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      {error && <p className="text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending ? "Mengirim..." : "Kirim masukan"}
      </button>
    </form>
  );
}
