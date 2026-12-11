// Progres transfer per poin (pembayaran sebagian / bertahap) untuk Reimburse, Pembayaran, Dinas, dan Pengadaan.
// Logika murni (tanpa database) agar bisa dipakai bersama di tabel Review, detail pengajuan, dan tes Vitest.
import type { RequestKind, RequestStatus } from "./requests";
import type { TravelData } from "./travel";

export type PaymentItem = {
  id: string;
  label: string;
  amount: number;
  paid: boolean;
  paid_on: string | null; // YYYY-MM-DD bila paid = true
  note: string;
};

export type PaymentProgress = {
  totalItems: number;
  paidItems: number;
  unpaidItems: number;
  paidAmount: number;
  remainingAmount: number;
  pct: number; // 0..100
  state: "paid" | "partial" | "unpaid";
};

export function normalizePaymentItems(raw: unknown): PaymentItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PaymentItem[] = [];
  for (let i = 0; i < raw.length && out.length < 50; i++) {
    const it = raw[i];
    if (!it || typeof it !== "object") continue;
    const obj = it as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    if (!label) continue;
    const rawAmt = Number(obj.amount);
    const amount = Number.isFinite(rawAmt) && rawAmt > 0 ? Math.round(rawAmt) : 0;
    const paid = Boolean(obj.paid);
    const rawDate = typeof obj.paid_on === "string" ? obj.paid_on.trim().slice(0, 10) : "";
    const paid_on = paid && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
    const note = typeof obj.note === "string" ? obj.note.trim() : "";
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : `p-${i + 1}`;
    out.push({ id, label, amount, paid, paid_on, note });
  }
  return out;
}

export function computePaymentProgress(
  totalAmount: number,
  status: RequestStatus,
  paidOn: string | null,
  rawItems: unknown,
): PaymentProgress {
  const items = normalizePaymentItems(rawItems);
  const total = Math.max(0, Math.round(totalAmount || 0));
  const isFullyPaid = status === "paid" || (status === "completed" && Boolean(paidOn));

  const totalItems = items.length;
  if (isFullyPaid) {
    return {
      totalItems,
      paidItems: totalItems,
      unpaidItems: 0,
      paidAmount: total,
      remainingAmount: 0,
      pct: 100,
      state: "paid",
    };
  }

  let paidItems = 0;
  let paidAmount = 0;
  for (const it of items) {
    if (it.paid) {
      paidItems += 1;
      paidAmount += it.amount;
    }
  }
  const unpaidItems = totalItems - paidItems;
  const remainingAmount = Math.max(0, total - paidAmount);
  const pct =
    total > 0
      ? Math.min(100, Math.round((paidAmount / total) * 100))
      : totalItems > 0
        ? Math.round((paidItems / totalItems) * 100)
        : 0;

  const state: PaymentProgress["state"] = paidItems > 0 || paidAmount > 0 ? "partial" : "unpaid";

  return {
    totalItems,
    paidItems,
    unpaidItems,
    paidAmount,
    remainingAmount,
    pct,
    state,
  };
}

// Mengambil nominal rupiah TERAKHIR di satu baris rincian.
// Mendukung format "Rp65.000", "Rp. 48.000", "Rp800.000 - Rp500.000 = Rp300.000", maupun "= 50.000" (tanpa "Rp").
export function extractLastRupiah(line: string): number {
  const rpMatches = [...line.matchAll(/(?:rp\.?\s*)(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,\d{1,2})?/gi)];
  if (rpMatches.length > 0) {
    const raw = rpMatches[rpMatches.length - 1][1].replace(/[.\s]/g, "");
    const num = Number(raw);
    if (Number.isSafeInteger(num) && num > 0) return num;
  }
  const eqMatches = [...line.matchAll(/=\s*(\d{1,3}(?:\.\d{3})+|\d{4,})(?:,\d{1,2})?(?!\d)/g)];
  if (eqMatches.length > 0) {
    const raw = eqMatches[eqMatches.length - 1][1].replace(/\./g, "");
    const num = Number(raw);
    if (Number.isSafeInteger(num) && num > 0) return num;
  }
  return 0;
}

// Memecah teks "Detail transaksi" berbaris (1. ..., 2. ..., 3. ...) menjadi daftar poin pembayaran awal.
export function parseDetailsTextToItems(details: string): PaymentItem[] {
  const lines = details
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const items: PaymentItem[] = [];
  for (let i = 0; i < lines.length && items.length < 50; i++) {
    const raw = lines[i];
    const cleaned = raw.replace(/^\s*(?:\d+[\.\)\-]|[-•*])\s*/, "").trim();
    if (!cleaned) continue;
    const amount = extractLastRupiah(cleaned);
    // Hapus akhiran "| Rp65.000" dari label bila ada agar label ringkas dan tidak mengulang nominal.
    const label = cleaned.replace(/\s*\|\s*rp\.?\s*[\d.,\s]+$/i, "").trim().slice(0, 280);
    items.push({
      id: `p-${items.length + 1}`,
      label: label || cleaned.slice(0, 280),
      amount,
      paid: false,
      paid_on: null,
      note: "",
    });
  }
  return items;
}

// Saran poin pembayaran awal dari isi pengajuan (untuk reimburse lama/baru, perjalanan dinas, pembayaran, pengadaan).
export function suggestPaymentItemsFromRequest(req: {
  kind: RequestKind;
  title: string;
  amount: number;
  data: Record<string, unknown>;
  payment_items?: unknown;
}): PaymentItem[] {
  const existing = normalizePaymentItems(req.payment_items);
  if (existing.length > 0) return existing;

  if (req.kind === "reimburse") {
    const details = typeof req.data?.details === "string" ? req.data.details : "";
    const parsed = parseDetailsTextToItems(details);
    if (parsed.length > 0) return parsed;
  }

  if (req.kind === "travel") {
    const calc = (req.data as Partial<TravelData> | null)?.calc;
    if (calc) {
      const parts: { label: string; amount: number }[] = [
        { label: `Uang harian (${calc.days} hari)`, amount: calc.daily_total },
        { label: `Penginapan / hotel (${calc.nights} malam)`, amount: calc.hotel },
        { label: "Transportasi lokal", amount: calc.local_transport },
        { label: "Tiket perjalanan", amount: calc.ticket },
        { label: "Kendaraan pribadi", amount: calc.private_vehicle },
        { label: "Biaya representasi", amount: calc.representation },
      ].filter((p) => p.amount > 0);
      if (parts.length > 0) {
        return parts.map((p, i) => ({
          id: `p-${i + 1}`,
          label: p.label,
          amount: Math.round(p.amount),
          paid: false,
          paid_on: null,
          note: "",
        }));
      }
    }
  }

  return [
    {
      id: "p-1",
      label: req.title.trim().slice(0, 280) || "Pembayaran penuh",
      amount: Math.max(0, Math.round(req.amount || 0)),
      paid: false,
      paid_on: null,
      note: "",
    },
  ];
}
