"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DraftBanner from "@/components/DraftBanner";
import SearchableSelect from "@/components/SearchableSelect";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { useFormDraft } from "@/lib/use-form-draft";
import RupiahInput from "@/components/requests/RupiahInput";
import JournalTable from "@/components/project-dashboard/JournalTable";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import {
  BUDGET_KIND_LABEL,
  STOCK_MOVE_LABEL,
  TX_KIND_LABEL,
  isOutflow,
  stockItemLabel,
  type BudgetKind,
  type BudgetLine,
  type BudgetReport,
  type StockItem,
  type StockMove,
  type StockMoveKind,
  type RabDiff,
  type Tx,
  type TxKind,
} from "@/lib/project-ledger";
import { readJournalWorkbook } from "@/lib/project-ledger-xlsx";
import {
  addStockMove,
  copyBudgetFromRab,
  createAccessCode,
  deleteBudgetLine,
  deleteStockItem,
  deleteStockMove,
  deleteTransaction,
  importTransactions,
  revokeAccessCode,
  saveBudgetLine,
  saveStockItem,
  updateBudgetFromRab,
  saveTransaction,
  type BudgetInput,
  type StockItemInput,
  type TxInput,
} from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-slate-700";
const card = "flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm";
const PRIMARY = "rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60";
const NEUTRAL = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60";
const rp = (n: number) => `${n < 0 ? "−" : ""}Rp${formatNumber(Math.round(Math.abs(n)))}`;
const pct = (n: number | null) => (n === null || !Number.isFinite(n) ? "-" : `${formatNumber(Math.round(n * 1000) / 10)}%`);
const BUDGET_KIND_BADGE: Record<BudgetKind, string> = {
  expense: "bg-slate-100 text-slate-600",
  capex: "bg-indigo-50 text-indigo-700",
  income: "bg-brand-50 text-brand-700",
};

// "2,5" / "1.250,5" / "10" -> angka; kosong -> null.
function parseNum(s: string): number | null {
  const t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  const v = Number(/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", "."));
  return Number.isFinite(v) ? v : null;
}
const numText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

function useRun() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) {
    setError("");
    setPending(true);
    try {
      const res = await fn();
      if (!res.ok) return setError(res.message ?? "Gagal menyimpan.");
      after?.();
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server. Coba lagi.");
    } finally {
      setPending(false);
    }
  }
  return { pending, error, setError, run };
}

const ErrorText = ({ text }: { text: string }) => (text ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{text}</p> : null);

// ---------- Pilih proyek ----------
export function ProjectPicker({ current, projects }: { current: string; projects: { id: string; number: string; name: string }[] }) {
  const router = useRouter();
  const sorted = [...projects].sort((a, b) => a.name.localeCompare(b.name, "id"));
  return (
    <SearchableSelect
      ariaLabel="Pilih proyek"
      searchPlaceholder="Cari proyek…"
      value={current}
      onChange={(val) => router.push(`/projects/dashboard?proyek=${val}`)}
      options={sorted.map((p) => ({ value: p.id, label: `${p.name} (${p.number})` }))}
      className="max-w-full min-w-[13rem] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:border-brand-400"
    />
  );
}

// ---------- Jurnal ----------
type TxForm = {
  tx_date: string;
  kind: TxKind;
  category: string;
  budget_line_id: string;
  description: string;
  qty: string;
  uom: string;
  unit_price: number;
  amount: number;
  cycle: string;
  pond: string;
  kg_per_sack: string;
  fish_per_kg: string;
  status: "paid" | "unpaid";
  proof: string;
  note: string;
};

const emptyTx = (today: string, kind: TxKind = "expense"): TxForm => ({
  tx_date: today,
  kind,
  category: "",
  budget_line_id: "",
  description: "",
  qty: "",
  uom: "",
  unit_price: 0,
  amount: 0,
  cycle: "",
  pond: "",
  kg_per_sack: "",
  fish_per_kg: "",
  status: "paid",
  proof: "",
  note: "",
});

const txToForm = (t: Tx): TxForm => ({
  tx_date: t.tx_date,
  kind: t.kind,
  category: t.category,
  budget_line_id: t.budget_line_id ?? "",
  description: t.description,
  qty: numText(t.qty),
  uom: t.uom ?? "",
  unit_price: t.unit_price ?? 0,
  amount: t.amount,
  cycle: t.cycle ? String(t.cycle) : "",
  pond: t.pond ?? "",
  kg_per_sack: numText(t.kg_per_sack),
  fish_per_kg: numText(t.fish_per_kg),
  status: t.status,
  proof: t.proof ?? "",
  note: t.note ?? "",
});

const formToInput = (f: TxForm): TxInput => {
  const qty = parseNum(f.qty);
  return {
    tx_date: f.tx_date,
    kind: f.kind,
    category: f.category,
    budget_line_id: f.budget_line_id,
    description: f.description,
    qty,
    uom: f.uom,
    unit_price: qty !== null && f.unit_price > 0 ? f.unit_price : null,
    amount: f.amount,
    cycle: parseNum(f.cycle),
    pond: f.pond,
    kg_per_sack: parseNum(f.kg_per_sack),
    fish_per_kg: parseNum(f.fish_per_kg),
    status: f.status,
    proof: f.proof,
    note: f.note,
  };
};

export function JournalEditor({
  projectId,
  projectName,
  employeeId,
  transactions,
  attachmentsByTx,
  budget,
  lineNames,
  suggestions,
  canEdit,
  aquaculture,
  incomeToTarget = false,
  today,
  fileName,
}: {
  projectId: string;
  projectName: string;
  employeeId: string;
  transactions: Tx[];
  attachmentsByTx: Record<string, ModuleAttachmentRow[]>;
  budget: BudgetLine[];
  lineNames: Record<string, string>;
  suggestions: Record<TxKind, string[]>;
  canEdit: boolean;
  aquaculture: boolean;
  incomeToTarget?: boolean; // Pemasukan otomatis menjadi pendapatan target kuartal (audit I-2, migrasi 078)
  today: string;
  fileName: string;
}) {
  const [form, setForm] = useState<TxForm | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [txAttachments, setTxAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const { pending, error, setError, run } = useRun();
  const topRef = useRef<HTMLDivElement>(null);

  const txDraft = useFormDraft<TxForm | null>({
    employeeId,
    formKey: `project-tx-${projectId}`,
    enabled: Boolean(form && !editId),
    value: form,
    hasContent: (f) =>
      Boolean(
        f &&
          (f.category.trim() ||
            f.description.trim() ||
            f.amount > 0 ||
            f.qty.trim() ||
            f.proof.trim() ||
            f.note.trim()),
      ),
    onRestore: (f) => {
      if (f) setForm({ ...emptyTx(today), ...f });
    },
  });

  const set = <K extends keyof TxForm>(k: K, v: TxForm[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const qty = form ? parseNum(form.qty) : null;
  const computed = form && qty !== null && form.unit_price > 0 ? Math.round(qty * form.unit_price) : null;
  const lines = form
    ? budget.filter((b) => (form.kind === "income" ? b.kind === "income" : form.kind === "capital_in" ? false : b.kind !== "income"))
    : [];

  function open(t: Tx | null) {
    setError("");
    // Ubah transaksi: buka/tutup inline tepat di bawah barisnya (tanpa melompat ke atas).
    if (t && editId === t.id) {
      setForm(null);
      setEditId(null);
      setTxAttachments([]);
      return;
    }
    setEditId(t?.id ?? null);
    setForm(t ? txToForm(t) : emptyTx(today));
    setTxAttachments(t ? moduleAttachmentsToFormItems(attachmentsByTx[t.id] ?? [], employeeId, t.proof) : []);
    if (!t) {
      setTimeout(() => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    }
  }

  const renderTxForm = (inline = false) =>
    form ? (
      <form
        className={inline ? "flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-xs" : card}
          onSubmit={(e) => {
            e.preventDefault();
            if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
            run(
              () => saveTransaction(projectId, formToInput(form), editId, formItemsToModuleAttachments(txAttachments)),
              () => {
                if (!editId) txDraft.clear();
                setForm(editId ? null : { ...emptyTx(form.tx_date, form.kind), category: form.category, cycle: form.cycle, pond: form.pond });
                setEditId(null);
                setTxAttachments([]);
              },
            );
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">{editId ? "Ubah transaksi" : "Tambah transaksi"}</h2>
            <button
              type="button"
              onClick={() => {
                setForm(null);
                setEditId(null);
                setTxAttachments([]);
              }}
              className="rounded-md px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              ✕ Tutup
            </button>
          </div>
          {!editId && (
            <DraftBanner
              compact
              savedAt={txDraft.restoredAt}
              onDiscard={() => txDraft.discard(() => setForm(emptyTx(today)))}
            />
          )}
          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className={labelClass}>
              Tanggal
              <input type="date" required value={form.tx_date} max={today} onChange={(e) => set("tx_date", e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Jenis
              <SearchableSelect
                ariaLabel="Jenis transaksi"
                searchable={false}
                value={form.kind}
                onChange={(v) => setForm((f) => (f ? { ...f, kind: v as TxKind, budget_line_id: "" } : f))}
                options={(Object.keys(TX_KIND_LABEL) as TxKind[]).map((k) => ({ value: k, label: TX_KIND_LABEL[k] }))}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              Kategori
              <input
                list="tx-categories"
                required
                value={form.category}
                onChange={(e) => set("category", e.target.value)}
                placeholder={suggestions[form.kind][0]}
                className={inputClass}
              />
              <datalist id="tx-categories">
                {suggestions[form.kind].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
          </div>
          {form.kind === "income" && incomeToTarget && (
            <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">
              Pemasukan otomatis masuk Pendapatan (Target kuartal). Dihitung setelah Lunas; bila dicatat selain F&A/admin/CEO (kecuali penjualan dari Stok),
              F&A menandai Lunas di halaman Target.
            </p>
          )}
          <label className={labelClass}>
            <span>
              Uraian <span className="text-xs font-normal text-slate-500">(terlihat investor; jangan tulis nama pembeli)</span>
            </span>
            <input required value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="mis. Pakan LP-2, Toples 50g" className={inputClass} />
          </label>
          {form.kind !== "capital_in" && (
            <label className={labelClass}>
              Pos anggaran
              <SearchableSelect
                ariaLabel="Pos anggaran"
                searchPlaceholder="Cari pos anggaran…"
                value={form.budget_line_id}
                onChange={(v) => set("budget_line_id", v)}
                options={[
                  { value: "", label: isOutflow(form.kind) ? "— Di luar anggaran —" : "— Tanpa pos target —" },
                  ...lines.map((b) => ({ value: b.id, label: `${b.grp} · ${b.item} (${rp(b.amount)})` })),
                ]}
                className={inputClass}
              />
            </label>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={labelClass}>
              Volume <span className="text-xs font-normal text-slate-500">(opsional)</span>
              <input inputMode="decimal" value={form.qty} onChange={(e) => set("qty", e.target.value)} placeholder="mis. 44" className={inputClass} />
            </label>
            <label className={labelClass}>
              Satuan
              <input value={form.uom} onChange={(e) => set("uom", e.target.value)} placeholder="sak / kg / ekor / pcs" className={inputClass} />
            </label>
            <label className={labelClass}>
              Harga satuan
              <RupiahInput value={form.unit_price} onChange={(n) => set("unit_price", n)} />
            </label>
          </div>
          <label className={labelClass}>
            Jumlah (Rp)
            {computed !== null ? (
              <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-base font-semibold tabular-nums text-slate-900">{rp(computed)} (volume × harga)</p>
            ) : (
              <RupiahInput value={form.amount} onChange={(n) => set("amount", n)} />
            )}
          </label>
          {aquaculture && (
            <div className="grid gap-3 sm:grid-cols-4">
              <label className={labelClass}>
                Siklus
                <input inputMode="numeric" value={form.cycle} onChange={(e) => set("cycle", e.target.value.replace(/\D/g, ""))} className={inputClass} />
              </label>
              <label className={labelClass}>
                ID kolam
                <input value={form.pond} onChange={(e) => set("pond", e.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>
                Kg per sak <span className="text-xs font-normal text-slate-500">(pakan)</span>
                <input inputMode="decimal" value={form.kg_per_sack} onChange={(e) => set("kg_per_sack", e.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>
                Ekor per kg <span className="text-xs font-normal text-slate-500">(panen)</span>
                <input inputMode="decimal" value={form.fish_per_kg} onChange={(e) => set("fish_per_kg", e.target.value)} className={inputClass} />
              </label>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={labelClass}>
              Status pembayaran
              <SearchableSelect
                ariaLabel="Status pembayaran"
                searchable={false}
                value={form.status}
                onChange={(v) => set("status", v as "paid" | "unpaid")}
                options={[
                  { value: "paid", label: "Lunas" },
                  { value: "unpaid", label: "Belum dibayar" },
                ]}
                className={inputClass}
              />
            </label>
            <label className={`${labelClass} sm:col-span-2`}>
              Catatan internal <span className="text-xs font-normal text-slate-500">(tidak terlihat investor)</span>
              <input value={form.note} onChange={(e) => set("note", e.target.value)} className={inputClass} />
            </label>
          </div>
          <div className={labelClass}>
            <span>
              Bukti transaksi <span className="text-xs font-normal text-slate-500">(privat · tidak terlihat investor · unggah foto/PDF/video atau tempel link)</span>
            </span>
            <FileOrLinkInput
              compact
              items={txAttachments}
              onChange={setTxAttachments}
              onUploadingChange={setUploading}
              uploadContext={{ module: "project_journal", purpose: "proof", sublabel: projectName, employeeId }}
            />
          </div>
          <ErrorText text={error} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending || uploading} className={PRIMARY}>
              {pending ? "Menyimpan…" : "Simpan"}
            </button>
            <button
              type="button"
              onClick={() => {
                setForm(null);
                setEditId(null);
                setTxAttachments([]);
              }}
              className={NEUTRAL}
            >
              Tutup
            </button>
          </div>
        </form>
    ) : null;

  return (
    <section className="flex flex-col gap-2.5">
      <div ref={topRef} />
      {form && !editId && renderTxForm(false)}
      {!form && <ErrorText text={error} />}

      <CollapsibleCard
        size="sm"
        title={
          <>
            Jurnal transaksi <span className="font-normal text-slate-400">({formatNumber(transactions.length)})</span>
          </>
        }
        titleClassName="text-sm font-semibold text-slate-900"
        actions={
          canEdit && (!form || Boolean(editId)) ? (
            <>
              {aquaculture && <ImportJournal projectId={projectId} budget={budget} />}
              <button type="button" onClick={() => open(null)} className={PRIMARY}>
                + Tambah transaksi
              </button>
            </>
          ) : undefined
        }
        bodyClassName="flex flex-col gap-2.5"
      >
        <JournalTable
          transactions={transactions}
          lineNames={lineNames}
          fileName={fileName}
          internal
          projectId={projectId}
          attachmentsByTx={attachmentsByTx}
          editingTxId={editId}
          renderEditForm={() => renderTxForm(true)}
          onEdit={canEdit ? (t) => open(t) : undefined}
          onDelete={
            canEdit
              ? (t) => {
                  if (confirm(`Hapus transaksi "${t.description}" (${rp(t.amount)})? Tercatat di riwayat proyek.`)) run(() => deleteTransaction(t.id));
                }
              : undefined
          }
        />
      </CollapsibleCard>
    </section>
  );
}

// Impor dari template "Laporan Budidaya Ikan" (.xlsx) atau dari file Export jurnal.
function ImportJournal({ projectId, budget }: { projectId: string; budget: BudgetLine[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ rows: TxInput[]; warnings: string[]; fileName: string } | null>(null);
  const [msg, setMsg] = useState("");
  const { pending, error, setError, run } = useRun();

  async function onFile(file: File) {
    setMsg("");
    setError("");
    try {
      const res = await readJournalWorkbook(file, budget);
      if (res.rows.length === 0) return setError("Tidak ada baris transaksi yang terbaca di file ini.");
      setPreview({ ...res, fileName: file.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : "File tidak bisa dibaca.");
    }
  }

  const total = (pred: (t: TxInput) => boolean) => (preview ? preview.rows.filter(pred).reduce((s, t) => s + t.amount, 0) : 0);
  return (
    <>
      <button type="button" onClick={() => input.current?.click()} className={NEUTRAL}>
        ⬆ Impor dari template budidaya
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
      {(preview || error || msg) && (
        <div className="basis-full rounded-xl border border-dashed border-brand-300 bg-brand-50/50 p-3 text-sm">
          {preview && (
            <>
              <p className="font-semibold text-slate-900">
                {preview.fileName}: {formatNumber(preview.rows.length)} transaksi terbaca
              </p>
              <p className="text-slate-600">
                Keluar {rp(total((t) => isOutflow(t.kind)))} · Masuk {rp(total((t) => !isOutflow(t.kind)))} · Siklus{" "}
                {[...new Set(preview.rows.map((t) => t.cycle).filter(Boolean))].join(", ") || "-"}
              </p>
              {preview.warnings.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-xs text-amber-800">
                  {preview.warnings.slice(0, 6).map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-xs text-slate-500">
                {formatNumber(preview.rows.filter((t) => t.budget_line_id).length)} baris tertaut ke pos anggaran (dari kolom &ldquo;Pos anggaran&rdquo;); sisanya masuk &ldquo;di luar anggaran&rdquo; dan bisa diubah satu per satu. Semua baris ditambahkan sebagai transaksi baru; pastikan file ini belum pernah diimpor.
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={pending}
                  className={PRIMARY}
                  onClick={() =>
                    run(
                      () => importTransactions(projectId, preview.rows),
                      () => {
                        setMsg(`${formatNumber(preview.rows.length)} transaksi berhasil diimpor.`);
                        setPreview(null);
                      },
                    )
                  }
                >
                  {pending ? "Mengimpor…" : "Impor sekarang"}
                </button>
                <button type="button" onClick={() => setPreview(null)} className={NEUTRAL}>
                  Batal
                </button>
              </div>
            </>
          )}
          {msg && <p className="text-brand-800">{msg}</p>}
          <ErrorText text={error} />
          {!preview && (
            <p className="mt-1 text-xs text-slate-500">
              Buka file .xlsb di Excel, pilih File &gt; Save As &gt; Excel Workbook (.xlsx), lalu pilih file .xlsx-nya di sini. Sheet yang dibaca:
              DATA_BIAYA_OPERASIONAL.
            </p>
          )}
        </div>
      )}
    </>
  );
}

// ---------- Anggaran ----------
type BudgetForm = { kind: BudgetKind; grp: string; item: string; note: string; qty: string; uom: string; price: number; sort: string };
const emptyBudget = (sort: number): BudgetForm => ({ kind: "expense", grp: "", item: "", note: "", qty: "1", uom: "", price: 0, sort: String(sort) });

// Form ringkas inline (expanding di bawah baris pos) untuk mencatat transaksi realisasi langsung dari tabel Anggaran / Ringkasan.
function InlineQuickTxForm({
  projectId,
  projectName,
  employeeId,
  line,
  actualAmount,
  suggestions,
  aquaculture,
  incomeToTarget,
  today,
  onCancel,
  onSaved,
}: {
  projectId: string;
  projectName: string;
  employeeId: string;
  line: BudgetLine;
  actualAmount: number;
  suggestions: Record<TxKind, string[]>;
  aquaculture: boolean;
  incomeToTarget: boolean;
  today: string;
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const [f, setF] = useState<TxForm>(() => ({
    ...emptyTx(today, line.kind),
    category: line.grp,
    budget_line_id: line.id,
    description: line.item,
    uom: line.uom ?? "",
    unit_price: line.price,
  }));
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const { pending, error, setError, run } = useRun();

  const setField = <K extends keyof TxForm>(k: K, v: TxForm[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const qty = parseNum(f.qty);
  const computed = qty !== null && f.unit_price > 0 ? Math.round(qty * f.unit_price) : null;
  const rem = line.amount - actualAmount;

  return (
    <form
      className="flex flex-col gap-2 rounded-xl border border-brand-200/80 bg-white p-3 shadow-xs"
      onSubmit={(e) => {
        e.preventDefault();
        if (uploading) return setError("Tunggu proses unggah file selesai terlebih dahulu.");
        const savedDesc = f.description.trim() || line.item;
        const savedAmount = computed !== null ? computed : f.amount;
        run(
          () => saveTransaction(projectId, formToInput(f), null, formItemsToModuleAttachments(attachments)),
          () => onSaved(`Transaksi "${savedDesc}" (${rp(savedAmount)}) tercatat ke Jurnal & realisasi pos "${line.item}".`),
        );
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600">
          <strong className="text-slate-900">Catat realisasi</strong> · Sisa pos{" "}
          <strong className={`tabular-nums ${rem < 0 && line.kind !== "income" ? "text-red-700" : "text-brand-800"}`}>{rp(rem)}</strong>{" "}
          <span className="text-slate-400">(otomatis masuk Jurnal transaksi)</span>
        </p>
        <button type="button" onClick={onCancel} className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-700">
          ✕ Tutup
        </button>
      </div>
      {f.kind === "income" && incomeToTarget && (
        <p className="rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] text-brand-800">
          Pemasukan otomatis masuk Pendapatan (Target kuartal) setelah berstatus Lunas.
        </p>
      )}
      <div className="grid items-end gap-2 sm:grid-cols-12">
        <label className={`${labelClass} sm:col-span-3`}>
          Tanggal
          <input type="date" required value={f.tx_date} max={today} onChange={(e) => setField("tx_date", e.target.value)} className={inputClass} />
        </label>
        <label className={`${labelClass} sm:col-span-5`}>
          Uraian
          <input required value={f.description} onChange={(e) => setField("description", e.target.value)} className={inputClass} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Kategori
          <input list={`quick-cat-${line.id}`} required value={f.category} onChange={(e) => setField("category", e.target.value)} className={inputClass} />
          <datalist id={`quick-cat-${line.id}`}>
            {suggestions[f.kind].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Status
          <SearchableSelect
            ariaLabel="Status pembayaran"
            searchable={false}
            value={f.status}
            onChange={(v) => setField("status", v as "paid" | "unpaid")}
            options={[
              { value: "paid", label: "Lunas" },
              { value: "unpaid", label: "Belum" },
            ]}
            className={inputClass}
          />
        </label>
      </div>

      <div className="grid items-end gap-2 sm:grid-cols-12">
        <label className={`${labelClass} sm:col-span-2`}>
          Volume
          <input inputMode="decimal" value={f.qty} onChange={(e) => setField("qty", e.target.value)} placeholder="opsional" className={inputClass} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Satuan
          <input value={f.uom} onChange={(e) => setField("uom", e.target.value)} placeholder="pcs / kg" className={inputClass} />
        </label>
        <label className={`${labelClass} sm:col-span-4`}>
          Harga satuan
          <RupiahInput value={f.unit_price} onChange={(n) => setField("unit_price", n)} />
        </label>
        <label className={`${labelClass} sm:col-span-4`}>
          Jumlah (Rp)
          {computed !== null ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-semibold tabular-nums text-slate-900">{rp(computed)}</p>
          ) : (
            <RupiahInput value={f.amount} onChange={(n) => setField("amount", n)} />
          )}
        </label>
      </div>

      <div className={`grid items-end gap-2 ${aquaculture ? "sm:grid-cols-12" : ""}`}>
        <label className={`${labelClass} ${aquaculture ? "sm:col-span-8" : ""}`}>
          Catatan internal
          <input value={f.note} onChange={(e) => setField("note", e.target.value)} placeholder="Opsional (tidak terlihat investor)" className={inputClass} />
        </label>
        {aquaculture && (
          <>
            <label className={`${labelClass} sm:col-span-2`}>
              Siklus
              <input inputMode="numeric" value={f.cycle} onChange={(e) => setField("cycle", e.target.value.replace(/\D/g, ""))} placeholder="-" className={inputClass} />
            </label>
            <label className={`${labelClass} sm:col-span-2`}>
              ID kolam
              <input value={f.pond} onChange={(e) => setField("pond", e.target.value)} placeholder="-" className={inputClass} />
            </label>
          </>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-slate-600">Bukti transaksi (privat · opsional)</span>
        <FileOrLinkInput
          compact
          items={attachments}
          onChange={setAttachments}
          onUploadingChange={setUploading}
          uploadContext={{ module: "project_journal", purpose: "proof", sublabel: projectName, employeeId }}
        />
      </div>

      <ErrorText text={error} />
      <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
        <button type="button" onClick={onCancel} className={NEUTRAL}>
          Batal
        </button>
        <button type="submit" disabled={pending || uploading} className={PRIMARY}>
          {pending ? "Menyimpan…" : "Simpan transaksi"}
        </button>
      </div>
    </form>
  );
}

// Versi interaktif Anggaran vs realisasi (khusus tab Ringkasan karyawan dengan akses edit): klik "+ Catat" langsung membuka form inline di bawah baris pos.
export function InteractiveBudgetSection({
  projectId,
  projectName,
  employeeId,
  report,
  suggestions,
  aquaculture,
  incomeToTarget = false,
  today,
}: {
  projectId: string;
  projectName: string;
  employeeId: string;
  report: BudgetReport;
  suggestions: Record<TxKind, string[]>;
  aquaculture: boolean;
  incomeToTarget?: boolean;
  today: string;
}) {
  const [quickLineId, setQuickLineId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  if (report.groups.length === 0 && report.outside.length === 0) {
    return (
      <CollapsibleCard size="sm" title="Anggaran vs realisasi" titleClassName="text-sm font-semibold text-slate-900">
        <p className="mt-1 text-xs text-slate-500">Anggaran belum diisi.</p>
      </CollapsibleCard>
    );
  }

  const totalRatio = report.costBudget > 0 ? report.costActual / report.costBudget : null;
  const totalRem = report.costBudget - report.costActual;
  const qtyText = (n: number) => formatNumber(Math.round(n * 1000) / 1000);
  const barCls = (value: number, max: number) => {
    const ratio = max > 0 ? value / max : value > 0 ? 2 : 0;
    return ratio > 1.0001 ? "bg-red-500" : ratio >= 0.85 ? "bg-amber-500" : "bg-brand-600";
  };

  return (
    <CollapsibleCard
      size="sm"
      title="Anggaran vs realisasi"
      titleClassName="text-sm font-semibold text-slate-900"
      subtitle="Klik kelompok untuk rincian & catat realisasi"
      badge={
        <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-normal tabular-nums text-slate-600">
          <span>
            Serapan <strong className={totalRem < 0 ? "text-red-700" : "text-slate-900"}>{pct(totalRatio)}</strong>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            Sisa <strong className={totalRem < 0 ? "text-red-700" : "text-brand-800"}>{rp(totalRem)}</strong>
          </span>
        </span>
      }
      bodyClassName="flex flex-col gap-2.5"
    >

      {msg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs text-brand-900">
          <span>✓ {msg}</span>
          <button type="button" onClick={() => setMsg("")} className="text-[11px] font-medium text-brand-700 hover:underline">
            Tutup
          </button>
        </div>
      )}

      <ul className="flex flex-col gap-1.5">
        {report.groups.map((g) => {
          const ratio = g.budget > 0 ? g.actual / g.budget : null;
          const over = g.kind !== "income" && g.actual > g.budget;
          const warn = !over && g.kind !== "income" && ratio !== null && ratio >= 0.85;
          const rem = g.budget - g.actual;
          const pctTone = over
            ? "bg-red-50 text-red-700 ring-1 ring-red-200/70"
            : warn
              ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70"
              : "bg-slate-100 text-slate-700";
          const ratioWidth = Math.min(100, (g.budget > 0 ? g.actual / g.budget : g.actual > 0 ? 1 : 0) * 100);
          return (
            <li key={`${g.kind}-${g.grp}`}>
              <details className="group overflow-hidden rounded-xl border border-slate-200 transition-colors hover:border-slate-300">
                <summary className="flex cursor-pointer list-none flex-col gap-1.5 px-3 py-2 hover:bg-slate-50/80 [&::-webkit-details-marker]:hidden">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="inline-block shrink-0 text-[10px] text-slate-400 transition-transform duration-150 group-open:rotate-90" aria-hidden>
                        ▶
                      </span>
                      <span className="break-words text-sm font-semibold text-slate-900">{g.grp}</span>
                      <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${BUDGET_KIND_BADGE[g.kind]}`}>
                        {BUDGET_KIND_LABEL[g.kind]}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400">{g.lines.length} pos</span>
                      {over && (
                        <span className="shrink-0 rounded-md bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                          Melebihi
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs tabular-nums">
                      <span>
                        <span className={over ? "font-semibold text-red-700" : "font-semibold text-slate-900"}>{rp(g.actual)}</span>
                        <span className="text-slate-400"> / {rp(g.budget)}</span>
                      </span>
                      <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${pctTone}`}>{pct(ratio)}</span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
                    <div className={`h-full rounded-full transition-[width] duration-300 ${barCls(g.actual, g.budget)}`} style={{ width: `${ratioWidth}%` }} />
                  </div>
                </summary>

                {/* Tampilan HP: kartu pos 1 layar tanpa geser samping */}
                <div className="divide-y divide-slate-100 border-t border-slate-100 bg-white sm:hidden">
                  {g.lines.map(({ line, actual: lineActual, unpaid }) => {
                    const lineRatio = line.amount > 0 ? lineActual / line.amount : null;
                    const lineOver = g.kind !== "income" && lineActual > line.amount;
                    const lineRem = line.amount - lineActual;
                    const meta = [line.note, line.qty ? `${qtyText(line.qty)} ${line.uom ?? ""} × ${rp(line.price)}` : null].filter(Boolean).join(" · ");
                    const isOpen = quickLineId === line.id;
                    return (
                      <div key={line.id} className={`px-3 py-2.5 transition-colors ${isOpen ? "bg-brand-50/35" : "bg-white"}`}>
                        <p className="text-xs font-semibold text-slate-900">{line.item}</p>
                        {(meta || unpaid > 0) && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {meta}
                            {unpaid > 0 && <span className="font-medium text-amber-700">{meta ? " · " : ""}belum lunas {rp(unpaid)}</span>}
                          </p>
                        )}
                        <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-slate-50/90 px-2.5 py-1.5 text-[11px]">
                          <div>
                            <p className="text-[10px] text-slate-400">Anggaran</p>
                            <p className="font-semibold tabular-nums text-slate-800">{rp(line.amount)}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">Realisasi</p>
                            <p className={`tabular-nums ${lineOver ? "font-semibold text-red-700" : "font-medium text-slate-900"}`}>
                              {lineActual ? rp(lineActual) : <span className="text-slate-300">-</span>}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-slate-400">Serapan</p>
                            <p className={`tabular-nums ${lineOver ? "font-semibold text-red-700" : "font-medium text-slate-700"}`}>
                              {pct(lineRatio)}
                            </p>
                            {line.amount > 0 && (
                              <div className="ml-auto mt-0.5 h-1 w-12 overflow-hidden rounded-full bg-slate-200/80" aria-hidden>
                                <div
                                  className={`h-full rounded-full ${barCls(lineActual, line.amount)}`}
                                  style={{ width: `${Math.min(100, (lineRatio ?? 0) * 100)}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] tabular-nums text-slate-500">
                            Sisa:{" "}
                            <strong className={lineRem < 0 && g.kind !== "income" ? "text-red-700" : "text-slate-700"}>
                              {rp(lineRem)}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setMsg("");
                              setQuickLineId(isOpen ? null : line.id);
                            }}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                              isOpen ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-800 hover:bg-brand-100"
                            }`}
                          >
                            {isOpen ? "Tutup" : "+ Catat"}
                          </button>
                        </div>
                        {isOpen && (
                          <div className="mt-2.5">
                            <InlineQuickTxForm
                              projectId={projectId}
                              projectName={projectName}
                              employeeId={employeeId}
                              line={line}
                              actualAmount={lineActual}
                              suggestions={suggestions}
                              aquaculture={aquaculture}
                              incomeToTarget={incomeToTarget}
                              today={today}
                              onCancel={() => setQuickLineId(null)}
                              onSaved={(m) => {
                                setQuickLineId(null);
                                setMsg(m);
                              }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Tampilan tablet & desktop: tabel ringkas */}
                <div className="hidden overflow-x-auto border-t border-slate-100 bg-slate-50/30 sm:block">
                  <table className="w-full min-w-[32rem] text-xs">
                    <thead className="bg-slate-50/80 text-left text-[11px] text-slate-500">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium">Pos / Item</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Anggaran</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Realisasi</th>
                        <th className="px-2.5 py-1.5 text-right font-medium">Sisa</th>
                        <th className="w-20 px-2.5 py-1.5 text-right font-medium">Serapan</th>
                        <th className="w-16 px-2 py-1.5 text-right font-medium" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {g.lines.map(({ line, actual: lineActual, unpaid }) => {
                        const lineRatio = line.amount > 0 ? lineActual / line.amount : null;
                        const lineOver = g.kind !== "income" && lineActual > line.amount;
                        const lineRem = line.amount - lineActual;
                        const meta = [line.note, line.qty ? `${qtyText(line.qty)} ${line.uom ?? ""} × ${rp(line.price)}` : null].filter(Boolean).join(" · ");
                        const isOpen = quickLineId === line.id;
                        return (
                          <Fragment key={line.id}>
                            <tr className={`align-middle transition-colors ${isOpen ? "bg-brand-50/40" : "hover:bg-slate-50/70"}`}>
                              <td className="px-2.5 py-1.5">
                                <p className="font-medium text-slate-900">{line.item}</p>
                                {(meta || unpaid > 0) && (
                                  <p className="text-[11px] text-slate-500">
                                    {meta}
                                    {unpaid > 0 && <span className="font-medium text-amber-700">{meta ? " · " : ""}belum lunas {rp(unpaid)}</span>}
                                  </p>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-slate-600">{rp(line.amount)}</td>
                              <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${lineOver ? "font-semibold text-red-700" : "text-slate-900"}`}>
                                {lineActual ? rp(lineActual) : <span className="text-slate-300">-</span>}
                              </td>
                              <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${lineRem < 0 && g.kind !== "income" ? "font-medium text-red-700" : "text-slate-600"}`}>
                                {rp(lineRem)}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums">
                                <div className="flex flex-col items-end gap-0.5">
                                  <span className={lineOver ? "font-semibold text-red-700" : "text-slate-600"}>{pct(lineRatio)}</span>
                                  {line.amount > 0 && (
                                    <div className="h-1 w-12 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                                      <div
                                        className={`h-full rounded-full ${barCls(lineActual, line.amount)}`}
                                        style={{ width: `${Math.min(100, (lineRatio ?? 0) * 100)}%` }}
                                      />
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMsg("");
                                    setQuickLineId(isOpen ? null : line.id);
                                  }}
                                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold transition-colors ${
                                    isOpen ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-800 hover:bg-brand-100"
                                  }`}
                                >
                                  {isOpen ? "Tutup" : "+ Catat"}
                                </button>
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="bg-brand-50/25">
                                <td colSpan={6} className="px-3 py-2.5">
                                  <InlineQuickTxForm
                                    projectId={projectId}
                                    projectName={projectName}
                                    employeeId={employeeId}
                                    line={line}
                                    actualAmount={lineActual}
                                    suggestions={suggestions}
                                    aquaculture={aquaculture}
                                    incomeToTarget={incomeToTarget}
                                    today={today}
                                    onCancel={() => setQuickLineId(null)}
                                    onSaved={(m) => {
                                      setQuickLineId(null);
                                      setMsg(m);
                                    }}
                                  />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                    {g.lines.length > 1 && (
                      <tfoot className="border-t border-slate-200 bg-slate-50/80 text-[11px] font-semibold">
                        <tr>
                          <td className="px-2.5 py-1.5 text-slate-600">Subtotal {g.grp}</td>
                          <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-slate-800">{rp(g.budget)}</td>
                          <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${over ? "text-red-700" : "text-slate-900"}`}>{rp(g.actual)}</td>
                          <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${rem < 0 && g.kind !== "income" ? "text-red-700" : "text-slate-800"}`}>{rp(rem)}</td>
                          <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-slate-700">{pct(ratio)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </details>
            </li>
          );
        })}

        {report.outside.length > 0 ? (
          <li>
            <details className="group overflow-hidden rounded-xl border border-amber-200 bg-amber-50/50">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 hover:bg-amber-50 [&::-webkit-details-marker]:hidden">
                <div className="flex items-center gap-1.5">
                  <span className="inline-block text-[10px] text-amber-600 transition-transform duration-150 group-open:rotate-90" aria-hidden>
                    ▶
                  </span>
                  <span className="text-sm font-semibold text-amber-950">Pengeluaran di luar anggaran</span>
                  <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    {report.outside.length} transaksi
                  </span>
                </div>
                <span className="text-xs font-semibold tabular-nums text-amber-900">{rp(report.outsideTotal)}</span>
              </summary>
              <div className="border-t border-amber-200/70 bg-white/80 px-3 py-1.5">
                <ul className="divide-y divide-amber-100 text-xs">
                  {report.outside.slice(0, 10).map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2 py-1">
                      <span className="min-w-0 truncate text-slate-800">
                        {t.description} <span className="text-slate-400">· {t.category}</span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums text-slate-800">{rp(t.amount)}</span>
                    </li>
                  ))}
                  {report.outside.length > 10 && (
                    <li className="py-1 text-[11px] text-amber-800">… dan {report.outside.length - 10} transaksi lain (filter &ldquo;Di luar anggaran&rdquo; di tab Jurnal)</li>
                  )}
                </ul>
              </div>
            </details>
          </li>
        ) : (
          <li className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 px-3 py-1.5 text-xs text-slate-500">
            <span>Pengeluaran di luar anggaran</span>
            <span className="font-medium tabular-nums text-slate-600">Tidak ada (Rp0)</span>
          </li>
        )}
      </ul>
    </CollapsibleCard>
  );
}

export function BudgetEditor({
  projectId,
  projectName,
  employeeId,
  budget,
  canEdit,
  hasPlan,
  report,
  rabDiff,
  suggestions,
  aquaculture,
  incomeToTarget = false,
  today,
}: {
  projectId: string;
  projectName: string;
  employeeId: string;
  budget: BudgetLine[];
  canEdit: boolean;
  hasPlan: boolean;
  report: BudgetReport;
  rabDiff: RabDiff | null; // selisih anggaran vs RAB terbaru (audit D-7); null = tanpa RAB
  suggestions: Record<TxKind, string[]>;
  aquaculture: boolean;
  incomeToTarget?: boolean;
  today: string;
}) {
  // addForm hanya untuk "+ Tambah pos" baru; edit & catat realisasi langsung expanding di bawah baris pos terkait.
  const [addForm, setAddForm] = useState<BudgetForm | null>(null);
  const [expandedRow, setExpandedRow] = useState<{ id: string; mode: "quick" | "edit" } | null>(null);
  const [editForm, setEditForm] = useState<BudgetForm | null>(null);
  const [quickMsg, setQuickMsg] = useState("");
  const [q, setQ] = useState("");
  const [kindFilter, setKindFilter] = useState<BudgetKind | "">("");
  const [grouped, setGrouped] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const toggleGroup = (key: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const { pending, error, setError, run } = useRun();
  const groups = [...new Set(budget.map((b) => b.grp))];
  const nextSort = (budget.reduce((m, b) => Math.max(m, b.sort), 0) || 0) + 10;
  const setAdd = <K extends keyof BudgetForm>(k: K, v: BudgetForm[K]) => setAddForm((f) => (f ? { ...f, [k]: v } : f));
  const setEdit = <K extends keyof BudgetForm>(k: K, v: BudgetForm[K]) => setEditForm((f) => (f ? { ...f, [k]: v } : f));
  const actual = useMemo(() => new Map(report.groups.flatMap((g) => g.lines.map((l) => [l.line.id, l.actual] as const))), [report]);

  const filteredBudget = useMemo(() => {
    const s = q.trim().toLowerCase();
    return [...budget]
      .filter((b) => {
        if (kindFilter && b.kind !== kindFilter) return false;
        if (s && !`${b.grp} ${b.item} ${b.note ?? ""}`.toLowerCase().includes(s)) return false;
        return true;
      })
      .sort((a, b) => a.sort - b.sort);
  }, [budget, q, kindFilter]);

  const groupedRows = useMemo(() => {
    const map = new Map<string, { key: string; grp: string; kind: BudgetKind; items: BudgetLine[]; totalBudget: number; totalActual: number }>();
    for (const b of filteredBudget) {
      const key = `${b.kind}::${b.grp}`;
      const entry = map.get(key) ?? { key, grp: b.grp, kind: b.kind, items: [], totalBudget: 0, totalActual: 0 };
      entry.items.push(b);
      entry.totalBudget += b.amount;
      entry.totalActual += actual.get(b.id) ?? 0;
      map.set(key, entry);
    }
    return [...map.values()];
  }, [filteredBudget, actual]);

  const toInput = (f: BudgetForm): BudgetInput => ({
    kind: f.kind,
    grp: f.grp,
    item: f.item,
    note: f.note,
    qty: parseNum(f.qty) ?? 0,
    uom: f.uom,
    price: f.price,
    sort: parseNum(f.sort) ?? 0,
  });

  function toggleEdit(b: BudgetLine) {
    setError("");
    setAddForm(null);
    if (expandedRow?.id === b.id && expandedRow.mode === "edit") {
      setExpandedRow(null);
      setEditForm(null);
      return;
    }
    setExpandedRow({ id: b.id, mode: "edit" });
    setEditForm({
      kind: b.kind,
      grp: b.grp,
      item: b.item,
      note: b.note ?? "",
      qty: numText(b.qty),
      uom: b.uom ?? "",
      price: b.price,
      sort: String(b.sort),
    });
  }

  function toggleQuickAdd(b: BudgetLine) {
    setError("");
    setAddForm(null);
    setEditForm(null);
    setQuickMsg("");
    if (expandedRow?.id === b.id && expandedRow.mode === "quick") {
      setExpandedRow(null);
      return;
    }
    setExpandedRow({ id: b.id, mode: "quick" });
  }

  const colCount = canEdit ? 7 : 6;

  const renderQuickForm = (b: BudgetLine, act: number) => (
    <InlineQuickTxForm
      projectId={projectId}
      projectName={projectName}
      employeeId={employeeId}
      line={b}
      actualAmount={act}
      suggestions={suggestions}
      aquaculture={aquaculture}
      incomeToTarget={incomeToTarget}
      today={today}
      onCancel={() => setExpandedRow(null)}
      onSaved={(m) => {
        setExpandedRow(null);
        setQuickMsg(m);
      }}
    />
  );

  const renderEditForm = (b: BudgetLine) =>
    editForm ? (
      <form
        className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveBudgetLine(projectId, toInput(editForm), b.id), () => {
            setExpandedRow(null);
            setEditForm(null);
          });
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-900">Ubah pos anggaran</p>
          <button
            type="button"
            onClick={() => (setExpandedRow(null), setEditForm(null))}
            className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            ✕ Tutup
          </button>
        </div>
        <div className="grid items-end gap-2 sm:grid-cols-12">
          <label className={`${labelClass} sm:col-span-3`}>
            Jenis
            <SearchableSelect
              ariaLabel="Jenis pos"
              searchable={false}
              value={editForm.kind}
              onChange={(v) => setEdit("kind", v as BudgetKind)}
              options={(Object.keys(BUDGET_KIND_LABEL) as BudgetKind[]).map((k) => ({ value: k, label: BUDGET_KIND_LABEL[k] }))}
              className={inputClass}
            />
          </label>
          <label className={`${labelClass} sm:col-span-4`}>
            Kelompok
            <input list="budget-groups" required value={editForm.grp} onChange={(e) => setEdit("grp", e.target.value)} className={inputClass} />
          </label>
          <label className={`${labelClass} sm:col-span-3`}>
            Item
            <input required value={editForm.item} onChange={(e) => setEdit("item", e.target.value)} className={inputClass} />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Urutan
            <input inputMode="numeric" value={editForm.sort} onChange={(e) => setEdit("sort", e.target.value.replace(/[^\d]/g, ""))} className={inputClass} />
          </label>
        </div>
        <div className="grid items-end gap-2 sm:grid-cols-12">
          <label className={`${labelClass} sm:col-span-2`}>
            Jumlah
            <input inputMode="decimal" value={editForm.qty} onChange={(e) => setEdit("qty", e.target.value)} className={inputClass} />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Satuan
            <input value={editForm.uom} onChange={(e) => setEdit("uom", e.target.value)} className={inputClass} />
          </label>
          <label className={`${labelClass} sm:col-span-4`}>
            Harga satuan
            <RupiahInput value={editForm.price} onChange={(n) => setEdit("price", n)} />
          </label>
          <label className={`${labelClass} sm:col-span-4`}>
            Keterangan
            <input value={editForm.note} onChange={(e) => setEdit("note", e.target.value)} placeholder="Opsional" className={inputClass} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <p className="text-xs text-slate-600">
            Total pos: <span className="font-semibold tabular-nums text-slate-900">{rp((parseNum(editForm.qty) ?? 0) * editForm.price)}</span>
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => (setExpandedRow(null), setEditForm(null))} className={NEUTRAL}>
              Batal
            </button>
            <button type="submit" disabled={pending} className={PRIMARY}>
              {pending ? "Menyimpan…" : "Simpan pos"}
            </button>
          </div>
        </div>
        <ErrorText text={error} />
      </form>
    ) : null;

  const renderPosRow = (b: BudgetLine, showGroupPrefix: boolean) => {
    const act = actual.get(b.id) ?? 0;
    const rem = b.amount - act;
    const ratio = b.amount > 0 ? act / b.amount : null;
    const over = b.kind !== "income" && act > b.amount;
    const warn = !over && b.kind !== "income" && ratio !== null && ratio >= 0.85;
    const barColor = over ? "bg-red-500" : warn ? "bg-amber-500" : "bg-brand-600";
    const isQuickOpen = expandedRow?.id === b.id && expandedRow.mode === "quick";
    const isEditOpen = expandedRow?.id === b.id && expandedRow.mode === "edit";
    const isExpanded = isQuickOpen || isEditOpen;

    return (
      <Fragment key={b.id}>
        <tr className={`border-t border-slate-100 align-middle transition-colors ${isExpanded ? "bg-brand-50/40" : "hover:bg-slate-50/70"}`}>
          <td className="px-2.5 py-1.5">
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              {showGroupPrefix && (
                <span className={`rounded px-1.5 py-0.25 text-[10px] font-semibold ${BUDGET_KIND_BADGE[b.kind]}`}>{b.grp}</span>
              )}
              <span className="font-medium text-slate-900">{b.item}</span>
              {b.note && <span className="text-[11px] text-slate-400">· {b.note}</span>}
            </div>
          </td>
          <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-500">
            {formatNumber(b.qty)} {b.uom ?? ""} × {rp(b.price)}
          </td>
          <td className="whitespace-nowrap px-2 py-1.5 text-right font-medium tabular-nums text-slate-800">{rp(b.amount)}</td>
          <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${over ? "font-semibold text-red-700" : "text-slate-900"}`}>
            {act ? rp(act) : <span className="text-slate-300">-</span>}
          </td>
          <td className={`hidden whitespace-nowrap px-2 py-1.5 text-right tabular-nums md:table-cell ${rem < 0 && b.kind !== "income" ? "font-medium text-red-700" : "text-slate-600"}`}>
            {rp(rem)}
          </td>
          <td className="w-[4.5rem] whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
            <div className="flex flex-col items-end gap-0.5">
              <span className={`text-[11px] ${over ? "font-semibold text-red-700" : warn ? "font-medium text-amber-800" : "text-slate-600"}`}>
                {pct(ratio)}
              </span>
              {b.amount > 0 && (
                <div className="h-1 w-12 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, (ratio ?? 0) * 100)}%` }} />
                </div>
              )}
            </div>
          </td>
          {canEdit && (
            <td className="whitespace-nowrap px-2 py-1.5 text-right">
              <button
                type="button"
                onClick={() => toggleQuickAdd(b)}
                className={`mr-0.5 rounded px-1.5 py-0.5 text-[11px] font-semibold transition-colors ${
                  isQuickOpen ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-800 hover:bg-brand-100"
                }`}
                title="Catat transaksi realisasi untuk pos ini"
              >
                {isQuickOpen ? "Tutup" : "+ Catat"}
              </button>
              <button
                type="button"
                onClick={() => toggleEdit(b)}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                  isEditOpen ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {isEditOpen ? "Tutup" : "Ubah"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm(`Hapus pos "${b.item}"? Transaksi yang memakai pos ini menjadi "di luar anggaran".`)) run(() => deleteBudgetLine(b.id));
                }}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
              >
                Hapus
              </button>
            </td>
          )}
        </tr>
        {isQuickOpen && (
          <tr className="bg-brand-50/25">
            <td colSpan={colCount} className="px-3 py-2.5">
              {renderQuickForm(b, act)}
            </td>
          </tr>
        )}
        {isEditOpen && editForm && (
          <tr className="bg-slate-50/90">
            <td colSpan={colCount} className="px-3 py-2.5">
              {renderEditForm(b)}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  // Tampilan ringkas khusus layar HP: tanpa geser samping, semua angka & tombol Catat/Ubah/Hapus muat dalam 1 layar.
  const renderPosMobileCard = (b: BudgetLine, showGroupPrefix: boolean) => {
    const act = actual.get(b.id) ?? 0;
    const ratio = b.amount > 0 ? act / b.amount : null;
    const over = b.kind !== "income" && act > b.amount;
    const warn = !over && b.kind !== "income" && ratio !== null && ratio >= 0.85;
    const barColor = over ? "bg-red-500" : warn ? "bg-amber-500" : "bg-brand-600";
    const isQuickOpen = expandedRow?.id === b.id && expandedRow.mode === "quick";
    const isEditOpen = expandedRow?.id === b.id && expandedRow.mode === "edit";
    const isExpanded = isQuickOpen || isEditOpen;

    return (
      <div
        key={b.id}
        className={`border-t border-slate-100 px-3 py-2.5 transition-colors ${isExpanded ? "bg-brand-50/35" : "bg-white"}`}
      >
        {/* Nama pos + keterangan */}
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          {showGroupPrefix && (
            <span className={`rounded px-1.5 py-0.25 text-[10px] font-semibold ${BUDGET_KIND_BADGE[b.kind]}`}>{b.grp}</span>
          )}
          <span className="text-xs font-semibold text-slate-900">{b.item}</span>
          {b.note && <span className="text-[11px] text-slate-400">· {b.note}</span>}
        </div>
        <p className="mt-0.5 text-[11px] tabular-nums text-slate-400">
          {formatNumber(b.qty)} {b.uom ?? ""} × {rp(b.price)}
        </p>

        {/* Anggaran · Realisasi · Serapan sejajar rapi dalam 1 layar */}
        <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-slate-50/90 px-2.5 py-1.5 text-[11px]">
          <div>
            <p className="text-[10px] text-slate-400">Anggaran</p>
            <p className="font-semibold tabular-nums text-slate-800">{rp(b.amount)}</p>
          </div>
          <div>
            <p className="text-[10px] text-slate-400">Realisasi</p>
            <p className={`tabular-nums ${over ? "font-semibold text-red-700" : "font-medium text-slate-900"}`}>
              {act ? rp(act) : <span className="text-slate-300">-</span>}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-slate-400">Serapan</p>
            <p className={`tabular-nums ${over ? "font-semibold text-red-700" : warn ? "font-medium text-amber-800" : "font-medium text-slate-700"}`}>
              {pct(ratio)}
            </p>
            {b.amount > 0 && (
              <div className="ml-auto mt-0.5 h-1 w-12 overflow-hidden rounded-full bg-slate-200/80" aria-hidden>
                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, (ratio ?? 0) * 100)}%` }} />
              </div>
            )}
          </div>
        </div>

        {/* Tombol Catat, Ubah, Hapus langsung tampil sejajar tanpa geser layar */}
        {canEdit && (
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => toggleQuickAdd(b)}
              className={`flex-1 rounded-lg px-2.5 py-1.5 text-center text-xs font-semibold transition-colors ${
                isQuickOpen ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-800 hover:bg-brand-100"
              }`}
            >
              {isQuickOpen ? "Tutup" : "+ Catat"}
            </button>
            <button
              type="button"
              onClick={() => toggleEdit(b)}
              className={`flex-1 rounded-lg border px-2.5 py-1.5 text-center text-xs font-medium transition-colors ${
                isEditOpen
                  ? "border-slate-800 bg-slate-800 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {isEditOpen ? "Tutup" : "Ubah"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirm(`Hapus pos "${b.item}"? Transaksi yang memakai pos ini menjadi "di luar anggaran".`)) run(() => deleteBudgetLine(b.id));
              }}
              className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              Hapus
            </button>
          </div>
        )}

        {/* Form Catat & Ubah keduanya muncul langsung di bawah posnya */}
        {isQuickOpen && <div className="mt-2.5">{renderQuickForm(b, act)}</div>}
        {isEditOpen && editForm && <div className="mt-2.5">{renderEditForm(b)}</div>}
      </div>
    );
  };

  const totalCostRem = report.costBudget - report.costActual;
  const totalCostRatio = report.costBudget > 0 ? report.costActual / report.costBudget : null;
  const hasFilter = Boolean(q.trim() || kindFilter);

  return (
    <section className="flex flex-col gap-2.5">
      <datalist id="budget-groups">
        {groups.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>

      {quickMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-900">
          <span>✓ {quickMsg}</span>
          <button type="button" onClick={() => setQuickMsg("")} className="text-[11px] font-medium text-brand-700 hover:underline">
            Tutup
          </button>
        </div>
      )}

      {addForm && (
        <form
          className={card}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveBudgetLine(projectId, toInput(addForm), null), () => {
              setAddForm({ ...emptyBudget(nextSort + 10), kind: addForm.kind, grp: addForm.grp });
            });
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Tambah pos anggaran</h2>
            <button
              type="button"
              onClick={() => setAddForm(null)}
              className="rounded-md px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              ✕ Tutup
            </button>
          </div>
          <div className="grid items-end gap-2.5 sm:grid-cols-3">
            <label className={labelClass}>
              Jenis
              <SearchableSelect
                ariaLabel="Jenis pos"
                searchable={false}
                value={addForm.kind}
                onChange={(v) => setAdd("kind", v as BudgetKind)}
                options={(Object.keys(BUDGET_KIND_LABEL) as BudgetKind[]).map((k) => ({ value: k, label: BUDGET_KIND_LABEL[k] }))}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              Kelompok
              <input list="budget-groups" required value={addForm.grp} onChange={(e) => setAdd("grp", e.target.value)} placeholder="mis. Pengemasan" className={inputClass} />
            </label>
            <label className={labelClass}>
              Urutan
              <input inputMode="numeric" value={addForm.sort} onChange={(e) => setAdd("sort", e.target.value.replace(/[^\d]/g, ""))} className={inputClass} />
            </label>
          </div>
          <div className="grid items-end gap-2.5 sm:grid-cols-2">
            <label className={labelClass}>
              Item
              <input required value={addForm.item} onChange={(e) => setAdd("item", e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Keterangan
              <input value={addForm.note} onChange={(e) => setAdd("note", e.target.value)} className={inputClass} />
            </label>
          </div>
          <div className="grid items-end gap-2.5 sm:grid-cols-3">
            <label className={labelClass}>
              Jumlah
              <input inputMode="decimal" value={addForm.qty} onChange={(e) => setAdd("qty", e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Satuan
              <input value={addForm.uom} onChange={(e) => setAdd("uom", e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Harga satuan
              <RupiahInput value={addForm.price} onChange={(n) => setAdd("price", n)} />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <p className="text-xs text-slate-600">
              Total pos: <span className="font-semibold tabular-nums text-slate-900">{rp((parseNum(addForm.qty) ?? 0) * addForm.price)}</span>
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAddForm(null)} className={NEUTRAL}>
                Batal
              </button>
              <button type="submit" disabled={pending} className={PRIMARY}>
                {pending ? "Menyimpan…" : "Simpan"}
              </button>
            </div>
          </div>
          <ErrorText text={error} />
        </form>
      )}
      {!addForm && !expandedRow && <ErrorText text={error} />}

      {rabDiff && budget.length > 0 && (
        <RabDiffPanel diff={rabDiff} canEdit={canEdit} pending={pending} onUpdate={() => run(() => updateBudgetFromRab(projectId, rabDiff.key))} />
      )}

      <CollapsibleCard
        size="sm"
        title={
          <>
            Pos anggaran <span className="font-normal text-slate-400">({formatNumber(budget.length)})</span>
          </>
        }
        titleClassName="text-sm font-semibold text-slate-900"
        badge={
          <span className="text-xs font-normal tabular-nums text-slate-500">
            Biaya <strong className="text-slate-800">{rp(report.costBudget)}</strong> · Terserap{" "}
            <strong className={totalCostRem < 0 ? "text-red-700" : "text-slate-800"}>{pct(totalCostRatio)}</strong>
            {report.incomeBudget > 0 && (
              <>
                {" "}
                · Target <strong className="text-brand-800">{rp(report.incomeBudget)}</strong>
              </>
            )}
          </span>
        }
        actions={
          canEdit && ((hasPlan && budget.length === 0) || !addForm) ? (
            <>
              {hasPlan && budget.length === 0 && (
                <button type="button" disabled={pending} onClick={() => run(() => copyBudgetFromRab(projectId))} className={NEUTRAL}>
                  Ambil dari RAB proyek
                </button>
              )}
              {!addForm && (
                <button
                  type="button"
                  onClick={() => {
                    setExpandedRow(null);
                    setEditForm(null);
                    setAddForm(emptyBudget(nextSort));
                  }}
                  className={PRIMARY}
                >
                  + Tambah pos
                </button>
              )}
            </>
          ) : undefined
        }
        bodyClassName="flex flex-col gap-2.5"
      >

        {budget.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500">
            Belum ada pos anggaran.{hasPlan ? " Klik \"Ambil dari RAB proyek\" untuk menyalin baris RAB." : ""}
          </p>
        ) : (
          <>
            {/* Bar filter & mode tampilan pos */}
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari pos atau kelompok…"
                aria-label="Cari pos anggaran"
                className="min-w-[10rem] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none hover:border-slate-300 focus:border-brand-600 sm:max-w-[14rem]"
              />
              <SearchableSelect
                ariaLabel="Filter jenis pos"
                searchable={false}
                value={kindFilter}
                onChange={(v) => setKindFilter(v as BudgetKind | "")}
                options={[
                  { value: "", label: "Semua jenis" },
                  ...(Object.keys(BUDGET_KIND_LABEL) as BudgetKind[]).map((k) => ({ value: k, label: BUDGET_KIND_LABEL[k] })),
                ]}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:border-slate-300"
              />
              {hasFilter && (
                <button
                  type="button"
                  onClick={() => (setQ(""), setKindFilter(""))}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                >
                  Reset
                </button>
              )}
              <div className="ml-auto inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setGrouped(true)}
                  className={`rounded-md px-2 py-0.5 transition-colors ${grouped ? "bg-white text-brand-800 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
                >
                  Per kelompok
                </button>
                <button
                  type="button"
                  onClick={() => setGrouped(false)}
                  className={`rounded-md px-2 py-0.5 transition-colors ${!grouped ? "bg-white text-brand-800 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
                >
                  Daftar
                </button>
              </div>
            </div>

            {filteredBudget.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">
                Tidak ada pos anggaran yang cocok dengan pencarian.
              </p>
            ) : (
              <>
                {/* Tampilan HP: kartu ringkas 1 layar + tiap kelompok bisa dibuka/tutup */}
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white sm:hidden">
                  {grouped
                    ? groupedRows.map((g, idx) => {
                        const gRatio = g.totalBudget > 0 ? g.totalActual / g.totalBudget : null;
                        const gOver = g.kind !== "income" && g.totalActual > g.totalBudget;
                        const isOpen = !collapsedGroups.has(g.key);
                        return (
                          <Fragment key={g.key}>
                            <button
                              type="button"
                              onClick={() => toggleGroup(g.key)}
                              aria-expanded={isOpen}
                              className={`flex w-full flex-col gap-1 text-left ${idx > 0 ? "border-t border-slate-200" : ""} bg-slate-50/90 px-3 py-2 hover:bg-slate-100/80`}
                            >
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-semibold">
                                <span
                                  className={`inline-block shrink-0 text-[10px] text-slate-400 transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`}
                                  aria-hidden
                                >
                                  ▶
                                </span>
                                <span className="break-words text-slate-900">{g.grp}</span>
                                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${BUDGET_KIND_BADGE[g.kind]}`}>
                                  {BUDGET_KIND_LABEL[g.kind]}
                                </span>
                                <span className="ml-auto shrink-0 font-normal text-slate-400">{g.items.length} pos</span>
                              </div>
                              <p className="flex flex-wrap items-center gap-x-2 pl-3.5 text-[11px] tabular-nums text-slate-600">
                                <span>
                                  Anggaran <strong className="text-slate-800">{rp(g.totalBudget)}</strong>
                                </span>
                                <span>·</span>
                                <span>
                                  Realisasi{" "}
                                  <strong className={gOver ? "text-red-700" : "text-slate-800"}>
                                    {g.totalActual ? rp(g.totalActual) : "-"}
                                  </strong>
                                </span>
                                <span>·</span>
                                <strong className={gOver ? "text-red-700" : "text-slate-800"}>{pct(gRatio)}</strong>
                              </p>
                            </button>
                            {isOpen && g.items.map((b) => renderPosMobileCard(b, false))}
                          </Fragment>
                        );
                      })
                    : filteredBudget.map((b) => renderPosMobileCard(b, true))}
                </div>

                {/* Tampilan tablet & desktop: tabel ringkas + tiap kelompok bisa dibuka/tutup */}
                <div className="hidden overflow-x-auto rounded-xl border border-slate-200 sm:block">
                  <table className="w-full min-w-[28rem] text-xs">
                    <thead className="bg-slate-50/90 text-left text-[11px] text-slate-500">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium">Pos / Item</th>
                        <th className="px-2 py-1.5 text-right font-medium">Vol × harga</th>
                        <th className="px-2 py-1.5 text-right font-medium">Anggaran</th>
                        <th className="px-2 py-1.5 text-right font-medium">Realisasi</th>
                        <th className="hidden px-2 py-1.5 text-right font-medium md:table-cell">Sisa</th>
                        <th className="px-2 py-1.5 text-right font-medium">Serapan</th>
                        {canEdit && <th className="w-[5.5rem] px-2 py-1.5 text-right font-medium">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="bg-white">
                      {grouped
                        ? groupedRows.map((g) => {
                            const gRem = g.totalBudget - g.totalActual;
                            const gRatio = g.totalBudget > 0 ? g.totalActual / g.totalBudget : null;
                            const gOver = g.kind !== "income" && g.totalActual > g.totalBudget;
                            const isOpen = !collapsedGroups.has(g.key);
                            return (
                              <Fragment key={g.key}>
                                <tr
                                  onClick={() => toggleGroup(g.key)}
                                  className="cursor-pointer border-t border-slate-200 bg-slate-50/90 text-[11px] font-semibold hover:bg-slate-100/80"
                                >
                                  <td className="px-2.5 py-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`inline-block shrink-0 text-[10px] text-slate-400 transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`}
                                        aria-hidden
                                      >
                                        ▶
                                      </span>
                                      <span className="text-slate-800">{g.grp}</span>
                                      <span className={`rounded px-1.5 py-0.25 text-[10px] font-semibold ${BUDGET_KIND_BADGE[g.kind]}`}>
                                        {BUDGET_KIND_LABEL[g.kind]}
                                      </span>
                                      <span className="font-normal text-slate-400">{g.items.length} pos</span>
                                    </div>
                                  </td>
                                  <td />
                                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-800">{rp(g.totalBudget)}</td>
                                  <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${gOver ? "text-red-700" : "text-slate-900"}`}>
                                    {g.totalActual ? rp(g.totalActual) : "-"}
                                  </td>
                                  <td className={`hidden whitespace-nowrap px-2 py-1.5 text-right tabular-nums md:table-cell ${gRem < 0 && g.kind !== "income" ? "text-red-700" : "text-slate-700"}`}>
                                    {rp(gRem)}
                                  </td>
                                  <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${gOver ? "text-red-700" : "text-slate-700"}`}>
                                    {pct(gRatio)}
                                  </td>
                                  {canEdit && <td className="px-2 py-1.5" />}
                                </tr>
                                {isOpen && g.items.map((b) => renderPosRow(b, false))}
                              </Fragment>
                            );
                          })
                        : filteredBudget.map((b) => renderPosRow(b, true))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
      </CollapsibleCard>
    </section>
  );
}

// Selisih anggaran dengan RAB proyek terbaru (audit D-7). Pos yang tidak ada di RAB hanya ditampilkan, tidak dihapus.
function RabDiffPanel({ diff, canEdit, pending, onUpdate }: { diff: RabDiff; canEdit: boolean; pending: boolean; onUpdate: () => void }) {
  const qtyPrice = (r: { qty: number; uom: string | null; price: number }) => `${formatNumber(r.qty)} ${r.uom ?? ""} × ${rp(r.price)}`;
  if (!diff.key && diff.extra.length === 0) {
    return (
      <div className="flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-600">
        <span className="text-brand-700">✓</span> Anggaran sinkron dengan RAB proyek terbaru.
      </div>
    );
  }
  const badges = [
    diff.added.length ? `${diff.added.length} baru` : null,
    diff.changed.length ? `${diff.changed.length} berubah` : null,
    diff.extra.length ? `${diff.extra.length} tambahan manual` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <details className="group overflow-hidden rounded-xl border border-amber-200 bg-amber-50/70 text-xs text-amber-950">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-amber-50 [&::-webkit-details-marker]:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-block text-[10px] text-amber-600 transition-transform duration-150 group-open:rotate-90" aria-hidden>
            ▶
          </span>
          <span className="font-semibold">Selisih dengan RAB proyek</span>
          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">{badges}</span>
        </div>
        {canEdit && diff.key && (
          <button
            type="button"
            disabled={pending}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (confirm("Tambahkan pos baru dari RAB dan samakan jumlah/harga pos yang berbeda?")) onUpdate();
            }}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/60 disabled:opacity-60"
          >
            {pending ? "Memperbarui…" : "Perbarui dari RAB"}
          </button>
        )}
      </summary>
      <div className="flex flex-col gap-2 border-t border-amber-200/70 bg-white/80 px-3 py-2.5">
        <p className="text-[11px] text-amber-900">Anggaran disalin dari RAB sekali saja. Bila RAB direvisi, bedanya tampil di sini.</p>
        {diff.added.length > 0 && (
          <div>
            <p className="font-semibold">Baru di RAB, belum di anggaran ({diff.added.length})</p>
            <ul className="ml-4 list-disc text-slate-700">
              {diff.added.map((r, i) => (
                <li key={i}>
                  {r.grp} · {r.item}: <span className="tabular-nums">{qtyPrice(r)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {diff.changed.length > 0 && (
          <div>
            <p className="font-semibold">Jumlah/harga berbeda ({diff.changed.length})</p>
            <ul className="ml-4 list-disc text-slate-700">
              {diff.changed.map((c) => (
                <li key={c.line.id}>
                  {c.line.grp} · {c.line.item}: <span className="tabular-nums">{qtyPrice(c.line)}</span> → RAB{" "}
                  <span className="font-semibold tabular-nums text-slate-900">{qtyPrice(c.rab)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {diff.extra.length > 0 && (
          <div>
            <p className="font-semibold">Ada di anggaran, tidak ada di RAB ({diff.extra.length})</p>
            <ul className="ml-4 list-disc text-slate-700">
              {diff.extra.map((b) => (
                <li key={b.id}>
                  {b.grp} · {b.item}
                </li>
              ))}
            </ul>
            <p className="mt-0.5 text-[11px] text-amber-900">Bisa pos tambahan manual atau pos yang dihapus dari RAB. Tidak dihapus otomatis; hapus sendiri bila perlu.</p>
          </div>
        )}
      </div>
    </details>
  );
}

// ---------- Stok ----------
type MoveForm = {
  kind: StockMoveKind;
  item_id: string;
  move_date: string;
  qty: string;
  material_item_id: string;
  material_qty: string;
  channel: string;
  reference: string;
  note: string;
  recordIncome: boolean;
  income: number;
};

export function StockEditor({
  projectId,
  items,
  moves,
  canEdit,
  today,
  products: masterProducts = [],
}: {
  projectId: string;
  items: StockItem[];
  moves: StockMove[];
  canEdit: boolean;
  today: string;
  products?: { code: string; name: string }[]; // Master produk (migrasi 090)
}) {
  const productName = new Map(masterProducts.map((p) => [p.code, p.name]));
  const materials = items.filter((i) => i.kind === "material");
  const products = items.filter((i) => i.kind === "product");
  const [move, setMove] = useState<MoveForm | null>(null);
  const [itemForm, setItemForm] = useState<(StockItemInput & { id: string | null; planText: string }) | null>(null);
  const { pending, error, run } = useRun();
  const byId = new Map(items.map((i) => [i.id, i]));
  const setM = <K extends keyof MoveForm>(k: K, v: MoveForm[K]) => setMove((f) => (f ? { ...f, [k]: v } : f));
  const choices = move ? (move.kind === "in" ? materials : move.kind === "adjust" ? items : products) : [];
  const chosen = move ? byId.get(move.item_id) : undefined;

  function startMove(kind: StockMoveKind) {
    const list = kind === "in" ? materials : kind === "adjust" ? items : products;
    setMove({
      kind,
      item_id: list[0]?.id ?? "",
      move_date: today,
      qty: "",
      material_item_id: materials[0]?.id ?? "",
      material_qty: "",
      channel: "",
      reference: "",
      note: "",
      recordIncome: kind === "sold",
      income: 0,
    });
  }

  return (
    <section className="flex flex-col gap-3">
      {canEdit && items.length > 0 && !move && (
        <CollapsibleCard size="sm" title="Catat transaksi stok" bodyClassName="flex flex-col gap-2.5">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(STOCK_MOVE_LABEL) as StockMoveKind[])
              .filter((k) => (k === "in" ? materials.length > 0 : k === "adjust" ? true : products.length > 0) && (k !== "pack" || materials.length > 0))
              .map((k) => (
                <button key={k} type="button" onClick={() => startMove(k)} className={NEUTRAL}>
                  {STOCK_MOVE_LABEL[k]}
                </button>
              ))}
          </div>
        </CollapsibleCard>
      )}
      {move && (
        <form
          className={card}
          onSubmit={(e) => {
            e.preventDefault();
            const qty = parseNum(move.qty) ?? 0;
            run(
              () =>
                addStockMove(projectId, {
                  item_id: move.item_id,
                  move_date: move.move_date,
                  kind: move.kind,
                  qty,
                  material_item_id: move.material_item_id,
                  material_qty: parseNum(move.material_qty),
                  channel: move.channel,
                  reference: move.reference,
                  note: move.note,
                  income: move.kind === "sold" && move.recordIncome && move.income > 0 ? { amount: move.income, category: "Penjualan" } : null,
                }),
              () => setMove(null),
            );
          }}
        >
          <h2 className="font-semibold text-slate-900">{STOCK_MOVE_LABEL[move.kind]}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={labelClass}>
              Tanggal
              <input type="date" required max={today} value={move.move_date} onChange={(e) => setM("move_date", e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              {move.kind === "in" ? "Bahan" : move.kind === "adjust" ? "Barang" : "Produk"}
              <SearchableSelect
                ariaLabel={move.kind === "in" ? "Bahan" : move.kind === "adjust" ? "Barang" : "Produk"}
                searchPlaceholder="Cari barang…"
                value={move.item_id}
                onChange={(val) => {
                  const it = byId.get(val);
                  setMove((f) => (f ? { ...f, item_id: val, income: it && f.qty ? Math.round((parseNum(f.qty) ?? 0) * it.sale_price) : f.income } : f));
                }}
                options={choices.map((i) => ({ value: i.id, label: `${stockItemLabel(i)} (${i.unit})` }))}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              {move.kind === "adjust" ? "Selisih opname (boleh minus)" : `Jumlah (${chosen?.unit ?? ""})`}
              <input
                inputMode="decimal"
                required
                value={move.qty}
                onChange={(e) => {
                  const v = e.target.value;
                  setMove((f) => (f ? { ...f, qty: v, income: chosen && f.kind === "sold" ? Math.round((parseNum(v) ?? 0) * chosen.sale_price) : f.income } : f));
                }}
                className={inputClass}
              />
            </label>
          </div>
          {move.kind === "pack" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>
                Bahan baku yang dipakai
                <SearchableSelect
                  ariaLabel="Bahan baku yang dipakai"
                  searchPlaceholder="Cari bahan baku…"
                  value={move.material_item_id}
                  onChange={(v) => setM("material_item_id", v)}
                  options={materials.map((i) => ({ value: i.id, label: stockItemLabel(i) }))}
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                Bahan terpakai ({byId.get(move.material_item_id)?.unit ?? "kg"})
                <input inputMode="decimal" required value={move.material_qty} onChange={(e) => setM("material_qty", e.target.value)} className={inputClass} />
              </label>
            </div>
          )}
          {(move.kind === "sold" || move.kind === "sample" || move.kind === "return") && (
            <label className={labelClass}>
              <span>
                Channel / pelanggan <span className="text-xs font-normal text-slate-500">(tidak terlihat investor)</span>
              </span>
              <input value={move.channel} onChange={(e) => setM("channel", e.target.value)} placeholder="mis. Shopee, reseller, nama pembeli" className={inputClass} />
            </label>
          )}
          {move.kind === "sold" && (
            <div className="flex flex-col gap-2 rounded-xl bg-brand-50 p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input type="checkbox" checked={move.recordIncome} onChange={(e) => setM("recordIncome", e.target.checked)} className="h-4 w-4" />
                Catat juga sebagai pemasukan di jurnal
              </label>
              {move.recordIncome && (
                <label className={labelClass}>
                  Nilai penjualan
                  <RupiahInput value={move.income} onChange={(n) => setM("income", n)} />
                </label>
              )}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              No. ref / invoice
              <input value={move.reference} onChange={(e) => setM("reference", e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Keterangan
              <input value={move.note} onChange={(e) => setM("note", e.target.value)} className={inputClass} />
            </label>
          </div>
          <ErrorText text={error} />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || !move.item_id} className={PRIMARY}>
              {pending ? "Menyimpan…" : "Simpan"}
            </button>
            <button type="button" onClick={() => setMove(null)} className={NEUTRAL}>
              Tutup
            </button>
          </div>
        </form>
      )}
      {!move && !itemForm && <ErrorText text={error} />}

      <CollapsibleCard
        size="sm"
        title="Daftar barang stok"
        actions={
          canEdit && !itemForm ? (
            <button
              type="button"
              onClick={() => setItemForm({ id: null, kind: "product", name: "", size: "", unit: "toples", plan_qty: 0, planText: "", sale_price: 0, sort: (items.length + 1) * 10, product_code: "" })}
              className={NEUTRAL}
            >
              + Tambah barang
            </button>
          ) : undefined
        }
        bodyClassName="flex flex-col gap-2.5"
      >
        {itemForm && (
          <form
            className="flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => saveStockItem(projectId, { ...itemForm, plan_qty: parseNum(itemForm.planText) ?? 0 }, itemForm.id), () => setItemForm(null));
            }}
          >
            <div className="grid gap-3 sm:grid-cols-4">
              <label className={labelClass}>
                Jenis
                <SearchableSelect
                  ariaLabel="Jenis barang"
                  searchable={false}
                  value={itemForm.kind}
                  onChange={(v) => {
                    const kind = v as "material" | "product";
                    setItemForm((f) => (f ? { ...f, kind, unit: kind === "material" ? "kg" : "toples" } : f));
                  }}
                  options={[
                    { value: "material", label: "Bahan baku" },
                    { value: "product", label: "Produk jadi" },
                  ]}
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                Nama / rasa
                <input required value={itemForm.name} onChange={(e) => setItemForm((f) => (f ? { ...f, name: e.target.value } : f))} className={inputClass} />
              </label>
              <label className={labelClass}>
                Ukuran
                <input value={itemForm.size} onChange={(e) => setItemForm((f) => (f ? { ...f, size: e.target.value } : f))} placeholder="mis. 50g" className={inputClass} />
              </label>
              <label className={labelClass}>
                Satuan
                <input required value={itemForm.unit} onChange={(e) => setItemForm((f) => (f ? { ...f, unit: e.target.value } : f))} className={inputClass} />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>
                Rencana jumlah
                <input inputMode="decimal" value={itemForm.planText} onChange={(e) => setItemForm((f) => (f ? { ...f, planText: e.target.value } : f))} className={inputClass} />
              </label>
              {itemForm.kind === "product" && (
                <label className={labelClass}>
                  Harga jual
                  <RupiahInput value={itemForm.sale_price} onChange={(n) => setItemForm((f) => (f ? { ...f, sale_price: n } : f))} />
                </label>
              )}
              {itemForm.kind === "product" && (
                <label className={labelClass}>
                  Kode di Master produk (opsional)
                  <SearchableSelect
                    ariaLabel="Kode di Master produk"
                    searchPlaceholder="Cari produk…"
                    value={itemForm.product_code}
                    onChange={(v) => setItemForm((f) => (f ? { ...f, product_code: v } : f))}
                    options={[
                      { value: "", label: "Belum ditautkan" },
                      ...(itemForm.product_code && !productName.has(itemForm.product_code)
                        ? [{ value: itemForm.product_code, label: itemForm.product_code }]
                        : []),
                      ...masterProducts.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` })),
                    ]}
                    className={inputClass}
                  />
                </label>
              )}
            </div>
            <ErrorText text={error} />
            <div className="flex gap-2">
              <button type="submit" disabled={pending} className={PRIMARY}>
                Simpan
              </button>
              <button type="button" onClick={() => setItemForm(null)} className={NEUTRAL}>
                Tutup
              </button>
            </div>
          </form>
        )}
        {items.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada barang stok. Tambahkan bahan baku dan produk jadi proyek ini.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100 text-sm">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="text-xs text-slate-500">{i.kind === "material" ? "Bahan baku" : "Produk jadi"} · </span>
                  <span className="font-medium text-slate-900">{stockItemLabel(i)}</span>
                  <span className="text-slate-500">
                    {" "}
                    · rencana {formatNumber(i.plan_qty)} {i.unit}
                    {i.kind === "product" && i.sale_price > 0 && <> · {rp(i.sale_price)}</>}
                    {i.product_code && <> · produk {productName.get(i.product_code) ?? i.product_code}</>}
                  </span>
                </span>
                {canEdit && (
                  <span>
                    <button
                      type="button"
                      onClick={() =>
                        setItemForm({ id: i.id, kind: i.kind, name: i.name, size: i.size ?? "", unit: i.unit, plan_qty: i.plan_qty, planText: numText(i.plan_qty), sale_price: i.sale_price, sort: i.sort, product_code: i.product_code ?? "" })
                      }
                      className="rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                    >
                      Ubah
                    </button>
                    <button
                      type="button"
                      onClick={() => confirm(`Hapus barang "${stockItemLabel(i)}"?`) && run(() => deleteStockItem(i.id))}
                      className="rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Hapus
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CollapsibleCard>

      <CollapsibleCard size="sm" title="Log transaksi stok" bodyClassName="flex flex-col gap-2.5">
        {moves.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada transaksi stok.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100 text-sm">
            {[...moves].reverse().map((m) => {
              const it = byId.get(m.item_id);
              const mat = m.material_item_id ? byId.get(m.material_item_id) : undefined;
              return (
                <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <div>
                    <p className="text-xs text-slate-500">
                      {formatDate(m.move_date)} · {STOCK_MOVE_LABEL[m.kind]}
                      {m.creator && <> · {m.creator.full_name}</>}
                    </p>
                    <p className="text-slate-900">
                      <span className="font-semibold tabular-nums">
                        {m.kind === "adjust" && m.qty > 0 ? "+" : ""}
                        {formatNumber(m.qty)} {it?.unit}
                      </span>{" "}
                      {it ? stockItemLabel(it) : "-"}
                      {mat && m.material_qty && (
                        <span className="text-slate-500">
                          {" "}
                          · pakai {formatNumber(m.material_qty)} {mat.unit} {stockItemLabel(mat)}
                        </span>
                      )}
                    </p>
                    {(m.channel || m.reference || m.note || m.transaction_id) && (
                      <p className="text-xs text-slate-500">
                        {[m.channel, m.reference, m.note, m.transaction_id ? "tercatat di jurnal" : null].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        confirm(`Hapus transaksi stok ini?${m.transaction_id ? " Pemasukan di jurnal yang dibuat bersamanya ikut dihapus." : ""}`) &&
                        run(() => deleteStockMove(m.id))
                      }
                      className="rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Hapus
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CollapsibleCard>
    </section>
  );
}

// ---------- Kode investor ----------
export type AccessCode = {
  id: string;
  label: string;
  code_hint: string;
  expires_on: string | null;
  revoked_at: string | null;
  created_at: string;
  last_used_at: string | null;
  use_count: number;
};

export function AccessPanel({ projectId, codes, today }: { projectId: string; codes: AccessCode[]; today: string }) {
  const [label, setLabel] = useState("");
  const [expires, setExpires] = useState("");
  const [created, setCreated] = useState<{ code: string; label: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const { pending, error, run } = useRun();
  const [link, setLink] = useState("/investor");
  useEffect(() => setLink(`${window.location.origin}/investor`), []);

  return (
    <section className="flex flex-col gap-3">
      <CollapsibleCard size="sm" title="Buat kode akses investor">
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              async () => {
                const res = await createAccessCode(projectId, label, expires);
                if (res.ok) setCreated({ code: res.code, label });
                return res;
              },
              () => {
                setLabel("");
                setExpires("");
                setCopied(false);
              },
            );
          }}
        >
          <p className="text-sm text-slate-600">
            Investor membuka <span className="font-mono">{link}</span>, memasukkan kode, lalu melihat dashboard proyek ini saja (hanya-baca, tanpa catatan internal dan
            link bukti). Satu kode per investor supaya bisa dicabut sendiri-sendiri.
          </p>
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
            <label className={labelClass}>
              Nama investor / keterangan
              <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="mis. Bapak Budi (investor Tuban)" className={inputClass} />
            </label>
            <label className={labelClass}>
              Berlaku sampai <span className="text-xs font-normal text-slate-500">(opsional)</span>
              <input type="date" min={today} value={expires} onChange={(e) => setExpires(e.target.value)} className={inputClass} />
            </label>
          </div>
          <ErrorText text={error} />
          <button type="submit" disabled={pending} className={`${PRIMARY} self-start`}>
            {pending ? "Membuat…" : "Buat kode"}
          </button>
        </form>
      </CollapsibleCard>

      {created && (
        <div className="flex flex-col gap-2 rounded-2xl border-2 border-brand-600 bg-brand-50 p-4">
          <p className="text-sm font-semibold text-brand-900">Kode untuk {created.label}</p>
          <p className="select-all font-mono text-2xl font-bold tracking-wider text-slate-900">{created.code}</p>
          <p className="text-sm text-slate-700">
            Salin dan kirim kode ini ke investor sekarang. <b>Kode hanya tampil sekali</b> dan tidak bisa dilihat lagi (yang tersimpan hanya sidiknya). Kalau hilang,
            cabut lalu buat kode baru.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(`Dashboard proyek Crustea: ${link}\nKode akses: ${created.code}`);
                setCopied(true);
              }}
              className={PRIMARY}
            >
              {copied ? "Tersalin ✓" : "Salin link + kode"}
            </button>
            <button type="button" onClick={() => setCreated(null)} className={NEUTRAL}>
              Sudah saya simpan
            </button>
          </div>
        </div>
      )}

      <CollapsibleCard size="sm" title="Kode yang sudah dibuat" bodyClassName="flex flex-col gap-2.5">
        {codes.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada kode investor untuk proyek ini.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100 text-sm">
            {codes.map((c) => {
              const expired = !!c.expires_on && c.expires_on < today;
              const status = c.revoked_at ? "Dicabut" : expired ? "Kedaluwarsa" : "Aktif";
              return (
                <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <div>
                    <p className="font-medium text-slate-900">
                      {c.label} <span className="font-mono text-xs text-slate-500">…{c.code_hint}</span>{" "}
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          status === "Aktif" ? "bg-brand-100 text-brand-800" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {status}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500">
                      Dibuat {formatDateTime(c.created_at)}
                      {c.expires_on && <> · berlaku sampai {formatDate(c.expires_on)}</>}
                      {c.revoked_at && <> · dicabut {formatDateTime(c.revoked_at)}</>}
                      {" · "}
                      {c.last_used_at ? `terakhir dibuka ${formatDateTime(c.last_used_at)} (${formatNumber(c.use_count)}x dimuat)` : "belum pernah dibuka"}
                    </p>
                  </div>
                  {!c.revoked_at && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => confirm(`Cabut kode ${c.label}? Investor langsung tidak bisa membuka dashboard dengan kode ini.`) && run(() => revokeAccessCode(c.id))}
                      className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      Cabut
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CollapsibleCard>
    </section>
  );
}
