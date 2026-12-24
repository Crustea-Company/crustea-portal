"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import {
  disconnectGoogleDrive,
  fetchDriveFileStream,
  getDriveStatus,
  trashGoogleDriveFile,
  uploadToGoogleDrive,
  verifyDriveFolderAccess,
  type DriveStatusView,
} from "@/lib/gdrive";
import {
  getSpreadsheetMeta,
  loadLegalGoogleConfig,
  saveLegalGoogleConfig,
  type LegalGoogleConfig,
} from "@/lib/gsheets";
import { cleanupExpiredPendingDriveUploads } from "@/lib/drive-cleanup";

export async function refreshDriveQuotaAction(): Promise<{
  ok: boolean;
  message: string;
  status?: DriveStatusView;
}> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") {
    return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  }

  const status = await getDriveStatus(true);
  revalidatePath("/admin");

  if (status.error) {
    return { ok: false, message: status.error, status };
  }
  if (!status.connected) {
    return { ok: false, message: "Google Drive belum dihubungkan.", status };
  }
  return { ok: true, message: "Informasi akun dan sisa kuota Google Drive berhasil diperbarui.", status };
}

export async function testDriveConnectionAction(): Promise<{
  ok: boolean;
  message: string;
  status?: DriveStatusView;
}> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") {
    return { ok: false, message: "Hanya admin yang boleh menjalankan uji koneksi." };
  }

  try {
    const sampleText = `Uji koneksi Crustea Portal (${new Date().toISOString()})`;
    const bytes = new TextEncoder().encode(sampleText);

    const uploaded = await uploadToGoogleDrive({
      fileName: `uji-koneksi-${Date.now()}.txt`,
      mimeType: "text/plain",
      sizeBytes: bytes.byteLength,
      body: bytes,
      folderSegments: ["_Uji Koneksi"],
    });

    const readRes = await fetchDriveFileStream(uploaded.driveFileId);
    if (!readRes.ok) {
      await trashGoogleDriveFile(uploaded.driveFileId);
      return { ok: false, message: `File uji berhasil diunggah, tetapi gagal dibaca ulang (HTTP ${readRes.status}).` };
    }
    const downloaded = await readRes.text();
    const trashRes = await trashGoogleDriveFile(uploaded.driveFileId);
    if (!trashRes.ok) {
      return {
        ok: false,
        message: `Upload & baca berhasil, tetapi gagal memindahkan file uji ke Sampah Drive: ${trashRes.message}`,
      };
    }
    if (downloaded !== sampleText) {
      return { ok: false, message: "Isi file yang dibaca kembali dari Google Drive tidak cocok." };
    }

    const status = await getDriveStatus(true);
    revalidatePath("/admin");
    return {
      ok: true,
      message: "Uji koneksi berhasil! Folder, unggah file, baca file, dan hapus ke Sampah Google Drive semuanya berjalan normal.",
      status,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message || "Uji koneksi ke Google Drive gagal." };
  }
}

export async function cleanupPendingDriveAction(): Promise<{
  ok: boolean;
  message: string;
  status?: DriveStatusView;
}> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") {
    return { ok: false, message: "Hanya admin yang boleh membersihkan file sementara." };
  }

  const res = await cleanupExpiredPendingDriveUploads();
  const status = await getDriveStatus(false);
  revalidatePath("/admin");

  if (!res.ok) return { ok: false, message: res.message, status };
  if (res.skipped === "drive_not_connected") {
    return { ok: false, message: "Google Drive belum dihubungkan.", status };
  }
  if (res.checked === 0) {
    return {
      ok: true,
      message: "Tidak ada file sementara (> 24 jam) yang perlu dibersihkan. Penyimpanan sudah bersih.",
      status,
    };
  }
  const extra = res.remaining > 0 ? ` Sisa ${res.remaining} file akan dibersihkan pada putaran berikutnya.` : "";
  const failNote = res.failed > 0 ? ` (${res.failed} gagal: ${res.errors[0] ?? "coba lagi nanti"})` : "";
  return {
    ok: res.failed === 0,
    message: `Berhasil memindahkan ${res.trashed} file sementara (> 24 jam) ke Sampah Google Drive.${failNote}${extra}`,
    status,
  };
}

export async function disconnectDriveAction(): Promise<{
  ok: boolean;
  message: string;
  status?: DriveStatusView;
}> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") {
    return { ok: false, message: "Hanya admin yang boleh memutuskan sambungan." };
  }

  const res = await disconnectGoogleDrive();
  revalidatePath("/admin");
  if (!res.ok) return { ok: false, message: res.message };

  const status = await getDriveStatus(false);
  return {
    ok: true,
    message: "Sambungan Google Drive diputuskan. File yang sudah ada di Google Drive tidak dihapus.",
    status,
  };
}

export type LegalGoogleCheckItem = {
  key: keyof LegalGoogleConfig;
  label: string;
  ok: boolean;
  message: string;
};

export async function saveLegalGoogleConfigAction(input: LegalGoogleConfig): Promise<{
  ok: boolean;
  message: string;
  config?: LegalGoogleConfig;
}> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") {
    return { ok: false, message: "Hanya admin yang boleh menyimpan pengaturan Legal & Persuratan." };
  }

  const res = await saveLegalGoogleConfig(input);
  if (!res.ok) return { ok: false, message: res.message };

  revalidatePath("/admin");
  return {
    ok: true,
    message: "Pengaturan folder Drive & Google Sheets Legal berhasil disimpan. Klik 'Uji Akses Folder & Sheets' untuk memastikan semua terhubung.",
    config: res.config,
  };
}

export async function testLegalGoogleConfigAction(input?: LegalGoogleConfig): Promise<{
  ok: boolean;
  message: string;
  checks: LegalGoogleCheckItem[];
}> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") {
    return { ok: false, message: "Hanya admin yang boleh menguji koneksi Legal & Persuratan.", checks: [] };
  }

  let cfg: LegalGoogleConfig;
  if (input) {
    const saved = await saveLegalGoogleConfig(input);
    if (!saved.ok) return { ok: false, message: saved.message, checks: [] };
    cfg = saved.config;
  } else {
    cfg = await loadLegalGoogleConfig();
  }

  const [suratRes, trackerRes, hrFolderRes, legalFolderRes] = await Promise.all([
    getSpreadsheetMeta(cfg.suratSheetId),
    getSpreadsheetMeta(cfg.trackerSheetId),
    verifyDriveFolderAccess(cfg.hrFolderId),
    verifyDriveFolderAccess(cfg.legalFolderId),
  ]);

  const checks: LegalGoogleCheckItem[] = [
    { key: "suratSheetId", label: "Google Sheets — Database Nomor Surat", ok: suratRes.ok, message: suratRes.message },
    { key: "trackerSheetId", label: "Google Sheets — Tracker Dokumen Legal", ok: trackerRes.ok, message: trackerRes.message },
    { key: "hrFolderId", label: "Folder Drive — Kontrak Kerja & NDA Karyawan", ok: hrFolderRes.ok, message: hrFolderRes.message },
    { key: "legalFolderId", label: "Folder Drive — PKS / MOU / NDA Mitra / BAST", ok: legalFolderRes.ok, message: legalFolderRes.message },
  ];

  const allOk = checks.every((c) => c.ok);
  revalidatePath("/admin");
  return {
    ok: allOk,
    message: allOk
      ? "Semua 4 akses (2 Google Sheets + 2 folder Drive) berhasil terhubung dan siap dipakai!"
      : "Ada akses yang belum siap. Periksa detail per item di bawah (pastikan sudah klik 'Ganti / Sambung Ulang Akun' di atas agar izin baru aktif).",
    checks,
  };
}
