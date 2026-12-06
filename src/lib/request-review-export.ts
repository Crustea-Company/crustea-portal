// Pembantu tampilan tabel & ekspor Excel (.xlsx) untuk halaman Review Finance & Accounting.
// Fungsi murni (tanpa database) agar bisa dipakai di komponen tabel dan diuji langsung dengan Vitest.
import type { CommissionData } from "./commission";
import { formatPct } from "./commission";
import { formatDate, formatDateTime, formatNumber } from "./format";
import {
  KIND_LABEL,
  PAYMENT_CONTRACT,
  PAYMENT_PRIORITIES,
  canApproveAsCeo,
  canReviewRequests,
  isFaHead,
  isProcurementHead,
  isTechOps,
  statusLabel,
  type PaymentData,
  type ProcurementData,
  type ReceivedItems,
  type ReimburseData,
  type RequestFile,
  type RequestKind,
  type RequestRow,
  type RequestStatus,
} from "./requests";
import type { ReviewMode } from "@/app/(app)/pengajuan/[id]/ReviewPanel";
import { normalizeText } from "./search";
import { ZONE_LABEL, type TravelData } from "./travel";
import { newWorkbook, styleHeader, type Workbook } from "./xlsx-core";

export type ReviewRequestFile = Pick<RequestFile, "id" | "kind" | "purpose" | "url" | "name">;

export type ReviewRequestRow = RequestRow & {
  project_id?: string | null;
  project_label?: string | null;
  received_items?: ReceivedItems | null;
  files?: ReviewRequestFile[] | null;
};

export type ReviewActor = {
  id: string;
  dept_code: string | null;
  app_role: string;
};

export type ReviewPanelAccess = {
  mode: ReviewMode | null;
  canNote: boolean;
  advance: boolean;
  manualSalesLines: boolean;
  receiptMissing: boolean;
  needsVendorChoiceOnDetail: boolean;
  needsVendorCompareOnDetail: boolean;
};

// Hak akses & peran peninjau untuk satu pengajuan (identik dengan halaman detail /pengajuan/[id]).
export function computeReviewAccess(me: ReviewActor, req: ReviewRequestRow): ReviewPanelAccess {
  const isOwner = req.requester_id === me.id;
  const notSelf = !isOwner || me.app_role === "admin";
  const isReviewer = canReviewRequests(me) && notSelf;
  const isCeo = req.status === "ceo_review" && canApproveAsCeo(me) && notSelf;
  const isAssigner = req.assigner_id === me.id || me.app_role === "admin";
  const isHr = me.dept_code === "CA" || me.app_role === "admin";
  const isTo = isTechOps(me);
  const isProcHead = isProcurementHead(me, req.dept_code);

  const isProcurement = req.kind === "procurement";
  const isTravel = req.kind === "travel";
  const isCommission = req.kind === "commission";

  let mode: ReviewMode | null = null;
  if (isProcurement) {
    const s = req.status;
    if (s === "submitted" && isProcHead && notSelf) mode = "head";
    else if (s === "head_approved" && isTo && notSelf) mode = "techops";
    else if ((s === "fa_verified" || s === "received") && isFaHead(me) && notSelf) mode = "fahead";
    else if (isCeo) mode = "ceo";
    else if ((s === "po_issued" || s === "returned") && (isTo || isOwner)) mode = "receiver";
    else if (isReviewer) mode = "fa";
    else if (s === "paid" && isTo && notSelf) mode = "techops";
    else if (!isOwner && (isTo || isProcHead)) mode = "viewer";
  } else if (isTravel) {
    if (req.status === "submitted" && isAssigner && (notSelf || me.app_role === "ceo")) mode = "assigner";
    else if (req.status === "assigner_approved" && isHr && notSelf) mode = "hr";
    else if (isReviewer) mode = "fa";
    else if (!isOwner && (isAssigner || isHr)) mode = "viewer";
  } else if (isCeo) mode = "ceo";
  else if (isReviewer) mode = "fa";

  const canNote =
    isReviewer ||
    (isTravel && !isOwner && (isAssigner || isHr)) ||
    (isProcurement && !isOwner && (isTo || isProcHead));

  const advance = isTravel ? Boolean((req.data as Partial<TravelData> | null)?.advance) : false;
  const manualSalesLines = isCommission
    ? (((req.data as Partial<CommissionData> | null)?.lines ?? []).some((l) => !l.lead_id))
    : false;
  const receiptMissing = isProcurement && !req.received_items;

  return {
    mode: req.status === "draft" ? null : mode,
    canNote,
    advance,
    manualSalesLines,
    receiptMissing,
    needsVendorChoiceOnDetail: isProcurement && mode === "fahead" && req.status === "fa_verified",
    needsVendorCompareOnDetail: isProcurement && mode === "techops" && req.status === "head_approved",
  };
}

export type RequestSummary = {
  relevantDate: string; // YYYY-MM-DD atau ""
  relevantDateLabel: string; // label singkat untuk tanggal relevan, mis. "Transaksi" / "Bayar"
  priority: string; // "Segera" / "Normal" / "Terjadwal" / ""
  counterparty: string; // penerima / vendor / tujuan / pelanggan
  account: string; // nomor rekening / VA / QRIS
  method: string; // metode pembayaran atau metode pengadaan
  categoryOrInfo: string; // kategori / kontrak / durasi dinas / status lunas komisi
  referenceNo: string; // No. PO / No. Surat Tugas
  brief: string; // ringkasan 1 baris untuk kolom tabel
  detailLines: { label: string; value: string }[]; // rincian terstruktur untuk panel buka-tutup & Excel
};

export type ReviewSortKey = "default" | "date" | "requester" | "amount" | "sla" | "kind";
export type ReviewSortDir = "asc" | "desc";

export type ReviewExportMeta = {
  statusLabel: string;
  kindLabel: string;
  query: string;
  exportedAt: string;
  siteOrigin: string;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function isoDateOnly(v: unknown): string {
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
}

const rp = (n: number) => `Rp${formatNumber(n)}`;

const PRIORITY_SHORT: Record<string, string> = {
  urgent: "Segera",
  normal: "Normal",
  scheduled: "Terjadwal",
};

export function extractRequestSummary(r: ReviewRequestRow): RequestSummary {
  const raw = (r.data ?? {}) as Record<string, unknown>;
  const detailLines: { label: string; value: string }[] = [];

  if (r.kind === "reimburse") {
    const d = raw as Partial<ReimburseData>;
    const cats = [
      ...(Array.isArray(d.categories) ? d.categories.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []),
      ...(str(d.category_other) ? [`Lainnya: ${str(d.category_other)}`] : []),
    ];
    const categoryText = cats.join(", ");
    const txDate = isoDateOnly(d.transaction_date);
    const detailsText = str(d.details);

    if (txDate) detailLines.push({ label: "Tanggal transaksi", value: formatDate(txDate) });
    if (categoryText) detailLines.push({ label: "Kategori", value: categoryText });
    if (detailsText) detailLines.push({ label: "Detail transaksi", value: detailsText });
    if (d.mission && typeof d.mission === "object") {
      const m = d.mission;
      const parts = [
        str(m.activity) && `Kegiatan: ${str(m.activity)}`,
        str(m.description) && `Deskripsi: ${str(m.description)}`,
        str(m.result) && `Hasil: ${str(m.result)}`,
        str(m.evaluation) && `Evaluasi: ${str(m.evaluation)}`,
      ].filter(Boolean);
      if (parts.length) detailLines.push({ label: "Mission report", value: parts.join("\n") });
    } else if (str(d.no_mission_reason)) {
      detailLines.push({ label: "Alasan tanpa mission report", value: str(d.no_mission_reason) });
    }

    return {
      relevantDate: txDate,
      relevantDateLabel: "Transaksi",
      priority: "",
      counterparty: "",
      account: "",
      method: "",
      categoryOrInfo: categoryText,
      referenceNo: "",
      brief: detailsText ? detailsText.split("\n")[0] : categoryText,
      detailLines,
    };
  }

  if (r.kind === "payment") {
    const d = raw as Partial<PaymentData>;
    const payDate = isoDateOnly(d.payment_date);
    const priorityKey = str(d.priority);
    const priorityFull = priorityKey && priorityKey in PAYMENT_PRIORITIES ? PAYMENT_PRIORITIES[priorityKey as keyof typeof PAYMENT_PRIORITIES] : priorityKey;
    const priorityShort = PRIORITY_SHORT[priorityKey] ?? priorityKey;
    const method = str(d.method);
    const vendor = str(d.vendor);
    const account = str(d.account);
    const purpose = str(d.purpose);
    const contracts = Array.isArray(d.contract)
      ? d.contract.map((c) => (c in PAYMENT_CONTRACT ? PAYMENT_CONTRACT[c as keyof typeof PAYMENT_CONTRACT] : String(c)))
      : [];
    const contractText = contracts.join(", ");

    if (priorityFull) detailLines.push({ label: "Prioritas", value: priorityFull });
    if (payDate) detailLines.push({ label: "Tanggal pembayaran", value: formatDate(payDate) });
    if (method) detailLines.push({ label: "Metode", value: method });
    if (vendor) detailLines.push({ label: "Vendor / penerima", value: vendor });
    if (account) detailLines.push({ label: "Rekening / VA / QRIS", value: account });
    if (contractText) detailLines.push({ label: "Kontrak", value: contractText });
    if (purpose) detailLines.push({ label: "Tujuan pembayaran", value: purpose });

    return {
      relevantDate: payDate,
      relevantDateLabel: "Jadwal bayar",
      priority: priorityShort,
      counterparty: vendor,
      account,
      method,
      categoryOrInfo: contractText,
      referenceNo: "",
      brief: purpose,
      detailLines,
    };
  }

  if (r.kind === "procurement") {
    const d = raw as Partial<ProcurementData>;
    const neededDate = isoDateOnly(d.needed_date);
    const vendors = Array.isArray(d.vendors) ? d.vendors : [];
    const chosen = typeof d.selected === "number" ? vendors[d.selected] : undefined;
    const rec = typeof d.recommended === "number" ? vendors[d.recommended] : undefined;
    const counterparty = chosen?.name ?? (rec ? `${rec.name} (rekomendasi)` : "");
    const qtyText = typeof d.quantity === "number" ? `${formatNumber(d.quantity)} ${str(d.unit)}`.trim() : "";
    const budgetText = typeof d.budgeted === "boolean" ? (d.budgeted ? "Dianggarkan" : "Belum dianggarkan") : "";
    const info = [qtyText, budgetText].filter(Boolean).join(" · ");
    const spec = str(d.specification);
    const method = str(d.method);
    const poNumber = str(d.po_number);

    if (qtyText) detailLines.push({ label: "Jumlah", value: qtyText });
    if (neededDate) detailLines.push({ label: "Tanggal dibutuhkan", value: formatDate(neededDate) });
    if (typeof d.estimate === "number") detailLines.push({ label: "Estimasi awal (PR)", value: rp(d.estimate) });
    if (budgetText) detailLines.push({ label: "Anggaran", value: budgetText });
    if (chosen) detailLines.push({ label: "Vendor terpilih", value: `${chosen.name} (${rp(chosen.price)})` });
    else if (rec) detailLines.push({ label: "Rekomendasi TechOps", value: `${rec.name} (${rp(rec.price)})` });
    if (method) detailLines.push({ label: "Metode pengadaan", value: method });
    if (poNumber) detailLines.push({ label: "No. PO", value: poNumber });
    if (spec) detailLines.push({ label: "Spesifikasi", value: spec });
    if (vendors.length > 0) {
      detailLines.push({
        label: `Perbandingan vendor (${vendors.length})`,
        value: vendors
          .map((v, i) => {
            const tags = [
              v.avl && "AVL",
              i === d.recommended && "Rekomendasi",
              i === d.selected && "Dipilih",
            ].filter(Boolean);
            return `- ${v.name}: ${rp(v.price)}${tags.length ? ` [${tags.join(", ")}]` : ""}`;
          })
          .join("\n"),
      });
    }

    return {
      relevantDate: neededDate,
      relevantDateLabel: "Dibutuhkan",
      priority: "",
      counterparty,
      account: "",
      method,
      categoryOrInfo: info,
      referenceNo: poNumber,
      brief: spec,
      detailLines,
    };
  }

  if (r.kind === "travel") {
    const d = raw as Partial<TravelData>;
    const depart = isoDateOnly(d.depart_date);
    const ret = isoDateOnly(d.return_date);
    const dest = str(d.destination);
    const target = str(d.target);
    const days = d.calc?.days;
    const range = depart && ret ? `${formatDate(depart)} – ${formatDate(ret)}${days ? ` (${days} hr)` : ""}` : "";
    const advText = typeof d.advance === "boolean" ? (d.advance ? "Minta uang muka" : "Tanpa uang muka") : "";
    const info = [range, advText].filter(Boolean).join(" · ");

    if (str(d.assigner_name)) detailLines.push({ label: "Ditugaskan oleh", value: str(d.assigner_name) });
    if (str(d.grade_label)) detailLines.push({ label: "Golongan", value: str(d.grade_label) });
    if (dest) detailLines.push({ label: "Tujuan", value: dest });
    if (range) detailLines.push({ label: "Jadwal", value: range });
    if (r.st_number) detailLines.push({ label: "No. surat tugas", value: r.st_number });
    if (advText) detailLines.push({ label: "Uang muka", value: advText });
    if (d.calc) {
      const zoneLabel = ZONE_LABEL[d.calc.zone] ?? d.calc.zone;
      detailLines.push({
        label: "Estimasi biaya",
        value: `Zona ${zoneLabel} · Harian ${rp(d.calc.daily_total)}, Hotel ${rp(d.calc.hotel)}, Transport lokal ${rp(d.calc.local_transport)}, Tiket ${rp(d.calc.ticket)}, Kendaraan pribadi ${rp(d.calc.private_vehicle)}, Representasi ${rp(d.calc.representation)}`,
      });
    }
    if (target) detailLines.push({ label: "Target tugas", value: target });
    if (str(d.emergency_reason)) detailLines.push({ label: "Alasan darurat", value: str(d.emergency_reason) });

    return {
      relevantDate: depart,
      relevantDateLabel: "Berangkat",
      priority: "",
      counterparty: dest,
      account: "",
      method: advText,
      categoryOrInfo: info,
      referenceNo: r.st_number ?? "",
      brief: target,
      detailLines,
    };
  }

  if (r.kind === "commission") {
    const d = raw as Partial<CommissionData>;
    const lines = Array.isArray(d.lines) ? d.lines : [];
    const customers = [...new Set(lines.map((l) => str(l.customer)).filter(Boolean))];
    const closingDates = lines.map((l) => isoDateOnly(l.closing_date)).filter(Boolean).sort();
    const paidLabel = d.sales_paid ? "Penjualan lunas dikonfirmasi" : "Belum dikonfirmasi lunas";
    const info = `${lines.length} penjualan · ${paidLabel}`;
    const totalSales = lines.reduce((sum, l) => sum + (Number(l.sales_total) || 0), 0);

    detailLines.push({ label: "Status pelunasan", value: paidLabel });
    if (totalSales > 0) detailLines.push({ label: "Total nilai penjualan", value: rp(totalSales) });
    if (lines.length > 0) {
      detailLines.push({
        label: `Rincian klaim (${lines.length} baris)`,
        value: lines
          .map(
            (l) =>
              `- ${l.customer} (${l.invoice}) · ${l.product_name} ×${formatNumber(l.units)} · Jual ${rp(l.sales_total)} · Profit ${rp(l.profit)} × ${formatPct(l.commission_pct)} = ${rp(l.commission)}`,
          )
          .join("\n"),
      });
    }

    return {
      relevantDate: closingDates[closingDates.length - 1] ?? "",
      relevantDateLabel: "Closing",
      priority: "",
      counterparty: customers.join(", "),
      account: "",
      method: "Slip gaji",
      categoryOrInfo: info,
      referenceNo: lines.map((l) => str(l.invoice)).filter(Boolean).join(", "),
      brief: totalSales > 0 ? `Penjualan ${rp(totalSales)} (${lines.length} baris)` : info,
      detailLines,
    };
  }

  // aqua_plan atau jenis lain
  const projectLabel = r.project_label ?? "";
  if (projectLabel) detailLines.push({ label: "Proyek", value: projectLabel });
  return {
    relevantDate: "",
    relevantDateLabel: "",
    priority: "",
    counterparty: projectLabel,
    account: "",
    method: "",
    categoryOrInfo: "Paket kelayakan & RAB",
    referenceNo: "",
    brief: projectLabel,
    detailLines,
  };
}

export function isSafeHttpUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

// Label singkat untuk link lampiran agar URL panjang (seperti Google Drive) tidak meluber di tabel/kartu.
export function friendlyLinkLabel(name: string | null | undefined, url: string | null | undefined): string {
  const cleanName = (name ?? "").trim();
  const cleanUrl = (url ?? "").trim();
  const nameLooksLikeUrl = /^https?:\/\//i.test(cleanName);
  if (cleanName && !nameLooksLikeUrl) return cleanName;

  const target = cleanUrl || cleanName;
  if (!target) return "Buka lampiran";
  try {
    const parsed = new URL(target);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const p = parsed.pathname.toLowerCase();
    if (host === "drive.google.com") {
      if (p.includes("/folders/")) return "Folder Google Drive";
      if (p.includes("/file/")) return "File Google Drive";
      return "Google Drive";
    }
    if (host === "docs.google.com") {
      if (p.includes("/spreadsheets/")) return "Google Sheets";
      if (p.includes("/presentation/")) return "Google Slides";
      return "Google Docs";
    }
    if (host === "photos.google.com") return "Google Photos";
    if (host === "forms.gle") return "Google Forms";
    return host;
  } catch {
    return "Buka lampiran";
  }
}

export function partitionFiles(files: ReviewRequestFile[] | null | undefined): {
  proofAndDocs: ReviewRequestFile[];
  transfer: ReviewRequestFile[];
} {
  const list = files ?? [];
  return {
    proofAndDocs: list.filter((f) => f.purpose !== "transfer"),
    transfer: list.filter((f) => f.purpose === "transfer"),
  };
}

export function formatFilesForExcel(files: ReviewRequestFile[]): string {
  return files
    .map((f) => {
      if (f.kind === "link" && isSafeHttpUrl(f.url)) {
        const name = f.name.trim();
        return name && name !== f.url.trim() ? `${name}: ${f.url.trim()}` : f.url.trim();
      }
      return `[File di portal] ${f.name}`;
    })
    .join("\n");
}

// Pencarian & pengurutan di browser untuk daftar pengajuan F&A.
export function filterAndSortReviewRows(
  rows: ReviewRequestRow[],
  query: string,
  sortBy: ReviewSortKey,
  sortDir: ReviewSortDir,
): ReviewRequestRow[] {
  const needle = normalizeText(query);
  const filtered = needle
    ? rows.filter((r) => {
        const s = extractRequestSummary(r);
        const haystack = normalizeText(
          [
            r.number,
            KIND_LABEL[r.kind],
            statusLabel(r.status, r.kind),
            r.requester?.full_name ?? "",
            r.dept_code ?? "",
            r.project_label ?? "",
            r.title,
            s.counterparty,
            s.account,
            s.method,
            s.categoryOrInfo,
            s.referenceNo,
            s.brief,
            ...s.detailLines.map((d) => d.value),
          ].join(" "),
        );
        return haystack.includes(needle);
      })
    : rows;

  if (sortBy === "default") return filtered;

  const mult = sortDir === "asc" ? 1 : -1;
  return [...filtered].sort((a, b) => {
    let cmp = 0;
    if (sortBy === "date") {
      const da = (a.submitted_at ?? a.created_at).slice(0, 19);
      const db = (b.submitted_at ?? b.created_at).slice(0, 19);
      cmp = da.localeCompare(db);
    } else if (sortBy === "requester") {
      cmp = (a.requester?.full_name ?? "").localeCompare(b.requester?.full_name ?? "", "id");
    } else if (sortBy === "amount") {
      cmp = a.amount - b.amount;
    } else if (sortBy === "kind") {
      cmp = KIND_LABEL[a.kind].localeCompare(KIND_LABEL[b.kind], "id");
    } else if (sortBy === "sla") {
      // Yang tidak punya batas SLA selalu ditaruh di bawah.
      if (!a.sla_due && !b.sla_due) cmp = 0;
      else if (!a.sla_due) return 1;
      else if (!b.sla_due) return -1;
      else cmp = a.sla_due.localeCompare(b.sla_due);
    }
    return cmp !== 0 ? cmp * mult : a.number.localeCompare(b.number);
  });
}

function slugify(s: string): string {
  return normalizeText(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function reviewExportFileName(status: RequestStatus, kind: RequestKind | "", today: string): string {
  const parts = ["review-pengajuan", slugify(statusLabel(status, kind || undefined))];
  if (kind) parts.push(slugify(KIND_LABEL[kind]));
  parts.push(today);
  return `${parts.filter(Boolean).join("_")}.xlsx`;
}

// Membuat file Excel (.xlsx) lengkap mirip Google Sheet hasil Google Form.
export async function buildReviewWorkbook(rows: ReviewRequestRow[], meta: ReviewExportMeta): Promise<Workbook> {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet("Daftar pengajuan");

  ws.columns = [
    { header: "Nomor", key: "number", width: 17 },
    { header: "Jenis", key: "kind", width: 22 },
    { header: "Status", key: "status", width: 20 },
    { header: "Prioritas", key: "priority", width: 12 },
    { header: "Tgl diajukan", key: "submitted_at", width: 14 },
    { header: "Tgl transaksi / jadwal", key: "relevant_date", width: 18 },
    { header: "Pemohon", key: "requester", width: 24 },
    { header: "Dept", key: "dept", width: 8 },
    { header: "Proyek", key: "project", width: 22 },
    { header: "Judul / keperluan", key: "title", width: 34 },
    { header: "Nominal (Rp)", key: "amount", width: 16 },
    { header: "Penerima / vendor / tujuan", key: "counterparty", width: 26 },
    { header: "No. rekening / VA / QRIS", key: "account", width: 26 },
    { header: "Metode", key: "method", width: 18 },
    { header: "Kategori / info utama", key: "category", width: 28 },
    { header: "No. PO / Surat Tugas", key: "ref_no", width: 18 },
    { header: "Rincian", key: "details", width: 44 },
    { header: "Tgl ditransfer", key: "paid_on", width: 14 },
    { header: "Batas SLA", key: "sla_due", width: 20 },
    { header: "Link bukti / lampiran", key: "proof_links", width: 42 },
    { header: "Link bukti transfer", key: "transfer_links", width: 36 },
    { header: "Link portal", key: "portal_link", width: 42 },
  ];

  const base = meta.siteOrigin.replace(/\/+$/, "");

  for (const r of rows) {
    const s = extractRequestSummary(r);
    const { proofAndDocs, transfer } = partitionFiles(r.files);
    const detailsText = s.detailLines.map((d) => `${d.label}: ${d.value}`).join("\n");
    const portalUrl = base ? `${base}/pengajuan/${r.id}` : `/pengajuan/${r.id}`;
    const row = ws.addRow({
      number: r.number,
      kind: KIND_LABEL[r.kind],
      status: statusLabel(r.status, r.kind),
      priority: s.priority,
      submitted_at: (r.submitted_at ?? r.created_at).slice(0, 10),
      relevant_date: s.relevantDate,
      requester: r.requester?.full_name ?? "",
      dept: r.dept_code ?? "",
      project: r.project_label ?? "",
      title: r.title,
      amount: r.amount,
      counterparty: s.counterparty,
      account: s.account,
      method: s.method,
      category: s.categoryOrInfo,
      ref_no: s.referenceNo,
      details: detailsText,
      paid_on: r.paid_on ?? "",
      sla_due: r.sla_due ? formatDateTime(r.sla_due) : "",
      proof_links: formatFilesForExcel(proofAndDocs),
      transfer_links: formatFilesForExcel(transfer),
      portal_link: portalUrl,
    });
    if (isSafeHttpUrl(portalUrl)) {
      row.getCell("portal_link").value = { text: `Buka ${r.number}`, hyperlink: portalUrl };
      row.getCell("portal_link").font = { color: { argb: "FF0F766E" }, underline: true };
    }
    row.alignment = { vertical: "top", wrapText: true };
  }

  if (rows.length > 0) {
    const last = rows.length + 1;
    const totalRow = ws.addRow({ title: "TOTAL" });
    totalRow.getCell("amount").value = { formula: `SUM(K2:K${last})` };
    totalRow.font = { bold: true };
  }
  ws.getColumn("amount").numFmt = "#,##0";
  styleHeader(ws);

  // Sheet tambahan bila ada klaim komisi agar rincian per invoice/pelanggan tidak bertumpuk di satu sel.
  const commissions = rows.filter((r) => r.kind === "commission");
  if (commissions.length > 0) {
    const cs = wb.addWorksheet("Rincian komisi");
    cs.columns = [
      { header: "Nomor klaim", key: "number", width: 17 },
      { header: "Pemohon", key: "requester", width: 22 },
      { header: "Pelanggan", key: "customer", width: 24 },
      { header: "No. Invoice / PO", key: "invoice", width: 20 },
      { header: "Tgl closing", key: "closing_date", width: 13 },
      { header: "Produk", key: "product", width: 24 },
      { header: "Unit", key: "units", width: 8 },
      { header: "Total penjualan (Rp)", key: "sales_total", width: 18 },
      { header: "HPP total (Rp)", key: "hpp_total", width: 16 },
      { header: "Profit (Rp)", key: "profit", width: 16 },
      { header: "% Komisi", key: "pct", width: 11 },
      { header: "Komisi (Rp)", key: "commission", width: 16 },
      { header: "Penjualan lunas?", key: "sales_paid", width: 18 },
      { header: "Link justifikasi", key: "justification", width: 38 },
    ];
    for (const r of commissions) {
      const d = (r.data ?? {}) as Partial<CommissionData>;
      for (const l of d.lines ?? []) {
        cs.addRow({
          number: r.number,
          requester: r.requester?.full_name ?? "",
          customer: l.customer,
          invoice: l.invoice,
          closing_date: isoDateOnly(l.closing_date),
          product: l.product_name,
          units: l.units,
          sales_total: l.sales_total,
          hpp_total: l.hpp_total,
          profit: l.profit,
          pct: l.commission_pct,
          commission: l.commission,
          sales_paid: d.sales_paid ? "Sudah dikonfirmasi" : "Belum dikonfirmasi",
          justification: l.justification ?? "",
        });
      }
    }
    for (const k of ["sales_total", "hpp_total", "profit", "commission"]) cs.getColumn(k).numFmt = "#,##0";
    cs.getColumn("pct").numFmt = "0.0%";
    styleHeader(cs);
  }

  const info = wb.addWorksheet("Keterangan");
  const totalAmount = rows.reduce((sum, r) => sum + r.amount, 0);
  info.addRows([
    ["Tab status", meta.statusLabel],
    ["Filter jenis", meta.kindLabel],
    ["Kata kunci pencarian", meta.query || "-"],
    ["Jumlah pengajuan", rows.length],
    ["Total nominal (Rp)", totalAmount],
    ["Diunduh pada", meta.exportedAt],
    ["Catatan", "File ini untuk memudahkan pengecekan, rekap, dan rekonsiliasi. Persetujuan, penolakan, atau tanda transfer tetap dilakukan lewat Crustea Portal (klik kolom 'Link portal')."],
  ]);
  info.getColumn(1).width = 24;
  info.getColumn(2).width = 95;
  info.getCell("B5").numFmt = "#,##0";

  return wb;
}
