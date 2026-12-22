// Pembuat pesan Morning Brief (08.00 WIB) & Afternoon Brief (16.00 WIB) untuk Grup WA per divisi.
// Fungsi murni (tanpa akses database): memakai ulang data Reminder (reminder-brief) dan Antrean Perhatian (attention).

import { jakartaParts } from "@/lib/calendar";
import type { DigestEvent } from "@/lib/daily-email";
import {
  assetItems,
  byWaitingLongest,
  feedbackItems,
  leadItems,
  projectIncomeItems,
  shipmentItems,
  type AssetLite,
  type AttentionItem,
  type FeedbackLite,
  type LeadLite,
  type ProjectLite,
  type ShipmentLite,
} from "@/lib/attention";
import {
  daysUntil,
  formatDayLong,
  groupFlash,
  type Bucket,
  type FlashItem,
} from "@/lib/reminder-brief";
import { buildFlash, type FlashRows } from "@/lib/reminder-brief-data";
import { KIND_LABEL, isOverdue, requestActionFor, type RequestRow } from "@/lib/requests";
import { formatPublicLeaveLabel, type ApprovedLeavePublic } from "@/lib/leave";
import { compactWaTitle, DEFAULT_SITE_URL, WA_DEPT_FALLBACK } from "@/lib/wa-digest";

export type WaBriefSlot = "morning" | "afternoon";

export const WA_BRIEF_SECTION_MAX = 6;
export const WA_BRIEF_MORNING_HOUR = 8;
export const WA_BRIEF_AFTERNOON_HOUR = 16;
export const WA_BRIEF_WINDOW_MINUTES = 45;

export type WaBriefInputs = {
  flashRows: FlashRows;
  shipments: ShipmentLite[];
  assets: AssetLite[];
  feedback: FeedbackLite[];
  leads: LeadLite[];
  projects: ProjectLite[];
  events: DigestEvent[];
  leavesToday?: ApprovedLeavePublic[];
};

export type BuiltWaBrief = {
  deptCode: string;
  slot: WaBriefSlot;
  itemCount: number;
  text: string;
};

/**
 * Tentukan apakah waktu saat ini (WIB) berada di jendela Morning Brief (08.00–08.45 WIB)
 * atau Afternoon Brief (16.00–16.45 WIB). Jendela 45 menit menjaga agar brief tetap terkirim
 * meski satu siklus cron 5 menit tertunda, sementara `wa_brief_log` menjamin hanya terkirim 1×.
 */
export function briefSlotForNow(now: Date): { today: string; slot: WaBriefSlot } | null {
  const { date, time } = jakartaParts(now.toISOString());
  const [hour, minute] = time.split(":").map(Number);
  if (hour === WA_BRIEF_MORNING_HOUR && minute < WA_BRIEF_WINDOW_MINUTES) {
    return { today: date, slot: "morning" };
  }
  if (hour === WA_BRIEF_AFTERNOON_HOUR && minute < WA_BRIEF_WINDOW_MINUTES) {
    return { today: date, slot: "afternoon" };
  }
  return null;
}

// Peran perwakilan divisi untuk membaca antrean "butuh tindakan" lewat aturan resmi portal.
function deptPersona(deptCode: string) {
  return {
    id: `dept-${deptCode}`,
    email: "",
    full_name: deptCode,
    dept_code: deptCode,
    job_title: null,
    emp_status: "PKWTT" as const,
    app_role: deptCode === "MGT" ? ("ceo" as const) : ("head" as const),
    ats_required: false,
  };
}

function cleanSiteUrl(raw: string | null | undefined): string {
  const s = (raw ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(s) ? s : DEFAULT_SITE_URL;
}

function eventRelevantToDept(ev: DigestEvent, deptCode: string): boolean {
  if (ev.visibility === "company") return true;
  if (ev.visibility === "dept") return ev.dept_code === deptCode;
  return false;
}

function formatEventLine(ev: DigestEvent): string {
  const title = compactWaTitle("program", ev.title, 48);
  const loc = ev.location?.trim() ? ` (${ev.location.trim().slice(0, 28)})` : "";
  if (ev.all_day) return `• Sepanjang hari — ${title}${loc}`;
  const { time } = jakartaParts(ev.starts_at);
  return `• ${time.replace(":", ".")} — ${title}${loc}`;
}

function formatFlashBullet(item: FlashItem, today: string): string {
  if (item.kind === "request") {
    const wait = item.waitingOn ? ` — ${item.waitingOn}` : "";
    const diff = daysUntil(item.due, today);
    const sla = diff < 0 ? ` (SLA -${-diff}h)` : diff === 0 ? " (SLA hari ini)" : "";
    return `• ${item.code} ${item.title}${wait}${sla}`;
  }
  const title = compactWaTitle(
    item.kind === "task" ? "tugas" : item.kind === "shipment" ? "pengiriman" : "program",
    item.title,
    46,
  );
  const who = item.people.length ? ` · _${item.people.slice(0, 2).join(", ")}_` : "";
  const diff = daysUntil(item.due, today);
  const late = diff < 0 ? ` (lewat ${-diff}h)` : "";
  const prefix = item.kind === "shipment" ? "[Kirim] " : item.kind === "milestone" ? "[Milestone] " : "";
  return `• ${prefix}${title}${who}${late}`;
}

function formatAttentionBullet(item: AttentionItem): string {
  const title = compactWaTitle("pengajuan", item.title, 44);
  const urgent = item.late ? " 🔴" : "";
  return `• ${item.badge}${urgent}: ${item.meta.split(" · ")[0]} — ${title}`;
}

function buildSection(heading: string, lines: string[], extraLine?: string): string {
  const shown = lines.slice(0, WA_BRIEF_SECTION_MAX);
  const overflow = lines.length - shown.length;
  const body = [...shown];
  if (overflow > 0) body.push(`_…dan ${overflow} lainnya_`);
  if (extraLine) body.push(extraLine);
  return `${heading}\n${body.join("\n")}`;
}

function collectDeptAttention(deptCode: string, inputs: WaBriefInputs, nowMs: number): AttentionItem[] {
  const me = deptPersona(deptCode);

  // Pengajuan menunggu divisi hanya tampil di grup WA Finance (FA),
  // tanpa judul bebas & tanpa rupiah demi privasi di grup WA.
  const reqItems: AttentionItem[] =
    deptCode !== "FA"
      ? []
      : inputs.flashRows.requests.flatMap((r: RequestRow) => {
          const action = requestActionFor(me, r);
          if (!action) return [];
          const late = isOverdue(r);
          return [
            {
              key: `req-${r.id}`,
              href: `/pengajuan/${r.id}`,
              title: KIND_LABEL[r.kind],
              meta: `${r.number} · ${KIND_LABEL[r.kind]}`,
              badge: late ? `${action} (lewat SLA)` : action,
              since: r.status_since,
              late,
            },
          ];
        });

  const others = byWaitingLongest([
    ...shipmentItems(me, inputs.shipments, nowMs),
    ...assetItems(me, inputs.assets),
    ...feedbackItems(me, inputs.feedback),
    ...leadItems(me, inputs.leads, nowMs),
    ...projectIncomeItems(me, inputs.projects),
  ]).map((i) => ({ ...i, late: i.late === true }));

  return [...reqItems, ...others];
}

/**
 * Bangun pesan Morning / Afternoon Brief untuk 1 divisi.
 * Mengembalikan `null` jika divisi tersebut sedang tidak punya tanggungan, antrean, maupun acara (anti-spam).
 */
export function buildDeptWaBrief(params: {
  deptCode: string;
  deptName?: string;
  slot: WaBriefSlot;
  today: string;
  now: Date;
  inputs: WaBriefInputs;
  siteUrl?: string;
}): BuiltWaBrief | null {
  const { deptCode, slot, today, now, inputs } = params;
  const deptName = params.deptName ?? WA_DEPT_FALLBACK[deptCode] ?? deptCode;
  const me = deptPersona(deptCode);
  const base = cleanSiteUrl(params.siteUrl);

  // Ambil item Reminder (tugas, milestone, program, pengajuan khusus FA, kiriman) untuk divisi ini.
  const rawFlashItems = buildFlash(inputs.flashRows, {
    me,
    today,
    scope: { dept: deptCode },
  });
  const flashItems = deptCode === "FA" ? rawFlashItems : rawFlashItems.filter((i) => i.kind !== "request");
  const grouped = groupFlash(flashItems, today);

  const buckets: Record<Bucket, FlashItem[]> = { late: [], today: [], tomorrow: [], soon: [] };
  let oldCount = 0;
  for (const g of grouped) {
    for (const b of ["late", "today", "tomorrow", "soon"] as const) {
      buckets[b].push(...g.buckets[b]);
    }
    oldCount += g.oldCount;
  }

  // Ambil antrean butuh tindakan divisi (hindari duplikasi pengajuan yg sudah disebut di Terlambat/Hari Ini).
  const shownReqIds = new Set(
    [...buckets.late, ...buckets.today].filter((i) => i.kind === "request").map((i) => `req-${i.id}`),
  );
  const attention = collectDeptAttention(deptCode, inputs, now.getTime()).filter(
    (a) => !shownReqIds.has(a.key),
  );

  // Acara kalender & info cuti/izin hari ini hanya tampil di Morning Brief.
  const todayEvents =
    slot === "morning" ? inputs.events.filter((ev) => eventRelevantToDept(ev, deptCode)) : [];
  const todayLeaves =
    slot === "morning"
      ? (inputs.leavesToday ?? []).filter((lv) => lv.dept_code === deptCode)
      : [];

  const sections: string[] = [];
  let itemCount = 0;

  if (attention.length > 0) {
    itemCount += attention.length;
    const title =
      slot === "morning"
        ? `⚡ *Butuh Tindakan (${attention.length})*`
        : `⚡ *Masih Menunggu Tindakan (${attention.length})*`;
    sections.push(buildSection(title, attention.map(formatAttentionBullet)));
  }

  if (buckets.late.length > 0 || oldCount > 0) {
    itemCount += buckets.late.length + oldCount;
    const totalLate = buckets.late.length + oldCount;
    const lines = buckets.late.map((i) => formatFlashBullet(i, today));
    const oldNote = oldCount > 0 ? `_+${oldCount} item terlambat > 7 hari di portal_` : undefined;
    sections.push(buildSection(`🔴 *Terlambat (${totalLate})*`, lines, oldNote));
  }

  if (buckets.today.length > 0) {
    itemCount += buckets.today.length;
    const title =
      slot === "morning"
        ? `🟠 *Hari Ini (${buckets.today.length})*`
        : `🟠 *Jatuh Tempo Hari Ini (${buckets.today.length})*`;
    sections.push(
      buildSection(
        title,
        buckets.today.map((i) => formatFlashBullet(i, today)),
      ),
    );
  }

  if (slot === "morning") {
    if (buckets.tomorrow.length > 0) {
      itemCount += buckets.tomorrow.length;
      sections.push(
        buildSection(
          `🟡 *Besok (${buckets.tomorrow.length})*`,
          buckets.tomorrow.map((i) => formatFlashBullet(i, today)),
        ),
      );
    }

    if (buckets.soon.length > 0) {
      itemCount += buckets.soon.length;
      sections.push(
        buildSection(
          `🟢 *2–3 Hari Lagi (${buckets.soon.length})*`,
          buckets.soon.map((i) => formatFlashBullet(i, today)),
        ),
      );
    }

    if (todayEvents.length > 0) {
      itemCount += todayEvents.length;
      sections.push(buildSection(`📅 *Acara Hari Ini (${todayEvents.length})*`, todayEvents.map(formatEventLine)));
    }

    if (todayLeaves.length > 0) {
      itemCount += todayLeaves.length;
      sections.push(
        buildSection(
          `🏖️ *Cuti / Izin Hari Ini (${todayLeaves.length})*`,
          todayLeaves.map((lv) => `• ${formatPublicLeaveLabel(lv)}`),
        ),
      );
    }
  }

  if (sections.length === 0) return null;

  const icon = slot === "morning" ? "☀️" : "🌇";
  const label = slot === "morning" ? "Morning Brief" : "Afternoon Brief";
  const timeLabel = slot === "morning" ? "08.00 WIB" : "16.00 WIB";
  const header = `${icon} *${label} · ${deptName}*\n_${formatDayLong(today)} · ${timeLabel}_`;
  const footer = `🔗 Buka Reminder: ${base}/reminder`;

  return {
    deptCode,
    slot,
    itemCount,
    text: `${header}\n\n${sections.join("\n\n")}\n\n${footer}`,
  };
}
