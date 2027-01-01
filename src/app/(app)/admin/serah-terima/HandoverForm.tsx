"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import CollapsibleCard from "@/components/CollapsibleCard";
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
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const target = people.find((p) => p.id === to);
  const selectedTotal = parts.reduce((sum, p) => sum + counts[p], 0);
  const canSubmit = Boolean(target) && parts.length > 0 && !pending;

  const toggle = (p: HandoverPart) => {
    setConfirming(false);
    setParts((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  };

  const executeHandover = () => {
    if (!target) return setMsg({ ok: false, text: "Pilih penerima dulu." });
    if (parts.length === 0) return setMsg({ ok: false, text: "Centang minimal satu bagian." });
    start(async () => {
      const res = await handoverWork(fromId, to, parts);
      setMsg({ ok: res.ok, text: res.message });
      setConfirming(false);
      if (res.ok) router.refresh();
    });
  };

  return (
    <CollapsibleCard title="Pindahkan ke" tone="brand-outline" bodyClassName="flex flex-col gap-3">
      <SearchableSelect
        value={to}
        onChange={(v) => {
          setTo(v);
          setConfirming(false);
        }}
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
      {!confirming ? (
        <button
          type="button"
          onClick={() => {
            setMsg(null);
            setConfirming(true);
          }}
          disabled={!canSubmit}
          className="self-start rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {pending ? "Memindahkan…" : "Pindahkan pekerjaan"}
        </button>
      ) : (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950">
          <p className="font-semibold">Konfirmasi serah terima pekerjaan</p>
          <p className="mt-1 text-xs text-amber-900">
            Sebanyak <strong>{selectedTotal} item</strong> ({parts.length} bagian) atas nama <strong>{fromName}</strong> akan
            dipindahkan ke <strong>{target?.full_name}</strong>:
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-amber-900">
            {parts.map((p) => (
              <li key={p}>
                {HANDOVER_LABEL[p]}: <strong>{counts[p]}</strong>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={executeHandover}
              disabled={!canSubmit}
              className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {pending ? "Memindahkan…" : "Ya, pindahkan sekarang"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={pending}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Batal
            </button>
          </div>
        </div>
      )}
    </CollapsibleCard>
  );
}
