"use client";

import { useState, useTransition } from "react";
import { formatDateTime } from "@/lib/format";
import { formatBytesId, quotaAlertLevel } from "@/lib/gdrive-rules";
import type { DriveStatusView } from "@/lib/gdrive";
import {
  cleanupPendingDriveAction,
  disconnectDriveAction,
  refreshDriveQuotaAction,
  testDriveConnectionAction,
} from "./drive-actions";

type Props = {
  initialStatus: DriveStatusView;
  notice?: { ok: boolean; text: string } | null;
};

export default function DriveManager({ initialStatus, notice = null }: Props) {
  const [status, setStatus] = useState<DriveStatusView>(initialStatus);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(notice);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const quota = quotaAlertLevel(status.quotaUsageBytes, status.quotaLimitBytes);
  const freeBytes =
    status.quotaLimitBytes !== null && status.quotaUsageBytes !== null
      ? Math.max(0, status.quotaLimitBytes - status.quotaUsageBytes)
      : null;

  function handleRefreshQuota() {
    setBanner(null);
    setBusy("quota");
    startTransition(async () => {
      const res = await refreshDriveQuotaAction();
      if (res.status) setStatus(res.status);
      setBanner({ ok: res.ok, text: res.message });
      setBusy(null);
    });
  }

  function handleTestConnection() {
    setBanner(null);
    setBusy("test");
    startTransition(async () => {
      const res = await testDriveConnectionAction();
      if (res.status) setStatus(res.status);
      setBanner({ ok: res.ok, text: res.message });
      setBusy(null);
    });
  }

  function handleCleanupPending() {
    setBanner(null);
    setBusy("cleanup");
    startTransition(async () => {
      const res = await cleanupPendingDriveAction();
      if (res.status) setStatus(res.status);
      setBanner({ ok: res.ok, text: res.message });
      setBusy(null);
    });
  }

  function handleDisconnect() {
    setBanner(null);
    setBusy("disconnect");
    startTransition(async () => {
      const res = await disconnectDriveAction();
      if (res.status) setStatus(res.status);
      setBanner({ ok: res.ok, text: res.message });
      setConfirmDisconnect(false);
      setBusy(null);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {banner && (
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            banner.ok
              ? "border-brand-200 bg-brand-50 text-brand-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {banner.text}
        </div>
      )}

      {status.migrationMissing && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Migrasi database belum dijalankan</p>
          <p className="mt-1">
            Jalankan dulu file <code className="font-mono">migrations/104_lampiran_google_drive.sql</code> di{" "}
            <strong>Supabase → SQL Editor</strong> agar tabel koneksi Google Drive tersedia.
          </p>
        </div>
      )}

      {!status.envConfigured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Kunci Google Drive belum lengkap di server</p>
          <p className="mt-1">
            Variabel lingkungan berikut belum terisi di <code className="font-mono">.env.local</code> (laptop uji) atau
            server produksi:
          </p>
          <ul className="mt-2 list-disc pl-5 font-mono text-xs">
            {status.missingEnv.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Kartu status sambungan */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-slate-900">Status Sambungan</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  status.connected
                    ? "bg-brand-100 text-brand-800"
                    : status.envConfigured
                      ? "bg-amber-100 text-amber-800"
                      : "bg-slate-200 text-slate-700"
                }`}
              >
                {status.connected
                  ? "Terhubung"
                  : status.envConfigured
                    ? "Belum dihubungkan"
                    : "Belum diatur di server"}
              </span>
            </div>
            {status.connected ? (
              <div className="mt-2 space-y-0.5 text-sm text-slate-600">
                <p>
                  Akun Gmail pusat:{" "}
                  <strong className="text-slate-900">{status.accountEmail}</strong>
                  {status.accountName ? ` (${status.accountName})` : ""}
                </p>
                {status.connectedAt && (
                  <p className="text-xs text-slate-500">
                    Terhubung sejak: {formatDateTime(status.connectedAt)} · Folder induk:{" "}
                    <span className="font-medium text-slate-700">Crustea Portal</span>
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-600">
                Hubungkan 1 akun Gmail pusat perusahaan agar karyawan bisa langsung mengunggah foto, dokumen, atau video
                pendek tanpa perlu login Google masing-masing.
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {status.envConfigured && !status.migrationMissing && (
              <a
                href="/api/admin/drive/connect"
                className="inline-flex items-center justify-center rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-800"
              >
                {status.connected ? "Ganti / Sambung Ulang Akun" : "Hubungkan Google Drive"}
              </a>
            )}
          </div>
        </div>

        {status.error && (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            Catatan terakhir: {status.error}
          </p>
        )}

        {status.connected && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={handleRefreshQuota}
              disabled={isPending}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busy === "quota" ? "Memeriksa kuota…" : "Cek Kuota Terbaru"}
            </button>
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isPending}
              className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-100 disabled:opacity-50"
            >
              {busy === "test" ? "Menguji koneksi…" : "Uji Koneksi (Upload & Hapus Tes)"}
            </button>
            <button
              type="button"
              onClick={handleCleanupPending}
              disabled={isPending}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busy === "cleanup" ? "Membersihkan…" : "Bersihkan File Sementara (> 24 Jam)"}
            </button>
            {!confirmDisconnect ? (
              <button
                type="button"
                onClick={() => setConfirmDisconnect(true)}
                disabled={isPending}
                className="ml-auto rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Putuskan Sambungan
              </button>
            ) : (
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs text-red-700">Yakin putuskan?</span>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={isPending}
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {busy === "disconnect" ? "Memutuskan…" : "Ya, Putuskan"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(false)}
                  disabled={isPending}
                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Kartu pemakaian kuota Google Drive */}
      {status.connected && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold text-slate-900">Pemakaian Kuota Google Drive</h3>
            {status.quotaCheckedAt && (
              <span className="text-xs text-slate-500">
                Terakhir dicek: {formatDateTime(status.quotaCheckedAt)}
              </span>
            )}
          </div>

          {quota.percent !== null ? (
            <>
              <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${
                    quota.level === "critical"
                      ? "bg-red-600"
                      : quota.level === "warn"
                        ? "bg-amber-500"
                        : "bg-brand-600"
                  }`}
                  style={{ width: `${Math.min(100, quota.percent)}%` }}
                />
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm text-slate-700">
                <span>
                  Terpakai <strong>{formatBytesId(status.quotaUsageBytes)}</strong> dari{" "}
                  <strong>{formatBytesId(status.quotaLimitBytes)}</strong> ({quota.percent.toString().replace(".", ",")}%)
                </span>
                {freeBytes !== null && (
                  <span className="text-slate-500">Sisa: {formatBytesId(freeBytes)}</span>
                )}
              </div>

              {quota.level === "warn" && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong>Perhatian (kuota ≥ 80%):</strong> Penyimpanan Google Drive mulai penuh. Pertimbangkan
                  mengosongkan Sampah (Trash) Drive atau menaikkan paket Google One sebelum kuota habis.
                </p>
              )}
              {quota.level === "critical" && (
                <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  <strong>Kuota hampir penuh (≥ 90%):</strong> Unggahan karyawan bisa segera gagal jika penyimpanan habis.
                  Segera tambah kapasitas Google One atau bersihkan file lama di akun Gmail pusat.
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-500">
              Informasi kuota belum tersedia. Klik <strong>Cek Kuota Terbaru</strong> di atas.
            </p>
          )}
        </div>
      )}

      {/* Ringkasan aturan keamanan & privasi */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
        <p className="font-semibold text-slate-800">Ringkasan Keamanan Penyimpanan</p>
        <ul className="mt-1.5 list-disc space-y-1 pl-4">
          <li>
            Izin terbatas (<code className="font-mono">drive.file</code>): portal hanya dapat mengakses folder{" "}
            <strong>Crustea Portal</strong> buatannya sendiri dan tidak dapat melihat file pribadi lain di akun Gmail.
          </li>
          <li>
            Semua file disimpan <strong>Privat</strong> di Google Drive dan hanya bisa dibuka melalui Crustea Portal oleh
            karyawan aktif yang memiliki hak akses modul terkait.
          </li>
          <li>
            Batas ukuran <strong>25 MB per file</strong> (foto kamera HP otomatis diperkecil); file yang dihapus pengguna
            atau file sementara yang batal disimpan (&gt; 24 jam) dipindahkan otomatis ke{" "}
            <strong>Trash (Sampah) Google Drive</strong> selama 30 hari sebelum dibersihkan otomatis oleh Google.
          </li>
        </ul>
      </div>
    </div>
  );
}
