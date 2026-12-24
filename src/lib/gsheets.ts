// Penghubung server ke Google Sheets API v4 (memakai token OAuth akun Gmail pusat dari gdrive.ts).
// HANYA untuk kode server (jangan diimpor dari komponen "use client").
// Tanpa pustaka NPM tambahan: memakai fetch standar Node.js.

import { getDriveConfigMap, getGoogleAccessToken, saveDriveConfigMap } from "@/lib/gdrive";

const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";

export type LegalGoogleConfig = {
  suratSheetId: string;
  trackerSheetId: string;
  hrFolderId: string;
  legalFolderId: string;
};

const CONFIG_KEYS = {
  suratSheetId: "legal_surat_sheet_id",
  trackerSheetId: "legal_tracker_sheet_id",
  hrFolderId: "legal_hr_folder_id",
  legalFolderId: "legal_docs_folder_id",
} as const;

/**
 * Ekstrak ID file/spreadsheet/folder dari tautan Google Drive/Sheets atau kembalikan ID mentah jika valid.
 */
export function extractGoogleResourceId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const patterns = [
    /\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/,
    /\/folders\/([a-zA-Z0-9_-]{10,})/,
    /\/file\/d\/([a-zA-Z0-9_-]{10,})/,
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m?.[1]) return m[1];
  }

  // Jika pengguna menempelkan ID mentah tanpa URL
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    return trimmed;
  }
  return "";
}

/**
 * Format nama tab + rentang sel menjadi notasi A1 yang aman untuk Google Sheets API v4.
 */
export function a1Range(sheetName: string, range: string): string {
  const escaped = sheetName.replace(/'/g, "''");
  const cleanRange = range.trim();
  return cleanRange ? `'${escaped}'!${cleanRange}` : `'${escaped}'`;
}

export async function loadLegalGoogleConfig(): Promise<LegalGoogleConfig> {
  const map = await getDriveConfigMap();
  return {
    suratSheetId: map[CONFIG_KEYS.suratSheetId] ?? "",
    trackerSheetId: map[CONFIG_KEYS.trackerSheetId] ?? "",
    hrFolderId: map[CONFIG_KEYS.hrFolderId] ?? "",
    legalFolderId: map[CONFIG_KEYS.legalFolderId] ?? "",
  };
}

export async function saveLegalGoogleConfig(
  input: LegalGoogleConfig,
): Promise<{ ok: true; config: LegalGoogleConfig } | { ok: false; message: string }> {
  const normalized: LegalGoogleConfig = {
    suratSheetId: extractGoogleResourceId(input.suratSheetId),
    trackerSheetId: extractGoogleResourceId(input.trackerSheetId),
    hrFolderId: extractGoogleResourceId(input.hrFolderId),
    legalFolderId: extractGoogleResourceId(input.legalFolderId),
  };

  if (input.suratSheetId.trim() && !normalized.suratSheetId) {
    return { ok: false, message: "Link atau ID Google Sheets 'Database Nomor Surat' tidak valid." };
  }
  if (input.trackerSheetId.trim() && !normalized.trackerSheetId) {
    return { ok: false, message: "Link atau ID Google Sheets 'Tracker Dokumen Legal' tidak valid." };
  }
  if (input.hrFolderId.trim() && !normalized.hrFolderId) {
    return { ok: false, message: "Link atau ID folder Drive 'Kontrak Kerja & NDA Karyawan' tidak valid." };
  }
  if (input.legalFolderId.trim() && !normalized.legalFolderId) {
    return { ok: false, message: "Link atau ID folder Drive 'PKS / MOU / NDA Mitra / BAST' tidak valid." };
  }

  const res = await saveDriveConfigMap({
    [CONFIG_KEYS.suratSheetId]: normalized.suratSheetId,
    [CONFIG_KEYS.trackerSheetId]: normalized.trackerSheetId,
    [CONFIG_KEYS.hrFolderId]: normalized.hrFolderId,
    [CONFIG_KEYS.legalFolderId]: normalized.legalFolderId,
  });
  if (!res.ok) return res;
  return { ok: true, config: normalized };
}

async function readSheetsError(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim();
    if (!text) return `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string; status?: string } };
      if (parsed.error?.message) return parsed.error.message;
    } catch {
      // teks biasa
    }
    return text.slice(0, 220);
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function getSpreadsheetMeta(spreadsheetId: string): Promise<{
  ok: boolean;
  title?: string;
  sheetNames?: string[];
  message: string;
}> {
  const id = spreadsheetId.trim();
  if (!id) return { ok: false, message: "ID Google Sheets belum diisi." };
  try {
    const accessToken = await getGoogleAccessToken();
    const res = await fetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(id)}?fields=properties.title,sheets.properties.title`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      },
    );
    if (!res.ok) {
      const err = await readSheetsError(res);
      if (res.status === 403 && /insufficient|scope|permission/i.test(err)) {
        return {
          ok: false,
          message:
            "Izin Google Sheets belum aktif di token saat ini. Klik tombol 'Ganti / Sambung Ulang Akun' di atas agar izin baru (Drive + Sheets) tersimpan.",
        };
      }
      if (res.status === 404) {
        return {
          ok: false,
          message: "Google Sheets tidak ditemukan. Pastikan link/ID benar dan sudah di-share ke akun Gmail pusat.",
        };
      }
      return { ok: false, message: `Gagal mengakses Google Sheets: ${err}` };
    }
    const data = (await res.json()) as {
      properties?: { title?: string };
      sheets?: { properties?: { title?: string } }[];
    };
    const title = data.properties?.title ?? id;
    const sheetNames = (data.sheets ?? []).map((s) => s.properties?.title ?? "").filter(Boolean);
    return {
      ok: true,
      title,
      sheetNames,
      message: `Terhubung ke "${title}" (${sheetNames.length} tab: ${sheetNames.join(", ")}).`,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function readSheetValues(spreadsheetId: string, range: string): Promise<string[][]> {
  const accessToken = await getGoogleAccessToken();
  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new Error(`Gagal membaca Google Sheets (${range}): ${await readSheetsError(res)}`);
  }
  const data = (await res.json()) as { values?: string[][] };
  return data.values ?? [];
}

export async function readSheetFormulas(spreadsheetId: string, range: string): Promise<string[][]> {
  const accessToken = await getGoogleAccessToken();
  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMULA`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new Error(`Gagal membaca rumus Google Sheets (${range}): ${await readSheetsError(res)}`);
  }
  const data = (await res.json()) as { values?: string[][] };
  return data.values ?? [];
}

// Perbarui beberapa rentang sel sekaligus dalam 1 panggilan tanpa menyentuh kolom rumus di antaranya.
export async function batchUpdateSheetValues(
  spreadsheetId: string,
  data: { range: string; values: (string | number | null)[][] }[],
): Promise<{ totalUpdatedCells: number }> {
  const accessToken = await getGoogleAccessToken();
  const res = await fetch(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      valueInputOption: "USER_ENTERED",
      data,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Gagal memperbarui beberapa sel di Google Sheets: ${await readSheetsError(res)}`);
  }
  const parsed = (await res.json()) as { totalUpdatedCells?: number };
  return { totalUpdatedCells: parsed.totalUpdatedCells ?? 0 };
}

export async function appendSheetRows(
  spreadsheetId: string,
  range: string,
  rows: (string | number | null)[][],
): Promise<{ updatedRange: string; updatedRows: number }> {
  const accessToken = await getGoogleAccessToken();
  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ values: rows }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!res.ok) {
    throw new Error(`Gagal menambah baris ke Google Sheets: ${await readSheetsError(res)}`);
  }
  const data = (await res.json()) as { updates?: { updatedRange?: string; updatedRows?: number } };
  return {
    updatedRange: data.updates?.updatedRange ?? "",
    updatedRows: data.updates?.updatedRows ?? rows.length,
  };
}

export async function updateSheetValues(
  spreadsheetId: string,
  range: string,
  values: (string | number | null)[][],
): Promise<{ updatedRange: string; updatedRows: number }> {
  const accessToken = await getGoogleAccessToken();
  const res = await fetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ values }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!res.ok) {
    throw new Error(`Gagal memperbarui baris di Google Sheets: ${await readSheetsError(res)}`);
  }
  const data = (await res.json()) as { updatedRange?: string; updatedRows?: number };
  return {
    updatedRange: data.updatedRange ?? range,
    updatedRows: data.updatedRows ?? values.length,
  };
}
