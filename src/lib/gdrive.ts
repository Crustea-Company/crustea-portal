// Penghubung server ke Google Drive API v3 (OAuth2, 1 akun Gmail pusat perusahaan).
// HANYA untuk kode server (jangan diimpor dari komponen "use client").
// Tanpa pustaka tambahan: memakai fetch & node:crypto standar Node.js.
//
// Izin (scope) yang dipakai: Google Drive (drive) & Google Sheets (spreadsheets)
// agar portal bisa mengunggah lampiran ke folder lama (mis. Kontrak Kerja & PKS/MOU/NDA)
// sekaligus membaca dan menulis sinkronisasi ke Google Sheets Penomoran Surat & Tracker Legal.

import { createServiceClient } from "@/lib/supabase/service";
import { decryptDriveSecret, driveTokenSecretConfigured, encryptDriveSecret } from "@/lib/gdrive-crypto";
import { DRIVE_ROOT_FOLDER_NAME } from "@/lib/gdrive-rules";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const DRIVE_SCOPE = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
].join(" ");
const FOLDER_MIME = "application/vnd.google-apps.folder";
const CONFIG_CACHE_PREFIX = "__cfg:";

// Hanya aktif saat menjalankan "Jalankan Mode Demo.bat" agar unggah/baca lampiran tetap 100% lokal (tidak menyentuh Google Drive asli).
function demoLocalDriveUrl(): string | null {
  const raw = process.env.DEMO_LOCAL_DRIVE_URL?.trim() ?? "";
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(raw) ? raw.replace(/\/+$/, "") : null;
}

export type DriveConnectionRow = {
  id: boolean;
  account_email: string;
  account_name: string | null;
  encrypted_refresh_token: string;
  root_folder_id: string | null;
  folder_cache: Record<string, string> | null;
  quota_limit_bytes: number | null;
  quota_usage_bytes: number | null;
  quota_checked_at: string | null;
  connected_by: string | null;
  connected_at: string;
  updated_at: string;
};

export type DriveStatusView = {
  envConfigured: boolean;
  missingEnv: string[];
  migrationMissing: boolean;
  connected: boolean;
  accountEmail: string | null;
  accountName: string | null;
  rootFolderId: string | null;
  quotaLimitBytes: number | null;
  quotaUsageBytes: number | null;
  quotaCheckedAt: string | null;
  connectedAt: string | null;
  error?: string;
};

export function gdriveEnvCheck(): { configured: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!process.env.GOOGLE_CLIENT_ID?.trim()) missing.push("GOOGLE_CLIENT_ID");
  if (!process.env.GOOGLE_CLIENT_SECRET?.trim()) missing.push("GOOGLE_CLIENT_SECRET");
  if (!driveTokenSecretConfigured()) missing.push("DRIVE_TOKEN_SECRET (min. 32 karakter)");
  if (!process.env.SUPABASE_SECRET_KEY?.trim()) missing.push("SUPABASE_SECRET_KEY");
  return { configured: missing.length === 0, missing };
}

function oauthCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID atau GOOGLE_CLIENT_SECRET belum diatur di server.");
  }
  return { clientId, clientSecret };
}

export function buildGoogleOAuthUrl(redirectUri: string, state: string): string {
  const { clientId } = oauthCredentials();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

// Cache singkat access_token di memori proses agar upload beruntun tidak bolak-balik tukar token.
let cachedAccessToken: { token: string; expiresAt: number; accountEmail: string } | null = null;

export function clearDriveTokenCache(): void {
  cachedAccessToken = null;
}

async function readGoogleError(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim();
    if (!text) return `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text) as {
        error?: string | { message?: string };
        error_description?: string;
      };
      if (typeof parsed.error_description === "string" && parsed.error_description) {
        return parsed.error_description;
      }
      if (typeof parsed.error === "object" && parsed.error?.message) {
        return parsed.error.message;
      }
      if (typeof parsed.error === "string") return parsed.error;
    } catch {
      // teks biasa
    }
    return text.slice(0, 220);
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function fetchAbout(accessToken: string): Promise<{
  email: string;
  name: string | null;
  limitBytes: number | null;
  usageBytes: number | null;
}> {
  const res = await fetch(
    `${DRIVE_API_BASE}/about?fields=user(emailAddress,displayName),storageQuota(limit,usage)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new Error(`Gagal membaca info akun Google Drive: ${await readGoogleError(res)}`);
  }
  const data = (await res.json()) as {
    user?: { emailAddress?: string; displayName?: string };
    storageQuota?: { limit?: string; usage?: string };
  };
  const email = data.user?.emailAddress?.trim() || "Akun Google Drive";
  const name = data.user?.displayName?.trim() || null;
  const limitNum = data.storageQuota?.limit ? Number(data.storageQuota.limit) : null;
  const usageNum = data.storageQuota?.usage ? Number(data.storageQuota.usage) : null;
  return {
    email,
    name,
    limitBytes: limitNum !== null && Number.isFinite(limitNum) ? limitNum : null,
    usageBytes: usageNum !== null && Number.isFinite(usageNum) ? usageNum : null,
  };
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findOrCreateFolder(accessToken: string, name: string, parentId: string | null): Promise<string> {
  const safeName = escapeDriveQueryValue(name);
  const parentClause = parentId ? `'${escapeDriveQueryValue(parentId)}' in parents` : `'root' in parents`;
  const q = `mimeType = '${FOLDER_MIME}' and name = '${safeName}' and ${parentClause} and trashed = false`;

  const searchRes = await fetch(
    `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    },
  );
  if (!searchRes.ok) {
    throw new Error(`Gagal memeriksa folder "${name}" di Google Drive: ${await readGoogleError(searchRes)}`);
  }
  const searchData = (await searchRes.json()) as { files?: { id: string }[] };
  if (searchData.files && searchData.files.length > 0 && searchData.files[0].id) {
    return searchData.files[0].id;
  }

  const createBody: { name: string; mimeType: string; parents?: string[] } = {
    name,
    mimeType: FOLDER_MIME,
  };
  if (parentId) createBody.parents = [parentId];

  const createRes = await fetch(`${DRIVE_API_BASE}/files?fields=id`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(createBody),
    signal: AbortSignal.timeout(15_000),
  });
  if (!createRes.ok) {
    throw new Error(`Gagal membuat folder "${name}" di Google Drive: ${await readGoogleError(createRes)}`);
  }
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) throw new Error(`Google Drive tidak mengembalikan ID folder "${name}".`);
  return created.id;
}

// Cek apakah folder di cache masih ada dan tidak dihapus di Drive.
async function folderStillActive(accessToken: string, folderId: string): Promise<boolean> {
  try {
    const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(folderId)}?fields=id,trashed`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { id?: string; trashed?: boolean };
    return Boolean(data.id) && !data.trashed;
  } catch {
    return false;
  }
}

async function loadConnectionRow(): Promise<
  { ok: true; row: DriveConnectionRow | null } | { ok: false; migrationMissing: boolean; error: string }
> {
  const svc = createServiceClient();
  if (!svc) {
    return { ok: false, migrationMissing: false, error: "SUPABASE_SECRET_KEY belum diatur di server." };
  }
  const { data, error } = await svc.from("drive_connection").select("*").eq("id", true).maybeSingle();
  if (error) {
    const missing = /drive_connection|relation .* does not exist|schema cache/i.test(error.message);
    return { ok: false, migrationMissing: missing, error: error.message };
  }
  return { ok: true, row: (data as DriveConnectionRow | null) ?? null };
}

// Tukar authorization code dari Google OAuth Callback → simpan refresh token terenkripsi di database.
export async function completeGoogleDriveOAuth(input: {
  code: string;
  redirectUri: string;
  adminEmployeeId: string;
}): Promise<{ ok: true; accountEmail: string } | { ok: false; message: string }> {
  const env = gdriveEnvCheck();
  if (!env.configured) {
    return { ok: false, message: `Pengaturan server belum lengkap: ${env.missing.join(", ")}.` };
  }
  const svc = createServiceClient();
  if (!svc) return { ok: false, message: "SUPABASE_SECRET_KEY belum diatur di server." };

  try {
    const { clientId, clientSecret } = oauthCredentials();
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: input.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: input.redirectUri,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!tokenRes.ok) {
      return { ok: false, message: `Gagal menukar kode izin Google: ${await readGoogleError(tokenRes)}` };
    }
    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    const accessToken = tokenData.access_token?.trim();
    if (!accessToken) return { ok: false, message: "Google tidak mengembalikan access token." };

    let refreshToken = tokenData.refresh_token?.trim() ?? "";
    if (!refreshToken) {
      // Kalau admin menyambungkan akun yang sama persis dan Google tidak kirim refresh_token baru,
      // pertahankan refresh_token lama bila sudah tersimpan.
      const prev = await loadConnectionRow();
      if (prev.ok && prev.row?.encrypted_refresh_token) {
        refreshToken = decryptDriveSecret(prev.row.encrypted_refresh_token);
      }
    }
    if (!refreshToken) {
      return {
        ok: false,
        message:
          "Google tidak memberikan kunci jangka panjang (refresh token). Cabut izin lama di myaccount.google.com/permissions lalu hubungkan ulang.",
      };
    }

    const about = await fetchAbout(accessToken);
    const rootFolderId = await findOrCreateFolder(accessToken, DRIVE_ROOT_FOLDER_NAME, null);
    const encrypted = encryptDriveSecret(refreshToken);
    const nowIso = new Date().toISOString();

    // Pertahankan pengaturan khusus (mis. ID folder & Google Sheets Legal) saat admin sambung ulang.
    const prevRow = await loadConnectionRow();
    const preservedConfig: Record<string, string> = {};
    if (prevRow.ok && prevRow.row?.folder_cache) {
      for (const [k, v] of Object.entries(prevRow.row.folder_cache)) {
        if (k.startsWith(CONFIG_CACHE_PREFIX) && typeof v === "string") {
          preservedConfig[k] = v;
        }
      }
    }

    const { error } = await svc.from("drive_connection").upsert(
      {
        id: true,
        account_email: about.email,
        account_name: about.name,
        encrypted_refresh_token: encrypted,
        root_folder_id: rootFolderId,
        folder_cache: preservedConfig,
        quota_limit_bytes: about.limitBytes,
        quota_usage_bytes: about.usageBytes,
        quota_checked_at: nowIso,
        connected_by: input.adminEmployeeId,
        connected_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "id" },
    );
    if (error) {
      return { ok: false, message: `Gagal menyimpan koneksi ke database: ${error.message}` };
    }

    cachedAccessToken = {
      token: accessToken,
      expiresAt: Date.now() + Math.max(60, (tokenData.expires_in ?? 3600) - 300) * 1000,
      accountEmail: about.email,
    };

    return { ok: true, accountEmail: about.email };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

async function getAccessTokenAndRow(): Promise<{ accessToken: string; row: DriveConnectionRow }> {
  const loaded = await loadConnectionRow();
  if (!loaded.ok) throw new Error(loaded.error);
  if (!loaded.row) {
    throw new Error("Google Drive perusahaan belum dihubungkan. Hubungkan dulu lewat menu Admin → Google Drive.");
  }
  const row = loaded.row;

  if (
    cachedAccessToken &&
    cachedAccessToken.accountEmail === row.account_email &&
    cachedAccessToken.expiresAt > Date.now()
  ) {
    return { accessToken: cachedAccessToken.token, row };
  }

  const { clientId, clientSecret } = oauthCredentials();
  const refreshToken = decryptDriveSecret(row.encrypted_refresh_token);

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const errText = await readGoogleError(res);
    clearDriveTokenCache();
    throw new Error(
      `Sambungan Google Drive bermasalah (${errText}). Silakan hubungkan ulang lewat menu Admin → Google Drive.`,
    );
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("Google tidak mengembalikan access token baru.");

  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 300) * 1000,
    accountEmail: row.account_email,
  };
  return { accessToken: data.access_token, row };
}

// Ambil status koneksi & sisa kuota (untuk tab Admin → Google Drive).
export async function getDriveStatus(refreshLive = false): Promise<DriveStatusView> {
  if (demoLocalDriveUrl()) {
    return {
      envConfigured: true,
      missingEnv: [],
      migrationMissing: false,
      connected: true,
      accountEmail: "demo-drive@crustea.local",
      accountName: "Penyimpanan Lokal (Mode Demo)",
      rootFolderId: "demo-root",
      quotaLimitBytes: 16106127360,
      quotaUsageBytes: 52428800,
      quotaCheckedAt: new Date().toISOString(),
      connectedAt: new Date().toISOString(),
    };
  }
  const env = gdriveEnvCheck();
  const loaded = await loadConnectionRow();
  if (!loaded.ok) {
    return {
      envConfigured: env.configured,
      missingEnv: env.missing,
      migrationMissing: loaded.migrationMissing,
      connected: false,
      accountEmail: null,
      accountName: null,
      rootFolderId: null,
      quotaLimitBytes: null,
      quotaUsageBytes: null,
      quotaCheckedAt: null,
      connectedAt: null,
      error: loaded.error,
    };
  }
  if (!loaded.row) {
    return {
      envConfigured: env.configured,
      missingEnv: env.missing,
      migrationMissing: false,
      connected: false,
      accountEmail: null,
      accountName: null,
      rootFolderId: null,
      quotaLimitBytes: null,
      quotaUsageBytes: null,
      quotaCheckedAt: null,
      connectedAt: null,
    };
  }

  let row = loaded.row;
  let liveError: string | undefined;

  if (refreshLive && env.configured) {
    try {
      const { accessToken } = await getAccessTokenAndRow();
      const about = await fetchAbout(accessToken);
      const nowIso = new Date().toISOString();
      const svc = createServiceClient();
      if (svc) {
        await svc
          .from("drive_connection")
          .update({
            account_email: about.email,
            account_name: about.name,
            quota_limit_bytes: about.limitBytes,
            quota_usage_bytes: about.usageBytes,
            quota_checked_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", true);
      }
      row = {
        ...row,
        account_email: about.email,
        account_name: about.name,
        quota_limit_bytes: about.limitBytes,
        quota_usage_bytes: about.usageBytes,
        quota_checked_at: nowIso,
      };
    } catch (e) {
      liveError = (e as Error).message;
    }
  }

  return {
    envConfigured: env.configured,
    missingEnv: env.missing,
    migrationMissing: false,
    connected: true,
    accountEmail: row.account_email,
    accountName: row.account_name,
    rootFolderId: row.root_folder_id,
    quotaLimitBytes: row.quota_limit_bytes,
    quotaUsageBytes: row.quota_usage_bytes,
    quotaCheckedAt: row.quota_checked_at,
    connectedAt: row.connected_at,
    error: liveError,
  };
}

export async function disconnectGoogleDrive(): Promise<{ ok: true } | { ok: false; message: string }> {
  const svc = createServiceClient();
  if (!svc) return { ok: false, message: "SUPABASE_SECRET_KEY belum diatur di server." };
  const { error } = await svc.from("drive_connection").delete().eq("id", true);
  clearDriveTokenCache();
  if (error) return { ok: false, message: error.message };
  return { ok: true };
}

// Pastikan subfolder (mis. ["Pengajuan", "2026", "Reimburse"]) ada di bawah folder induk "Crustea Portal".
async function ensureFolderPath(
  accessToken: string,
  row: DriveConnectionRow,
  segments: string[],
): Promise<{ folderId: string; folderPath: string }> {
  const svc = createServiceClient();
  const cache: Record<string, string> = { ...(row.folder_cache ?? {}) };
  let dirty = false;

  let rootId = row.root_folder_id;
  if (!rootId) {
    rootId = await findOrCreateFolder(accessToken, DRIVE_ROOT_FOLDER_NAME, null);
    dirty = true;
  }

  const fullKey = segments.join("/");
  if (cache[fullKey]) {
    if (await folderStillActive(accessToken, cache[fullKey])) {
      return { folderId: cache[fullKey], folderPath: fullKey };
    }
    delete cache[fullKey];
    dirty = true;
  }

  // Pastikan root masih ada (kalau admin sempat menghapus folder induk di Drive).
  if (!(await folderStillActive(accessToken, rootId))) {
    rootId = await findOrCreateFolder(accessToken, DRIVE_ROOT_FOLDER_NAME, null);
    for (const k of Object.keys(cache)) {
      if (!k.startsWith(CONFIG_CACHE_PREFIX)) delete cache[k];
    }
    dirty = true;
  }

  let parentId = rootId;
  let runningKey = "";
  for (const seg of segments) {
    runningKey = runningKey ? `${runningKey}/${seg}` : seg;
    let id = cache[runningKey];
    if (id && !(await folderStillActive(accessToken, id))) {
      delete cache[runningKey];
      id = "";
    }
    if (!id) {
      id = await findOrCreateFolder(accessToken, seg, parentId);
      cache[runningKey] = id;
      dirty = true;
    }
    parentId = id;
  }

  if (dirty && svc) {
    await svc
      .from("drive_connection")
      .update({
        root_folder_id: rootId,
        folder_cache: cache,
        updated_at: new Date().toISOString(),
      })
      .eq("id", true);
  }

  return { folderId: parentId, folderPath: fullKey };
}

// Unggah file ke Google Drive menggunakan Resumable Upload API (aman hingga 25 MB).
export async function uploadToGoogleDrive(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  body: ReadableStream<Uint8Array> | Uint8Array;
  folderSegments: string[];
}): Promise<{ driveFileId: string; folderPath: string }> {
  const demoUrl = demoLocalDriveUrl();
  if (demoUrl) {
    const folderPath = input.folderSegments.join("/");
    const putInit: RequestInit & { duplex?: "half" } = {
      method: "POST",
      headers: {
        "Content-Type": input.mimeType,
        "X-Demo-Filename": encodeURIComponent(input.fileName),
        "X-Demo-Folder": encodeURIComponent(folderPath),
      },
      body: input.body as BodyInit,
      signal: AbortSignal.timeout(30_000),
    };
    if (!(input.body instanceof Uint8Array)) putInit.duplex = "half";
    const res = await fetch(`${demoUrl}/upload`, putInit);
    if (!res.ok) throw new Error(`Gagal menyimpan file Mode Demo (HTTP ${res.status}).`);
    return (await res.json()) as { driveFileId: string; folderPath: string };
  }

  const { accessToken, row } = await getAccessTokenAndRow();
  const { folderId, folderPath } = await ensureFolderPath(accessToken, row, input.folderSegments);

  // Langkah 1: Mulai sesi resumable upload dan kirim metadata file.
  const initRes = await fetch(`${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": input.mimeType,
      "X-Upload-Content-Length": String(input.sizeBytes),
    },
    body: JSON.stringify({
      name: input.fileName,
      parents: [folderId],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!initRes.ok) {
    throw new Error(`Gagal memulai unggahan ke Google Drive: ${await readGoogleError(initRes)}`);
  }
  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) throw new Error("Google Drive tidak mengembalikan alamat sesi unggahan.");

  // Langkah 2: Kirim isi file secara streaming ke alamat sesi unggahan.
  const putInit: RequestInit & { duplex?: "half" } = {
    method: "PUT",
    headers: {
      "Content-Type": input.mimeType,
      "Content-Length": String(input.sizeBytes),
    },
    body: input.body as BodyInit,
    signal: AbortSignal.timeout(120_000),
  };
  if (!(input.body instanceof Uint8Array)) {
    putInit.duplex = "half";
  }

  const uploadRes = await fetch(uploadUrl, putInit);
  if (!uploadRes.ok) {
    throw new Error(`Gagal mengirim file ke Google Drive: ${await readGoogleError(uploadRes)}`);
  }
  const created = (await uploadRes.json()) as { id?: string };
  if (!created.id) throw new Error("Google Drive tidak mengembalikan ID file hasil unggahan.");

  return { driveFileId: created.id, folderPath };
}

// Alirkan isi file dari Google Drive (mendukung Range header untuk pemutaran video di browser).
export async function fetchDriveFileStream(driveFileId: string, rangeHeader?: string | null): Promise<Response> {
  const demoUrl = demoLocalDriveUrl();
  if (demoUrl) {
    return fetch(`${demoUrl}/files/${encodeURIComponent(driveFileId)}`, {
      method: "GET",
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  }
  const { accessToken } = await getAccessTokenAndRow();
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (rangeHeader) headers.Range = rangeHeader;

  return fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(driveFileId)}?alt=media`, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
}

// Pindahkan beberapa file Google Drive ke dalam 1 sub-folder khusus (mis. per nomor pengajuan)
// tanpa perlu upload ulang. Folder transaksi dibuat di bawah parentSegments (yang memakai cache).
export async function groupDriveFilesIntoSubfolder(input: {
  driveFileIds: string[];
  parentSegments: string[];
  subfolderName: string;
}): Promise<{ ok: true; folderId: string; folderPath: string } | { ok: false; message: string }> {
  const uniqueIds = [...new Set(input.driveFileIds.filter(Boolean))];
  if (uniqueIds.length === 0) return { ok: false, message: "Tidak ada file untuk dikelompokkan." };
  if (demoLocalDriveUrl()) {
    return {
      ok: true,
      folderId: "demo-subfolder",
      folderPath: [...input.parentSegments, input.subfolderName].join("/"),
    };
  }

  try {
    const { accessToken, row } = await getAccessTokenAndRow();
    const { folderId: parentId, folderPath: parentPath } = await ensureFolderPath(
      accessToken,
      row,
      input.parentSegments,
    );
    const subId = await findOrCreateFolder(accessToken, input.subfolderName, parentId);
    const fullPath = `${parentPath}/${input.subfolderName}`;

    for (const fileId of uniqueIds) {
      const metaRes = await fetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=parents`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(10_000),
          cache: "no-store",
        },
      );
      if (!metaRes.ok) continue;
      const meta = (await metaRes.json()) as { parents?: string[] };
      const oldParents = (meta.parents ?? []).filter((p) => p !== subId);
      if ((meta.parents ?? []).includes(subId) && oldParents.length === 0) continue;

      const qs = new URLSearchParams({ addParents: subId });
      if (oldParents.length > 0) qs.set("removeParents", oldParents.join(","));

      await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${qs.toString()}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: "{}",
        signal: AbortSignal.timeout(15_000),
      });
    }

    return { ok: true, folderId: subId, folderPath: fullPath };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

// Pindahkan file ke Trash (Sampah) Google Drive — dapat dipulihkan 30 hari lalu dibersihkan otomatis oleh Google.
export async function trashGoogleDriveFile(driveFileId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const demoUrl = demoLocalDriveUrl();
  if (demoUrl) {
    await fetch(`${demoUrl}/files/${encodeURIComponent(driveFileId)}`, { method: "DELETE" }).catch(() => {});
    return { ok: true };
  }
  try {
    const { accessToken } = await getAccessTokenAndRow();
    const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(driveFileId)}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ trashed: true }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return { ok: true }; // sudah tidak ada di Drive
    if (!res.ok) return { ok: false, message: await readGoogleError(res) };
    return { ok: true };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

// Ambil access token aktif Google (dipakai juga oleh penghubung Google Sheets di server).
export async function getGoogleAccessToken(): Promise<string> {
  const { accessToken } = await getAccessTokenAndRow();
  return accessToken;
}

// Baca pengaturan key-value yang tersimpan aman di drive_connection.folder_cache (prefix __cfg:).
export async function getDriveConfigMap(): Promise<Record<string, string>> {
  const loaded = await loadConnectionRow();
  if (!loaded.ok || !loaded.row?.folder_cache) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(loaded.row.folder_cache)) {
    if (k.startsWith(CONFIG_CACHE_PREFIX) && typeof v === "string") {
      result[k.slice(CONFIG_CACHE_PREFIX.length)] = v;
    }
  }
  return result;
}

// Simpan pengaturan key-value (mis. ID folder Drive & ID Google Sheets Legal) tanpa mengubah cache folder lain.
export async function saveDriveConfigMap(
  updates: Record<string, string>,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const svc = createServiceClient();
  if (!svc) return { ok: false, message: "SUPABASE_SECRET_KEY belum diatur di server." };
  const loaded = await loadConnectionRow();
  if (!loaded.ok) return { ok: false, message: loaded.error };
  if (!loaded.row) {
    return { ok: false, message: "Google Drive belum dihubungkan. Hubungkan dulu akun Gmail pusat di atas." };
  }

  const nextCache: Record<string, string> = { ...(loaded.row.folder_cache ?? {}) };
  for (const [k, v] of Object.entries(updates)) {
    const trimmed = v.trim();
    const storageKey = `${CONFIG_CACHE_PREFIX}${k}`;
    if (trimmed) {
      nextCache[storageKey] = trimmed;
    } else {
      delete nextCache[storageKey];
    }
  }

  const { error } = await svc
    .from("drive_connection")
    .update({ folder_cache: nextCache, updated_at: new Date().toISOString() })
    .eq("id", true);
  if (error) return { ok: false, message: error.message };
  return { ok: true };
}

// Verifikasi akses baca & tulis ke folder Google Drive yang sudah ada sebelumnya.
export async function verifyDriveFolderAccess(folderId: string): Promise<{
  ok: boolean;
  name?: string;
  canWrite?: boolean;
  message: string;
}> {
  const id = folderId.trim();
  if (!id) return { ok: false, message: "ID folder belum diisi." };
  try {
    const accessToken = await getGoogleAccessToken();
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,trashed,capabilities(canAddChildren)&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      },
    );
    if (!res.ok) {
      const err = await readGoogleError(res);
      if (res.status === 404) {
        return {
          ok: false,
          message:
            "Folder tidak ditemukan atau belum bisa diakses. Pastikan akun Gmail pusat sudah diberi akses Editor dan kamu sudah klik 'Ganti / Sambung Ulang Akun' di atas.",
        };
      }
      return { ok: false, message: `Gagal memeriksa folder: ${err}` };
    }
    const data = (await res.json()) as {
      id?: string;
      name?: string;
      mimeType?: string;
      trashed?: boolean;
      capabilities?: { canAddChildren?: boolean };
    };
    if (data.trashed) {
      return { ok: false, name: data.name, message: `Folder "${data.name ?? id}" sedang berada di Sampah (Trash).` };
    }
    if (data.mimeType !== FOLDER_MIME) {
      return { ok: false, name: data.name, message: `ID yang dimasukkan bukan folder Google Drive (melainkan file "${data.name ?? id}").` };
    }
    const canWrite = Boolean(data.capabilities?.canAddChildren);
    if (!canWrite) {
      return {
        ok: false,
        name: data.name,
        canWrite: false,
        message: `Folder "${data.name ?? id}" hanya bisa dibaca. Ubah izin akun Gmail pusat menjadi Editor.`,
      };
    }
    return {
      ok: true,
      name: data.name ?? id,
      canWrite: true,
      message: `Folder "${data.name ?? id}" siap dipakai (izin Editor aktif).`,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

// Unggah file langsung ke folder Google Drive yang sudah ada berdasarkan ID folder tujuan.
export async function uploadToGoogleDriveFolder(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  body: ReadableStream<Uint8Array> | Uint8Array;
  targetFolderId: string;
}): Promise<{ driveFileId: string; webViewLink: string }> {
  const folderId = input.targetFolderId.trim();
  if (!folderId) throw new Error("ID folder tujuan Google Drive belum diatur.");

  const accessToken = await getGoogleAccessToken();

  const initRes = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&supportsAllDrives=true&fields=id,webViewLink`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": input.mimeType,
        "X-Upload-Content-Length": String(input.sizeBytes),
      },
      body: JSON.stringify({
        name: input.fileName,
        parents: [folderId],
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!initRes.ok) {
    throw new Error(`Gagal memulai unggahan ke folder Google Drive: ${await readGoogleError(initRes)}`);
  }
  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) throw new Error("Google Drive tidak mengembalikan alamat sesi unggahan.");

  const putInit: RequestInit & { duplex?: "half" } = {
    method: "PUT",
    headers: {
      "Content-Type": input.mimeType,
      "Content-Length": String(input.sizeBytes),
    },
    body: input.body as BodyInit,
    signal: AbortSignal.timeout(120_000),
  };
  if (!(input.body instanceof Uint8Array)) {
    putInit.duplex = "half";
  }

  const uploadRes = await fetch(uploadUrl, putInit);
  if (!uploadRes.ok) {
    throw new Error(`Gagal mengirim file ke folder Google Drive: ${await readGoogleError(uploadRes)}`);
  }
  const created = (await uploadRes.json()) as { id?: string; webViewLink?: string };
  if (!created.id) throw new Error("Google Drive tidak mengembalikan ID file hasil unggahan.");

  return {
    driveFileId: created.id,
    webViewLink: created.webViewLink ?? `https://drive.google.com/file/d/${created.id}/view`,
  };
}
