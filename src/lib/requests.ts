// Mesin pengajuan bersama (reimburse, permintaan pembayaran, pengadaan, dinas, komisi, RAB Aquaculture).
// Lihat migrations/007_pengajuan_reimburse.sql dan docs/fase-2-3/01-mesin-pengajuan.md.

export type RequestKind = "reimburse" | "payment" | "procurement" | "travel" | "commission" | "aqua_plan";

export type RequestStatus =
  | "draft"
  | "submitted"
  | "in_review"
  | "ceo_review"
  | "assigner_approved"
  | "st_issued"
  | "head_approved"
  | "vendor_compared"
  | "fa_verified"
  | "fa_approved"
  | "ceo_approved"
  | "po_issued"
  | "received"
  | "returned"
  | "payment_approved"
  | "approved"
  | "paid"
  | "completed"
  | "needs_revision"
  | "rejected";

export const KIND_LABEL: Record<RequestKind, string> = {
  reimburse: "Reimburse",
  payment: "Permintaan pembayaran",
  procurement: "Pengadaan",
  travel: "Perjalanan dinas",
  commission: "Klaim komisi",
  aqua_plan: "RAB Aquaculture",
};

export const STATUS_LABEL: Record<RequestStatus, string> = {
  draft: "Draf",
  submitted: "Belum di-review",
  in_review: "Sedang di-review",
  ceo_review: "Menunggu CEO",
  assigner_approved: "Disetujui penugas",
  st_issued: "Surat tugas terbit",
  head_approved: "Disetujui head",
  vendor_compared: "Vendor dibandingkan",
  fa_verified: "Diverifikasi Finance",
  fa_approved: "Disetujui Head F&A",
  ceo_approved: "Disetujui CEO",
  po_issued: "PO terbit",
  received: "Barang/jasa diterima",
  returned: "Diretur",
  payment_approved: "Pembayaran disetujui",
  approved: "Diterima",
  paid: "Ditransfer",
  completed: "Selesai",
  needs_revision: "Perlu perbaikan",
  rejected: "Ditolak",
};

export const STATUS_STYLE: Record<RequestStatus, string> = {
  draft: "bg-slate-100 text-slate-700",
  submitted: "bg-amber-100 text-amber-800",
  in_review: "bg-violet-100 text-violet-800",
  ceo_review: "bg-sky-100 text-sky-800",
  assigner_approved: "bg-sky-100 text-sky-800",
  st_issued: "bg-indigo-100 text-indigo-800",
  head_approved: "bg-sky-100 text-sky-800",
  vendor_compared: "bg-amber-100 text-amber-800",
  fa_verified: "bg-violet-100 text-violet-800",
  fa_approved: "bg-brand-100 text-brand-800",
  ceo_approved: "bg-brand-100 text-brand-800",
  po_issued: "bg-indigo-100 text-indigo-800",
  received: "bg-brand-100 text-brand-800",
  returned: "bg-orange-100 text-orange-800",
  payment_approved: "bg-brand-100 text-brand-800",
  approved: "bg-brand-100 text-brand-800",
  paid: "bg-brand-700 text-white",
  completed: "bg-brand-800 text-white",
  needs_revision: "bg-orange-100 text-orange-800",
  rejected: "bg-red-100 text-red-700",
};

// Label per jenis (sama dengan request_status_label(s, k) di database): dinas memakai istilahnya sendiri.
export function statusLabel(status: RequestStatus, kind?: RequestKind): string {
  if (kind === "travel") {
    if (status === "submitted") return "Diajukan";
    if (status === "approved") return "Diverifikasi Finance";
    if (status === "paid") return "Uang muka dicairkan";
  }
  if (kind === "procurement") {
    if (status === "submitted") return "Menunggu head";
    if (status === "paid") return "Dibayar ke vendor";
  }
  if (kind === "aqua_plan" && status === "approved") return "Disetujui CEO";
  return STATUS_LABEL[status];
}

// Urutan tab di halaman Review F&A.
export const REVIEW_TABS: RequestStatus[] = [
  "submitted",
  "in_review",
  "ceo_review",
  "assigner_approved",
  "st_issued",
  "vendor_compared",
  "fa_verified",
  "fa_approved",
  "ceo_approved",
  "payment_approved",
  "head_approved",
  "po_issued",
  "received",
  "returned",
  "approved",
  "needs_revision",
  "paid",
  "completed",
  "rejected",
];

// Tab "Belum di-review" di halaman Review F&A: semua pengajuan yang belum ditinjau F&A.
// "now" = sudah sampai di F&A; "upcoming" = dinas/pengadaan yang masih di penugas, HR, head, atau TechOps.
export function faReviewStage(r: { kind: RequestKind; status: RequestStatus }): "now" | "upcoming" | null {
  if (r.kind === "travel") {
    if (r.status === "st_issued") return "now";
    return r.status === "submitted" || r.status === "assigner_approved" ? "upcoming" : null;
  }
  if (r.kind === "procurement") {
    if (r.status === "vendor_compared") return "now";
    return r.status === "submitted" || r.status === "head_approved" ? "upcoming" : null;
  }
  return r.status === "submitted" ? "now" : null;
}

export type RequestRow = {
  id: string;
  kind: RequestKind;
  number: string;
  requester_id: string;
  dept_code: string | null;
  title: string;
  amount: number;
  status: RequestStatus;
  status_since: string;
  sla_due: string | null;
  submitted_at: string | null;
  paid_on: string | null;
  assigner_id: string | null;
  st_number: string | null;
  created_at: string;
  updated_at?: string;
  data: Record<string, unknown>;
  requester?: { full_name: string } | null;
  // Progres pembayaran per poin & catatan progres F&A (migrasi 092; opsional agar aman sebelum migrasi jalan).
  payment_items?: { id: string; label: string; amount: number; paid: boolean; paid_on: string | null; note: string }[];
  fa_note?: string | null;
};

// Arsip = pengajuan yang tidak menunggu siapa pun lagi: Selesai, Ditolak, dan Ditransfer selain dinas/pengadaan
// (dinas "Uang muka dicairkan" dan pengadaan "Dibayar ke vendor" masih punya tahap berikutnya).
// Halaman Review F&A memuat semua yang BUKAN arsip, sedangkan arsip hanya dihitung + N terbaru per tab.
// Aturan yang sama sebagai filter PostgREST untuk yang BUKAN arsip:
//   .not("status", "in", OPEN_NOT_IN).or(OPEN_PAID_OR)
export const ARCHIVE_STATUSES: RequestStatus[] = ["paid", "completed", "rejected"];
export const ARCHIVE_PAGE = 100;
export const OPEN_AFTER_PAID: RequestKind[] = ["travel", "procurement"];

export function isArchived(r: { kind: RequestKind; status: RequestStatus }): boolean {
  if (r.status === "completed" || r.status === "rejected") return true;
  return r.status === "paid" && !OPEN_AFTER_PAID.includes(r.kind);
}

export const OPEN_NOT_IN = "(completed,rejected)";
export const OPEN_PAID_OR = `status.neq.paid,kind.in.(${OPEN_AFTER_PAID.join(",")})`;

// Kolom yang diambil untuk daftar & detail. sla_due dihitung database (2 hari kerja).
export const REQUEST_COLUMNS =
  "id, kind, number, requester_id, dept_code, title, amount, status, status_since, sla_due, submitted_at, paid_on, assigner_id, st_number, created_at, updated_at, data, requester:employees!requests_requester_id_fkey(full_name)";

export function isOverdue(r: { sla_due: string | null }): boolean {
  return r.sla_due !== null && Date.parse(r.sla_due) < Date.now();
}

export type RequestFile = {
  id: string;
  kind: "file" | "link";
  purpose: "proof" | "transfer" | "report" | "document";
  path: string | null;
  url: string | null;
  name: string;
  size_bytes: number | null;
  drive_upload_id?: string | null;
};

// Lampiran yang dikirim dari form (sudah diunggah ke Google Drive / Storage, atau berupa link).
export type AttachmentInput =
  | { kind: "file"; path: string; name: string; size_bytes: number; id?: string; drive_upload_id?: string | null }
  | { kind: "link"; url: string; name: string; id?: string };

// Rencana sinkron lampiran (audit S-11): lampiran baru (tanpa id) yang link/path-nya sudah tersimpan dianggap
// lampiran yang sama, jadi tombol yang diklik ulang tidak menyimpan dobel dan file-nya tidak ikut dihapus.
// replace = false (dokumen pengadaan): hanya menambah, tidak pernah menghapus yang sudah ada.
export type StoredAttachment = {
  id: string;
  kind: string;
  path: string | null;
  url: string | null;
  drive_upload_id?: string | null;
};
const attachmentKey = (a: { kind: string; path?: string | null; url?: string | null }) =>
  a.kind === "file" ? `file:${a.path ?? ""}` : `link:${(a.url ?? "").trim()}`;
export function planAttachmentSync(
  existing: StoredAttachment[],
  list: AttachmentInput[],
  replace = true,
): { removeIds: string[]; removePaths: string[]; removeDriveUploadIds: string[]; add: AttachmentInput[] } {
  const byKey = new Map(existing.map((f) => [attachmentKey(f), f.id]));
  const keepIds = new Set<string>();
  const add: AttachmentInput[] = [];
  const seen = new Set<string>();
  for (const a of list) {
    if (a.id) {
      keepIds.add(a.id);
      continue;
    }
    const key = attachmentKey(a);
    const match = byKey.get(key);
    if (match) keepIds.add(match);
    else if (!seen.has(key)) add.push(a);
    seen.add(key);
  }
  const removed = replace ? existing.filter((f) => !keepIds.has(f.id)) : [];
  return {
    removeIds: removed.map((f) => f.id),
    removePaths: removed
      .filter((f) => f.kind === "file" && f.path && !f.drive_upload_id)
      .map((f) => f.path as string),
    removeDriveUploadIds: removed
      .filter((f) => Boolean(f.drive_upload_id))
      .map((f) => f.drive_upload_id as string),
    add,
  };
}

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const BUCKET = "request-files";

// ---------- Reimburse ----------

export const REIMBURSE_CATEGORIES = [
  "Biaya Administrasi Bank",
  "Biaya Bahan Baku",
  "Biaya Vendor & Subkon",
  "Biaya Human Resource",
  "Biaya Konsumsi",
  "Biaya Transportasi",
  "Biaya Iklan & Promosi",
  "Biaya Fasilitas Kantor",
  "Biaya Informasi & Software",
  "Biaya Pengembangan",
] as const;

export type MissionReport = { activity: string; description: string; result: string; evaluation: string };

export type ReimburseData = {
  transaction_date: string;
  categories: string[]; // dari REIMBURSE_CATEGORIES
  category_other: string; // "Lainnya" diisi sendiri, kosong kalau tidak ada
  mission: MissionReport | null;
  no_mission_reason: string; // wajib kalau mission = null
  details?: string; // rincian per item (boleh banyak baris); kosong di pengajuan lama
  bank_account?: string; // rekening tujuan khusus reimburse ini (kosong = pakai rekening di Profil)
};

// Uraian = judul singkat; rincian panjang masuk "Detail transaksi".
export const REIMBURSE_TITLE_MAX = 150;
export const REIMBURSE_DETAILS_MAX = 5000;

export type ReimburseInput = ReimburseData & {
  description: string;
  amount: number;
  items?: { id?: string; label: string; amount: number }[];
};

// ---------- Permintaan pembayaran ----------

export const PAYMENT_PRIORITIES = {
  urgent: "Segera (urgent / jatuh tempo hari ini)",
  normal: "Normal (sesuai jadwal pembayaran)",
  scheduled: "Tunda / terjadwal",
} as const;
export type PaymentPriority = keyof typeof PAYMENT_PRIORITIES;

export const PAYMENT_METHODS = ["QRIS", "Virtual Account", "Bank Transfer"] as const;

export const PAYMENT_CONTRACT = {
  contract: "Sesuai kontrak yang sudah ada dengan vendor",
  one_time: "Pembayaran sekali",
} as const;
export type PaymentContract = keyof typeof PAYMENT_CONTRACT;

// Permintaan pembayaran >= nilai ini perlu persetujuan CEO setelah diterima F&A (migrasi 008).
export const CEO_APPROVAL_MIN = 5_000_000;

export type PaymentData = {
  priority: PaymentPriority;
  payment_date: string;
  method: string; // dari PAYMENT_METHODS, atau isian "Lainnya"
  vendor: string; // nama penerima + wilayah
  account: string; // nomor rekening / VA / QRIS
  purpose: string;
  contract: PaymentContract[];
};

export type PaymentInput = PaymentData & { amount: number };

export function isUrgent(r: { kind: RequestKind; data: Record<string, unknown> }): boolean {
  return r.kind === "payment" && r.data.priority === "urgent";
}

// ---------- Pengadaan barang & jasa (migrasi 010) ----------

export type VendorQuote = {
  name: string;
  avl: boolean; // ada di Approved Vendor List
  price: number; // harga total (Rp)
  spec: string;
  lead_time: string;
  warranty: string;
  pros: string;
  cons: string;
};

export const MIN_VENDORS = 3;

export const PROCUREMENT_METHODS = ["Pembelian langsung", "Penunjukan langsung", "Pemilihan vendor (perbandingan harga)", "Kontrak"];

export type ProcurementInput = {
  title: string; // judul kebutuhan
  specification: string;
  quantity: number;
  unit: string;
  estimate: number; // estimasi harga total (Rp)
  budgeted: boolean; // sudah dianggarkan?
  needed_date: string;
};

export type ProcurementData = Omit<ProcurementInput, "title"> & {
  // Diisi oleh alur (change_request_status):
  vendors?: VendorQuote[]; // TechOps
  recommended?: number; // indeks vendor rekomendasi TechOps
  selected?: number; // indeks vendor pilihan Head F&A
  method?: string; // metode pengadaan pilihan Head F&A
  po_number?: string; // PO-2026-001
};

// Pencatatan barang pengadaan yang diterima (record_procurement_receipt, migrasi 034).
export type ReceiptLineInput =
  | { target: "stock"; item_id: string; qty: number }
  | { target: "asset"; name: string; category: string; qty: number; value_each: number | null; location: string }
  | { target: "none"; qty: number }
  // Bahan baku proyek (migrasi 081): qty = jumlah PR, stock_qty = jumlah di satuan stok proyek (mis. kg).
  | { target: "project_stock"; item_id: string; qty: number; stock_qty: number };

export type ReceivedItems = {
  at: string;
  by: string;
  received_on: string;
  lines: { target: "stock" | "asset" | "none" | "project_stock"; qty: number; label: string }[];
};

// Status pengadaan saat barang boleh dicatat ke Stok / Aset.
export const RECEIPT_STATUSES = ["received", "payment_approved", "paid"] as const;

// Sama dengan is_techops() di database.
export function isTechOps(me: { dept_code: string | null; app_role: string }): boolean {
  return me.dept_code === "TO" || me.app_role === "admin";
}

// Sama dengan is_fa_head() di database.
export function isFaHead(me: { dept_code: string | null; app_role: string }): boolean {
  return (me.dept_code === "FA" && me.app_role === "head") || me.app_role === "admin";
}

// Penyetuju PR (langkah 2): head departemen pemohon; CEO dan admin sebagai cadangan.
export function isProcurementHead(me: { dept_code: string | null; app_role: string }, dept: string | null): boolean {
  return (me.app_role === "head" && me.dept_code === dept) || me.app_role === "ceo" || me.app_role === "admin";
}

// Sama dengan is_request_reviewer() di database: departemen FA (termasuk head FA) dan admin.
export function canReviewRequests(me: { dept_code: string | null; app_role: string }): boolean {
  return me.dept_code === "FA" || me.app_role === "admin";
}

// Boleh memutuskan pengajuan berstatus "Menunggu CEO" (sama dengan change_request_status).
export function canApproveAsCeo(me: { app_role: string }): boolean {
  return me.app_role === "ceo" || me.app_role === "admin";
}

// Boleh membuka halaman Review (CEO hanya melihat).
export function canSeeAllRequests(me: { dept_code: string | null; app_role: string }): boolean {
  return canReviewRequests(me) || me.app_role === "ceo";
}

// Tarik / batalkan pengajuan (RPC cancel_request, migrasi 068, audit S-9). Status akhir = Ditolak, alasan wajib.
// - "withdraw": pemohon menarik pengajuannya sendiri yang berstatus Perlu perbaikan (semua jenis).
// - "cancel_po": Head F&A, admin, atau CEO membatalkan PR pengadaan yang sudah PO terbit / Retur.
// Aturan yang sama di database (cancel_request); ubah salah satu = ubah keduanya.
export type CancelMode = "withdraw" | "cancel_po";
export function cancelModeOf(
  me: { id: string; dept_code: string | null; app_role: string },
  req: { kind: RequestKind; status: RequestStatus; requester_id: string },
): CancelMode | null {
  if (req.status === "needs_revision" && req.requester_id === me.id) return "withdraw";
  if (
    req.kind === "procurement" &&
    (req.status === "po_issued" || req.status === "returned") &&
    (isFaHead(me) || canApproveAsCeo(me))
  )
    return "cancel_po";
  return null;
}

// ---------- Siapa yang harus bertindak (audit D-6) ----------
// SATU-SATUNYA tempat aturan ini di kode aplikasi. Dipakai Beranda ("Menunggu saya"), Reminder, dan Kalender.
// Pasangannya di database: sync_notifications_for bagian 3 (pengingat lewat SLA), migrasi 069 dan sesudahnya.
// Ubah alur pengajuan = ubah fungsi ini dan fungsi database itu bersamaan (tes requests-turn.test.ts memeriksa
// bahwa status di sini juga tertulis di migrasi terakhir). Peran cadangan admin sengaja tidak dihitung supaya
// Beranda tidak ramai; pengajuan yang hanya bisa dilanjutkan admin diberi tahu lewat notifikasi (request_needs_admin).
type Turn = { id: string; dept_code: string | null; app_role: string };

export function requestActionFor(
  me: Turn,
  r: Pick<RequestRow, "kind" | "status" | "requester_id" | "dept_code" | "assigner_id">,
): string | null {
  if (r.requester_id === me.id) return null;
  const { kind, status } = r;
  const fa = me.dept_code === "FA";
  const faHead = fa && me.app_role === "head";

  if (status === "ceo_review") return me.app_role === "ceo" ? "Persetujuan CEO" : null;

  if (kind === "travel") {
    if (status === "submitted" && r.assigner_id === me.id) return "Persetujuan penugas";
    if (status === "assigner_approved" && me.dept_code === "CA") return "Surat tugas (HR)";
    if (status === "st_issued" && fa) return "Review F&A";
    if (status === "approved" && fa) return "Tindak lanjut F&A";
    return null;
  }

  if (kind === "procurement") {
    if (status === "submitted" && me.app_role === "head" && me.dept_code === r.dept_code) return "Persetujuan head";
    if (status === "head_approved" && me.dept_code === "TO") return "Perbandingan vendor (TechOps)";
    if (status === "vendor_compared" && fa) return "Review F&A";
    if ((status === "fa_verified" || status === "received") && faHead) return "Persetujuan Head F&A";
    if (["fa_approved", "ceo_approved", "payment_approved", "paid"].includes(status) && fa) return "Tindak lanjut F&A";
    return null;
  }

  // reimburse, pembayaran, komisi, paket RAB: antrian F&A.
  if (fa) {
    if (status === "submitted" || status === "in_review") return "Review F&A";
    // Komisi Diterima dibayar lewat slip gaji (audit I-12, migrasi 083), bukan ditransfer F&A.
    if (status === "approved" && kind !== "aqua_plan" && kind !== "commission") return "Tindak lanjut F&A";
  }
  return null;
}
