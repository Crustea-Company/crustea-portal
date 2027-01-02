"use client";

import { useRouter } from "next/navigation";
import DatePreview from "@/components/DatePreview";
import { useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import MentionTextarea from "@/components/MentionTextarea";
import type { MentionPerson } from "@/lib/mentions";
import FileOrLinkInput, { resolveAttachments, type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import type { CancelMode, RequestKind, RequestStatus } from "@/lib/requests";
import { showToast } from "@/lib/toast";
import {
  addRequestNote,
  approveAndPayRequest,
  approveCommission,
  cancelRequest,
  changeRequestStatus,
  deleteDraft,
  submitTravelReport,
} from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const compactInputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

type Action = { to: RequestStatus; label: string; style: string; needsNote?: boolean };

const PRIMARY = "bg-brand-700 text-white hover:bg-brand-800";
const NEUTRAL = "border border-slate-300 text-slate-700 hover:bg-slate-100";
const DANGER = "border border-red-300 text-red-700 hover:bg-red-50";

// Peran pengguna pada tahap ini: F&A, CEO, penugas dinas, HR/CA (surat tugas), atau hanya memberi catatan.
// Pengadaan: head dept pemohon, TechOps, Head F&A, dan penerima barang (TechOps/pemohon).
export type ReviewMode = "fa" | "ceo" | "assigner" | "hr" | "viewer" | "head" | "techops" | "fahead" | "receiver";

const HEADING: Record<ReviewMode, string> = {
  fa: "Tindakan peninjau",
  ceo: "Persetujuan CEO",
  assigner: "Persetujuan penugas",
  hr: "Surat tugas (Corporate Affairs)",
  viewer: "Catatan untuk pemohon",
  head: "Persetujuan head departemen",
  techops: "Tindakan TechOps",
  fahead: "Tindakan Head F&A",
  receiver: "Penerimaan barang/jasa",
};

// Status pengadaan yang boleh disertai link dokumen (PO, GRN/BAST, invoice).
const DOC_STATUSES: RequestStatus[] = ["fa_approved", "ceo_approved", "po_issued", "returned", "received"];

// Tombol yang tersedia di setiap status (urutan & peran yang sama dengan change_request_status).
function actionsFor(status: RequestStatus, kind: RequestKind, mode: ReviewMode, advance: boolean): Action[] {
  const decide = (label: string, to: RequestStatus = "approved"): Action[] => [
    { to, label, style: PRIMARY },
    { to: "needs_revision", label: "Perlu perbaikan", style: NEUTRAL, needsNote: true },
    { to: "rejected", label: "Tolak", style: DANGER, needsNote: true },
  ];
  if (kind === "procurement") {
    const revise: Action[] = decide("").slice(1);
    if (status === "submitted" && mode === "head") return decide("Setujui PR", "head_approved");
    // Persetujuan TechOps & Head F&A lewat form perbandingan/pilihan vendor; di sini hanya perbaikan/tolak.
    if (status === "head_approved" && mode === "techops") return revise;
    if (status === "vendor_compared" && mode === "fa") return decide("Verifikasi Finance", "fa_verified");
    if (status === "fa_verified" && mode === "fahead") return revise;
    if (status === "ceo_review" && mode === "ceo") return decide("Setujui (CEO)", "ceo_approved");
    if ((status === "fa_approved" || status === "ceo_approved") && mode === "fa") {
      return [{ to: "po_issued", label: "Terbitkan PO", style: PRIMARY }];
    }
    if (status === "po_issued" && mode === "receiver") {
      return [
        { to: "received", label: "Diterima sesuai (GRN/BAST)", style: PRIMARY },
        { to: "returned", label: "Retur ke vendor", style: DANGER, needsNote: true },
      ];
    }
    if (status === "returned" && mode === "receiver") {
      return [{ to: "received", label: "Pengganti diterima sesuai", style: PRIMARY }];
    }
    if (status === "received" && mode === "fahead") {
      return [{ to: "payment_approved", label: "Setujui pembayaran (PO, GRN, invoice cocok)", style: PRIMARY }];
    }
    if (status === "paid" && (mode === "fa" || mode === "techops")) {
      return [{ to: "completed", label: "Selesai: aset/stok dicatat", style: PRIMARY, needsNote: true }];
    }
    return [];
  }
  if (kind === "travel") {
    if (status === "submitted" && mode === "assigner") return decide("Setujui penugasan", "assigner_approved");
    if (status === "assigner_approved" && mode === "hr") return decide("Terbitkan surat tugas", "st_issued");
    if (status === "st_issued" && mode === "fa") return decide("Verifikasi Finance");
    if (mode === "fa" && (status === "paid" || (status === "approved" && !advance))) {
      return [{ to: "completed", label: "Tandai selesai", style: PRIMARY }];
    }
    return [];
  }
  if (mode === "fa" && status === "submitted") {
    return [
      { to: "approved", label: "Setujui (Siap TF)", style: PRIMARY },
      { to: "in_review", label: "Tandai sedang dicek", style: NEUTRAL },
      { to: "needs_revision", label: "Perlu perbaikan", style: NEUTRAL, needsNote: true },
      { to: "rejected", label: "Tolak", style: DANGER, needsNote: true },
    ];
  }
  if (mode === "fa" && status === "in_review") return decide("Setujui (Siap TF)");
  if (mode === "ceo" && status === "ceo_review") return decide("Setujui (CEO)");
  return [];
}

// Panel peninjau F&A: ubah status + catatan; "Tandai ditransfer" wajib tanggal transfer.
export function ReviewPanel({
  id,
  status,
  employeeId,
  today,
  kind,
  mode,
  advance = false,
  canNote = true,
  manualSalesLines = true,
  receiptMissing = false,
  canDirectPay = false,
  compact = false,
  mentionPeople = [],
}: {
  id: string;
  status: RequestStatus;
  employeeId: string;
  today: string;
  kind: RequestKind;
  mode: ReviewMode;
  advance?: boolean; // dinas: uang muka diminta
  canNote?: boolean; // add_request_note: pemohon, F&A, dan (dinas) penugas & HR/CA
  manualSalesLines?: boolean; // klaim komisi punya baris di luar modul Penjualan (wajib centang lunas)
  receiptMissing?: boolean; // pengadaan: barang belum dicatat ke Stok / Aset (tombol Selesai disembunyikan)
  canDirectPay?: boolean; // boleh 1 klik "Setujui & Langsung TF" (migrasi 092)
  compact?: boolean; // ukuran ringkas (seragam dengan detail di tabel/kartu Review F&A)
  mentionPeople?: MentionPerson[]; // pihak berhak membuka pengajuan ini (privat)
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [proof, setProof] = useState<AttachmentItem[]>([]);
  const [docs, setDocs] = useState<AttachmentItem[]>([]);
  const [salesPaid, setSalesPaid] = useState(false); // klaim komisi: syarat diterima
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  async function run(to: RequestStatus, needsNote?: boolean) {
    setError("");
    setSavedMsg("");
    if (uploading) {
      setError("Tunggu proses unggah file selesai terlebih dahulu.");
      return;
    }
    if (needsNote && !note.trim()) {
      setError("Tulis catatan/alasan dulu di kolom catatan.");
      return;
    }
    if (commission && to === "approved") {
      if (manualSalesLines && !salesPaid) {
        setError("Centang \"Penjualan sudah lunas\" dulu sebelum menerima klaim.");
        return;
      }
      setPending(true);
      const res = await approveCommission(id, note, salesPaid);
      setPending(false);
      if (!res.ok) return setError(res.message);
      setNote("");
      router.refresh();
      return;
    }
    setPending(true);
    let files: Awaited<ReturnType<typeof resolveAttachments>> = { ok: true, list: [] };
    if (to === "paid" && proof.length) files = await resolveAttachments(proof, employeeId);
    let docFiles: Awaited<ReturnType<typeof resolveAttachments>> = { ok: true, list: [] };
    if (showDocs && docs.length) docFiles = await resolveAttachments(docs, employeeId);
    const res = !files.ok
      ? files
      : !docFiles.ok
        ? docFiles
        : await changeRequestStatus(id, to, note, to === "paid" ? paidOn : null, files.list, docFiles.list);
    setPending(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setNote("");
    setProof([]);
    setDocs([]);
    router.refresh();
  }

  async function runDirectPay() {
    setError("");
    setSavedMsg("");
    if (uploading) {
      setError("Tunggu proses unggah file selesai terlebih dahulu.");
      return;
    }
    if (!paidOn) {
      setError("Tanggal transfer wajib diisi.");
      return;
    }
    setPending(true);
    let files: Awaited<ReturnType<typeof resolveAttachments>> = { ok: true, list: [] };
    if (proof.length) files = await resolveAttachments(proof, employeeId);
    const res = !files.ok ? files : await approveAndPayRequest(id, paidOn, note, files.list);
    setPending(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setNote("");
    setProof([]);
    router.refresh();
  }

  async function noteOnly() {
    setError("");
    setSavedMsg("");
    setPending(true);
    const res = await addRequestNote(id, note);
    setPending(false);
    if (!res.ok) return setError(res.message);
    setNote("");
    setSavedMsg("Catatan berhasil dikirim.");
    router.refresh();
  }

  const actions = actionsFor(status, kind, mode, advance).filter(
    (a) => !(receiptMissing && kind === "procurement" && a.to === "completed"),
  );
  const procurement = kind === "procurement";
  const showPay =
    mode === "fa" &&
    (procurement
      ? status === "payment_approved"
      : status === "approved" && kind !== "aqua_plan" && kind !== "commission" && (kind !== "travel" || advance));
  const showDocs = procurement && DOC_STATUSES.includes(status) && actions.length > 0;
  const travel = kind === "travel";
  const commission = kind === "commission";
  // Baris dari modul Penjualan memakai status Lunas di lead (diperiksa database); centang hanya untuk baris manual.
  const showSalesPaid = commission && manualSalesLines && mode === "fa" && (status === "submitted" || status === "in_review");

  const fieldInput = compact ? compactInputClass : inputClass;
  const labelText = compact ? "text-xs" : "text-sm";
  const btnSize = compact ? "rounded-lg px-3 py-1.5 text-xs" : "rounded-lg px-4 py-2.5 text-sm";

  return (
    <CollapsibleCard
      title={HEADING[mode]}
      tone={compact ? "default" : "brand-outline"}
      size={compact ? "sm" : "md"}
      titleClassName={compact ? "text-xs font-semibold text-slate-900" : "text-sm font-semibold text-slate-900 sm:text-base"}
      bodyClassName={compact ? "flex flex-col gap-2.5 text-xs" : "flex flex-col gap-3"}
    >
      {commission && status === "approved" && (
        <p className={`rounded-xl bg-slate-50 text-slate-600 ${compact ? "p-2.5 text-xs" : "p-3 text-sm"}`}>
          Komisi dibayar lewat slip gaji: klaim ini otomatis masuk Admin &gt; Rekap gaji pemohon dan berstatus Ditransfer saat
          admin menerbitkan slip. Tidak perlu ditransfer terpisah.
        </p>
      )}
      {status === "ceo_review" && mode !== "ceo" && (
        <p className={`${labelText} text-slate-600`}>Menunggu persetujuan CEO. Anda masih bisa mengirim catatan.</p>
      )}

      <label className={`flex flex-col gap-1 ${labelText} font-medium text-slate-700`}>
        Catatan{" "}
        <span className="font-normal text-slate-500">
          {procurement
            ? "(wajib untuk Perlu perbaikan, Tolak, Retur, dan Selesai: tulis nomor aset/catatan stok; terlihat pemohon)"
            : "(wajib untuk Perlu perbaikan dan Tolak; terlihat pemohon)"}
        </span>
        <MentionTextarea
          rows={compact ? 2 : 3}
          value={note}
          onChange={setNote}
          people={mentionPeople}
          excludeEmployeeId={employeeId}
          ariaLabel="Catatan review"
          hint={mentionPeople.length > 0 ? "Ketik @ untuk sebut pihak terkait pengajuan ini (privat, tidak dikirim ke grup WA)." : undefined}
          className={fieldInput}
        />
      </label>

      {showDocs && (
        <div className={`flex flex-col gap-1 ${labelText} font-medium text-slate-700`}>
          Dokumen pengadaan{" "}
          <span className="font-normal text-slate-500">
            (boleh kosong: unggah file atau tempel link PO, GRN/BAST, invoice)
          </span>
          <FileOrLinkInput
            items={docs}
            onChange={setDocs}
            compact={compact}
            uploadContext={{ module: "request", purpose: "document", sublabel: "procurement", employeeId }}
            onUploadingChange={setUploading}
          />
        </div>
      )}

      {showSalesPaid && (
        <label className={`flex items-start gap-2 rounded-xl bg-slate-50 text-slate-700 ${compact ? "p-2.5 text-xs" : "p-3 text-sm"}`}>
          <input
            type="checkbox"
            checked={salesPaid}
            onChange={(e) => setSalesPaid(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-brand-700"
          />
          <span>
            <span className="font-medium">Penjualan sudah lunas</span>{" "}
            <span className="text-slate-500">(wajib dicentang sebelum klaim diterima; cek pembayaran customer)</span>
          </span>
        </label>
      )}

      {(showPay || canDirectPay) && (
        <div className={`flex flex-col rounded-xl bg-slate-50 ${compact ? "gap-2 p-2.5" : "gap-3 p-3"}`}>
          <label className={`flex flex-col gap-1 ${labelText} font-medium text-slate-700`}>
            {travel ? "Tanggal pencairan uang muka" : "Tanggal transfer"}
            {canDirectPay && (
              <span className="font-normal text-slate-500">
                (dipakai bila menekan &ldquo;Setujui &amp; Langsung TF&rdquo;)
              </span>
            )}
            <input type="date" required max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={fieldInput} />
            <DatePreview value={paidOn} compact={compact} />
          </label>
          <div className={`flex flex-col gap-1 ${labelText} font-medium text-slate-700`}>
            Bukti transfer <span className="font-normal text-slate-500">(boleh kosong: unggah file atau tempel link)</span>
            <FileOrLinkInput
              items={proof}
              onChange={setProof}
              compact={compact}
              uploadContext={{ module: "request", purpose: "transfer", sublabel: kind, employeeId }}
              onUploadingChange={setUploading}
            />
          </div>
        </div>
      )}

      {error && <p className={`anim-pop-in rounded-lg bg-red-50 px-3 py-2 ${labelText} text-red-700`}>{error}</p>}
      {savedMsg && <p className={`anim-pop-in rounded-lg bg-brand-50 px-3 py-2 ${labelText} text-brand-800`}>✓ {savedMsg}</p>}

      <div className="flex flex-wrap gap-2">
        {canDirectPay && (
          <button
            type="button"
            disabled={pending || !paidOn}
            onClick={runDirectPay}
            className={`${btnSize} font-semibold disabled:opacity-60 bg-emerald-700 text-white hover:bg-emerald-800`}
          >
            {pending ? "Memproses..." : "Setujui & Langsung TF"}
          </button>
        )}
        {actions.map((a) => (
          <button
            key={a.to}
            type="button"
            disabled={pending}
            onClick={() => run(a.to, a.needsNote)}
            className={`${btnSize} font-semibold disabled:opacity-60 ${
              canDirectPay && a.to === "approved"
                ? "border border-brand-600 bg-brand-50 text-brand-800 hover:bg-brand-100"
                : a.style
            }`}
          >
            {a.label}
          </button>
        ))}
        {showPay && (
          <button
            type="button"
            disabled={pending || !paidOn}
            onClick={() => run("paid")}
            className={`${btnSize} font-semibold disabled:opacity-60 ${PRIMARY}`}
          >
            {travel ? "Tandai uang muka dicairkan" : procurement ? "Tandai dibayar ke vendor" : "Tandai ditransfer"}
          </button>
        )}
        {canNote && (
          <button
            type="button"
            disabled={pending || !note.trim()}
            onClick={noteOnly}
            className={`${btnSize} font-medium disabled:opacity-60 ${NEUTRAL}`}
          >
            Kirim catatan saja
          </button>
        )}
      </div>
    </CollapsibleCard>
  );
}

// Catatan dari pemohon (tanpa mengubah status).
export function NoteForm({
  id,
  employeeId,
  mentionPeople = [],
}: {
  id: string;
  employeeId?: string;
  mentionPeople?: MentionPerson[];
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function send() {
    setError("");
    setSent(false);
    setPending(true);
    const res = await addRequestNote(id, note);
    setPending(false);
    if (!res.ok) return setError(res.message);
    setNote("");
    setSent(true);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <MentionTextarea
        rows={2}
        value={note}
        onChange={setNote}
        people={mentionPeople}
        excludeEmployeeId={employeeId}
        placeholder="Tulis catatan untuk F&A (ketik @ untuk sebut pihak terkait pengajuan ini)"
        ariaLabel="Catatan"
        hint="Privat: hanya menampilkan pihak yang berhak melihat pengajuan ini (notifikasi lonceng/HP saja, tidak ke grup WA)."
        className={inputClass}
      />
      {error && <p className="anim-pop-in text-sm text-red-700">{error}</p>}
      {sent && <p className="anim-pop-in text-sm text-brand-800">✓ Catatan berhasil dikirim.</p>}
      <button
        type="button"
        disabled={pending || !note.trim()}
        onClick={send}
        className={`self-start rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60 ${NEUTRAL}`}
      >
        {pending ? "Mengirim..." : "Kirim catatan"}
      </button>
    </div>
  );
}

export function DeleteDraftButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function remove() {
    if (!window.confirm("Hapus draf ini? Draf yang dihapus tidak bisa dikembalikan.")) return;
    setPending(true);
    try {
      const res = await deleteDraft(id);
      if (!res.ok) {
        showToast(res.message, { variant: "error", durationMs: 5500 });
        return;
      }
      router.push("/pengajuan");
      router.refresh();
    } catch {
      showToast("Koneksi ke server terputus. Periksa sinyal internet Anda lalu coba lagi.", {
        variant: "error",
        durationMs: 5500,
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <button
      type="button"
      disabled={pending}
      onClick={remove}
      className={`rounded-lg px-4 py-2.5 text-sm font-medium disabled:opacity-60 ${DANGER}`}
    >
      Hapus draf
    </button>
  );
}

// Tarik pengajuan (pemohon, Perlu perbaikan) / batalkan PR setelah PO terbit atau retur. Status akhir Ditolak.
export function CancelRequestButton({ id, mode }: { id: string; mode: CancelMode }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const withdraw = mode === "withdraw";
  async function run() {
    const reason = window
      .prompt(
        withdraw
          ? "Alasan menarik pengajuan ini? (wajib; status menjadi Ditolak dan tidak bisa dikirim ulang)"
          : "Alasan membatalkan PR ini? (wajib; status menjadi Ditolak, pemohon dan TechOps dikabari)",
      )
      ?.trim();
    if (!reason) return;
    setPending(true);
    try {
      const res = await cancelRequest(id, reason);
      if (!res.ok) {
        showToast(res.message, { variant: "error", durationMs: 5500 });
        return;
      }
      router.refresh();
    } catch {
      showToast("Koneksi ke server terputus. Periksa sinyal internet Anda lalu coba lagi.", {
        variant: "error",
        durationMs: 5500,
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <button
      type="button"
      disabled={pending}
      onClick={run}
      className={`rounded-lg px-4 py-2.5 text-sm font-medium disabled:opacity-60 ${DANGER}`}
    >
      {pending ? "Memproses..." : withdraw ? "Tarik pengajuan" : "Batalkan PR"}
    </button>
  );
}

// Pemohon dinas melampirkan link FPTD & laporan misi setelah kembali.
export function TravelReportForm({
  id,
  employeeId,
  initial,
}: {
  id: string;
  employeeId: string;
  initial: AttachmentItem[];
}) {
  const router = useRouter();
  const [items, setItems] = useState<AttachmentItem[]>(initial);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save() {
    setError("");
    setSaved(false);
    if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
    if (items.length === 0) return setError("Unggah file atau tempel link FPTD dan laporan misi.");
    setPending(true);
    const files = await resolveAttachments(items, employeeId);
    const res = files.ok ? await submitTravelReport(id, files.list) : files;
    setPending(false);
    if (!res.ok) return setError(res.message);
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <FileOrLinkInput
        items={items}
        onChange={setItems}
        uploadContext={{ module: "request", purpose: "report", sublabel: "travel", employeeId }}
        onUploadingChange={setUploading}
      />
      {error && <p className="anim-pop-in text-sm text-red-700">{error}</p>}
      {saved && <p className="anim-pop-in text-sm text-brand-800">Tersimpan. F&A sudah diberi tahu.</p>}
      <button
        type="button"
        disabled={pending}
        onClick={save}
        className={`self-start rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60 ${PRIMARY}`}
      >
        {pending ? "Menyimpan..." : "Kirim FPTD & laporan misi"}
      </button>
    </div>
  );
}
