// Antrian "menunggu saya" selain pengajuan, untuk Beranda > Perlu perhatian saya (audit I-7).
// Pengajuan: requestActionFor di src/lib/requests.ts. Di sini: approval ongkir, usul hapus aset, masukan baru,
// langkah lead, dan dana masuk proyek. Fungsi murni (tanpa database) supaya bisa dites; AttentionPanel yang memuat datanya.
// Seperti pengajuan, peran cadangan admin tidak dihitung supaya Beranda tidak ramai.
import { CATEGORY_LABEL, type FeedbackCategory } from "@/lib/feedback";
import { STAGE_LABEL as LEAD_STAGE_LABEL, leadSlaStatus, type LeadStage } from "@/lib/sales";
import { shipmentSlaStatus, type PaidBy } from "@/lib/shipments";

type Me = { id: string; dept_code: string | null; app_role: string };

export type AttentionItem = {
  key: string;
  href: string;
  title: string;
  meta: string;
  badge: string;
  since: string | null; // ISO; dipakai untuk mengurutkan yang paling lama menunggu
  late?: boolean; // lewat SLA (merah)
};

const isFa = (me: Me) => me.dept_code === "FA";
const isFaHeadOnly = (me: Me) => me.dept_code === "FA" && me.app_role === "head";
const isCeo = (me: Me) => me.app_role === "ceo";
const isTo = (me: Me) => me.dept_code === "TO";
const isCmo = (me: Me) => me.app_role === "head" && me.dept_code === "BDS";

// Antrian mana yang perlu dimuat untuk orang ini (supaya Beranda tidak bertanya ke database tanpa guna).
export function queuesFor(me: Me) {
  return {
    shipments: isFa(me) || isCeo(me), // sama dengan canApproveShipping, tanpa admin
    assets: isCeo(me) || isFaHeadOnly(me),
    feedback: me.dept_code === "CA", // sama dengan isFeedbackReviewer, tanpa admin
    leadStages: leadStagesFor(me),
    projects: isFa(me), // dana masuk dicatat F&A
  };
}

// ---------- Pengiriman: pilih opsi ongkir ----------
export type ShipmentLite = {
  id: string;
  number: string;
  purpose: string | null;
  stage_since: string;
  receiver_name: string | null;
  paid_by?: PaidBy | null;
};

export function shipmentItems(me: Me, rows: ShipmentLite[], nowMs = Date.now()): AttentionItem[] {
  if (!queuesFor(me).shipments) return [];
  return rows
    .filter((s) => s.paid_by !== "customer")
    .map((s) => {
      const sla = shipmentSlaStatus("requested", s.stage_since, nowMs);
      const late = sla?.overdue === true;
      return {
        key: `ship-${s.id}`,
        href: `/pengiriman/${s.id}`,
        title: s.receiver_name ? `Kirim ke ${s.receiver_name}` : s.purpose || s.number,
        meta: `${s.number} · Pengiriman`,
        badge: late ? "Setujui ongkir · lewat SLA 24 jam" : "Setujui ongkir",
        since: s.stage_since,
        late,
      };
    });
}

// ---------- Aset: usul hapus butuh CEO dan Head F&A ----------
export type AssetLite = {
  id: string;
  code: string | null;
  name: string;
  status_since: string;
  disposal_ceo_at: string | null;
  disposal_fa_at: string | null;
};

export function assetItems(me: Me, rows: AssetLite[]): AttentionItem[] {
  return rows.flatMap((a) => {
    const badge =
      isCeo(me) && !a.disposal_ceo_at
        ? "Setujui hapus (CEO)"
        : isFaHeadOnly(me) && !a.disposal_fa_at
          ? "Setujui hapus (Head F&A)"
          : null;
    if (!badge) return [];
    return [
      {
        key: `asset-${a.id}`,
        href: `/aset/${a.id}`,
        title: a.name,
        meta: `${a.code ?? "Aset"} · Usul hapus aset`,
        badge,
        since: a.status_since,
      },
    ];
  });
}

// ---------- Masukan baru untuk ditinjau (Corporate Affairs) ----------
export type FeedbackLite = { id: string; number: string; category: FeedbackCategory; status_since: string };

export function feedbackItems(me: Me, rows: FeedbackLite[]): AttentionItem[] {
  if (!queuesFor(me).feedback) return [];
  return rows.map((f) => ({
    key: `fb-${f.id}`,
    // Sengaja tanpa isi/pengirim: masukan bisa anonim.
    href: "/komunitas/tinjau",
    title: `Masukan baru (${CATEGORY_LABEL[f.category] ?? f.category})`,
    meta: `${f.number} · Masukan & Komunitas`,
    badge: "Tinjau masukan",
    since: f.status_since,
  }));
}

// ---------- Lead penjualan: langkah yang dipegang orang lain, bukan pemilik lead ----------
// Sama dengan change_lead_stage (migrasi 093): Quotation -> Finance (SLA 3 jam) & CMO (bila diskon/custom),
// Closing -> Finance (invoice/lunas), Lunas/Work order -> TechOps.
export function leadStagesFor(me: Me): LeadStage[] {
  return [
    ...new Set<LeadStage>([
      ...(isCmo(me) || isCeo(me) ? (["quotation"] as LeadStage[]) : []),
      ...(isFa(me) ? (["quotation", "won"] as LeadStage[]) : []),
      ...(isTo(me) ? (["paid", "work_order"] as LeadStage[]) : []),
    ]),
  ];
}

export type LeadLite = { id: string; number: string; customer: string; stage: LeadStage; stage_since: string };

export function leadItems(me: Me, rows: LeadLite[], nowMs = Date.now()): AttentionItem[] {
  const stages = leadStagesFor(me);
  return rows.flatMap((l) => {
    if (!stages.includes(l.stage)) return [];
    const sla = leadSlaStatus(l.stage, l.stage_since, nowMs);
    const late = l.stage === "quotation" && isFa(me) && sla?.overdue === true;
    const badge =
      l.stage === "quotation"
        ? isFa(me)
          ? late
            ? "Buat quotation · lewat SLA 3 jam"
            : "Buat quotation (SLA 3 jam)"
          : "Setujui quotation (CMO)"
        : l.stage === "won"
          ? "Invoice & konfirmasi bayar (Finance)"
          : l.stage === "paid"
            ? "Buat work order"
            : l.stage === "work_order"
              ? "Instalasi & BAST"
              : null;
    if (!badge) return [];
    return [
      {
        key: `lead-${l.id}`,
        href: `/penjualan/${l.id}`,
        title: l.customer,
        meta: `${l.number} · ${LEAD_STAGE_LABEL[l.stage]}`,
        badge,
        since: l.stage_since,
        late,
      },
    ];
  });
}

// ---------- Proyek di Eksekusi tanpa dana masuk (F&A) ----------
export type ProjectLite = {
  id: string;
  number: string;
  name: string;
  type?: string;
  stage_since: string;
  revenues: { id: string }[] | null;
  capital?: { id: string }[] | null; // transaksi jurnal "Modal masuk" (Aquagrowth, audit D-1)
};

// Sudah ada dana masuk: Aquagrowth = modal di jurnal proyek atau pendapatan lama; jenis lain = pendapatan.
export const projectHasIncome = (p: ProjectLite) =>
  (p.revenues ?? []).length > 0 || (p.type === "aquagrowth" && (p.capital ?? []).length > 0);

export function projectIncomeItems(me: Me, rows: ProjectLite[]): AttentionItem[] {
  if (!queuesFor(me).projects) return [];
  return rows
    .filter((p) => !projectHasIncome(p))
    .map((p) => ({
      key: `proj-${p.id}`,
      href: `/projects/${p.id}#dana-masuk`,
      title: p.name,
      meta: `${p.number} · Proyek`,
      badge: "Catat dana masuk",
      since: p.stage_since,
    }));
}

// Yang paling lama menunggu di atas.
export function byWaitingLongest<T extends { since: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.since ?? "").localeCompare(b.since ?? ""));
}
