import { describe, expect, it } from "vitest";
import { friendlySupabaseError } from "./supabase-error";

describe("friendlySupabaseError", () => {
  it("menerjemahkan error kebijakan RLS (42501) ke Bahasa Indonesia yang ramah", () => {
    const msg = friendlySupabaseError({
      code: "42501",
      message: 'new row violates row-level security policy for table "requests"',
    });
    expect(msg).toBe("Anda tidak memiliki izin untuk melakukan tindakan ini.");
  });

  it("menerjemahkan error duplikat (23505) dan relasi (23503)", () => {
    expect(
      friendlySupabaseError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "requests_number_key"',
      }),
    ).toContain("sudah tercatat sebelumnya");

    expect(
      friendlySupabaseError({
        code: "23503",
        message: 'update or delete on table "requests" violates foreign key constraint',
      }),
    ).toContain("terhubung dengan catatan lain");
  });

  it("menerjemahkan error jaringan, timeout, dan sesi JWT kedaluwarsa", () => {
    expect(friendlySupabaseError({ message: "TypeError: Failed to fetch" })).toContain("Koneksi ke server");
    expect(friendlySupabaseError({ code: "57014", message: "canceling statement due to statement timeout" })).toContain(
      "Koneksi ke server",
    );
    expect(friendlySupabaseError({ code: "PGRST301", message: "JWT expired" })).toContain("Sesi masuk Anda");
  });

  it("menerjemahkan error format input (22P02) dan kolom/fungsi belum tersedia (PGRST204)", () => {
    expect(
      friendlySupabaseError({
        code: "22P02",
        message: 'invalid input syntax for type uuid: "abc"',
      }),
    ).toContain("Format data tidak sesuai");

    expect(
      friendlySupabaseError({
        code: "PGRST204",
        message: "Could not find the 'payment_items' column of 'requests' in the schema cache",
      }),
    ).toContain("struktur database belum diperbarui");
  });

  it("mempertahankan pesan bisnis Bahasa Indonesia dari RPC database apa adanya", () => {
    const rpcMsg = "Pengajuan di atas Rp5 juta wajib menunggu persetujuan CEO.";
    expect(friendlySupabaseError({ code: "P0001", message: rpcMsg })).toBe(rpcMsg);
  });

  it("menggunakan fallback bila error kosong atau berisi kode teknis tak dikenal", () => {
    expect(friendlySupabaseError(null, "Gagal memuat data.")).toBe("Gagal memuat data.");
    expect(friendlySupabaseError({ message: 'ERROR: syntax error at or near "FROM"' }, "Gagal menyimpan.")).toBe(
      "Gagal menyimpan.",
    );
  });
});
