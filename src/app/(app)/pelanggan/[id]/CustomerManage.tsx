"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { mergeCustomers, updateCustomer } from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const BTN = "rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60";

// Ganti nama/catatan dan gabungkan nama ganda (CMO, CEO, admin, TechOps, F&A).
export default function CustomerManage({
  id,
  name: initialName,
  note: initialNote,
  names,
  others,
}: {
  id: string;
  name: string;
  note: string;
  names: number;
  others: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [note, setNote] = useState(initialNote);
  const [targetId, setTargetId] = useState("");
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const into = others.find((o) => o.id === targetId);

  async function save() {
    setPending(true);
    setMsg(null);
    const res = await updateCustomer(id, name, note);
    setPending(false);
    setMsg(res.ok ? { ok: true, text: "Tersimpan." } : { ok: false, text: res.message });
    if (res.ok) router.refresh();
  }

  async function merge() {
    if (!into) return setMsg({ ok: false, text: "Pilih pelanggan tujuan dari daftar." });
    if (!confirm(`Gabungkan "${initialName}" ke "${into.name}"? Semua lead, proyek, kiriman, dan aset pindah ke "${into.name}". Tidak bisa dibatalkan otomatis.`)) return;
    setPending(true);
    setMsg(null);
    const res = await mergeCustomers(id, into.id);
    setPending(false);
    if (!res.ok) return setMsg({ ok: false, text: res.message });
    router.push(`/pelanggan/${into.id}`);
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold text-slate-900">Kelola pelanggan</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          Nama tampilan
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </label>
        <label className={labelClass}>
          Catatan
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. tambak di Lamongan, kontak utama Pak …" className={inputClass} />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Mengganti nama tidak mengubah teks di lead/kiriman. Nama lama tetap dikenali ({names} ejaan tersimpan), jadi lead baru
        dengan nama lama tetap masuk ke pelanggan ini.
      </p>
      <div>
        <button type="button" disabled={pending} onClick={save} className={`${BTN} bg-brand-700 text-white hover:bg-brand-800`}>
          Simpan
        </button>
      </div>

      <div className="flex flex-col gap-2 border-t border-slate-100 pt-3">
        <div className={labelClass}>
          <span>Gabungkan ke pelanggan lain (nama ganda)</span>
          <SearchableSelect
            value={targetId}
            onChange={setTargetId}
            ariaLabel="Gabungkan ke pelanggan lain"
            placeholder="Pilih pelanggan tujuan…"
            searchPlaceholder="Cari pelanggan tujuan…"
            className={inputClass}
            options={[
              { value: "", label: "Pilih pelanggan tujuan…" },
              ...others.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
        </div>
        <div>
          <button type="button" disabled={pending || !into} onClick={merge} className={`${BTN} border border-red-300 bg-white text-red-700 hover:bg-red-50`}>
            Gabungkan
          </button>
        </div>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
