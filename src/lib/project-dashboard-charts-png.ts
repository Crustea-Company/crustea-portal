// Renderer grafik monokrom beresolusi tinggi (HTML5 Canvas -> PNG base64) untuk disematkan
// ke sheet Dashboard file Excel Realisasi Proyek. Semua warna hitam/putih/abu-abu agar elegan
// di layar maupun saat dicetak ke PDF.

import type { ProfitReport } from "@/lib/project-ledger";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

function shortMonth(ym: string): string {
  const [y, m] = ym.split("-");
  const idx = Number(m) - 1;
  return idx >= 0 && idx < 12 ? `${MONTH_NAMES[idx]} '${y.slice(2)}` : ym;
}

function shortRp(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, "")}jt`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
  return `${sign}${Math.round(abs)}`;
}

function createHiResCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(scale, scale);

  // Latar putih bersih + bingkai tipis monokrom
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#D1D5DB";
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  return { canvas, ctx };
}

function canvasToBase64(canvas: HTMLCanvasElement): string {
  const dataUrl = canvas.toDataURL("image/png");
  return dataUrl.replace(/^data:image\/png;base64,/, "");
}

// 1. Grafik Batang Bulanan: Pemasukan (hitam solid) vs Biaya Operasional (abu-abu sedang)
export function renderMonthlyChartPng(months: ProfitReport["months"]): string | null {
  if (months.length === 0) return null;
  const W = 540;
  const H = 260;
  const res = createHiResCanvas(W, H);
  if (!res) return null;
  const { canvas, ctx } = res;

  const visible = months.slice(-12); // maks 12 bulan terakhir agar label tidak bertumpuk
  const padL = 56;
  const padR = 20;
  const padT = 46;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  // Judul
  ctx.fillStyle = "#111827";
  ctx.font = "700 13px Calibri, Arial, sans-serif";
  ctx.fillText("Pemasukan vs Biaya Operasional Bulanan", 16, 22);

  // Legenda kanan atas
  ctx.font = "400 10.5px Calibri, Arial, sans-serif";
  ctx.fillStyle = "#111827";
  ctx.fillRect(W - 188, 13, 10, 10);
  ctx.fillText("Pemasukan", W - 174, 22);
  ctx.fillStyle = "#9CA3AF";
  ctx.fillRect(W - 102, 13, 10, 10);
  ctx.strokeStyle = "#4B5563";
  ctx.strokeRect(W - 102, 13, 10, 10);
  ctx.fillStyle = "#374151";
  ctx.fillText("Biaya", W - 88, 22);

  const maxVal = Math.max(1, ...visible.flatMap((m) => [m.income, m.expense])) * 1.15;

  // Garis grid horizontal
  const ticks = 4;
  ctx.font = "400 10px Calibri, Arial, sans-serif";
  for (let i = 0; i <= ticks; i++) {
    const v = (maxVal * i) / ticks;
    const y = padT + plotH - (i / ticks) * plotH;
    ctx.strokeStyle = i === 0 ? "#6B7280" : "#E5E7EB";
    ctx.lineWidth = i === 0 ? 1 : 0.75;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();

    ctx.fillStyle = "#6B7280";
    ctx.textAlign = "right";
    ctx.fillText(shortRp(v), padL - 6, y + 3.5);
  }

  // Batang per bulan
  const slotW = plotW / visible.length;
  const barW = Math.min(20, Math.max(6, slotW * 0.34));
  const gap = Math.max(2, barW * 0.2);

  visible.forEach((m, i) => {
    const cx = padL + slotW * i + slotW / 2;
    const incH = (m.income / maxVal) * plotH;
    const expH = (m.expense / maxVal) * plotH;

    // Pemasukan (hitam solid)
    ctx.fillStyle = "#111827";
    ctx.fillRect(cx - barW - gap / 2, padT + plotH - incH, barW, incH);

    // Biaya (abu-abu + garis tepi gelap)
    ctx.fillStyle = "#9CA3AF";
    ctx.fillRect(cx + gap / 2, padT + plotH - expH, barW, expH);
    ctx.strokeStyle = "#4B5563";
    ctx.lineWidth = 0.75;
    ctx.strokeRect(cx + gap / 2, padT + plotH - expH, barW, expH);

    // Label bulan
    ctx.fillStyle = "#374151";
    ctx.textAlign = "center";
    ctx.font = "400 9.5px Calibri, Arial, sans-serif";
    ctx.fillText(shortMonth(m.month), cx, H - 16);
  });

  return canvasToBase64(canvas);
}

// 2. Grafik Tren Saldo Kas Kumulatif (garis hitam tegas + arsiran abu lembut)
export function renderCashChartPng(cashByDate: ProfitReport["cashByDate"]): string | null {
  if (cashByDate.length < 2) return null;
  const W = 540;
  const H = 260;
  const res = createHiResCanvas(W, H);
  if (!res) return null;
  const { canvas, ctx } = res;

  const padL = 58;
  const padR = 24;
  const padT = 44;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  ctx.fillStyle = "#111827";
  ctx.font = "700 13px Calibri, Arial, sans-serif";
  ctx.fillText("Tren Saldo Kas Kumulatif (Transaksi Lunas)", 16, 22);

  const vals = cashByDate.map((p) => p.cash);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(0, ...vals);
  const span = Math.max(1, maxVal - minVal) * 1.1;
  const yMin = minVal < 0 ? minVal - span * 0.05 : 0;
  const yMax = yMin + span;
  const toX = (i: number) => padL + (i / (cashByDate.length - 1)) * plotW;
  const toY = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  // Grid horizontal
  const ticks = 4;
  ctx.font = "400 10px Calibri, Arial, sans-serif";
  for (let i = 0; i <= ticks; i++) {
    const v = yMin + ((yMax - yMin) * i) / ticks;
    const y = toY(v);
    ctx.strokeStyle = "#E5E7EB";
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();

    ctx.fillStyle = "#6B7280";
    ctx.textAlign = "right";
    ctx.fillText(shortRp(v), padL - 6, y + 3.5);
  }

  // Garis nol putus-putus
  const zeroY = toY(0);
  ctx.strokeStyle = "#6B7280";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(padL, zeroY);
  ctx.lineTo(W - padR, zeroY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Arsiran area di bawah garis
  ctx.beginPath();
  cashByDate.forEach((p, i) => {
    const x = toX(i);
    const y = toY(p.cash);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(toX(cashByDate.length - 1), zeroY);
  ctx.lineTo(toX(0), zeroY);
  ctx.closePath();
  ctx.fillStyle = "rgba(17, 24, 39, 0.08)";
  ctx.fill();

  // Garis saldo kas
  ctx.beginPath();
  cashByDate.forEach((p, i) => {
    const x = toX(i);
    const y = toY(p.cash);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Titik akhir + label saldo terbaru
  const last = cashByDate[cashByDate.length - 1];
  const lx = toX(cashByDate.length - 1);
  const ly = toY(last.cash);
  ctx.fillStyle = "#111827";
  ctx.beginPath();
  ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = "700 10px Calibri, Arial, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`Akhir: Rp ${shortRp(last.cash)}`, W - padR, 22);

  // Label tanggal awal, tengah, akhir
  ctx.fillStyle = "#374151";
  ctx.font = "400 9.5px Calibri, Arial, sans-serif";
  const labelIdxs = cashByDate.length >= 3 ? [0, Math.floor(cashByDate.length / 2), cashByDate.length - 1] : [0, cashByDate.length - 1];
  labelIdxs.forEach((idx, pos) => {
    ctx.textAlign = pos === 0 ? "left" : pos === labelIdxs.length - 1 ? "right" : "center";
    ctx.fillText(cashByDate[idx].date.slice(0, 10), toX(idx), H - 15);
  });

  return canvasToBase64(canvas);
}

// 3. Grafik Batang Horizontal: Komposisi Biaya Operasional (Top 6 kategori, gradasi monokrom)
export function renderExpenseBreakdownPng(expenseByCategory: ProfitReport["expenseByCategory"]): string | null {
  if (expenseByCategory.length === 0) return null;
  const W = 540;
  const H = 260;
  const res = createHiResCanvas(W, H);
  if (!res) return null;
  const { canvas, ctx } = res;

  ctx.fillStyle = "#111827";
  ctx.font = "700 13px Calibri, Arial, sans-serif";
  ctx.fillText("Komposisi Biaya Operasional", 16, 22);

  const total = expenseByCategory.reduce((s, e) => s + e.amount, 0) || 1;
  const top = expenseByCategory.slice(0, 6);
  const shades = ["#111827", "#374151", "#4B5563", "#6B7280", "#9CA3AF", "#D1D5DB"];
  const maxVal = Math.max(1, ...top.map((e) => e.amount));

  const padL = 135;
  const padR = 95;
  const padT = 44;
  const rowH = Math.min(32, (H - padT - 18) / top.length);
  const barWMax = W - padL - padR;

  top.forEach((item, i) => {
    const y = padT + i * rowH;
    const barH = Math.min(18, rowH * 0.6);
    const barW = Math.max(2, (item.amount / maxVal) * barWMax);

    ctx.fillStyle = "#111827";
    ctx.font = "400 10.5px Calibri, Arial, sans-serif";
    ctx.textAlign = "right";
    const name = item.category.length > 20 ? `${item.category.slice(0, 19)}…` : item.category;
    ctx.fillText(name, padL - 10, y + barH * 0.78);

    ctx.fillStyle = shades[i % shades.length];
    ctx.fillRect(padL, y, barW, barH);

    const pct = ((item.amount / total) * 100).toFixed(1);
    ctx.fillStyle = "#374151";
    ctx.font = "700 10px Calibri, Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`Rp ${shortRp(item.amount)} (${pct}%)`, padL + barW + 8, y + barH * 0.78);
  });

  return canvasToBase64(canvas);
}

// Ambil gambar PNG publik (mis. /brand/crustea-logo.png) sebagai base64 untuk disematkan ke Excel.
export async function fetchPublicPngBase64(path: string): Promise<string | null> {
  try {
    const res = await fetch(path);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  } catch {
    return null;
  }
}
