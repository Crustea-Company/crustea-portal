// Parser murni untuk blok visual interaktif di dalam isi prosedur (body Markdown).
// Sintaks dirancang sederhana agar mudah diisi oleh pengguna non-teknis (Admin, CEO, tim CA)
// maupun lewat tombol "Sisipkan Blok Visual" di Editor Prosedur.

export type FlowStep = {
  title: string;
  pics: string[];
  sla: string;
  status: "berlaku" | "usulan" | null;
  output: string;
  body: string;
};

export type FlowBlock = {
  type: "flow";
  title: string;
  rule: string;
  steps: FlowStep[];
};

export type TabItem = {
  label: string;
  body: string;
};

export type TabsBlock = {
  type: "tabs";
  title: string;
  items: TabItem[];
};

export type CardColor = "merah" | "kuning" | "biru" | "hijau" | "abu";

export type VisualCard = {
  color: CardColor;
  badge: string;
  title: string;
  pics: string[];
  sla: string;
  body: string;
};

export type CardsBlock = {
  type: "cards";
  title: string;
  items: VisualCard[];
};

export type ChecklistBlock = {
  type: "checklist";
  title: string;
  note: string;
  items: string[];
};

export type InternalNoteBlock = {
  type: "internal";
  title: string;
  body: string;
};

export type MarkdownSegment = {
  type: "markdown";
  content: string;
};

export type ProcedureSegment =
  | MarkdownSegment
  | FlowBlock
  | TabsBlock
  | CardsBlock
  | ChecklistBlock
  | InternalNoteBlock;

const VISUAL_BLOCK_TYPES = new Set([
  "crustea-flow",
  "crustea-tabs",
  "crustea-cards",
  "crustea-checklist",
  "crustea-internal",
]);

function splitList(raw: string): string[] {
  return raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeColor(raw: string): CardColor {
  const v = raw.trim().toLowerCase();
  if (v === "merah" || v === "red" || v === "kritis" || v === "p1") return "merah";
  if (v === "kuning" || v === "amber" || v === "penting" || v === "p2") return "kuning";
  if (v === "biru" || v === "blue" || v === "umum" || v === "p3") return "biru";
  if (v === "hijau" || v === "green" || v === "brand" || v === "teal") return "hijau";
  return "abu";
}

function normalizeStatus(raw: string): "berlaku" | "usulan" | null {
  const v = raw.trim().toLowerCase();
  if (v === "berlaku" || v === "resmi" || v === "aktif") return "berlaku";
  if (v === "usulan" || v === "draf" || v === "draft") return "usulan";
  return null;
}

// Memecah section yang dipisahkan baris "---" di dalam satu blok visual.
function splitSections(raw: string): string[] {
  const sections: string[] = [];
  let current: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim() === "---") {
      sections.push(current.join("\n").trim());
      current = [];
    } else {
      current.push(line);
    }
  }
  const tail = current.join("\n").trim();
  if (tail) sections.push(tail);
  return sections;
}

// Baca pasangan key: value di awal sebuah section, sisanya menjadi body.
function parseSectionFields(section: string): { fields: Record<string, string>; body: string } {
  const fields: Record<string, string> = {};
  const lines = section.split(/\r?\n/);
  const bodyLines: string[] = [];
  let inBody = false;

  for (const line of lines) {
    if (inBody) {
      bodyLines.push(line);
      continue;
    }
    const m = line.match(/^([a-zA-Z0-9_\s-]+?)\s*:\s*(.*)$/);
    if (m) {
      const key = m[1].trim().toLowerCase();
      const val = m[2].trim();
      if (key === "isi" || key === "aktivitas" || key === "deskripsi") {
        inBody = true;
        if (val) bodyLines.push(val);
      } else {
        fields[key] = val;
      }
    } else if (line.trim() !== "") {
      inBody = true;
      bodyLines.push(line);
    }
  }

  return { fields, body: bodyLines.join("\n").trim() };
}

function parseFlowBlock(raw: string): FlowBlock {
  const sections = splitSections(raw);
  let title = "";
  let rule = "";
  const steps: FlowStep[] = [];

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    if (!sec) continue;
    const { fields, body } = parseSectionFields(sec);
    const stepTitle = fields.langkah ?? fields.tahap ?? fields.step;
    if (i === 0 && !stepTitle) {
      title = fields.judul ?? "";
      rule = fields.aturan ?? fields.subjudul ?? fields.catatan ?? "";
      continue;
    }
    if (!stepTitle && !body) continue;
    steps.push({
      title: stepTitle || `Tahap ${steps.length + 1}`,
      pics: splitList(fields.pic ?? fields.peran ?? ""),
      sla: fields.sla ?? "",
      status: normalizeStatus(fields.status ?? ""),
      output: fields.output ?? "",
      body,
    });
  }

  return { type: "flow", title, rule, steps };
}

function parseTabsBlock(raw: string): TabsBlock {
  const sections = splitSections(raw);
  let title = "";
  const items: TabItem[] = [];

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    if (!sec) continue;
    const lines = sec.split(/\r?\n/);
    const first = lines[0]?.trim() ?? "";
    const tabMatch = first.match(/^(?:tab|judul\s*tab)\s*:\s*(.+)$/i);
    if (i === 0 && !tabMatch) {
      const { fields } = parseSectionFields(sec);
      title = fields.judul ?? "";
      continue;
    }
    if (tabMatch) {
      items.push({
        label: tabMatch[1].trim(),
        body: lines.slice(1).join("\n").trim(),
      });
    } else {
      const { fields, body } = parseSectionFields(sec);
      items.push({
        label: fields.tab ?? fields.judul ?? `Tab ${items.length + 1}`,
        body,
      });
    }
  }

  return { type: "tabs", title, items };
}

function parseCardsBlock(raw: string): CardsBlock {
  const sections = splitSections(raw);
  let title = "";
  const items: VisualCard[] = [];

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    if (!sec) continue;
    const { fields, body } = parseSectionFields(sec);
    const hasCardField = Boolean(fields.badge || fields.warna || fields.sla || fields.pic || body);
    if (i === 0 && !hasCardField && fields.judul) {
      title = fields.judul;
      continue;
    }
    if (!fields.judul && !fields.badge && !body) continue;
    items.push({
      color: normalizeColor(fields.warna ?? ""),
      badge: fields.badge ?? "",
      title: fields.judul ?? fields.badge ?? "Informasi",
      pics: splitList(fields.pic ?? fields.peran ?? ""),
      sla: fields.sla ?? "",
      body,
    });
  }

  return { type: "cards", title, items };
}

function parseChecklistBlock(raw: string): ChecklistBlock {
  let title = "";
  let note = "";
  const items: string[] = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const itemMatch = line.match(/^(?:[-*•]|\d+\.)\s*(?:\[\s*[xX ]?\s*\]\s*)?(.+)$/);
    if (itemMatch) {
      items.push(itemMatch[1].trim());
      continue;
    }
    const fieldMatch = line.match(/^([a-zA-Z0-9_\s-]+?)\s*:\s*(.*)$/);
    if (fieldMatch && items.length === 0) {
      const key = fieldMatch[1].trim().toLowerCase();
      const val = fieldMatch[2].trim();
      if (key === "judul") title = val;
      else if (key === "catatan" || key === "aturan") note = val;
    }
  }

  return { type: "checklist", title, note, items };
}

function parseInternalBlock(raw: string): InternalNoteBlock {
  const { fields, body } = parseSectionFields(raw);
  return {
    type: "internal",
    title: fields.judul || "Catatan Internal Pengelola",
    body,
  };
}

// Pecah isi Markdown prosedur menjadi rangkaian teks Markdown biasa + blok visual interaktif.
export function parseProcedureVisuals(markdown: string): ProcedureSegment[] {
  const lines = markdown.split(/\r?\n/);
  const segments: ProcedureSegment[] = [];
  let mdBuf: string[] = [];

  const flushMd = () => {
    const text = mdBuf.join("\n").trim();
    if (text) segments.push({ type: "markdown", content: text });
    mdBuf = [];
  };

  let i = 0;
  while (i < lines.length) {
    const openMatch = lines[i].trim().match(/^```([a-z0-9-]+)\s*$/i);
    const kind = openMatch?.[1]?.toLowerCase() ?? "";

    if (openMatch && VISUAL_BLOCK_TYPES.has(kind)) {
      const inner: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        if (lines[j].trim() === "```") {
          closed = true;
          break;
        }
        inner.push(lines[j]);
        j++;
      }

      if (closed) {
        flushMd();
        const raw = inner.join("\n");
        if (kind === "crustea-flow") {
          const parsed = parseFlowBlock(raw);
          if (parsed.steps.length > 0) segments.push(parsed);
        } else if (kind === "crustea-tabs") {
          const parsed = parseTabsBlock(raw);
          if (parsed.items.length > 0) segments.push(parsed);
        } else if (kind === "crustea-cards") {
          const parsed = parseCardsBlock(raw);
          if (parsed.items.length > 0) segments.push(parsed);
        } else if (kind === "crustea-checklist") {
          const parsed = parseChecklistBlock(raw);
          if (parsed.items.length > 0) segments.push(parsed);
        } else if (kind === "crustea-internal") {
          const parsed = parseInternalBlock(raw);
          if (parsed.body) segments.push(parsed);
        }
        i = j + 1;
        continue;
      }
    }

    mdBuf.push(lines[i]);
    i++;
  }

  flushMd();
  return segments;
}

// Cek cepat apakah suatu prosedur sudah menggunakan blok visual interaktif.
export function hasProcedureVisuals(markdown: string): boolean {
  return /```crustea-(?:flow|tabs|cards|checklist)\b/i.test(markdown);
}

// Kumpulkan seluruh nama peran (PIC) unik dari blok alur & kartu agar tombol filter "Peran saya" muncul otomatis.
export function extractProcedureRoles(segments: ProcedureSegment[]): string[] {
  const seen = new Map<string, string>();
  const add = (role: string) => {
    const clean = role.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };

  for (const seg of segments) {
    if (seg.type === "flow") {
      for (const s of seg.steps) s.pics.forEach(add);
    } else if (seg.type === "cards") {
      for (const c of seg.items) c.pics.forEach(add);
    }
  }
  return [...seen.values()];
}

// Hapus blok catatan internal pengelola (crustea-internal) dari Markdown mentah tanpa merusak blok visual lain.
export function stripInternalBlocks(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    if (/^```crustea-internal\s*$/i.test(lines[i].trim())) {
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        if (lines[j].trim() === "```") {
          closed = true;
          break;
        }
        j += 1;
      }
      if (closed) {
        i = j + 1;
        continue;
      }
    }
    out.push(lines[i]);
    i += 1;
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Bersihkan sintaks blok visual agar cuplikan kartu & estimasi menit baca tetap rapi tanpa kata kunci teknis.
export function stripVisualSyntaxForText(markdown: string, includeInternal = false): string {
  const segments = parseProcedureVisuals(markdown);
  const parts: string[] = [];

  for (const seg of segments) {
    if (seg.type === "markdown") {
      parts.push(seg.content);
    } else if (seg.type === "flow") {
      if (seg.title) parts.push(seg.title);
      for (const s of seg.steps) parts.push(`${s.title} ${s.body} ${s.output} ${s.sla}`);
    } else if (seg.type === "tabs") {
      if (seg.title) parts.push(seg.title);
      for (const t of seg.items) parts.push(`${t.label} ${t.body}`);
    } else if (seg.type === "cards") {
      if (seg.title) parts.push(seg.title);
      for (const c of seg.items) parts.push(`${c.badge} ${c.title} ${c.sla} ${c.body}`);
    } else if (seg.type === "checklist") {
      if (seg.title) parts.push(seg.title);
      parts.push(seg.items.join(" "));
    } else if (seg.type === "internal" && includeInternal) {
      parts.push(`${seg.title} ${seg.body}`);
    }
  }

  return parts.join("\n").trim();
}

// Template 1-klik untuk toolbar Editor Prosedur (ramah non-teknis).
export const VISUAL_BLOCK_TEMPLATES: {
  id: string;
  label: string;
  icon: string;
  hint: string;
  snippet: string;
}[] = [
  {
    id: "flow",
    label: "Peta Alur",
    icon: "🗺️",
    hint: "Diagram tahapan klik-buka lengkap dengan PIC, output, & SLA",
    snippet: `\n\`\`\`crustea-flow
judul: Alur Kerja End-to-End
aturan: Satu PIC mengawal dari awal sampai selesai
---
langkah: 1. Permintaan Masuk
pic: Sales, Order Owner
sla: Respon pertama ≤ 4 jam kerja
status: berlaku
output: Form permintaan lengkap
isi:
Terima permintaan dan lengkapi data awal sebelum diteruskan ke tim terkait.
---
langkah: 2. Verifikasi & Harga
pic: Finance, Sales
sla: Quotation ≤ 3 jam
status: berlaku
output: Quotation dan invoice
isi:
Finance membuat quotation sesuai standar, lalu Sales mengirim ke customer.
---
langkah: 3. Eksekusi & Serah Terima
pic: Operasional, Lapangan
sla: Instalasi ≤ 3 hari kerja
status: usulan
output: BAST dan foto dokumentasi
isi:
Tim menjalankan pengiriman/instalasi dan meminta tanda tangan BAST.
\`\`\`\n`,
  },
  {
    id: "tabs",
    label: "Tab Pilihan",
    icon: "🗂️",
    hint: "Bandingkan beberapa skema/jalur tanpa tabel panjang",
    snippet: `\n\`\`\`crustea-tabs
judul: Pilih Jalur / Skema
---
tab: Pembelian Langsung
- **Order Owner:** Sales
- **Pembayaran:** DP 50% atau lunas, invoice dari Finance
- **Kepemilikan alat:** Milik customer setelah lunas
---
tab: Program CSR / Lembaga
- **Order Owner:** Koordinator Program
- **Pembayaran:** Sesuai perjanjian pemberi program
- **Pelaporan:** Laporan berkala ke pemberi program
\`\`\`\n`,
  },
  {
    id: "cards",
    label: "Kartu Warna / SLA",
    icon: "🚦",
    hint: "Kartu prioritas kode warna (merah/kuning/biru/hijau)",
    snippet: `\n\`\`\`crustea-cards
judul: Prioritas Penanganan Tiket
---
warna: merah
badge: P1 Kritis
judul: Mati Total / Risiko Panen
pic: Order Owner, Teknologi, Head TO
sla: Respon ≤ 1 jam · Diagnosis ≤ 4 jam kerja
isi:
Alat mati total atau offline ≥ 24 jam saat kolam berisi. Wajib telepon PIC Teknologi / piket.
---
warna: kuning
badge: P2 Penting
judul: Sensor Tidak Akurat / Offline
pic: Order Owner, Teknologi
sla: Respon ≤ 4 jam kerja · Diagnosis ≤ 1 HK
isi:
Perangkat offline atau paket data habis tanpa risiko langsung panen.
---
warna: biru
badge: P3 Umum
judul: Pertanyaan & Pelatihan Ulang
pic: Order Owner
sla: Respon ≤ 1 HK
isi:
Pertanyaan pemakaian rutin atau permintaan laporan data.
\`\`\`\n`,
  },
  {
    id: "checklist",
    label: "Checklist Cepat",
    icon: "☑️",
    hint: "Daftar langkah yang bisa dicentang langsung di HP",
    snippet: `\n\`\`\`crustea-checklist
judul: Urutan Cek Sebelum Kirim Teknisi
catatan: Jika paket data habis, cukup diperpanjang tanpa kunjungan teknisi.
- Cek paket data atau kartu SIM masih aktif dan berkuota
- Cek sumber listrik (panel surya, baterai, atau listrik utama)
- Cek kekuatan sinyal di lokasi perangkat
- Cek perangkat dan sensor (dimatikan, dipindah, atau kotor)
\`\`\`\n`,
  },
  {
    id: "internal",
    label: "Catatan Pengelola",
    icon: "🔒",
    hint: "Hanya terlihat oleh Admin, CEO, & tim CA (tersembunyi dari staf)",
    snippet: `\n\`\`\`crustea-internal
judul: Catatan Audit / Penyelarasan Internal
Tulis catatan draf, poin yang masih dibahas, atau referensi audit di sini. Staf umum tidak akan melihat kotak ini.
\`\`\`\n`,
  },
];
