// Serah terima pekerjaan karyawan yang keluar (audit I-10, migrasi 084). Aturan resmi: handover_work di database.
// Yang dipindah hanya pekerjaan yang masih terbuka; riwayat tetap atas nama lama.

export const HANDOVER_PARTS = ["tasks", "leads", "projects", "kpi", "milestones", "programs", "events", "travel"] as const;
export type HandoverPart = (typeof HANDOVER_PARTS)[number];

export const HANDOVER_LABEL: Record<HandoverPart, string> = {
  tasks: "Tugas belum selesai (PIC/support)",
  leads: "Lead penjualan aktif (PIC sales)",
  projects: "Proyek berjalan (PIC proyek)",
  kpi: "Item KPI belum tercentang (PIC)",
  milestones: "Milestone program belum selesai (PIC)",
  programs: "Keanggotaan program berjalan",
  events: "Acara kalender mendatang (peserta)",
  travel: "Dinas menunggu persetujuan (penugas)",
};

export const HANDOVER_HINT: Partial<Record<HandoverPart, string>> = {
  leads: "Kode referral tidak dipindah: komisi referral tetap hak pemiliknya.",
  programs: "Peran dan status ketua ikut pindah.",
  events: "Pembuat acara tidak berubah; admin/CEO tetap bisa mengubah acaranya. Acara pribadi yang tidak terlihat admin ikut dipindah.",
};

// Batas "masih terbuka" (sama dengan handover_work).
export const OPEN_LEAD_EXCLUDE = ["lost", "feedback"] as const;
export const OPEN_PROJECT_EXCLUDE = ["completed", "cancelled"] as const;
export const OPEN_PROGRAM_EXCLUDE = ["done", "cancelled"] as const;
export const OPEN_TRAVEL_STATUSES = ["draft", "submitted", "needs_revision"] as const;

export type HandoverItem = { id: string; label: string; href: string };
export type HandoverData = Record<HandoverPart, HandoverItem[]>;

export const isHandoverPart = (s: string): s is HandoverPart => (HANDOVER_PARTS as readonly string[]).includes(s);

// Ringkasan hasil RPC: {"tasks": 3, "leads": 0, ...} -> "3 tugas, 1 proyek". Bagian bernilai 0 tidak ditulis.
const SHORT: Record<HandoverPart, string> = {
  tasks: "tugas",
  leads: "lead",
  projects: "proyek",
  kpi: "item KPI",
  milestones: "milestone",
  programs: "program",
  events: "acara",
  travel: "dinas",
};
export function handoverSummary(moved: Partial<Record<string, number>>): string {
  const parts = HANDOVER_PARTS.filter((p) => (moved[p] ?? 0) > 0).map((p) => `${moved[p]} ${SHORT[p]}`);
  return parts.length ? parts.join(", ") : "tidak ada pekerjaan terbuka";
}
