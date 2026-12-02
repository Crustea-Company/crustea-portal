// Slip gaji PDF, dibuat di browser (jspdf + qrcode dimuat saat tombol dipakai). File tidak disimpan di server.
// Tata letak mengikuti slip lama Crustea (Penghasilan | Potongan, Penyesuaian, Take Home Pay).
// Tanpa tanda tangan basah: slip TERBIT memuat kode verifikasi + QR ke /verifikasi-slip (migrasi 040).
// Slip yang belum terbit dicetak sebagai DRAF (tidak berlaku).
import { formatNumber } from "@/lib/format";
import { formatHours } from "@/lib/ats";
import type { SlipData } from "@/lib/payroll";

export const COMPANY = {
  name: "PT Eco Karya Teknologi (Crustea Indonesia)",
  address: ["Jl. Sanggung Timur 1 No. 242, Kelurahan Jatingaleh,", "Kecamatan Candisari, Kota Semarang, 50254"],
  npwp: "0404 6659 7860 4000",
  city: "Semarang",
};

export type SlipItem = { data: SlipData; verifyCode?: string | null; publishedAt?: string | null };

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://internal.crustea.id").replace(/\/$/, "");
const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${formatNumber(Math.abs(Math.round(n)))}`;
const percent = (r: number) =>
  `${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(r * 100)}%`;
const longDate = (iso: string) =>
  new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(
    new Date(iso),
  );
const monthLabel = (periodMonth: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${periodMonth}T00:00:00Z`),
  );

// "K7QM4TZP9WRA" -> "K7QM-4TZP-9WRA"
export const formatSlipCode = (code: string) => code.replace(/(.{4})(?=.)/g, "$1-");
export const verifyUrl = (code: string) => `${SITE_URL}/verifikasi-slip?kode=${formatSlipCode(code)}`;

export function slipFileName(items: SlipItem[]): string {
  const period = items[0]?.data.period_month.slice(0, 7) ?? "periode";
  if (items.length !== 1) return `slip-gaji-${period}-semua.pdf`;
  const who = items[0].data.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `slip-gaji-${period}-${who}${items[0].verifyCode ? "" : "-draf"}.pdf`;
}

export async function downloadSlips(items: SlipItem[]) {
  if (items.length === 0) return;
  const [{ jsPDF }, QRCode] = await Promise.all([import("jspdf"), import("qrcode")]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" });

  const L = 12; // kiri
  const R = 198; // kanan
  const MID = 111; // batas kolom Penghasilan | Potongan
  const R2 = MID + 2; // awal kolom Potongan
  const BLACK: [number, number, number] = [0, 0, 0];
  const MUTED: [number, number, number] = [90, 90, 90];
  const lh = 6.2; // jarak baris

  const set = (style: "normal" | "bold" | "italic", size = 10.5, color = BLACK) => {
    pdf.setFont("helvetica", style).setFontSize(size).setTextColor(...color);
  };
  const rule = (x1: number, x2: number, y: number) => {
    pdf.setDrawColor(0, 0, 0).setLineWidth(0.3).line(x1, y, x2, y);
  };

  for (const [i, item] of items.entries()) {
    const s = item.data;
    const official = Boolean(item.verifyCode);
    if (i > 0) pdf.addPage();

    if (!official) {
      set("bold", 90, [230, 230, 230]);
      pdf.text("DRAF", 105, 175, { align: "center", angle: 35 });
    }

    // ---------- Kop ----------
    let y = 16;
    set("bold");
    pdf.text("Slip Gaji", L, y);
    pdf.text(COMPANY.name, L, y + lh);
    set("normal");
    pdf.text(COMPANY.address, L, y + 2 * lh);
    pdf.text(`NPWP: ${COMPANY.npwp}`, L, y + 4 * lh);
    set("normal");
    pdf.text("Bulan", R2, y);
    set("bold");
    pdf.text(monthLabel(s.period_month), 158, y);
    pdf.text(official ? "Dokumen bersifat rahasia" : "DRAF - belum diterbitkan", R2, y + lh);

    // ---------- Identitas ----------
    y += 7 * lh;
    const ident: [string, string][] = [
      ["Nama Karyawan", s.name],
      ["Jabatan", s.job_title || "-"],
      ["Departemen", s.dept_name || s.dept],
    ];
    for (const [k, v] of ident) {
      set("normal");
      pdf.text(k, L, y);
      pdf.text(v, 70, y);
      y += lh;
    }

    // ---------- Tabel ----------
    y += 3;
    rule(L - 1, R + 1, y);
    y += 4.5;
    set("bold");
    pdf.text("Penghasilan", L, y);
    pdf.text("Jumlah", MID, y, { align: "right" });
    pdf.text("Potongan", R2, y);
    pdf.text("Jumlah", R, y, { align: "right" });
    y += 1.8;
    rule(L - 1, R + 1, y);
    const top = y + 4.8;

    // Kolom kiri: gaji pokok, % ATS (maks. 100%), gaji sesuai ATS
    let yl = top;
    const left = (label: string, value: string, opts: { muted?: boolean } = {}) => {
      set("normal", 10.5, opts.muted ? MUTED : BLACK);
      pdf.text(label, L, yl);
      set("normal");
      pdf.text(value, MID, yl, { align: "right" });
      yl += lh;
    };
    left("Gaji Pokok", rupiah(s.salary));
    // "% Assignment Tracking System (ATS)" dengan bagian tengah miring
    set("normal");
    pdf.text("% ", L, yl);
    let x = L + pdf.getTextWidth("% ");
    set("italic");
    pdf.text("Assignment Tracking System", x, yl);
    x += pdf.getTextWidth("Assignment Tracking System") + 1.4; // jspdf membuang spasi di awal teks
    set("normal");
    pdf.text("(ATS)", x, yl);
    pdf.text(percent(s.achievement), MID, yl, { align: "right" });
    yl += lh;
    if (s.ats === "noats") {
      left("Tidak wajib ATS (dibayar penuh)", "", { muted: true });
    } else if (s.total_hours !== null) {
      left("Jam kerja tercatat", `${formatHours(s.total_hours * 60)} / ${formatNumber(s.expected_hours)} jam`, {
        muted: true,
      });
    }
    left("", rupiah(s.paid));

    // Penyesuaian (tambahan)
    yl += lh - 1;
    set("bold");
    pdf.text("Penyesuaian", L, yl);
    yl += 1.8;
    rule(L - 1, MID + 1, yl);
    yl += 4.8;
    const additions = s.adjustments.filter((a) => a.kind === "addition");
    if (additions.length === 0) left("-", "");
    for (const a of additions) left(a.label, rupiah(a.amount));

    // Kolom kanan: potongan
    let yr = top;
    const deductions = s.adjustments.filter((a) => a.kind === "deduction");
    if (deductions.length === 0) {
      set("normal", 10.5, MUTED);
      pdf.text("Tidak ada potongan", R2, yr);
      yr += lh;
    }
    for (const a of deductions) {
      set("normal");
      const label = pdf.splitTextToSize(a.label, R - R2 - 30) as string[];
      pdf.text(label, R2, yr);
      pdf.text(rupiah(a.amount), R, yr, { align: "right" });
      yr += lh * label.length;
    }

    // Total
    y = Math.max(yl, yr) + 6;
    rule(L - 1, R + 1, y);
    y += 6;
    set("bold");
    pdf.text("Total Penghasilan", L, y);
    pdf.text(rupiah(s.paid + s.additions), MID, y, { align: "right" });
    pdf.text("Total Potongan", R2, y);
    pdf.text(rupiah(s.deductions), R, y, { align: "right" });
    y += 6;
    rule(L - 1, MID + 1, y);
    y += 6;
    pdf.text("Take Home Pay", L, y);
    pdf.text(rupiah(s.net), MID, y, { align: "right" });

    // ---------- Verifikasi (kiri) & tanggal terbit (kanan); tanpa kolom tanda tangan ----------
    y += 18;
    const SMALL = 9;
    const smallLine = 4.2; // jarak baris teks kecil (mm)
    if (official && item.verifyCode) {
      const url = verifyUrl(item.verifyCode);
      const qr = await QRCode.toDataURL(url, { margin: 0, width: 300, errorCorrectionLevel: "M" });
      const qrSize = 26;
      pdf.addImage(qr, "PNG", L, y - 3.5, qrSize, qrSize);
      const tx = L + qrSize + 5;
      set("normal", SMALL, MUTED);
      const desc = pdf.splitTextToSize(
        "Diterbitkan secara elektronik melalui Crustea Portal. Untuk memeriksa keaslian, pindai QR atau buka:",
        MID - tx,
      ) as string[];
      desc.forEach((line, n) => pdf.text(line, tx, y + n * smallLine));
      let ty = y + desc.length * smallLine + 1;
      set("normal", SMALL);
      pdf.text(`${SITE_URL.replace(/^https?:\/\//, "")}/verifikasi-slip`, tx, ty);
      ty += smallLine + 1;
      set("bold", SMALL + 0.5);
      pdf.text(`Kode: ${formatSlipCode(item.verifyCode)}`, tx, ty);
    } else {
      set("bold", SMALL + 0.5, [180, 0, 0]);
      pdf.text("DRAF - belum diterbitkan", L, y);
      set("normal", SMALL, MUTED);
      const desc = pdf.splitTextToSize(
        "Bukan slip gaji resmi dan tidak bisa diverifikasi. Slip resmi tersedia setelah diterbitkan admin.",
        MID - L,
      ) as string[];
      desc.forEach((line, n) => pdf.text(line, L, y + (n + 1) * smallLine + 0.5));
    }

    set("normal", 10.5, MUTED);
    pdf.text("Tanggal terbit", R2, y);
    set("normal");
    pdf.text(
      official && item.publishedAt
        ? `${COMPANY.city}, ${longDate(item.publishedAt)}`
        : `${COMPANY.city}, - (belum terbit)`,
      R2,
      y + lh,
    );
  }

  pdf.save(slipFileName(items));
}
