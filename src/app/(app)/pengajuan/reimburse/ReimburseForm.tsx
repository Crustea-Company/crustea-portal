"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DatePreview from "@/components/DatePreview";
import DraftBanner, { DraftFooterBar } from "@/components/DraftBanner";
import { useFormDraft } from "@/lib/use-form-draft";
import ProjectChargeInput from "@/components/requests/ProjectChargeInput";
import { NO_CHARGE, type ChargeInput, type ChargeProject } from "@/lib/project-charge";
import FileOrLinkInput, { resolveAttachments, type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import RupiahInput from "@/components/requests/RupiahInput";
import { formatBankAccount, type BankAccountLite } from "@/lib/bank-account";
import { normalizePaymentItems } from "@/lib/payment-progress";
import {
  REIMBURSE_CATEGORIES,
  REIMBURSE_DETAILS_MAX,
  REIMBURSE_TITLE_MAX,
  type MissionReport,
  type ReimburseInput,
} from "@/lib/requests";
import { submitReimburse } from "../actions";
import { formatNumber } from "@/lib/format";

// Reimburse ongkir dari halaman kiriman (audit I-3, migrasi 082).
export type ReimburseShipment = {
  id: string | null; // null = mengubah pengajuan yang sudah tertaut (tautan tidak diubah)
  number: string | null;
  purpose: string;
  total_cost: number;
  payer_name: string | null;
  draft?: ReimburseInput; // isian awal (hanya pengajuan baru)
  nota_url?: string | null;
};

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-sm font-medium text-slate-700";
const hintClass = "font-normal text-slate-500";

const EMPTY_MISSION: MissionReport = { activity: "", description: "", result: "", evaluation: "" };

const MISSION_FIELDS: { key: keyof MissionReport; label: string }[] = [
  { key: "activity", label: "Kegiatan" },
  { key: "description", label: "Deskripsi kegiatan" },
  { key: "result", label: "Hasil kegiatan" },
  { key: "evaluation", label: "Evaluasi dan rekomendasi" },
];

type DraftItem = { key: string; label: string; amount: number };

export type ReimburseInitial = {
  id?: string;
  input: ReimburseInput;
  attachments: AttachmentItem[];
  charge?: ChargeInput;
  paymentItems?: unknown;
};

export default function ReimburseForm({
  employeeId,
  fullName,
  today,
  initial,
  projects,
  shipment,
  profileBank,
}: {
  employeeId: string;
  fullName: string;
  today: string;
  initial?: ReimburseInitial; // terisi saat mengubah pengajuan "Perlu perbaikan" / draf
  projects: ChargeProject[]; // pilihan "Dibebankan ke proyek" (audit I-1)
  shipment?: ReimburseShipment; // reimburse ongkir kiriman: tanpa pilihan proyek (ongkir masuk jurnal lewat kiriman)
  profileBank?: BankAccountLite | null; // rekening tersimpan di Profil (migrasi 092)
}) {
  const router = useRouter();
  const start = initial?.input ?? shipment?.draft;
  const [date, setDate] = useState(start?.transaction_date ?? "");
  // Pengajuan lama menaruh seluruh rincian di uraian: pindahkan ke Detail transaksi.
  const startText = start?.description ?? "";
  const oldLong = !start?.details && (startText.length > REIMBURSE_TITLE_MAX || startText.includes("\n"));
  const [description, setDescription] = useState(oldLong ? "" : startText);
  const [details, setDetails] = useState(oldLong ? startText : (start?.details ?? ""));
  const [categories, setCategories] = useState<string[]>(start?.categories ?? []);
  const [otherOn, setOtherOn] = useState(Boolean(start?.category_other));
  const [other, setOther] = useState(start?.category_other ?? "");
  const [items, setItems] = useState<DraftItem[]>(() => {
    const saved = normalizePaymentItems(initial?.paymentItems);
    return saved.map((it, idx) => ({ key: it.id || `init-${idx}`, label: it.label, amount: it.amount }));
  });
  const [amount, setAmount] = useState(start?.amount ?? 0);
  const [attachments, setAttachments] = useState<AttachmentItem[]>(
    initial?.attachments ??
      (shipment?.nota_url ? [{ key: "nota", kind: "link", url: shipment.nota_url, name: "Nota ongkir" }] : []),
  );
  const [charge, setCharge] = useState<ChargeInput>(initial?.charge ?? NO_CHARGE);
  const [noMission, setNoMission] = useState(start ? start.mission === null : false);
  const [mission, setMission] = useState<MissionReport>(start?.mission ?? EMPTY_MISSION);
  const [reason, setReason] = useState(start?.no_mission_reason ?? "");
  const [customBank, setCustomBank] = useState(Boolean(start?.bank_account));
  const [bankAccount, setBankAccount] = useState(start?.bank_account ?? "");
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const draftValue = useMemo(
    () => ({
      date,
      description,
      details,
      categories,
      otherOn,
      other,
      items,
      amount,
      charge,
      noMission,
      mission,
      reason,
      customBank,
      bankAccount,
    }),
    [date, description, details, categories, otherOn, other, items, amount, charge, noMission, mission, reason, customBank, bankAccount],
  );
  const draft = useFormDraft({
    employeeId,
    formKey: "pengajuan-reimburse-baru",
    enabled: !initial && !shipment,
    value: draftValue,
    hasContent: (d) =>
      Boolean(
        d.date ||
          d.description.trim() ||
          d.details.trim() ||
          d.categories.length > 0 ||
          d.other.trim() ||
          d.amount > 0 ||
          d.items.some((x) => x.label.trim() || x.amount > 0) ||
          d.mission.activity.trim() ||
          d.mission.description.trim() ||
          d.reason.trim(),
      ),
    onRestore: (d) => {
      setDate(d.date ?? "");
      setDescription(d.description ?? "");
      setDetails(d.details ?? "");
      setCategories(Array.isArray(d.categories) ? d.categories : []);
      setOtherOn(Boolean(d.otherOn));
      setOther(d.other ?? "");
      setItems(Array.isArray(d.items) ? d.items : []);
      setAmount(typeof d.amount === "number" ? d.amount : 0);
      if (d.charge) setCharge(d.charge);
      setNoMission(Boolean(d.noMission));
      if (d.mission) setMission(d.mission);
      setReason(d.reason ?? "");
      setCustomBank(Boolean(d.customBank));
      setBankAccount(d.bankAccount ?? "");
    },
  });

  const toggleCategory = (c: string) =>
    setCategories((list) => (list.includes(c) ? list.filter((x) => x !== c) : [...list, c]));

  const itemsSum = items.reduce((sum, it) => sum + (it.amount > 0 ? it.amount : 0), 0);
  const addItem = () =>
    setItems((list) => [...list, { key: `row-${Date.now()}-${list.length}`, label: "", amount: 0 }]);
  const updateItem = (key: string, patch: Partial<DraftItem>) => {
    setItems((list) => {
      const next = list.map((it) => (it.key === key ? { ...it, ...patch } : it));
      const sum = next.reduce((s, x) => s + (x.amount > 0 ? x.amount : 0), 0);
      if (sum > 0) setAmount(sum);
      return next;
    });
  };
  const removeItem = (key: string) => {
    setItems((list) => {
      const next = list.filter((it) => it.key !== key);
      const sum = next.reduce((s, x) => s + (x.amount > 0 ? x.amount : 0), 0);
      if (next.length > 0 && sum > 0) setAmount(sum);
      return next;
    });
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (categories.length === 0 && !(otherOn && other.trim())) {
      setError("Pilih minimal satu kategori transaksi.");
      return;
    }
    if (amount <= 0) {
      setError("Jumlah (Rp) belum diisi.");
      return;
    }
    if (shipment && amount > shipment.total_cost) {
      setError(`Jumlah tidak boleh melebihi ongkir kiriman (Rp${formatNumber(shipment.total_cost)}).`);
      return;
    }
    if (uploading) {
      setError("Tunggu proses unggah file selesai terlebih dahulu.");
      return;
    }
    if (attachments.length === 0) {
      setError("Unggah file atau tempel link bukti nota.");
      return;
    }

    setPending(true);
    const files = await resolveAttachments(attachments, employeeId);
    if (!files.ok) {
      setError(files.message);
      setPending(false);
      return;
    }
    const cleanItems = items
      .map((it, idx) => ({ id: `p-${idx + 1}`, label: it.label.trim(), amount: it.amount }))
      .filter((it) => it.label.length > 0);
    const effectiveDetails =
      details.trim() ||
      (cleanItems.length > 0
        ? cleanItems.map((it, idx) => `${idx + 1}. ${it.label} | Rp${formatNumber(it.amount)}`).join("\n")
        : "");

    const res = await submitReimburse(
      {
        transaction_date: date,
        description,
        details: effectiveDetails,
        categories,
        category_other: otherOn ? other : "",
        amount,
        mission: noMission ? null : mission,
        no_mission_reason: noMission ? reason : "",
        bank_account: customBank || !profileBank ? bankAccount : "",
        items: cleanItems,
      },
      files.list,
      initial?.id ?? null,
      charge,
      initial ? null : (shipment?.id ?? null),
    );
    if (!res.ok) {
      setError(res.message);
      setPending(false);
      // File yang sudah terunggah dipakai lagi kalau dikirim ulang (tidak diunggah dua kali).
      setAttachments(files.list.map((a, i) => ({ ...a, key: attachments[i].key })));
      return;
    }
    draft.clear();
    router.push(`/pengajuan/${res.id}?terkirim=1`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <DraftBanner
        savedAt={draft.restoredAt}
        onDiscard={() =>
          draft.discard(() => {
            setDate("");
            setDescription("");
            setDetails("");
            setCategories([]);
            setOtherOn(false);
            setOther("");
            setItems([]);
            setAmount(0);
            setCharge(NO_CHARGE);
            setNoMission(false);
            setMission(EMPTY_MISSION);
            setReason("");
            setCustomBank(false);
            setBankAccount("");
          })
        }
      />
      <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
        Nama: <span className="font-semibold text-slate-900">{fullName}</span>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-slate-800">Rekening tujuan transfer</span>
          <Link href="/profil" className="text-xs font-medium text-brand-700 hover:underline">
            {profileBank ? "Ubah rekening di Profil" : "Simpan di Profil (sekali isi) →"}
          </Link>
        </div>
        {profileBank ? (
          <>
            <p className="font-mono text-xs text-slate-800">{formatBankAccount(profileBank)}</p>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={customBank}
                onChange={(e) => setCustomBank(e.target.checked)}
                className="h-3.5 w-3.5 accent-brand-700"
              />
              Gunakan rekening lain khusus untuk pengajuan ini
            </label>
          </>
        ) : (
          <p className="text-xs text-amber-800">
            Rekening belum tersimpan di Profil. Anda bisa menyimpannya sekali di Profil agar otomatis muncul di semua
            reimburse &amp; rekap gaji, atau tulis rekening sementara di bawah ini.
          </p>
        )}
        {(!profileBank || customBank) && (
          <input
            type="text"
            maxLength={160}
            value={bankAccount}
            onChange={(e) => setBankAccount(e.target.value)}
            placeholder="Contoh: BCA 1234567890 a.n. Nama Lengkap (boleh kosong bila sudah di Profil)"
            aria-label="Rekening tujuan transfer"
            className={inputClass}
          />
        )}
      </div>
      {shipment && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900">
          Reimburse ongkir kiriman <span className="font-semibold">{shipment.number ?? "-"}</span>: {shipment.purpose} · ongkir
          Rp{formatNumber(shipment.total_cost)}
          {shipment.payer_name ? ` · ditalangi ${shipment.payer_name}` : ""}
        </div>
      )}

      <label className={labelClass}>
        Tanggal transaksi
        <span className={hintClass}>Tanggal pembelian atau pembayaran, bukan tanggal pengisian form ini.</span>
        <input type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        <DatePreview value={date} />
      </label>

      <label className={labelClass}>
        Uraian transaksi
        <span className={hintClass}>Ringkasan satu kalimat. Rincian per item tulis di kolom berikutnya.</span>
        <input
          type="text"
          required
          maxLength={REIMBURSE_TITLE_MAX}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Contoh: Transport & konsumsi pameran ISEF 2026, 17-19 Okt"
          className={inputClass}
        />
      </label>

      <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-slate-800">
              Rincian per poin <span className={hintClass}>(disarankan bila lebih dari 1 nota)</span>
            </p>
            <p className="text-xs text-slate-500">
              Memudahkan Finance menandai poin mana yang sudah ditransfer jika pencairan dilakukan bertahap.
            </p>
          </div>
          <button
            type="button"
            onClick={addItem}
            className="rounded-lg border border-brand-600 bg-white px-2.5 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-50"
          >
            + Tambah poin
          </button>
        </div>

        {items.length > 0 && (
          <div className="flex flex-col gap-2">
            {items.map((it, idx) => (
              <div key={it.key} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:grid-cols-[1fr_140px_auto] sm:items-center">
                <input
                  type="text"
                  maxLength={300}
                  value={it.label}
                  onChange={(e) => updateItem(it.key, { label: e.target.value })}
                  placeholder={`Poin ${idx + 1}: mis. Sinar Subang 88 | 1x Stop Kontak Rol 15m`}
                  aria-label={`Keterangan poin ${idx + 1}`}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-brand-600"
                />
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={it.amount ? formatNumber(it.amount) : ""}
                    onChange={(e) =>
                      updateItem(it.key, { amount: Number(e.target.value.replace(/\D/g, "")) || 0 })
                    }
                    placeholder="0"
                    aria-label={`Nominal poin ${idx + 1}`}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums outline-none focus:border-brand-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeItem(it.key)}
                  className="self-end rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 sm:self-center"
                >
                  Hapus
                </button>
              </div>
            ))}
            <p className="text-right text-xs text-slate-600">
              Total dari {items.length} poin:{" "}
              <span className="font-bold text-brand-800">Rp{formatNumber(itemsSum)}</span>
            </p>
          </div>
        )}
      </section>

      <label className={labelClass}>
        Detail transaksi / catatan tambahan <span className={hintClass}>(boleh kosong)</span>
        <span className={hintClass}>
          Boleh juga tulis daftar nota satu item per baris (otomatis bisa dibaca Finance sebagai poin).
        </span>
        <textarea
          rows={4}
          maxLength={REIMBURSE_DETAILS_MAX}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder={"1. GoRide 17 Okt - Kuningan ke JCC | Rp12.000\n2. Makan 18 Okt | Rp35.000"}
          className={inputClass}
        />
      </label>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-sm font-medium text-slate-700">
          Kategori transaksi <span className={hintClass}>(boleh lebih dari satu)</span>
        </legend>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {[...REIMBURSE_CATEGORIES].sort((a, b) => a.localeCompare(b, "id")).map((c) => (
            <label key={c} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={categories.includes(c)}
                onChange={() => toggleCategory(c)}
                className="h-4 w-4 accent-brand-700"
              />
              {c}
            </label>
          ))}
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={otherOn}
              onChange={(e) => setOtherOn(e.target.checked)}
              className="h-4 w-4 accent-brand-700"
            />
            Lainnya
          </label>
        </div>
        {otherOn && (
          <input
            type="text"
            required
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder="Tulis kategori lainnya"
            aria-label="Kategori lainnya"
            className={inputClass}
          />
        )}
      </fieldset>

      <div className={labelClass}>
        <label htmlFor="amount">Jumlah (Rp)</label>
        <RupiahInput id="amount" value={amount} onChange={setAmount} />
      </div>

      <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
        Bukti nota
        <FileOrLinkInput
          items={attachments}
          onChange={setAttachments}
          uploadContext={{ module: "request", purpose: "proof", sublabel: "reimburse", employeeId }}
          onUploadingChange={setUploading}
        />
      </div>

      <CollapsibleCard
        title="Mission report"
        subtitle="Jika tidak ada, berikan alasannya, misal, one-time purchase seperti pembelian meterai."
        bodyClassName="flex flex-col gap-3"
      >
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={noMission}
            onChange={(e) => setNoMission(e.target.checked)}
            className="h-4 w-4 accent-brand-700"
          />
          Tidak ada mission report
        </label>
        {noMission ? (
          <label className={labelClass}>
            Alasan
            <textarea
              required
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: one-time purchase, pembelian meterai"
              className={inputClass}
            />
          </label>
        ) : (
          MISSION_FIELDS.map((f) => (
            <label key={f.key} className={labelClass}>
              {f.label}
              <textarea
                required
                rows={2}
                value={mission[f.key]}
                onChange={(e) => setMission((m) => ({ ...m, [f.key]: e.target.value }))}
                className={inputClass}
              />
            </label>
          ))
        )}
      </CollapsibleCard>

      {shipment ? (
        <p className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600">
          Ongkir ini masuk jurnal proyek lewat kirimannya (bila kiriman punya proyek), jadi tidak dipilih proyek di sini.
        </p>
      ) : (
        <ProjectChargeInput projects={projects} value={charge} onChange={setCharge} kind="reimburse" />
      )}

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <DraftFooterBar
        enabled={!initial && !shipment}
        lastSavedAt={draft.lastSavedAt}
        onSaveNow={draft.saveNow}
        onDiscard={() =>
          draft.discard(() => {
            setDate("");
            setDescription("");
            setDetails("");
            setCategories([]);
            setOtherOn(false);
            setOther("");
            setItems([]);
            setAmount(0);
            setCharge(NO_CHARGE);
            setNoMission(false);
            setMission(EMPTY_MISSION);
            setReason("");
            setCustomBank(false);
            setBankAccount("");
          })
        }
      />

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
      >
        {pending ? "Mengirim..." : initial?.id ? "Simpan & kirim ulang" : "Kirim pengajuan"}
      </button>
    </form>
  );
}
