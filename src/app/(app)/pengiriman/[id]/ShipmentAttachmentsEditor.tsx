"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { saveShipmentAttachments } from "../actions";

// Editor lampiran susulan di halaman detail pengiriman (untuk menambah/mengubah bukti serah terima atau nota ongkir
// setelah tahap Diterima / Selesai).
export default function ShipmentAttachmentsEditor({
  shipmentId,
  employeeId,
  canEditHandover,
  canEditNota,
  handoverAttachments,
  notaAttachments,
  legacyHandoverUrl,
  legacyNotaUrl,
}: {
  shipmentId: string;
  employeeId: string;
  canEditHandover: boolean;
  canEditNota: boolean;
  handoverAttachments: ModuleAttachmentRow[];
  notaAttachments: ModuleAttachmentRow[];
  legacyHandoverUrl: string | null;
  legacyNotaUrl: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [handoverItems, setHandoverItems] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(handoverAttachments, employeeId, legacyHandoverUrl),
  );
  const [notaItems, setNotaItems] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(notaAttachments, employeeId, legacyNotaUrl),
  );
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  if (!canEditHandover && !canEditNota) return null;

  async function save(purpose: "handover" | "nota") {
    setError("");
    setSavedMsg("");
    if (uploading) return setError("Tunggu unggahan file selesai terlebih dahulu.");
    setPending(true);
    const items = purpose === "handover" ? handoverItems : notaItems;
    const res = await saveShipmentAttachments(shipmentId, purpose, formItemsToModuleAttachments(items));
    setPending(false);
    if (!res.ok) return setError(res.message);
    setSavedMsg(purpose === "handover" ? "Bukti serah terima diperbarui." : "Nota ongkir diperbarui.");
    router.refresh();
  }

  return (
    <div className="border-t border-slate-100 pt-3">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setSavedMsg("");
          setError("");
        }}
        className="text-sm font-medium text-brand-700 hover:underline"
      >
        {open ? "Tutup kelola lampiran" : "Tambah / ubah lampiran (serah terima / nota)"}
      </button>

      {open && (
        <div className="mt-3 flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          {canEditHandover && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-slate-900">Bukti serah terima</p>
              <FileOrLinkInput
                compact
                items={handoverItems}
                onChange={setHandoverItems}
                onUploadingChange={setUploading}
                uploadContext={{ module: "shipment", purpose: "handover", employeeId }}
              />
              <div>
                <button
                  type="button"
                  disabled={pending || uploading}
                  onClick={() => void save("handover")}
                  className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
                >
                  {pending ? "Menyimpan…" : "Simpan bukti serah terima"}
                </button>
              </div>
            </div>
          )}

          {canEditNota && (
            <div className={`flex flex-col gap-2 ${canEditHandover ? "border-t border-slate-200 pt-3" : ""}`}>
              <p className="text-sm font-semibold text-slate-900">
                Nota ongkir <span className="text-xs font-normal text-slate-500">(khusus pengelola pengiriman)</span>
              </p>
              <FileOrLinkInput
                compact
                items={notaItems}
                onChange={setNotaItems}
                onUploadingChange={setUploading}
                uploadContext={{ module: "shipment", purpose: "nota", employeeId }}
              />
              <div>
                <button
                  type="button"
                  disabled={pending || uploading}
                  onClick={() => void save("nota")}
                  className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
                >
                  {pending ? "Menyimpan…" : "Simpan nota ongkir"}
                </button>
              </div>
            </div>
          )}

          {savedMsg && <p className="text-xs font-medium text-brand-800">{savedMsg}</p>}
          {error && <p className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{error}</p>}
        </div>
      )}
    </div>
  );
}
