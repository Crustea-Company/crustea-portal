"use client";

import { useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import { DRIVE_FILE_ACCEPT } from "@/lib/gdrive-rules";

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 sm:text-sm";

type SwapDraft = {
  component_name: string;
  old_serial: string;
  new_serial: string;
};

export default function VendorTicketForm({
  token,
  defaultVendorName,
  hasAsset,
}: {
  token: string;
  defaultVendorName: string;
  hasAsset: boolean;
}) {
  const [technicianName, setTechnicianName] = useState(defaultVendorName);
  const [workStatus, setWorkStatus] = useState<"in_progress" | "waiting_parts" | "done">("in_progress");
  const [warrantyFinding, setWarrantyFinding] = useState<
    "none" | "in_warranty" | "out_of_warranty_suspect" | "factory_defect"
  >("none");
  const [diagnosis, setDiagnosis] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [swaps, setSwaps] = useState<SwapDraft[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");

  function addSwapRow() {
    setSwaps((prev) => [...prev, { component_name: "", old_serial: "", new_serial: "" }]);
  }

  function updateSwapRow(idx: number, patch: Partial<SwapDraft>) {
    setSwaps((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  function removeSwapRow(idx: number) {
    setSwaps((prev) => prev.filter((_, i) => i !== idx));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setDoneMsg("");
    setPending(true);
    try {
      const fd = new FormData();
      fd.set("technician_name", technicianName);
      fd.set("work_status", workStatus);
      fd.set("warranty_finding", warrantyFinding);
      fd.set("diagnosis", diagnosis);
      fd.set("action_taken", actionTaken);
      const validSwaps = swaps.filter((s) => s.component_name.trim());
      if (validSwaps.length > 0) {
        fd.set("swaps_json", JSON.stringify(validSwaps));
      }
      for (const f of files) {
        fd.append("files", f);
      }

      const res = await fetch(`/api/vendor-tiket/${encodeURIComponent(token)}`, {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        uploadedCount?: number;
        swapsCount?: number;
      };
      if (!res.ok || !data.ok) {
        setError(data.message || "Gagal mengirim laporan. Silakan coba lagi.");
        return;
      }
      const parts: string[] = ["Laporan diagnosa berhasil dikirim ke tim Crustea"];
      if (data.uploadedCount && data.uploadedCount > 0) parts.push(`${data.uploadedCount} file lampiran tercatat`);
      if (data.swapsCount && data.swapsCount > 0) parts.push(`${data.swapsCount} penggantian komponen dicatat`);
      setDoneMsg(`${parts.join(" · ")}!`);
      setDiagnosis("");
      setActionTaken("");
      setWarrantyFinding("none");
      setSwaps([]);
      setFiles([]);
    } catch {
      setError("Koneksi gagal. Periksa sinyal internet lalu coba lagi.");
    } finally {
      setPending(false);
    }
  }

  return (
    <CollapsibleCard
      title="Kirim Hasil Diagnosa, Tindakan & Lampiran BA"
      subtitle="Isian ini langsung tercatat pada tiket di Crustea Portal (ditambahkan ke riwayat tanpa menimpa laporan sebelumnya) dan otomatis memberi notifikasi ke tim Crustea."
      defaultOpen={true}
      titleClassName="text-base font-bold text-slate-900"
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4 pt-1">
      {doneMsg && (
        <div className="rounded-xl border border-brand-300 bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-900">
          ✓ {doneMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
          Nama Teknisi / Vendor *
          <input
            required
            value={technicianName}
            onChange={(e) => setTechnicianName(e.target.value)}
            placeholder="mis. Budi (HSP)"
            className={inputCls}
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
          Progres Pekerjaan
          <select
            value={workStatus}
            onChange={(e) => setWorkStatus(e.target.value as typeof workStatus)}
            className={inputCls}
          >
            <option value="in_progress">Sedang dicek / dikerjakan</option>
            <option value="waiting_parts">Menunggu suku cadang / persetujuan</option>
            <option value="done">Selesai diperbaiki &amp; uji fungsi</option>
          </select>
        </label>
      </div>

      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
        Indikasi Garansi / Klaim Pabrikan (berdasarkan temuan teknis)
        <select
          value={warrantyFinding}
          onChange={(e) => setWarrantyFinding(e.target.value as typeof warrantyFinding)}
          className={inputCls}
        >
          <option value="none">Belum ada catatan khusus</option>
          <option value="in_warranty">Sesuai cakupan garansi (kerusakan normal)</option>
          <option value="out_of_warranty_suspect">
            Indikasi di luar garansi (bekas dibongkar / tersambar petir / kesalahan pemakaian)
          </option>
          <option value="factory_defect">Indikasi cacat pabrik (perlu pengajuan klaim pabrikan)</option>
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
        Hasil Diagnosa / Penyebab Kerusakan *
        <textarea
          required
          rows={3}
          value={diagnosis}
          onChange={(e) => setDiagnosis(e.target.value)}
          placeholder="Jelaskan temuan di lokasi, kode error inverter/alat, dan penyebab kerusakan…"
          className={inputCls}
        />
      </label>

      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
        Tindakan Perbaikan &amp; Hasil Uji Fungsi (opsional)
        <textarea
          rows={3}
          value={actionTaken}
          onChange={(e) => setActionTaken(e.target.value)}
          placeholder="Jelaskan tindakan perbaikan yang sudah dilakukan atau estimasi kebutuhan suku cadang…"
          className={inputCls}
        />
      </label>

      {hasAsset && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-800">🔧 Penggantian Komponen / Suku Cadang (opsional)</p>
              <p className="text-[11px] text-slate-500">Bisa tambah lebih dari 1 komponen sekaligus (mis. Inverter + SPD/MCB).</p>
            </div>
            <button
              type="button"
              onClick={addSwapRow}
              className="rounded-lg border border-brand-300 bg-white px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-50"
            >
              + Tambah komponen
            </button>
          </div>
          {swaps.length > 0 && (
            <div className="mt-2.5 flex flex-col gap-2">
              {swaps.map((sw, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    value={sw.component_name}
                    onChange={(e) => updateSwapRow(idx, { component_name: e.target.value })}
                    placeholder="Nama komponen (mis. Inverter)"
                    aria-label={`Nama komponen ${idx + 1}`}
                    className={`${inputCls} sm:col-span-4`}
                  />
                  <input
                    value={sw.old_serial}
                    onChange={(e) => updateSwapRow(idx, { old_serial: e.target.value })}
                    placeholder="SN / IMEI lama"
                    aria-label={`SN lama ${idx + 1}`}
                    className={`${inputCls} sm:col-span-3`}
                  />
                  <input
                    value={sw.new_serial}
                    onChange={(e) => updateSwapRow(idx, { new_serial: e.target.value })}
                    placeholder="SN / IMEI baru"
                    aria-label={`SN baru ${idx + 1}`}
                    className={`${inputCls} sm:col-span-4`}
                  />
                  <button
                    type="button"
                    onClick={() => removeSwapRow(idx)}
                    aria-label={`Hapus komponen ${idx + 1}`}
                    className="flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 sm:col-span-1 sm:min-h-0 sm:px-2 sm:py-1"
                  >
                    <span className="sm:hidden">Hapus komponen</span>
                    <span className="hidden sm:inline" aria-hidden>
                      ×
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
        <span>Unggah Foto Lapangan / Berita Acara (BA) / Penawaran (opsional, maks. 5 file @ 15 MB)</span>
        <input
          type="file"
          multiple
          accept={DRIVE_FILE_ACCEPT}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []).slice(0, 5);
            setFiles(list);
          }}
          className="block w-full rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-800"
        />
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pt-1">
            {files.map((f, idx) => (
              <li
                key={`${f.name}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700"
              >
                <span className="max-w-48 truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="font-bold text-red-600 hover:text-red-800"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded-xl bg-brand-700 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending ? "Mengirim laporan…" : "Kirim Laporan ke Crustea"}
      </button>
      </form>
    </CollapsibleCard>
  );
}
