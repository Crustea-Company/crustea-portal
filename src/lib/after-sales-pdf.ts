// Generator PDF A4 di browser (memakai jspdf) untuk dokumen After Sales:
// 1. Work Order (WO) Servis / Perbaikan
// 2. Penawaran Biaya Servis (dengan klausul Non-PKP PT Eco Karya Teknologi)
// 3. Berita Acara (BA) Perbaikan & Serah Terima
// Gaya: Hitam-putih resmi (garis, tabel, teks, & kop surat grayscale) memakai Kop Surat resmi Nov 2026
// dan font sans-serif standar PDF (helvetica -> dirender sebagai Arial di viewer Windows/Chrome/Adobe).

import { formatDate, formatNumber, todayJakarta } from "@/lib/format";
import {
  TICKET_PRIORITIES,
  TICKET_SLA_CATEGORIES,
  WARRANTY_DECISIONS,
  sumServiceQuoteItems,
  ticketCustomerLabel,
  type AfterSalesTicket,
  type ServiceQuoteItem,
} from "@/lib/after-sales";
import type { AssetComponentSwap } from "@/lib/asset-iot";

const COMPANY = {
  name: "PT Eco Karya Teknologi",
  contactLine: "info@crustea.id | (+62) 82140773592 | crustea.id",
  address: "Jl. Sanggung Timur 1 No. 242, Jatingaleh, Candisari, Kota Semarang, 50254",
  tagline: "Advancing The Future of Sustainable Aquaculture",
};

const KOP_SURAT_URL = "/brand/kop-surat.png";

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;

function cleanText(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\n]/g, "")
    .trim();
}

function safeFileSlug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

// Muat Kop Surat resmi (/brand/kop-surat.png) lalu ubah menjadi hitam-putih (grayscale) agar seluruh PDF konsisten B&W.
async function loadGrayscaleKopSurat(): Promise<{ dataUrl: string; aspect: number } | null> {
  if (typeof window === "undefined") return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal memuat kop surat"));
      el.src = KOP_SURAT_URL;
    });
    const w = img.naturalWidth || 1600;
    const h = img.naturalHeight || 160;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = gray;
      d[i + 1] = gray;
      d[i + 2] = gray;
    }
    ctx.putImageData(imgData, 0, 0);
    return { dataUrl: canvas.toDataURL("image/png"), aspect: h / w };
  } catch {
    return null;
  }
}

type JsPdfInstance = InstanceType<typeof import("jspdf").jsPDF>;

async function drawHeader(pdf: JsPdfInstance, title: string, docNumber: string, dateStr: string): Promise<number> {
  const L = 14;
  const R = 196;
  const W = R - L;
  let y = 10;

  const kop = await loadGrayscaleKopSurat();
  if (kop) {
    const imgH = Math.min(26, Math.max(14, W * kop.aspect));
    pdf.addImage(kop.dataUrl, "PNG", L, y, W, imgH);
    y += imgH + 4;
  } else {
    // Fallback kop teks hitam putih persis sesuai Kop Surat resmi Nov 2026
    pdf.setFont("helvetica", "bold").setFontSize(12).setTextColor(0, 0, 0);
    pdf.text(COMPANY.name, R, y + 4, { align: "right" });
    pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(0, 0, 0);
    pdf.text(COMPANY.contactLine, R, y + 8.5, { align: "right" });
    pdf.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(0, 0, 0);
    pdf.text(COMPANY.address, R, y + 12.8, { align: "right" });
    pdf.setFont("helvetica", "italic").setFontSize(8).setTextColor(0, 0, 0);
    pdf.text(COMPANY.tagline, 105, y + 17, { align: "center" });
    y += 19.5;
  }

  // Garis pemisah hitam putih di bawah kop
  pdf.setDrawColor(0, 0, 0).setLineWidth(0.5).line(L, y, R, y);
  y += 6.5;

  // Judul dokumen rata tengah + nomor & tanggal
  pdf.setFont("helvetica", "bold").setFontSize(12).setTextColor(0, 0, 0);
  pdf.text(title, 105, y, { align: "center" });
  y += 5;
  pdf.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(0, 0, 0);
  pdf.text(`No. Dokumen: ${docNumber}   |   Tanggal: ${dateStr}`, 105, y, { align: "center" });
  y += 3.5;
  pdf.setDrawColor(0, 0, 0).setLineWidth(0.25).line(L, y, R, y);
  return y + 5.5;
}

function drawKeyValueGrid(
  pdf: JsPdfInstance,
  yStart: number,
  rows: [string, string][],
): number {
  const L = 14;
  const R = 196;
  let y = yStart;
  pdf.setFontSize(9.5).setTextColor(0, 0, 0);
  for (const [label, rawVal] of rows) {
    if (y > 265) {
      pdf.addPage();
      y = 20;
    }
    const val = cleanText(rawVal) || "-";
    pdf.setFont("helvetica", "bold");
    pdf.text(label, L, y);
    pdf.setFont("helvetica", "normal");
    pdf.text(":", L + 44, y);
    const wrapped = pdf.splitTextToSize(val, R - (L + 47));
    pdf.text(wrapped, L + 47, y);
    y += Math.max(5.2, wrapped.length * 4.6 + 0.8);
  }
  return y;
}

function drawBoxSection(pdf: JsPdfInstance, yStart: number, heading: string, bodyText: string): number {
  const L = 14;
  const R = 196;
  let y = yStart;
  if (y > 250) {
    pdf.addPage();
    y = 20;
  }
  pdf.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(0, 0, 0);
  pdf.text(heading, L, y);
  y += 2;
  const cleaned = cleanText(bodyText) || "-";
  pdf.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(0, 0, 0);
  const lines = pdf.splitTextToSize(cleaned, R - L - 6);
  const boxH = Math.max(12, lines.length * 4.6 + 5);
  if (y + boxH > 275) {
    pdf.addPage();
    y = 20;
  }
  pdf.setDrawColor(0, 0, 0).setLineWidth(0.25);
  pdf.rect(L, y, R - L, boxH, "S");
  pdf.text(lines, L + 3, y + 5);
  return y + boxH + 4.5;
}

function drawSignatures(pdf: JsPdfInstance, yStart: number, parties: { role: string; name?: string }[]) {
  const L = 14;
  const R = 196;
  let y = yStart;
  if (y > 240) {
    pdf.addPage();
    y = 24;
  }
  const colW = (R - L) / parties.length;
  pdf.setFontSize(9.5).setTextColor(0, 0, 0);
  parties.forEach((p, idx) => {
    const cx = L + colW * idx + colW / 2;
    pdf.setFont("helvetica", "bold");
    pdf.text(p.role, cx, y, { align: "center" });
    pdf.setDrawColor(0, 0, 0).setLineWidth(0.25).line(cx - 24, y + 22, cx + 24, y + 22);
    pdf.setFont("helvetica", "normal").setFontSize(9);
    pdf.text(cleanText(p.name) || "( ............................ )", cx, y + 26.5, { align: "center" });
  });
}

export type PdfOutputMode = "preview" | "download";

function outputPdf(pdf: import("jspdf").jsPDF, filename: string, mode: PdfOutputMode = "download") {
  if (mode === "preview" && typeof window !== "undefined") {
    const blobUrl = pdf.output("bloburl");
    const opened = window.open(String(blobUrl), "_blank", "noopener,noreferrer");
    if (opened) return;
  }
  pdf.save(filename);
}

// 1. Cetak PDF Work Order (WO) Servis / Perbaikan
export async function downloadWorkOrderPdf(
  ticket: AfterSalesTicket,
  printedBy: string,
  mode: PdfOutputMode = "download",
) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const today = todayJakarta();
  const docNo = ticket.wo_number?.trim() || `WO-${ticket.number}`;
  let y = await drawHeader(pdf, "WORK ORDER SERVIS / PERBAIKAN", docNo, formatDate(today));

  const customer = ticketCustomerLabel(ticket);
  const location = ticket.asset?.location || ticket.lead?.location || "-";
  const contact = ticket.lead?.contact || "-";
  const assetText = ticket.asset
    ? [ticket.asset.code, ticket.asset.name].filter(Boolean).join(" - ")
    : "-";

  y = drawKeyValueGrid(pdf, y, [
    ["Nomor Tiket", `${ticket.number} (${TICKET_PRIORITIES[ticket.priority].label})`],
    ["Nomor Work Order", docNo],
    ["Vendor / Pelaksana", ticket.vendor_name || ticket.assignee?.full_name || "Tim Teknis Crustea / Vendor"],
    ["Pelanggan", customer],
    ["Kontak Pelanggan", contact],
    ["Lokasi Pemasangan", location],
    ["ID Unit (QR Label)", ticket.asset?.device_uid || "-"],
    ["Perangkat / Aset", assetText],
    ["IMEI / Serial", ticket.asset?.imei || "-"],
    ["Status Garansi", `${WARRANTY_DECISIONS[ticket.warranty_decision].label}${ticket.warranty_reason ? ` (${ticket.warranty_reason})` : ""}`],
    ["Kategori & Target SLA", `${TICKET_SLA_CATEGORIES[ticket.sla_category].label}${ticket.sla_due_on ? ` · Jatuh tempo ${formatDate(ticket.sla_due_on)}` : ""}`],
  ]);

  y += 2.5;
  y = drawBoxSection(
    pdf,
    y,
    "1. Ringkasan Keluhan & Gejala di Lapangan",
    `${ticket.title}${ticket.symptoms ? `\n\n${ticket.symptoms}` : ""}`,
  );

  y = drawBoxSection(
    pdf,
    y,
    "2. Instruksi Kerja & Pemeriksaan",
    "Lakukan pemeriksaan menyeluruh pada unit terkait, dokumentasikan foto sebelum & sesudah perbaikan, catat nomor seri komponen jika ada penggantian, dan lengkapi Berita Acara (BA) perbaikan.",
  );

  y = drawBoxSection(
    pdf,
    y,
    "3. Catatan Lapangan / Diagnosa Teknisi",
    ticket.root_cause
      ? `Diagnosa/Penyebab: ${ticket.root_cause}\nTindakan: ${ticket.resolution || "-"}`
      : "\n\n",
  );

  drawSignatures(pdf, y + 4, [
    { role: "Diterbitkan oleh (Crustea)", name: printedBy },
    { role: "Pelaksana / Vendor (HSP)", name: ticket.vendor_name || undefined },
    { role: "Mengetahui Pelanggan", name: customer },
  ]);

  outputPdf(pdf, `WO-${safeFileSlug(docNo)}-${safeFileSlug(customer)}.pdf`, mode);
}

// 2. Cetak PDF Penawaran Biaya Servis (wajib klausul Non-PKP, hitam-putih)
export async function downloadServiceQuotePdf(
  ticket: AfterSalesTicket,
  opts: {
    items?: ServiceQuoteItem[];
    notes?: string;
    mode?: PdfOutputMode;
    printedBy: string;
  },
) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const today = todayJakarta();
  const docNo = `QUO-SRV-${ticket.number}`;
  const customer = ticketCustomerLabel(ticket);
  const L = 14;
  const R = 196;

  let y = await drawHeader(pdf, "PENAWARAN BIAYA SERVIS", docNo, formatDate(today));
  y = drawKeyValueGrid(pdf, y, [
    ["Kepada Yth.", customer],
    ["Lokasi", ticket.asset?.location || ticket.lead?.location || "-"],
    ["Referensi Tiket / WO", [ticket.number, ticket.wo_number].filter(Boolean).join(" / ")],
    ["ID Unit (QR Label)", ticket.asset?.device_uid || "-"],
    ["Perangkat", ticket.asset ? [ticket.asset.code, ticket.asset.name].filter(Boolean).join(" - ") : "-"],
    ["Status Garansi", `${WARRANTY_DECISIONS[ticket.warranty_decision].label}${ticket.warranty_reason ? ` — ${ticket.warranty_reason}` : ""}`],
    ["Vendor Pelaksana", ticket.vendor_name || "Tim Teknis Crustea / Mitra"],
  ]);

  y += 2.5;
  pdf.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(0, 0, 0);
  pdf.text("Rincian Biaya Servis & Suku Cadang", L, y);
  y += 2.5;

  const items: ServiceQuoteItem[] =
    opts.items && opts.items.length > 0
      ? opts.items
      : ticket.service_quote_items.length > 0
        ? ticket.service_quote_items
        : [
            {
              description: `Jasa perbaikan / servis: ${ticket.title}`,
              qty: 1,
              unit: "paket",
              unit_price: ticket.service_quote_amount ?? 0,
            },
          ];

  // Header tabel hitam-putih
  pdf.setDrawColor(0, 0, 0).setLineWidth(0.3).rect(L, y, R - L, 7, "S");
  pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(0, 0, 0);
  pdf.text("No", L + 2, y + 4.8);
  pdf.text("Uraian Pekerjaan / Suku Cadang", L + 11, y + 4.8);
  pdf.text("Qty", L + 116, y + 4.8, { align: "right" });
  pdf.text("Harga Satuan", L + 148, y + 4.8, { align: "right" });
  pdf.text("Subtotal", R - 2, y + 4.8, { align: "right" });
  y += 7;

  pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(0, 0, 0);
  items.forEach((it, idx) => {
    const descLines = pdf.splitTextToSize(cleanText(it.description) || "Biaya servis", 96);
    const rowH = Math.max(7, descLines.length * 4.5 + 2.5);
    if (y + rowH > 255) {
      pdf.addPage();
      y = 20;
    }
    pdf.setDrawColor(0, 0, 0).setLineWidth(0.2).rect(L, y, R - L, rowH, "S");
    pdf.text(String(idx + 1), L + 2, y + 4.8);
    pdf.text(descLines, L + 11, y + 4.8);
    pdf.text(`${it.qty} ${cleanText(it.unit)}`, L + 116, y + 4.8, { align: "right" });
    pdf.text(rp(it.unit_price), L + 148, y + 4.8, { align: "right" });
    pdf.text(rp(it.qty * it.unit_price), R - 2, y + 4.8, { align: "right" });
    y += rowH;
  });

  const total = sumServiceQuoteItems(items);
  pdf.setDrawColor(0, 0, 0).setLineWidth(0.3).rect(L, y, R - L, 8, "S");
  pdf.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(0, 0, 0);
  pdf.text("TOTAL BIAYA SERVIS", L + 11, y + 5.3);
  pdf.text(rp(total), R - 2, y + 5.3, { align: "right" });
  y += 12.5;

  // Klausul Non-PKP + Ketentuan SLA
  const terms = [
    "1. Status Pajak (Non-PKP): PT Eco Karya Teknologi (Crustea Indonesia) berstatus Non-PKP (Usaha Mikro), sehingga harga penawaran di atas bersifat final dan tidak dikenakan/memungut PPN.",
    `2. SLA Pengerjaan: Target penyelesaian maksimal ${TICKET_SLA_CATEGORIES[ticket.sla_category].days} hari kalender (${TICKET_SLA_CATEGORIES[ticket.sla_category].shortLabel}) dihitung sejak pembayaran biaya servis diterima & dikonfirmasi.`,
    "3. Masa berlaku penawaran: 14 (empat belas) hari kalender sejak tanggal terbit.",
    opts.notes ? `4. Catatan tambahan: ${opts.notes}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  y = drawBoxSection(pdf, y, "Syarat, Ketentuan & Klausul Non-PKP", terms);

  drawSignatures(pdf, y + 4, [
    { role: "Hormat kami, PT Eco Karya Teknologi", name: opts.printedBy },
    { role: "Disetujui oleh Pelanggan", name: customer },
  ]);

  outputPdf(pdf, `Penawaran-Servis-${safeFileSlug(ticket.number)}-${safeFileSlug(customer)}.pdf`, opts.mode ?? "download");
}

// 3. Cetak PDF Berita Acara (BA) Perbaikan & Serah Terima (hitam-putih, komponen khusus tiket ini)
export async function downloadRepairBaPdf(
  ticket: AfterSalesTicket,
  opts: { swaps?: AssetComponentSwap[]; printedBy: string; mode?: PdfOutputMode },
) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const today = todayJakarta();
  const docNo = `BA-${ticket.number}`;
  const customer = ticketCustomerLabel(ticket);
  const L = 14;
  const R = 196;

  let y = await drawHeader(pdf, "BERITA ACARA PERBAIKAN", docNo, formatDate(today));

  y = drawKeyValueGrid(pdf, y, [
    ["Nomor Tiket / WO", [ticket.number, ticket.wo_number].filter(Boolean).join(" / ")],
    ["Pelanggan", customer],
    ["Lokasi", ticket.asset?.location || ticket.lead?.location || "-"],
    ["ID Unit (QR Label)", ticket.asset?.device_uid || "-"],
    ["Perangkat / Aset", ticket.asset ? [ticket.asset.code, ticket.asset.name].filter(Boolean).join(" - ") : "-"],
    ["IMEI / Serial", ticket.asset?.imei || "-"],
    ["Vendor / Teknisi", ticket.vendor_name || ticket.assignee?.full_name || "Tim Teknis Crustea"],
    ["Status Garansi", WARRANTY_DECISIONS[ticket.warranty_decision].label],
    ["Tanggal Selesai / BA", formatDate(today)],
  ]);

  y += 2.5;
  y = drawBoxSection(
    pdf,
    y,
    "1. Keluhan yang Dilaporkan",
    `${ticket.title}${ticket.symptoms ? `\n${ticket.symptoms}` : ""}`,
  );
  y = drawBoxSection(
    pdf,
    y,
    "2. Hasil Diagnosa / Penyebab Kerusakan",
    ticket.root_cause || "Belum diisi.",
  );
  y = drawBoxSection(
    pdf,
    y,
    "3. Tindakan Perbaikan & Uji Fungsi",
    ticket.resolution || "Belum diisi.",
  );

  const swaps = opts.swaps ?? [];
  if (swaps.length > 0) {
    if (y > 235) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(0, 0, 0);
    pdf.text("4. Daftar Penggantian Komponen / Suku Cadang (Tiket Ini)", L, y);
    y += 2.5;
    pdf.setDrawColor(0, 0, 0).setLineWidth(0.3).rect(L, y, R - L, 6.5, "S");
    pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(0, 0, 0);
    pdf.text("Tanggal", L + 2, y + 4.5);
    pdf.text("Komponen", L + 28, y + 4.5);
    pdf.text("SN Lama", L + 86, y + 4.5);
    pdf.text("SN Baru", L + 132, y + 4.5);
    y += 6.5;
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(0, 0, 0);
    for (const sw of swaps) {
      pdf.setDrawColor(0, 0, 0).setLineWidth(0.2).rect(L, y, R - L, 6, "S");
      pdf.text(formatDate(sw.swapped_on), L + 2, y + 4.2);
      pdf.text(cleanText(sw.component_name).slice(0, 32), L + 28, y + 4.2);
      pdf.text(cleanText(sw.old_serial || "-").slice(0, 24), L + 86, y + 4.2);
      pdf.text(cleanText(sw.new_serial || "-").slice(0, 28), L + 132, y + 4.2);
      y += 6;
    }
    y += 4;
  }

  pdf.setFont("helvetica", "italic").setFontSize(9).setTextColor(0, 0, 0);
  const statement = pdf.splitTextToSize(
    "Dengan ditandatanganinya Berita Acara ini, para pihak menyatakan bahwa pekerjaan perbaikan telah dilaksanakan dan perangkat telah dilakukan uji fungsi bersama.",
    R - L,
  );
  pdf.text(statement, L, y);
  y += statement.length * 4.5 + 6;

  drawSignatures(pdf, y, [
    { role: "PT Eco Karya Teknologi", name: opts.printedBy },
    { role: "Teknisi / Vendor (HSP)", name: ticket.vendor_name || ticket.assignee?.full_name || undefined },
    { role: "Pelanggan / Penerima", name: customer },
  ]);

  outputPdf(pdf, `BA-Perbaikan-${safeFileSlug(ticket.number)}-${safeFileSlug(customer)}.pdf`, opts.mode ?? "download");
}
