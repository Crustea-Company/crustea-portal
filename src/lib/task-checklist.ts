// Sub-tugas (Checklist) di dalam satu kartu Tugas (/tugas).
// Logika murni (tanpa database) agar bisa dipakai bersama di UI daftar, kanban, drawer detail, Excel, dan tes Vitest.

export const MAX_CHECKLIST_ITEMS = 50;
export const MAX_CHECKLIST_TEXT = 300;

export type TaskChecklistItem = {
  id: string;
  text: string;
  done: boolean;
  done_at: string | null; // YYYY-MM-DD (WIB) bila done = true
};

export type TaskChecklistProgress = {
  total: number;
  done: number;
  pct: number; // 0..100
};

export function normalizeChecklist(raw: unknown): TaskChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const out: TaskChecklistItem[] = [];
  const usedIds = new Set<string>();
  for (let i = 0; i < raw.length && out.length < MAX_CHECKLIST_ITEMS; i++) {
    const it = raw[i];
    if (!it || typeof it !== "object") continue;
    const obj = it as Record<string, unknown>;
    const text = typeof obj.text === "string" ? obj.text.trim().slice(0, MAX_CHECKLIST_TEXT) : "";
    if (!text) continue;
    const done = Boolean(obj.done);
    const rawDate = typeof obj.done_at === "string" ? obj.done_at.trim().slice(0, 10) : "";
    const done_at = done && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
    let id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 60) : `st-${out.length + 1}`;
    while (usedIds.has(id)) id = `${id}-${out.length + 1}`;
    usedIds.add(id);
    out.push({ id, text, done, done_at });
  }
  return out;
}

export function checklistProgress(raw: unknown): TaskChecklistProgress {
  const items = normalizeChecklist(raw);
  const total = items.length;
  if (total === 0) return { total: 0, done: 0, pct: 0 };
  const done = items.filter((i) => i.done).length;
  return { total, done, pct: Math.round((done / total) * 100) };
}

export function newChecklistItemId(): string {
  return `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// Mengekstrak poin "[v] ..." / "[x] ..." / "[ ] ..." dari kolom Keterangan (hasil migrasi Trello atau catatan manual)
// agar bisa dijadikan sub-tugas interaktif dengan 1 klik.
export function parseChecklistFromNotes(notes: string | null | undefined): TaskChecklistItem[] {
  if (!notes || !notes.trim()) return [];
  const matches = [...notes.matchAll(/\[(v|x| )\]\s*([^;\n|]+)/gi)];
  if (matches.length === 0) return [];
  const out: TaskChecklistItem[] = [];
  for (let i = 0; i < matches.length && out.length < MAX_CHECKLIST_ITEMS; i++) {
    const mark = matches[i][1].toLowerCase();
    const text = matches[i][2].trim().replace(/\.+$/, "").slice(0, MAX_CHECKLIST_TEXT);
    if (!text) continue;
    out.push({
      id: `st-imp-${i + 1}`,
      text,
      done: mark === "v" || mark === "x",
      done_at: null,
    });
  }
  return out;
}

// Format kolom "Sub-tugas" di Excel Ekspor-Impor: "[v] Langkah 1; [ ] Langkah 2"
export function formatChecklistForSheet(raw: unknown): string {
  const items = normalizeChecklist(raw);
  if (items.length === 0) return "";
  return items.map((it) => `${it.done ? "[v]" : "[ ]"} ${it.text}`).join("; ");
}

// Mengurai isi sel "Sub-tugas" dari Excel Ekspor-Impor menjadi daftar sub-tugas.
// Mendukung pemisah titik koma (;) atau baris baru, dengan awalan [v]/[x]/[✓] (selesai) atau [ ] / tanpa awalan (belum).
export function parseChecklistFromSheet(raw: string | null | undefined): TaskChecklistItem[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw
    .split(/[;\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: TaskChecklistItem[] = [];
  for (let i = 0; i < parts.length && out.length < MAX_CHECKLIST_ITEMS; i++) {
    const m = parts[i].match(/^\[(v|x|✓| )\]\s*(.*)$/i);
    const done = m ? m[1].toLowerCase() !== " " : false;
    const text = (m ? m[2] : parts[i]).trim().slice(0, MAX_CHECKLIST_TEXT);
    if (!text) continue;
    out.push({ id: `st-xl-${out.length + 1}`, text, done, done_at: null });
  }
  return out;
}
