"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { HANDOVER_LABEL, HANDOVER_PARTS, type HandoverPart } from "@/lib/handover";
import { handoverWork } from "../actions";

type Person = { id: string; full_name: string; dept_code: string | null };

export default function HandoverForm({
  fromId,
  fromName,
  people,
  counts,
}: {
  fromId: string;
  fromName: string;
  people: Person[];
  counts: Record<HandoverPart, number>;
}) {
  const router = useRouter();
  const available = HANDOVER_PARTS.filter((p) => counts[p] > 0);
  const [to, setTo] = useState("");
  const [parts, setParts] = useState<HandoverPart[]>(available);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const target = people.find((p) => p.id === to);

  const toggle = (p: HandoverPart) => setParts((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  const submit = () => {
    if (!target) return setMsg({ ok: false, text: "Pilih penerima dulu." });
    if (parts.length === 0) return setMsg({ ok: false, text: "Centang minimal satu bagian." });
    if (!confirm(`Pindahkan ${parts.length} bagian pekerjaan ${fromName} ke ${target.full_name}?`)) return;
    start(async () => {
      const res = await handoverWork(fromId, to, parts);
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  };

  return (
    <section className="flex flex-col gap-3 rounded-2xl border-2 border-brand-600/40 bg-white p-4">
      <h2 className="font-semibold text-slate-900">Pindahkan ke</h2>
      <SearchableSelect
        value={to}
        onChange={setTo}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base"
        ariaLabel="Penerima"
        searchPlaceholder="Cari karyawan aktif…"
        options={[
          { value: "", label: "Pilih karyawan aktif…" },
          ...people.map((p) => ({
            value: p.id,
            label: `${p.full_name}${p.dept_code ? ` (${p.dept_code})` : ""}`,
          })),
        ]}
      />
      <div className="flex flex-col gap-1.5 text-sm">
        {available.map((p) => (
          <label key={p} className="flex items-center gap-2">
            <input type="checkbox" checked={parts.includes(p)} onChange={() => toggle(p)} className="h-4 w-4 accent-brand-700" />
            {HANDOVER_LABEL[p]} ({counts[p]})
          </label>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        Berhasil semua atau batal semua. Penerima mendapat notifikasi; tercatat di riwayat Admin.
      </p>
      {msg && (
        <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>
      )}
      <button
        type="button"
        onClick={submit}
        disabled={pending}
        className="self-start rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending ? "Memindahkan…" : "Pindahkan pekerjaan"}
      </button>
    </section>
  );
}
