// Pembersihan otomatis file sementara (drive_uploads status = 'pending' > 24 jam) ke Sampah (Trash) Google Drive.
// Dipanggil oleh cron harian (/api/cron/bersih-drive) dan tombol manual di Admin → Google Drive.

import { getDriveStatus, trashGoogleDriveFile } from "@/lib/gdrive";
import { createServiceClient } from "@/lib/supabase/service";

export const PENDING_UPLOAD_MAX_AGE_HOURS = 24;
export const CLEANUP_BATCH_LIMIT = 50;
export const CLEANUP_TIME_BUDGET_MS = 45_000;

export type CleanupItemOutcome =
  | { id: string; ok: true }
  | { id: string; ok: false; message: string };

export type DriveCleanupResult =
  | {
      ok: true;
      skipped?: "drive_not_connected";
      cutoffIso: string;
      checked: number;
      trashed: number;
      failed: number;
      remaining: number;
      errors: string[];
    }
  | { ok: false; message: string };

export function pendingCutoffIso(now: Date = new Date(), maxAgeHours = PENDING_UPLOAD_MAX_AGE_HOURS): string {
  const safeHours = Number.isFinite(maxAgeHours) && maxAgeHours > 0 ? maxAgeHours : PENDING_UPLOAD_MAX_AGE_HOURS;
  return new Date(now.getTime() - safeHours * 3_600_000).toISOString();
}

export function summarizeCleanupOutcomes(outcomes: CleanupItemOutcome[]): {
  checked: number;
  trashed: number;
  failed: number;
  errors: string[];
} {
  let trashed = 0;
  let failed = 0;
  const errors: string[] = [];
  for (const item of outcomes) {
    if (item.ok) {
      trashed += 1;
    } else {
      failed += 1;
      if (errors.length < 5) errors.push(item.message);
    }
  }
  return { checked: outcomes.length, trashed, failed, errors };
}

export async function cleanupExpiredPendingDriveUploads(opts?: {
  maxAgeHours?: number;
  batchLimit?: number;
  timeBudgetMs?: number;
  refreshQuota?: boolean;
}): Promise<DriveCleanupResult> {
  const svc = createServiceClient();
  if (!svc) {
    return { ok: false, message: "SUPABASE_SECRET_KEY belum diatur di server." };
  }

  const now = new Date();
  const cutoffIso = pendingCutoffIso(now, opts?.maxAgeHours ?? PENDING_UPLOAD_MAX_AGE_HOURS);
  const batchLimit = Math.min(200, Math.max(1, opts?.batchLimit ?? CLEANUP_BATCH_LIMIT));
  const deadline = Date.now() + (opts?.timeBudgetMs ?? CLEANUP_TIME_BUDGET_MS);

  // Jika Google Drive belum dihubungkan, tidak perlu error 500 — cukup lapor dilewati.
  const { data: conn, error: connErr } = await svc.from("drive_connection").select("id").eq("id", true).maybeSingle();
  if (connErr) {
    return { ok: false, message: `Gagal memeriksa koneksi Google Drive: ${connErr.message}` };
  }
  if (!conn) {
    return {
      ok: true,
      skipped: "drive_not_connected",
      cutoffIso,
      checked: 0,
      trashed: 0,
      failed: 0,
      remaining: 0,
      errors: [],
    };
  }

  const [{ data: rows, error: listErr }, { count: totalBefore }] = await Promise.all([
    svc
      .from("drive_uploads")
      .select("id, drive_file_id, name")
      .eq("status", "pending")
      .lt("created_at", cutoffIso)
      .order("created_at", { ascending: true })
      .limit(batchLimit),
    svc
      .from("drive_uploads")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .lt("created_at", cutoffIso),
  ]);

  if (listErr) {
    return { ok: false, message: `Gagal membaca daftar file sementara: ${listErr.message}` };
  }

  const list = rows ?? [];
  const outcomes: CleanupItemOutcome[] = [];
  const trashedAtIso = new Date().toISOString();

  for (const row of list) {
    if (Date.now() >= deadline) break;
    const res = await trashGoogleDriveFile(row.drive_file_id as string);
    if (!res.ok) {
      outcomes.push({ id: row.id as string, ok: false, message: `${row.name}: ${res.message}` });
      continue;
    }
    // Filter .eq("status", "pending") agar aman jika file baru saja disimpan tepat pada detik yang sama.
    const { error: updErr } = await svc
      .from("drive_uploads")
      .update({ status: "trashed", trashed_at: trashedAtIso })
      .eq("id", row.id)
      .eq("status", "pending");
    if (updErr) {
      outcomes.push({ id: row.id as string, ok: false, message: `${row.name}: ${updErr.message}` });
    } else {
      outcomes.push({ id: row.id as string, ok: true });
    }
  }

  const summary = summarizeCleanupOutcomes(outcomes);
  const remaining = Math.max(0, (totalBefore ?? list.length) - summary.trashed);

  if (opts?.refreshQuota !== false) {
    // Segarkan info kuota di database agar halaman Admin → Google Drive selalu terbaru.
    await getDriveStatus(true).catch(() => null);
  }

  return {
    ok: true,
    cutoffIso,
    checked: summary.checked,
    trashed: summary.trashed,
    failed: summary.failed,
    remaining,
    errors: summary.errors,
  };
}
