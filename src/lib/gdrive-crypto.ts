// Enkripsi token Google Drive (AES-256-GCM) & tanda tangan state OAuth (HMAC-SHA256).
// HANYA untuk kode server (Node.js runtime). Memakai kunci DRIVE_TOKEN_SECRET (min. 32 karakter).

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const VERSION_PREFIX = "v1";

export function driveTokenSecretConfigured(secret = process.env.DRIVE_TOKEN_SECRET): boolean {
  return typeof secret === "string" && secret.trim().length >= 32;
}

function deriveKey(secret: string): Buffer {
  return createHash("sha256").update(secret.trim(), "utf8").digest();
}

export function encryptDriveSecret(plaintext: string, secret = process.env.DRIVE_TOKEN_SECRET ?? ""): string {
  if (!driveTokenSecretConfigured(secret)) {
    throw new Error("DRIVE_TOKEN_SECRET belum diatur di server (minimal 32 karakter).");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION_PREFIX}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptDriveSecret(payload: string, secret = process.env.DRIVE_TOKEN_SECRET ?? ""): string {
  if (!driveTokenSecretConfigured(secret)) {
    throw new Error("DRIVE_TOKEN_SECRET belum diatur di server (minimal 32 karakter).");
  }
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error("Format token Google Drive tersimpan tidak valid.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

// State OAuth anti-CSRF: diikat ke ID admin + masa berlaku 10 menit.
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export function signOAuthState(adminId: string, secret = process.env.DRIVE_TOKEN_SECRET ?? "", now = Date.now()): string {
  if (!driveTokenSecretConfigured(secret)) {
    throw new Error("DRIVE_TOKEN_SECRET belum diatur di server (minimal 32 karakter).");
  }
  const nonce = randomBytes(16).toString("base64url");
  const body = Buffer.from(JSON.stringify({ uid: adminId, n: nonce, iat: now }), "utf8").toString("base64url");
  const sig = createHmac("sha256", deriveKey(secret)).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function extractVerifiedOAuthStateUid(
  state: string | null | undefined,
  secret = process.env.DRIVE_TOKEN_SECRET ?? "",
  now = Date.now(),
): string | null {
  if (!state || !driveTokenSecretConfigured(secret)) return null;
  const dot = state.indexOf(".");
  if (dot <= 0 || dot === state.length - 1) return null;
  const body = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  const expectedSig = createHmac("sha256", deriveKey(secret)).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      uid?: unknown;
      iat?: unknown;
    };
    if (typeof parsed.uid !== "string" || !parsed.uid.trim()) return null;
    if (typeof parsed.iat !== "number" || !Number.isFinite(parsed.iat)) return null;
    const age = now - parsed.iat;
    if (age < -60_000 || age > OAUTH_STATE_TTL_MS) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

export function verifyOAuthState(
  state: string | null | undefined,
  expectedAdminId: string,
  secret = process.env.DRIVE_TOKEN_SECRET ?? "",
  now = Date.now(),
): boolean {
  const uid = extractVerifiedOAuthStateUid(state, secret, now);
  return uid !== null && uid === expectedAdminId;
}
