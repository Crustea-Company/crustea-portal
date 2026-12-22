// Pengirim antrean `wa_outbox` ke server WAHA.
// Dipakai oleh `/api/cron/whatsapp` dan dipanggil otomatis dari `/api/cron/notifikasi` (tiap 5 menit).
// Aman bila WAHA belum diatur atau migrasi 095 belum dijalankan: berhenti rapi tanpa error.

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendWahaText, wahaConfigured } from "./waha";
import {
  planWaBatches,
  WA_MAX_ATTEMPTS,
  type WaChannelRow,
  type WaOutboxRow,
} from "./wa-digest";

const FETCH_LIMIT = 500;
const CHUNK = 200;
const RETENTION_DAYS = 30;

export type WaFlushSummary = {
  configured: boolean;
  skippedMigration?: boolean;
  batches: number;
  sentGroups: number;
  sentItems: number;
  failedGroups: number;
  deferredGroups: number;
  skippedItems: number;
  error?: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isMissingRelation(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /wa_outbox|wa_channels/i.test(err.message ?? "") && /does not exist|schema cache/i.test(err.message ?? "");
}

export async function flushWhatsAppOutbox(
  sb: SupabaseClient,
  now = new Date(),
  options: { budgetMs?: number; delayMs?: number } = {},
): Promise<WaFlushSummary> {
  if (!wahaConfigured()) {
    return {
      configured: false,
      batches: 0,
      sentGroups: 0,
      sentItems: 0,
      failedGroups: 0,
      deferredGroups: 0,
      skippedItems: 0,
    };
  }

  const startedAt = Date.now();
  const budgetMs = options.budgetMs ?? 20_000;
  const delayMs = options.delayMs ?? 1_500;

  // Semua query pembacaan berjalan bersamaan (Promise.all).
  const [channelsRes, deptsRes, pendingRes] = await Promise.all([
    sb.from("wa_channels").select("dept_code, group_id, group_name, enabled, show_amount"),
    sb.from("departments").select("code, name"),
    sb
      .from("wa_outbox")
      .select("id, dept_code, module, event_type, title, actor_name, amount, note, link, attempts, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(FETCH_LIMIT),
  ]);

  const readErr = channelsRes.error ?? deptsRes.error ?? pendingRes.error;
  if (readErr) {
    if (isMissingRelation(readErr)) {
      return {
        configured: true,
        skippedMigration: true,
        batches: 0,
        sentGroups: 0,
        sentItems: 0,
        failedGroups: 0,
        deferredGroups: 0,
        skippedItems: 0,
      };
    }
    return {
      configured: true,
      batches: 0,
      sentGroups: 0,
      sentItems: 0,
      failedGroups: 0,
      deferredGroups: 0,
      skippedItems: 0,
      error: `Gagal membaca antrean WA: ${readErr.message}`,
    };
  }

  const channels = new Map(
    ((channelsRes.data ?? []) as WaChannelRow[]).map((c) => [c.dept_code, c]),
  );
  const deptNames = new Map(
    ((deptsRes.data ?? []) as { code: string; name: string }[]).map((d) => [d.code, d.name]),
  );
  const pendingRows = (pendingRes.data ?? []) as WaOutboxRow[];

  const initial = planWaBatches(pendingRows, channels, deptNames, now, process.env.NEXT_PUBLIC_SITE_URL);

  // Tandai baris usang / kanal nonaktif sebagai skipped.
  if (initial.skipIds.length) {
    for (let i = 0; i < initial.skipIds.length; i += CHUNK) {
      await sb
        .from("wa_outbox")
        .update({ status: "skipped", error: "Kanal nonaktif atau antrean lewat 24 jam." })
        .in("id", initial.skipIds.slice(i, i + CHUNK))
        .eq("status", "pending");
    }
  }

  const candidateIds = initial.batches.flatMap((b) => b.ids);
  if (!candidateIds.length) {
    await pruneOldOutbox(sb, now);
    return {
      configured: true,
      batches: 0,
      sentGroups: 0,
      sentItems: 0,
      failedGroups: 0,
      deferredGroups: 0,
      skippedItems: initial.skipIds.length,
    };
  }

  // Klaim dulu (pending -> processing) sebelum mengirim supaya dua cron bertabrakan tidak kirim ganda.
  const claimed = new Set<number>();
  for (let i = 0; i < candidateIds.length; i += CHUNK) {
    const upd = await sb
      .from("wa_outbox")
      .update({ status: "processing" })
      .in("id", candidateIds.slice(i, i + CHUNK))
      .eq("status", "pending")
      .select("id");
    if (upd.error) {
      return {
        configured: true,
        batches: 0,
        sentGroups: 0,
        sentItems: 0,
        failedGroups: 0,
        deferredGroups: 0,
        skippedItems: initial.skipIds.length,
        error: `Gagal mengklaim antrean WA: ${upd.error.message}`,
      };
    }
    for (const r of upd.data ?? []) claimed.add(r.id as number);
  }

  const claimedRows = pendingRows.filter((r) => claimed.has(r.id));
  const finalPlan = planWaBatches(claimedRows, channels, deptNames, now, process.env.NEXT_PUBLIC_SITE_URL);
  const attemptsOf = new Map(claimedRows.map((r) => [r.id, r.attempts]));

  let sentGroups = 0;
  let sentItems = 0;
  let failedGroups = 0;
  let deferredGroups = 0;

  for (let idx = 0; idx < finalPlan.batches.length; idx++) {
    const batch = finalPlan.batches[idx];

    // Kalau waktu hampir habis, kembalikan sisa grup ke 'pending' untuk giliran 5 menit berikutnya.
    if (idx > 0 && Date.now() - startedAt >= budgetMs) {
      deferredGroups += 1;
      for (let i = 0; i < batch.ids.length; i += CHUNK) {
        await sb
          .from("wa_outbox")
          .update({ status: "pending" })
          .in("id", batch.ids.slice(i, i + CHUNK))
          .eq("status", "processing");
      }
      continue;
    }

    if (idx > 0 && delayMs > 0) {
      await sleep(delayMs);
    }

    const res = await sendWahaText(batch.groupId, batch.text);
    if (res.ok) {
      sentGroups += 1;
      sentItems += batch.ids.length;
      const sentAt = new Date().toISOString();
      for (let i = 0; i < batch.ids.length; i += CHUNK) {
        await sb
          .from("wa_outbox")
          .update({ status: "sent", sent_at: sentAt, error: null })
          .in("id", batch.ids.slice(i, i + CHUNK))
          .eq("status", "processing");
      }
    } else {
      failedGroups += 1;
      const maxPrev = Math.max(...batch.ids.map((id) => attemptsOf.get(id) ?? 0));
      const nextAttempts = maxPrev + 1;
      const finalStatus = res.retryable && nextAttempts < WA_MAX_ATTEMPTS ? "pending" : "failed";
      for (let i = 0; i < batch.ids.length; i += CHUNK) {
        await sb
          .from("wa_outbox")
          .update({ status: finalStatus, attempts: nextAttempts, error: res.error.slice(0, 300) })
          .in("id", batch.ids.slice(i, i + CHUNK))
          .eq("status", "processing");
      }
    }
  }

  await pruneOldOutbox(sb, now);

  return {
    configured: true,
    batches: finalPlan.batches.length,
    sentGroups,
    sentItems,
    failedGroups,
    deferredGroups,
    skippedItems: initial.skipIds.length,
  };
}

// Hapus riwayat terkirim/dilewati yang sudah lebih dari 30 hari agar database tetap ringan.
async function pruneOldOutbox(sb: SupabaseClient, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await sb
    .from("wa_outbox")
    .delete()
    .in("status", ["sent", "skipped"])
    .lt("created_at", cutoff);
}
