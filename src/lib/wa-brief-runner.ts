// Pengirim Morning Brief (08.00 WIB) & Afternoon Brief (16.00 WIB) ke Grup WA divisi lewat WAHA.
// Dipanggil otomatis di akhir `/api/cron/notifikasi` (tiap 5 menit, tanpa perlu jadwal pg_cron baru)
// dan dapat dipicu manual lewat `/api/cron/whatsapp?brief=morning|afternoon` atau tombol Tes Brief di Admin.

import type { SupabaseClient } from "@supabase/supabase-js";
import { jakartaToUtc } from "@/lib/calendar";
import { isWorkday, jakartaDay, type DigestEvent } from "@/lib/daily-email";
import type { AssetLite, FeedbackLite, LeadLite, ProjectLite, ShipmentLite } from "@/lib/attention";
import { addDays, siteBaseUrl } from "@/lib/reminder-brief";
import { fetchFlashRows } from "@/lib/reminder-brief-data";
import { sendWahaText, wahaConfigured } from "@/lib/waha";
import type { ApprovedLeavePublic } from "@/lib/leave";
import { briefSlotForNow, buildDeptWaBrief, type WaBriefInputs, type WaBriefSlot } from "@/lib/wa-brief";

export type WaBriefRunSummary = {
  configured: boolean;
  slot: WaBriefSlot | null;
  skippedReason?: string;
  sentGroups: number;
  emptyGroups: number;
  alreadySentGroups: number;
  failedGroups: number;
  error?: string;
};

type ChannelWithBrief = {
  dept_code: string;
  group_id: string | null;
  group_name: string | null;
  enabled: boolean;
  brief_enabled?: boolean | null;
};

type EventRow = Omit<DigestEvent, "people"> & { calendar_event_people: { employee_id: string }[] };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isMissingRelation(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    (/wa_brief_log|wa_channels/i.test(err.message ?? "") && /does not exist|schema cache/i.test(err.message ?? ""))
  );
}

/** Muat seluruh data Reminder + Antrean + Acara sekali saja (Promise.all) untuk semua divisi. */
export async function loadWaBriefInputs(sb: SupabaseClient, today: string): Promise<WaBriefInputs> {
  const [flashRows, shipRes, assetRes, fbRes, leadRes, projRes, evRes, leaveRes] = await Promise.all([
    fetchFlashRows(sb, today),
    sb
      .from("shipments")
      .select("id, number, purpose, stage_since, receiver_name, paid_by")
      .eq("stage", "requested")
      .order("stage_since")
      .limit(50),
    sb
      .from("assets")
      .select("id, code, name, status_since, disposal_ceo_at, disposal_fa_at")
      .eq("status", "disposal_proposed")
      .limit(50),
    sb
      .from("feedback_items")
      .select("id, number, category, status_since")
      .eq("status", "new")
      .order("status_since")
      .limit(50),
    sb
      .from("sales_leads")
      .select("id, number, customer, stage, stage_since")
      .in("stage", ["quotation", "won", "paid", "work_order"])
      .order("stage_since")
      .limit(50),
    sb
      .from("aqua_projects")
      .select("id, number, name, type, stage_since, revenues(id), capital:project_transactions(id)")
      .eq("stage", "execution")
      .eq("capital.kind", "capital_in")
      .order("stage_since")
      .limit(50),
    sb
      .from("calendar_events")
      .select("id, title, starts_at, ends_at, all_day, location, visibility, dept_code, created_by, calendar_event_people(employee_id)")
      .lt("starts_at", jakartaToUtc(addDays(today, 1)))
      .or(`ends_at.gte."${jakartaToUtc(today)}",and(ends_at.is.null,starts_at.gte."${jakartaToUtc(today)}")`),
    sb.rpc("calendar_approved_leaves", { p_from: today, p_to: today }),
  ]);

  const err = [shipRes, assetRes, fbRes, leadRes, projRes, evRes].find((r) => r.error)?.error;
  if (err) throw new Error(`Gagal memuat data Brief WA: ${err.message}`);

  const events: DigestEvent[] = ((evRes.data ?? []) as unknown as EventRow[]).map(({ calendar_event_people, ...ev }) => ({
    ...ev,
    people: (calendar_event_people ?? []).map((p) => p.employee_id),
  }));

  return {
    flashRows,
    shipments: (shipRes.data ?? []) as ShipmentLite[],
    assets: (assetRes.data ?? []) as AssetLite[],
    feedback: (fbRes.data ?? []) as FeedbackLite[],
    leads: (leadRes.data ?? []) as LeadLite[],
    projects: (projRes.data ?? []) as unknown as ProjectLite[],
    events,
    leavesToday: leaveRes.error ? [] : ((leaveRes.data ?? []) as ApprovedLeavePublic[]),
  };
}

export async function runWhatsAppBriefs(
  sb: SupabaseClient,
  now = new Date(),
  options: {
    forceSlot?: WaBriefSlot;
    onlyDept?: string;
    skipLog?: boolean;
    delayMs?: number;
    budgetMs?: number;
  } = {},
): Promise<WaBriefRunSummary> {
  if (!wahaConfigured()) {
    return {
      configured: false,
      slot: null,
      sentGroups: 0,
      emptyGroups: 0,
      alreadySentGroups: 0,
      failedGroups: 0,
    };
  }

  const slotInfo = options.forceSlot
    ? { today: jakartaDay(now), slot: options.forceSlot }
    : briefSlotForNow(now);

  if (!slotInfo) {
    return {
      configured: true,
      slot: null,
      skippedReason: "Di luar jendela jadwal Morning (08.00 WIB) / Afternoon (16.00 WIB).",
      sentGroups: 0,
      emptyGroups: 0,
      alreadySentGroups: 0,
      failedGroups: 0,
    };
  }

  const { today, slot } = slotInfo;
  const startedAt = Date.now();
  const budgetMs = options.budgetMs ?? 20_000;
  const delayMs = options.delayMs ?? 1_500;

  // Cek hari kerja (Senin–Jumat, bukan hari libur) kecuali mode uji manual.
  const [holidayRes, channelsRes, deptsRes] = await Promise.all([
    sb.from("holidays").select("date").eq("date", today),
    // select("*") agar tetap jalan meski kolom brief_enabled (migrasi 096) belum ditambah.
    sb.from("wa_channels").select("*"),
    sb.from("departments").select("code, name"),
  ]);

  const baseErr = holidayRes.error ?? channelsRes.error ?? deptsRes.error;
  if (baseErr) {
    if (isMissingRelation(baseErr)) {
      return {
        configured: true,
        slot,
        skippedReason: "Tabel wa_channels belum ada (migrasi 095 belum dijalankan).",
        sentGroups: 0,
        emptyGroups: 0,
        alreadySentGroups: 0,
        failedGroups: 0,
      };
    }
    return {
      configured: true,
      slot,
      sentGroups: 0,
      emptyGroups: 0,
      alreadySentGroups: 0,
      failedGroups: 0,
      error: baseErr.message,
    };
  }

  if (!options.forceSlot) {
    const holidays = new Set((holidayRes.data ?? []).map((h) => h.date as string));
    if (!isWorkday(today, holidays)) {
      return {
        configured: true,
        slot,
        skippedReason: "Bukan hari kerja (akhir pekan atau hari libur).",
        sentGroups: 0,
        emptyGroups: 0,
        alreadySentGroups: 0,
        failedGroups: 0,
      };
    }
  }

  const targets = ((channelsRes.data ?? []) as ChannelWithBrief[]).filter((c) => {
    if (options.onlyDept && c.dept_code !== options.onlyDept) return false;
    if (!c.group_id?.trim()) return false;
    if (!options.onlyDept && (!c.enabled || c.brief_enabled === false)) return false;
    return true;
  });

  if (targets.length === 0) {
    return {
      configured: true,
      slot,
      skippedReason: "Tidak ada kanal divisi aktif untuk Brief WA.",
      sentGroups: 0,
      emptyGroups: 0,
      alreadySentGroups: 0,
      failedGroups: 0,
    };
  }

  // Cek mana yang sudah terkirim hari ini pada sesi ini (lewati bila skipLog = mode uji).
  const alreadySent = new Set<string>();
  if (!options.skipLog) {
    const logRes = await sb
      .from("wa_brief_log")
      .select("dept_code")
      .eq("brief_date", today)
      .eq("slot", slot);
    if (logRes.error) {
      if (isMissingRelation(logRes.error)) {
        return {
          configured: true,
          slot,
          skippedReason: "Migrasi 096_bot_whatsapp_brief.sql belum dijalankan.",
          sentGroups: 0,
          emptyGroups: 0,
          alreadySentGroups: 0,
          failedGroups: 0,
        };
      }
      return {
        configured: true,
        slot,
        sentGroups: 0,
        emptyGroups: 0,
        alreadySentGroups: 0,
        failedGroups: 0,
        error: logRes.error.message,
      };
    }
    for (const r of logRes.data ?? []) alreadySent.add(r.dept_code as string);
  }

  const remaining = targets.filter((c) => !alreadySent.has(c.dept_code));
  if (remaining.length === 0) {
    return {
      configured: true,
      slot,
      sentGroups: 0,
      emptyGroups: 0,
      alreadySentGroups: targets.length,
      failedGroups: 0,
    };
  }

  let inputs: WaBriefInputs;
  try {
    inputs = await loadWaBriefInputs(sb, today);
  } catch (e) {
    return {
      configured: true,
      slot,
      sentGroups: 0,
      emptyGroups: 0,
      alreadySentGroups: alreadySent.size,
      failedGroups: 0,
      error: (e as Error).message,
    };
  }

  const deptNames = new Map(
    ((deptsRes.data ?? []) as { code: string; name: string }[]).map((d) => [d.code, d.name]),
  );
  const baseUrl = siteBaseUrl();

  let sentGroups = 0;
  let emptyGroups = 0;
  let failedGroups = 0;
  let sentCountThisRun = 0;

  for (const ch of remaining) {
    if (sentCountThisRun > 0 && Date.now() - startedAt >= budgetMs) break;

    const built = buildDeptWaBrief({
      deptCode: ch.dept_code,
      deptName: deptNames.get(ch.dept_code),
      slot,
      today,
      now,
      inputs,
      siteUrl: baseUrl,
    });

    if (!built) {
      emptyGroups += 1;
      // Tandai juga bila kosong (agar tidak terus memuat ulang setiap 5 menit di jendela 45 menit).
      if (!options.skipLog) {
        await sb.from("wa_brief_log").upsert(
          { dept_code: ch.dept_code, brief_date: today, slot, item_count: 0 },
          { onConflict: "dept_code,brief_date,slot", ignoreDuplicates: true },
        );
      }
      continue;
    }

    // Klaim dulu baris log (primary key mencegah kirim ganda bila 2 cron jalan bersamaan).
    if (!options.skipLog) {
      const claim = await sb
        .from("wa_brief_log")
        .insert({ dept_code: ch.dept_code, brief_date: today, slot, item_count: built.itemCount });
      if (claim.error) {
        if (claim.error.code === "23505") {
          alreadySent.add(ch.dept_code);
          continue;
        }
        failedGroups += 1;
        continue;
      }
    }

    if (sentCountThisRun > 0 && delayMs > 0) {
      await sleep(delayMs);
    }

    const res = await sendWahaText(ch.group_id!.trim(), built.text);
    sentCountThisRun += 1;
    if (res.ok) {
      sentGroups += 1;
    } else {
      failedGroups += 1;
      // Gagal kirim = hapus klaim agar dicoba ulang pada siklus 5 menit berikutnya.
      if (!options.skipLog) {
        await sb
          .from("wa_brief_log")
          .delete()
          .eq("dept_code", ch.dept_code)
          .eq("brief_date", today)
          .eq("slot", slot);
      }
    }
  }

  return {
    configured: true,
    slot,
    sentGroups,
    emptyGroups,
    alreadySentGroups: alreadySent.size,
    failedGroups,
  };
}
