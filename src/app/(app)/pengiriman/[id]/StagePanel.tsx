"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import RupiahInput from "@/components/requests/RupiahInput";
import { formatNumber } from "@/lib/format";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentInput,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { CONDITION_LABEL, PAID_BY_LABEL, type Condition, type PaidBy, type Shipment, type ShipmentStage } from "@/lib/shipments";
import { addShipmentNote, changeShipmentStage, deleteShipment } from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const hintClass = "font-normal text-slate-500";
const PRIMARY = "rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60";
const NEUTRAL = "rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60";
const DANGER = "rounded-lg border border-red-300 bg-white px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60";

type Rights = { finance: boolean; own: boolean; manage: boolean };

export default function StagePanel({
  s,
  rights,
  today,
  employeeId,
  handoverAttachments,
  notaAttachments,
}: {
  s: Shipment;
  rights: Rights;
  today: string;
  employeeId: string;
  handoverAttachments: ModuleAttachmentRow[];
  notaAttachments: ModuleAttachmentRow[];
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [option, setOption] = useState<number | null>(s.chosen_option ?? (s.options.length === 1 ? 0 : null));
  const [courier, setCourier] = useState(s.courier ?? "");
  const [tracking, setTracking] = useState(s.tracking_no ?? "");
  const [shipDate, setShipDate] = useState(s.ship_date ?? today);
  const [recvDate, setRecvDate] = useState(today);
  const [recvTime, setRecvTime] = useState("");
  const [condition, setCondition] = useState<Condition>("good");
  const [handoverItems, setHandoverItems] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(handoverAttachments, employeeId, s.handover_url),
  );
  const [notaItems, setNotaItems] = useState<AttachmentItem[]>(() =>
    moduleAttachmentsToFormItems(notaAttachments, employeeId, s.nota_url),
  );
  const [paidBy, setPaidBy] = useState<PaidBy | "">(s.paid_by ?? "");
  const [payer, setPayer] = useState(s.payer_name ?? "");
  const [cost, setCost] = useState(s.shipping_cost ?? 0);
  const [extra, setExtra] = useState(s.extra_cost ?? 0);

  async function run(
    to: ShipmentStage,
    data: Record<string, unknown> | null = null,
    attachments?: ModuleAttachmentInput[],
  ) {
    setError("");
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    setPending(true);
    const res = await changeShipmentStage(s.id, to, note, data, attachments);
    setPending(false);
    if (!res.ok) return setError(res.message);
    setNote("");
    router.refresh();
  }
  async function saveNote() {
    setError("");
    if (!note.trim()) return setError("Tulis catatannya dulu.");
    setPending(true);
    const res = await addShipmentNote(s.id, note);
    setPending(false);
    if (!res.ok) return setError(res.message);
    setNote("");
    router.refresh();
  }
  async function remove() {
    if (!window.confirm(`Hapus permintaan ${s.number}? Tindakan ini tidak bisa dibatalkan.`)) return;
    setPending(true);
    const res = await deleteShipment(s.id);
    setPending(false);
    if (!res.ok) return setError(res.message);
    router.push("/pengiriman");
  }

  const st = s.stage;
  const customerPays = s.paid_by === "customer";
  const canBookNow = (st === "approved" || st === "booked" || (st === "requested" && customerPays)) && rights.own;
  const panelTitle =
    st === "requested" && rights.finance && !customerPays
      ? "Setujui ongkir (F&A)"
      : canBookNow
        ? st === "booked"
          ? "Barang sudah berangkat?"
          : "Booking & kirim"
        : st === "in_transit" && rights.own
          ? "Barang diterima"
          : st === "received" && rights.manage
            ? "Lengkapi nota & pembayaran"
            : "Tindakan & catatan pengiriman";
  const shipFields = (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <label className={labelClass}>
        Ekspedisi / travel
        <input type="text" value={courier} onChange={(e) => setCourier(e.target.value)} className={inputClass} />
      </label>
      <label className={labelClass}>
        <span>
          No. resi <span className={hintClass}>(bila ada)</span>
        </span>
        <input type="text" value={tracking} onChange={(e) => setTracking(e.target.value)} className={inputClass} />
      </label>
      <label className={labelClass}>
        Tanggal kirim
        <input type="date" value={shipDate} onChange={(e) => setShipDate(e.target.value)} className={inputClass} />
        <DatePreview value={shipDate} compact />
      </label>
    </div>
  );

  return (
    <CollapsibleCard title={panelTitle} tone="brand-outline" bodyClassName="flex flex-col gap-3">
      {st === "requested" && rights.finance && !customerPays && (
        <div className="flex flex-col gap-2">
          {s.options.length === 0 ? (
            <p className="text-sm text-slate-600">Belum ada opsi ongkir. Minta peminta mengisi opsi lewat Ubah, atau tulis catatan.</p>
          ) : (
            s.options.map((o, i) => (
              <label key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <input type="radio" name="option" checked={option === i} onChange={() => setOption(i)} className="h-4 w-4 accent-brand-700" />
                <span className="flex-1">
                  {o.courier} {o.service}
                  {o.eta ? <span className="text-slate-500"> · {o.eta} hari</span> : null}
                  {o.note ? <span className="block text-xs text-slate-500">{o.note}</span> : null}
                </span>
                <span className="font-semibold tabular-nums">Rp{formatNumber(Number(o.price) || 0)}</span>
              </label>
            ))
          )}
        </div>
      )}
      {canBookNow && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-slate-600">
            {customerPays
              ? "Ongkir ditanggung customer — tidak perlu persetujuan F&A. Informasikan biaya ongkir ke Sales/customer, lalu lanjut booking ekspedisi (target SLA 1×24 jam) dan catat nomor resi."
              : "Minta resi dari ekspedisi untuk pembayaran oleh F&A (target booking 1×24 jam)."}
          </p>
          {s.lead_id && (
            <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900">
              Begitu <strong>No. resi</strong> disimpan, <strong>Order Owner (Sales)</strong> otomatis mendapat notifikasi untuk meneruskan resi ke customer (SLA ≤ 4 jam kerja).
            </p>
          )}
          {s.items.some((it) => !it.stock_move_id && it.stock_item_id && (it.deduct_stock || !!s.lead_id)) && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Saat ditandai <span className="font-semibold">Sudah dikirim</span>, stok untuk barang yang tertaut{" "}
              {s.lead_id ? "(sesuai sisa unit penjualan) " : 'bertanda "kurangi stok" '}
              otomatis berkurang di menu Stok.
            </p>
          )}
          {shipFields}
        </div>
      )}
      {st === "in_transit" && rights.own && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label className={labelClass}>
              Tanggal terima
              <input type="date" max={today} value={recvDate} onChange={(e) => setRecvDate(e.target.value)} className={inputClass} />
              <DatePreview value={recvDate} compact />
            </label>
            <label className={labelClass}>
              <span>
                Jam <span className={hintClass}>(boleh kosong)</span>
              </span>
              <input type="time" value={recvTime} onChange={(e) => setRecvTime(e.target.value)} className={inputClass} />
            </label>
            <div className={`${labelClass} col-span-2 sm:col-span-1`}>
              <span>Kondisi barang</span>
              <SearchableSelect
                value={condition}
                onChange={(v) => setCondition(v as Condition)}
                searchable={false}
                ariaLabel="Kondisi barang"
                className={inputClass}
                options={Object.entries(CONDITION_LABEL).map(([k, v]) => ({ value: k, label: v }))}
              />
            </div>
          </div>
          <div className={labelClass}>
            <span>
              Bukti serah terima <span className={hintClass}>(unggah foto/PDF/video atau tempel link)</span>
            </span>
            <FileOrLinkInput
              items={handoverItems}
              onChange={setHandoverItems}
              onUploadingChange={setUploading}
              uploadContext={{ module: "shipment", purpose: "handover", employeeId }}
            />
          </div>
          {s.items.some((it) => it.asset_id) && (
            <p className="text-xs text-slate-600">
              Aset Crustea di kiriman ini otomatis pindah ke lokasi &amp; penerima yang tercatat. Aset berstatus Terdaftar
              otomatis menjadi Ditempatkan; bila kondisi dipilih <span className="font-medium">Rusak berat</span>, status
              aset otomatis berubah menjadi <span className="font-medium">Rusak</span> dan TechOps dinotifikasi.
            </p>
          )}
        </div>
      )}
      {st === "received" && rights.manage && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-3 text-sm">
            {(["finance", "employee", "customer"] as PaidBy[]).map((key) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="paid"
                  checked={paidBy === key}
                  onChange={() => setPaidBy(key)}
                  className="h-4 w-4 accent-brand-700"
                />
                {PAID_BY_LABEL[key]}
              </label>
            ))}
          </div>
          {paidBy === "employee" && (
            <label className={labelClass}>
              Nama yang menalangi
              <input type="text" value={payer} onChange={(e) => setPayer(e.target.value)} className={inputClass} />
            </label>
          )}
          <div className={labelClass}>
            <span>
              Nota / resi pembayaran{" "}
              {paidBy === "customer" ? (
                <span className={hintClass}>(opsional bila ongkir ditanggung customer)</span>
              ) : (
                <span className={hintClass}>(khusus pengelola pengiriman · unggah foto/PDF atau tempel link)</span>
              )}
            </span>
            <FileOrLinkInput
              items={notaItems}
              onChange={setNotaItems}
              onUploadingChange={setUploading}
              uploadContext={{ module: "shipment", purpose: "nota", employeeId }}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className={labelClass}>
              <label htmlFor="ship-cost">Ongkir akhir (Rp)</label>
              <RupiahInput id="ship-cost" value={cost} onChange={setCost} />
            </div>
            <div className={labelClass}>
              <label htmlFor="ship-extra">Biaya tambahan (Rp)</label>
              <RupiahInput id="ship-extra" value={extra} onChange={setExtra} />
            </div>
          </div>
        </div>
      )}

      <label className={labelClass}>
        <span>
          Catatan{" "}
          <span className={hintClass}>(wajib untuk batal, kembalikan, atau barang rusak/kurang; terlihat semua karyawan)</span>
        </span>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </label>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="flex flex-wrap gap-2">
        {st === "requested" && rights.finance && !customerPays && s.options.length > 0 && (
          <button type="button" disabled={pending || option === null} onClick={() => run("approved", { option })} className={PRIMARY}>
            Setujui ongkir
          </button>
        )}
        {(st === "approved" || (st === "requested" && customerPays)) && rights.own && (
          <button type="button" disabled={pending} onClick={() => run("booked", { courier, tracking_no: tracking, ship_date: shipDate })} className={NEUTRAL}>
            Tandai booking
          </button>
        )}
        {canBookNow && (
          <button type="button" disabled={pending} onClick={() => run("in_transit", { courier, tracking_no: tracking, ship_date: shipDate })} className={PRIMARY}>
            Sudah dikirim
          </button>
        )}
        {st === "in_transit" && rights.own && (
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() =>
              run(
                "received",
                { received_on: recvDate, received_time: recvTime, condition },
                formItemsToModuleAttachments(handoverItems),
              )
            }
            className={PRIMARY}
          >
            Tandai diterima
          </button>
        )}
        {st === "received" && rights.manage && (
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() =>
              run(
                "done",
                { paid_by: paidBy, payer_name: payer, shipping_cost: cost, extra_cost: extra },
                formItemsToModuleAttachments(notaItems),
              )
            }
            className={PRIMARY}
          >
            {paidBy === "customer" ? "Selesai (ongkir customer)" : "Selesai: nota lengkap"}
          </button>
        )}
        <button type="button" disabled={pending} onClick={saveNote} className={NEUTRAL}>
          Simpan catatan
        </button>
        {(st === "approved" || st === "booked") && rights.finance && (
          <button type="button" disabled={pending} onClick={() => run("requested")} className={NEUTRAL}>
            Kembalikan: revisi ongkir
          </button>
        )}
        {["requested", "approved", "booked"].includes(st) && rights.own && (
          <button type="button" disabled={pending} onClick={() => run("cancelled")} className={DANGER}>
            Batalkan
          </button>
        )}
        {st === "requested" && rights.own && (
          <button type="button" disabled={pending} onClick={remove} className={DANGER}>
            Hapus
          </button>
        )}
      </div>
    </CollapsibleCard>
  );
}
