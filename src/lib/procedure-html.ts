// Ekspor 1 atau beberapa SOP / Prosedur ke 1 file HTML offline mandiri.
// Dilengkapi kotak cari instan + sorotan kata, daftar isi, filter departemen, dan tombol salin teks rapi.
// Tidak butuh internet saat dibuka di browser HP maupun laptop.

import { BRAND_HEX } from "@/lib/brand";
import { formatDate } from "@/lib/format";
import type { ProcedurePdfDoc } from "@/lib/procedure-pdf";
import { parseProcedureVisuals } from "@/lib/procedure-visuals";

const VISUAL_FENCE_LANGS = new Set([
  "alur",
  "diagram",
  "visual",
  "flow",
  "steps",
  "langkah",
  "mermaid",
  "checklist",
  "tabel-peran",
]);

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeHref(url: string): boolean {
  const trimmed = url.trim();
  return /^(https?:\/\/|mailto:|\/)/i.test(trimmed);
}

/** Ubah sintaks inline Markdown menjadi HTML aman (bold, italic, code, tautan). */
export function renderInlineMarkdownHtml(raw: string): string {
  // 1. Escape karakter HTML terlebih dahulu agar aman dari injeksi tag.
  let out = escapeHtml(raw);

  // 2. Gambar Markdown -> label teks rapi (file HTML offline tidak memuat aset eksternal).
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) =>
    alt.trim() ? `<span class="img-note">[Ilustrasi: ${alt.trim()}]</span>` : "",
  );

  // 3. Inline code `...`
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");

  // 4. Tautan [teks](url) (mendukung 1 tingkat tanda kurung di dalam URL)
  out = out.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()]*\))+)\)/g, (_, label: string, href: string) => {
    const cleanHref = href.replace(/&amp;/g, "&").trim();
    if (!isSafeHref(cleanHref)) return label;
    return `<a href="${escapeHtml(cleanHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // 5. Bold & italic & strikethrough
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/(^|\s)\*([^*]+)\*(?=\s|[.,;:!?)]|$)/g, "$1<em>$2</em>");
  out = out.replace(/(^|\s)_([^_]+)_(?=\s|[.,;:!?)]|$)/g, "$1<em>$2</em>");
  out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");

  return out;
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(line.trim());
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => renderInlineMarkdownHtml(c.trim()));
}

/** Ubah isi Markdown prosedur (termasuk blok visual crustea-*) menjadi HTML semantik yang rapi & mudah dicopy. */
export function renderMarkdownToHtml(markdown: string): string {
  const segments = parseProcedureVisuals(markdown);
  const out: string[] = [];

  for (const seg of segments) {
    if (seg.type === "markdown") {
      const rendered = renderPlainMarkdownToHtml(seg.content);
      if (rendered) out.push(rendered);
      continue;
    }
    if (seg.type === "internal") {
      // Catatan internal khusus pengelola tidak ikut diekspor ke file HTML offline.
      continue;
    }
    if (seg.type === "flow") {
      const head = seg.title ? `<h3>${renderInlineMarkdownHtml(seg.title)}</h3>` : "";
      const rule = seg.rule ? `<blockquote>${renderInlineMarkdownHtml(seg.rule)}</blockquote>` : "";
      const steps = seg.steps
        .map((s, idx) => {
          const meta = [
            s.pics.length > 0 ? `<strong>PIC:</strong> ${escapeHtml(s.pics.join(", "))}` : "",
            s.sla ? `<strong>SLA:</strong> ${renderInlineMarkdownHtml(s.sla)}` : "",
            s.output ? `<strong>Output:</strong> ${renderInlineMarkdownHtml(s.output)}` : "",
            s.status ? `<strong>Status:</strong> ${s.status === "berlaku" ? "Berlaku" : "Usulan"}` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          const label = /^\d+\./.test(s.title) ? s.title : `${idx + 1}. ${s.title}`;
          return `<div class="visual-card"><h4>${renderInlineMarkdownHtml(label)}</h4>${meta ? `<p class="meta-muted">${meta}</p>` : ""}${s.body ? renderPlainMarkdownToHtml(s.body) : ""}</div>`;
        })
        .join("\n");
      out.push(`${head}${rule}${steps}`);
      continue;
    }
    if (seg.type === "cards") {
      const head = seg.title ? `<h3>${renderInlineMarkdownHtml(seg.title)}</h3>` : "";
      const cards = seg.items
        .map((c) => {
          const badge = c.badge ? `<span class="badge">${escapeHtml(c.badge)}</span> ` : "";
          const meta = [
            c.pics.length > 0 ? `<strong>PIC:</strong> ${escapeHtml(c.pics.join(", "))}` : "",
            c.sla ? `<strong>SLA:</strong> ${renderInlineMarkdownHtml(c.sla)}` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return `<div class="visual-card"><h4>${badge}${renderInlineMarkdownHtml(c.title)}</h4>${meta ? `<p class="meta-muted">${meta}</p>` : ""}${c.body ? renderPlainMarkdownToHtml(c.body) : ""}</div>`;
        })
        .join("\n");
      out.push(`${head}${cards}`);
      continue;
    }
    if (seg.type === "tabs") {
      const head = seg.title ? `<h3>${renderInlineMarkdownHtml(seg.title)}</h3>` : "";
      const tabs = seg.items
        .map((t) => `<div class="visual-card"><h4>${renderInlineMarkdownHtml(t.label)}</h4>${renderPlainMarkdownToHtml(t.body)}</div>`)
        .join("\n");
      out.push(`${head}${tabs}`);
      continue;
    }
    if (seg.type === "checklist") {
      const head = seg.title ? `<h3>${renderInlineMarkdownHtml(seg.title)}</h3>` : "";
      const note = seg.note ? `<p class="meta-muted"><em>${renderInlineMarkdownHtml(seg.note)}</em></p>` : "";
      const list = `<ul>${seg.items.map((item) => `<li>☐ ${renderInlineMarkdownHtml(item)}</li>`).join("")}</ul>`;
      out.push(`<div class="visual-card">${head}${note}${list}</div>`);
    }
  }

  return out.join("\n");
}

function renderPlainMarkdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const parts: string[] = [];
  let inCodeFence = false;
  let fenceLang = "";
  let codeLines: string[] = [];
  let i = 0;

  const flushCode = () => {
    if (codeLines.length > 0 && !VISUAL_FENCE_LANGS.has(fenceLang.toLowerCase())) {
      parts.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    }
    codeLines = [];
    fenceLang = "";
  };

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (trimmed.startsWith("```")) {
      if (inCodeFence) {
        flushCode();
        inCodeFence = false;
      } else {
        inCodeFence = true;
        fenceLang = trimmed.slice(3).trim();
      }
      i += 1;
      continue;
    }

    if (inCodeFence) {
      codeLines.push(raw);
      i += 1;
      continue;
    }

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^([-*_]){3,}$/.test(trimmed)) {
      parts.push("<hr>");
      i += 1;
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = Math.min(4, heading[1].length + 1); // h2..h4 di dalam artikel SOP
      parts.push(`<h${level}>${renderInlineMarkdownHtml(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // Tabel GFM
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(splitTableCells(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${headers.map((_, idx) => `<td>${r[idx] ?? ""}</td>`).join("")}</tr>`)
        .join("")}</tbody>`;
      parts.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Kutipan >
    if (trimmed.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        const q = lines[i].trim().replace(/^>\s?/, "");
        if (q) qLines.push(renderInlineMarkdownHtml(q));
        i += 1;
      }
      if (qLines.length > 0) parts.push(`<blockquote>${qLines.join("<br>")}</blockquote>`);
      continue;
    }

    // Daftar bullet
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const item = lines[i].trim().replace(/^[-*•]\s+/, "");
        items.push(`<li>${renderInlineMarkdownHtml(item)}</li>`);
        i += 1;
      }
      parts.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Daftar bernomor
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        const item = lines[i].trim().replace(/^\d+[.)]\s+/, "");
        items.push(`<li>${renderInlineMarkdownHtml(item)}</li>`);
        i += 1;
      }
      parts.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraf biasa
    const para: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith(">") ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur) ||
        /^([-*_]){3,}$/.test(cur) ||
        (cur.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      para.push(renderInlineMarkdownHtml(cur));
      i += 1;
    }
    if (para.length > 0) parts.push(`<p>${para.join(" ")}</p>`);
  }

  if (inCodeFence) flushCode();
  return parts.join("\n");
}

export function buildProcedureHtmlFilename(docs: ProcedurePdfDoc[], todayYmd?: string): string {
  if (docs.length === 1) {
    const d = docs[0];
    const base = [d.sop_code, d.title].filter(Boolean).join("-");
    const safe = base
      .replace(/[^\w\s-]+/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 64);
    return `${safe || "Prosedur-Crustea"}.html`;
  }
  const datePart = todayYmd ?? new Date().toISOString().slice(0, 10);
  return `Crustea-SOP-Offline-${datePart}.html`;
}

/** Hasilkan string file HTML lengkap (mandiri & offline) dengan kotak cari instan. */
export function buildProcedureOfflineHtml(docs: ProcedurePdfDoc[], todayYmd?: string): string {
  if (docs.length === 0) throw new Error("Pilih minimal 1 SOP untuk diekspor.");

  const dateIso = todayYmd ?? new Date().toISOString().slice(0, 10);
  const exportedLabel = formatDate(dateIso);
  const pageTitle =
    docs.length === 1
      ? `${docs[0].sop_code ? `${docs[0].sop_code} · ` : ""}${docs[0].title} — Crustea SOP Offline`
      : `Kumpulan SOP & Prosedur Crustea (${docs.length} dokumen)`;

  // Kumpulkan daftar departemen unik untuk filter chip (jika lebih dari 1).
  const deptEntries: { key: string; label: string }[] = [];
  const seenDepts = new Set<string>();
  for (const d of docs) {
    const key = d.dept_code || "UMUM";
    if (!seenDepts.has(key)) {
      seenDepts.add(key);
      deptEntries.push({
        key,
        label: d.dept_code ? `${d.dept_code}${d.dept_name ? ` · ${d.dept_name}` : ""}` : "Umum",
      });
    }
  }

  const tocHtml =
    docs.length > 1
      ? `<nav class="toc" aria-label="Daftar Isi">
          <div class="toc-head">Daftar Isi (${docs.length})</div>
          <ol class="toc-list">
            ${docs
              .map((d, idx) => {
                const deptKey = d.dept_code || "UMUM";
                const code = d.sop_code ? `<span class="toc-code">${escapeHtml(d.sop_code)}</span>` : "";
                return `<li data-toc-idx="${idx}" data-dept="${escapeHtml(deptKey)}">
                  <a href="#sop-${idx}">${code}<span>${escapeHtml(d.title)}</span></a>
                </li>`;
              })
              .join("")}
          </ol>
        </nav>`
      : "";

  const deptChipsHtml =
    docs.length > 1 && deptEntries.length > 1
      ? `<div class="dept-bar" role="group" aria-label="Filter departemen">
          <button type="button" class="chip active" data-dept-filter="ALL">Semua (${docs.length})</button>
          ${deptEntries
            .map((dept) => {
              const count = docs.filter((d) => (d.dept_code || "UMUM") === dept.key).length;
              return `<button type="button" class="chip" data-dept-filter="${escapeHtml(dept.key)}">${escapeHtml(dept.label)} (${count})</button>`;
            })
            .join("")}
        </div>`
      : "";

  const articlesHtml = docs
    .map((doc, idx) => {
      const deptKey = doc.dept_code || "UMUM";
      const deptLabel = doc.dept_code
        ? `Dept. ${doc.dept_code}${doc.dept_name ? ` · ${doc.dept_name}` : ""}`
        : "Umum";
      const updated = doc.updated_at ? `Diperbarui ${formatDate(doc.updated_at.slice(0, 10))}` : "";
      const rev = doc.revision && doc.revision > 1 ? `Rev. ${doc.revision}` : "";
      const summaryHtml = doc.summary?.trim()
        ? `<div class="summary-box">${renderInlineMarkdownHtml(doc.summary.trim())}</div>`
        : "";

      return `<article class="sop-card" id="sop-${idx}" data-doc-idx="${idx}" data-dept="${escapeHtml(deptKey)}">
        <header class="sop-head">
          <div class="sop-meta">
            ${doc.sop_code ? `<span class="badge code">${escapeHtml(doc.sop_code)}</span>` : ""}
            <span class="badge">${escapeHtml(deptLabel)}</span>
            ${rev ? `<span class="badge">${escapeHtml(rev)}</span>` : ""}
            ${updated ? `<span class="meta-muted">${escapeHtml(updated)}</span>` : ""}
          </div>
          <div class="sop-title-row">
            <h1 class="sop-title">${escapeHtml(doc.title)}</h1>
            <button type="button" class="btn-copy" data-copy-idx="${idx}" title="Salin seluruh isi SOP ini">Salin teks</button>
          </div>
          ${summaryHtml}
        </header>
        <div class="sop-body">
          ${renderMarkdownToHtml(doc.body)}
        </div>
      </article>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(pageTitle)}</title>
<style>
  :root {
    --brand: ${BRAND_HEX};
    --brand-dark: #115e59;
    --brand-soft: #f0fdfa;
    --brand-border: #99f6e4;
    --ink: #0f172a;
    --ink-2: #334155;
    --muted: #64748b;
    --border: #e2e8f0;
    --bg: #f8fafc;
    --card: #ffffff;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Arial, sans-serif;
    color: var(--ink);
    background: var(--bg);
    line-height: 1.65;
  }
  .topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    background: rgba(255, 255, 255, 0.96);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--border);
  }
  .topbar-inner {
    max-width: 1120px;
    margin: 0 auto;
    padding: 12px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .brand-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .brand-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    font-size: 14px;
    color: var(--brand);
  }
  .brand-dot {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: var(--brand);
    display: inline-block;
  }
  .brand-sub {
    font-size: 12px;
    color: var(--muted);
  }
  .search-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .search-wrap {
    position: relative;
    flex: 1 1 260px;
  }
  .search-input {
    width: 100%;
    height: 40px;
    padding: 0 36px 0 36px;
    border-radius: 10px;
    border: 1px solid #cbd5e1;
    background: #fff;
    font-size: 14px;
    color: var(--ink);
    outline: none;
  }
  .search-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.16);
  }
  .search-icon {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 14px;
    color: var(--muted);
    pointer-events: none;
  }
  .search-clear {
    position: absolute;
    right: 8px;
    top: 50%;
    transform: translateY(-50%);
    border: none;
    background: #e2e8f0;
    color: var(--ink-2);
    width: 22px;
    height: 22px;
    border-radius: 999px;
    font-size: 13px;
    cursor: pointer;
    display: none;
    align-items: center;
    justify-content: center;
  }
  .search-clear.show { display: inline-flex; }
  .search-nav {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .btn {
    height: 36px;
    padding: 0 12px;
    border-radius: 9px;
    border: 1px solid #cbd5e1;
    background: #fff;
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .btn:hover { background: #f1f5f9; }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .dept-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    border: 1px solid var(--border);
    background: #fff;
    color: var(--ink-2);
    border-radius: 999px;
    padding: 4px 11px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }
  .chip.active {
    border-color: var(--brand);
    background: var(--brand-soft);
    color: var(--brand-dark);
    font-weight: 700;
  }
  .layout {
    max-width: 1120px;
    margin: 0 auto;
    padding: 20px 16px 64px;
    display: grid;
    grid-template-columns: ${docs.length > 1 ? "260px minmax(0, 1fr)" : "minmax(0, 860px)"};
    justify-content: center;
    gap: 20px;
    align-items: start;
  }
  .toc {
    position: sticky;
    top: 132px;
    max-height: calc(100vh - 152px);
    overflow-y: auto;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 14px;
  }
  .toc-head {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--brand);
    margin-bottom: 10px;
  }
  .toc-list {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
  }
  .toc-list li.hidden { display: none; }
  .toc-list a {
    color: var(--ink-2);
    text-decoration: none;
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: baseline;
  }
  .toc-list a:hover { color: var(--brand); text-decoration: underline; }
  .toc-code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    font-weight: 700;
    color: var(--brand-dark);
    background: var(--brand-soft);
    padding: 1px 5px;
    border-radius: 5px;
  }
  .docs-col {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
  }
  .sop-card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 22px 24px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    scroll-margin-top: 140px;
  }
  .sop-card.hidden { display: none; }
  .sop-head {
    border-bottom: 1px solid var(--border);
    padding-bottom: 14px;
    margin-bottom: 16px;
  }
  .sop-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
  }
  .badge {
    font-size: 11px;
    font-weight: 600;
    background: #f1f5f9;
    color: var(--ink-2);
    padding: 2px 8px;
    border-radius: 6px;
  }
  .badge.code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    background: var(--brand-soft);
    color: var(--brand-dark);
  }
  .meta-muted {
    font-size: 12px;
    color: var(--muted);
  }
  .sop-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }
  .sop-title {
    margin: 0;
    font-size: 21px;
    line-height: 1.3;
    color: var(--ink);
    flex: 1 1 240px;
  }
  .btn-copy {
    border: 1px solid var(--brand-border);
    background: var(--brand-soft);
    color: var(--brand-dark);
    border-radius: 8px;
    padding: 6px 11px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
  }
  .btn-copy:hover { background: #ccfbf1; }
  .summary-box {
    margin-top: 12px;
    padding: 10px 13px;
    border-radius: 10px;
    background: var(--brand-soft);
    border: 1px solid var(--brand-border);
    color: var(--brand-dark);
    font-size: 13.5px;
  }
  .sop-body h2 { font-size: 17px; color: var(--brand-dark); margin: 20px 0 8px; }
  .sop-body h3 { font-size: 15px; color: var(--ink); margin: 16px 0 6px; }
  .sop-body h4 { font-size: 14px; color: var(--ink-2); margin: 14px 0 6px; }
  .sop-body p { margin: 0 0 10px; color: var(--ink-2); }
  .sop-body ul, .sop-body ol { margin: 0 0 12px; padding-left: 22px; color: var(--ink-2); }
  .sop-body li { margin-bottom: 4px; }
  .sop-body blockquote {
    margin: 12px 0;
    padding: 10px 14px;
    border-left: 3px solid var(--brand);
    background: #f8fafc;
    color: var(--ink-2);
    border-radius: 0 8px 8px 0;
  }
  .sop-body code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.9em;
    background: #f1f5f9;
    padding: 1px 5px;
    border-radius: 4px;
  }
  .sop-body pre {
    background: #f1f5f9;
    padding: 12px;
    border-radius: 10px;
    overflow-x: auto;
    font-size: 13px;
  }
  .sop-body pre code { background: transparent; padding: 0; }
  .sop-body a { color: var(--brand); text-decoration: underline; }
  .sop-body hr { border: none; border-top: 1px solid var(--border); margin: 16px 0; }
  .visual-card {
    margin: 10px 0;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-left: 3px solid var(--brand);
    border-radius: 10px;
    background: #fcfdfd;
  }
  .visual-card h4 { margin: 0 0 6px; font-size: 14.5px; color: var(--ink); }
  .visual-card p:last-child, .visual-card ul:last-child, .visual-card ol:last-child { margin-bottom: 0; }
  .img-note {
    display: inline-block;
    font-size: 12px;
    color: var(--muted);
    background: #f1f5f9;
    padding: 1px 7px;
    border-radius: 6px;
  }
  .table-wrap { overflow-x: auto; margin: 12px 0; }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13.5px;
  }
  th, td {
    border: 1px solid #cbd5e1;
    padding: 7px 10px;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: var(--brand-soft);
    color: var(--brand-dark);
    font-weight: 700;
  }
  mark.hl {
    background: #fef08a;
    color: #0f172a;
    padding: 0 2px;
    border-radius: 3px;
  }
  mark.hl.current {
    background: #f59e0b;
    color: #ffffff;
  }
  .empty-state {
    display: none;
    text-align: center;
    padding: 36px 16px;
    background: var(--card);
    border: 1px dashed #cbd5e1;
    border-radius: 14px;
    color: var(--muted);
    font-size: 14px;
  }
  .empty-state.show { display: block; }
  .footer {
    max-width: 1120px;
    margin: 0 auto;
    padding: 0 16px 32px;
    text-align: center;
    font-size: 12px;
    color: var(--muted);
  }
  @media (max-width: 820px) {
    .layout { grid-template-columns: minmax(0, 1fr); }
    .toc { position: static; max-height: none; }
    .sop-card { padding: 16px; }
    .sop-title { font-size: 18px; }
  }
  @media print {
    .topbar, .toc, .btn-copy { display: none !important; }
    body { background: #fff; }
    .layout { display: block; padding: 0; }
    .sop-card { border: none; box-shadow: none; padding: 0 0 18px; page-break-after: always; }
    .sop-card:last-child { page-break-after: auto; }
  }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand-row">
      <div class="brand-title"><span class="brand-dot"></span><span>PT Eco Karya Teknologi (Crustea Indonesia) · SOP Offline</span></div>
      <div class="brand-sub">${docs.length} dokumen · Diekspor ${escapeHtml(exportedLabel)}</div>
    </div>
    <div class="search-row">
      <div class="search-wrap">
        <span class="search-icon" aria-hidden="true">🔍</span>
        <input id="q" class="search-input" type="search" placeholder="Cari cepat di dalam SOP / FAQ (mis. cuti, reimburse, lembur)..." autocomplete="off">
        <button id="qClear" class="search-clear" type="button" aria-label="Bersihkan pencarian">×</button>
      </div>
      <div class="search-nav">
        <span id="hitCount"></span>
        <button id="prevHit" class="btn" type="button" disabled title="Hasil sebelumnya">↑</button>
        <button id="nextHit" class="btn" type="button" disabled title="Hasil berikutnya">↓</button>
        <button class="btn" type="button" onclick="window.print()">🖨️ Cetak</button>
      </div>
    </div>
    ${deptChipsHtml}
  </div>
</header>

<main class="layout">
  ${tocHtml}
  <div class="docs-col" id="docsCol">
    ${articlesHtml}
    <div class="empty-state" id="emptyState">Tidak ada bagian SOP yang cocok dengan kata kunci tersebut.</div>
  </div>
</main>

<footer class="footer">Crustea Portal · Dokumen Internal PT Eco Karya Teknologi (dapat dibuka offline tanpa internet)</footer>

<script>
(function() {
  var qInput = document.getElementById("q");
  var qClear = document.getElementById("qClear");
  var hitCount = document.getElementById("hitCount");
  var prevBtn = document.getElementById("prevHit");
  var nextBtn = document.getElementById("nextHit");
  var emptyState = document.getElementById("emptyState");
  var cards = Array.prototype.slice.call(document.querySelectorAll(".sop-card"));
  var tocItems = Array.prototype.slice.call(document.querySelectorAll("[data-toc-idx]"));
  var deptBtns = Array.prototype.slice.call(document.querySelectorAll("[data-dept-filter]"));
  var activeDept = "ALL";
  var marks = [];
  var activeMark = -1;

  // Simpan HTML asli tiap kartu agar highlight bisa dibersihkan & dipasang ulang tanpa merusak teks.
  var originalBodies = cards.map(function(c) {
    return {
      title: c.querySelector(".sop-title").innerHTML,
      summary: c.querySelector(".summary-box") ? c.querySelector(".summary-box").innerHTML : null,
      body: c.querySelector(".sop-body").innerHTML
    };
  });

  function escapeRegex(s) {
    return s.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
  }

  function highlightNode(root, regex) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && regex.test(n.nodeValue)) nodes.push(n);
      regex.lastIndex = 0;
    }
    nodes.forEach(function(textNode) {
      var text = textNode.nodeValue;
      var frag = document.createDocumentFragment();
      var last = 0;
      text.replace(regex, function(match, offset) {
        if (offset > last) frag.appendChild(document.createTextNode(text.slice(last, offset)));
        var m = document.createElement("mark");
        m.className = "hl";
        m.textContent = match;
        frag.appendChild(m);
        last = offset + match.length;
        return match;
      });
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      textNode.parentNode.replaceChild(frag, textNode);
    });
  }

  function focusMark(idx) {
    if (marks.length === 0) return;
    if (activeMark >= 0 && marks[activeMark]) marks[activeMark].classList.remove("current");
    activeMark = (idx + marks.length) % marks.length;
    var el = marks[activeMark];
    el.classList.add("current");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    hitCount.textContent = (activeMark + 1) + " / " + marks.length + " cocok";
  }

  function applyFilter() {
    var raw = (qInput.value || "").trim();
    qClear.classList.toggle("show", raw.length > 0);
    var terms = raw.toLowerCase().split(/\\s+/).filter(Boolean);
    var regex = terms.length > 0 ? new RegExp("(" + terms.map(escapeRegex).join("|") + ")", "gi") : null;

    var visibleCount = 0;
    cards.forEach(function(card, i) {
      // Pulihkan isi asli sebelum highlight baru.
      card.querySelector(".sop-title").innerHTML = originalBodies[i].title;
      var sumEl = card.querySelector(".summary-box");
      if (sumEl && originalBodies[i].summary !== null) sumEl.innerHTML = originalBodies[i].summary;
      card.querySelector(".sop-body").innerHTML = originalBodies[i].body;

      var deptOk = activeDept === "ALL" || card.getAttribute("data-dept") === activeDept;
      var plain = (card.textContent || "").toLowerCase();
      var textOk = terms.every(function(t) { return plain.indexOf(t) !== -1; });
      var show = deptOk && textOk;
      card.classList.toggle("hidden", !show);
      if (tocItems[i]) tocItems[i].classList.toggle("hidden", !show);

      if (show) {
        visibleCount += 1;
        if (regex) {
          highlightNode(card.querySelector(".sop-title"), regex);
          if (sumEl) highlightNode(sumEl, regex);
          highlightNode(card.querySelector(".sop-body"), regex);
        }
      }
    });

    emptyState.classList.toggle("show", visibleCount === 0);
    marks = Array.prototype.slice.call(document.querySelectorAll(".sop-card:not(.hidden) mark.hl"));
    activeMark = -1;

    if (terms.length === 0) {
      hitCount.textContent = activeDept === "ALL" ? "" : visibleCount + " dokumen";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
    } else if (marks.length === 0) {
      hitCount.textContent = "0 cocok";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
    } else {
      prevBtn.disabled = false;
      nextBtn.disabled = false;
      focusMark(0);
    }
  }

  qInput.addEventListener("input", applyFilter);
  qInput.addEventListener("keydown", function(e) {
    if (e.key === "Enter" && marks.length > 0) {
      e.preventDefault();
      focusMark(e.shiftKey ? activeMark - 1 : activeMark + 1);
    }
  });
  qClear.addEventListener("click", function() {
    qInput.value = "";
    applyFilter();
    qInput.focus();
  });
  prevBtn.addEventListener("click", function() { focusMark(activeMark - 1); });
  nextBtn.addEventListener("click", function() { focusMark(activeMark + 1); });

  deptBtns.forEach(function(btn) {
    btn.addEventListener("click", function() {
      activeDept = btn.getAttribute("data-dept-filter") || "ALL";
      deptBtns.forEach(function(b) { b.classList.toggle("active", b === btn); });
      applyFilter();
    });
  });

  // Tombol salin teks rapi per SOP.
  document.querySelectorAll("[data-copy-idx]").forEach(function(btn) {
    btn.addEventListener("click", function() {
      var idx = Number(btn.getAttribute("data-copy-idx"));
      var card = cards[idx];
      if (!card) return;
      var title = card.querySelector(".sop-title").innerText.trim();
      var body = card.querySelector(".sop-body").innerText.trim();
      var text = title + "\\n\\n" + body;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function() {
          var prev = btn.textContent;
          btn.textContent = "✓ Tersalin";
          setTimeout(function() { btn.textContent = prev; }, 1800);
        });
      }
    });
  });
})();
</script>
</body>
</html>`;
}

/** Buat dan unduh file HTML offline untuk 1 atau beberapa SOP sekaligus. */
export function exportProceduresHtml(docs: ProcedurePdfDoc[]): string {
  const html = buildProcedureOfflineHtml(docs);
  const filename = buildProcedureHtmlFilename(docs);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

/** Buka pratinjau HTML cetak/offline SOP di tab baru tanpa langsung mengunduh berkas. */
export function previewProceduresHtml(docs: ProcedurePdfDoc[]): boolean {
  const html = buildProcedureOfflineHtml(docs);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Boolean(win);
}
