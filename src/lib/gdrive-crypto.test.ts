import { describe, expect, it } from "vitest";
import {
  decryptDriveSecret,
  driveTokenSecretConfigured,
  encryptDriveSecret,
  signOAuthState,
  verifyOAuthState,
} from "./gdrive-crypto";

const TEST_SECRET = "kunci-rahasia-uji-enkripsi-google-drive-minimal-32-karakter";

describe("gdrive-crypto", () => {
  it("memvalidasi panjang minimal kunci enkripsi (32 karakter)", () => {
    expect(driveTokenSecretConfigured("terlalu-pendek")).toBe(false);
    expect(driveTokenSecretConfigured(TEST_SECRET)).toBe(true);
  });

  it("mengenkripsi dan mendekripsi refresh token secara aman (ciphertext selalu unik)", () => {
    const token = "1//0gContohRefreshTokenGoogleDrive";
    const enc1 = encryptDriveSecret(token, TEST_SECRET);
    const enc2 = encryptDriveSecret(token, TEST_SECRET);
    expect(enc1).not.toBe(enc2);
    expect(enc1).not.toContain(token);
    expect(decryptDriveSecret(enc1, TEST_SECRET)).toBe(token);
    expect(decryptDriveSecret(enc2, TEST_SECRET)).toBe(token);
  });

  it("menolak ciphertext yang diubah atau didekripsi dengan kunci salah", () => {
    const enc = encryptDriveSecret("rahasia-asli", TEST_SECRET);
    expect(() => decryptDriveSecret(enc, "kunci-lain-yang-berbeda-tapi-panjangnya-lebih-dari-32")).toThrow();
    expect(() => decryptDriveSecret(`${enc}tampered`, TEST_SECRET)).toThrow();
  });

  it("menandatangani dan memverifikasi state OAuth sesuai admin dan masa berlaku", () => {
    const now = 1_700_000_000_000;
    const state = signOAuthState("admin-123", TEST_SECRET, now);
    expect(verifyOAuthState(state, "admin-123", TEST_SECRET, now + 30_000)).toBe(true);
    expect(verifyOAuthState(state, "admin-lain", TEST_SECRET, now + 30_000)).toBe(false);
    expect(verifyOAuthState(state, "admin-123", TEST_SECRET, now + 11 * 60 * 1000)).toBe(false);
    expect(verifyOAuthState(`${state}x`, "admin-123", TEST_SECRET, now + 1000)).toBe(false);
  });
});
