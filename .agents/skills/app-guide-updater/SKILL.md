---
name: app-guide-updater
description: >-
  Gunakan skill ini saat menambah atau memperbarui panduan pengguna pemula
  (kode APP-xx) di scripts/isi-panduan-aplikasi.mjs atau gambar ilustrasi
  di panduan-gambar/.
---

# Pembaruan Panduan Aplikasi (`APP-xx`)

Panduan pemula aplikasi tersimpan di database tabel `procedures` melalui skrip `scripts/isi-panduan-aplikasi.mjs`, sedangkan gambar ilustrasinya disimpan di folder privat `panduan-gambar/`.

## Langkah

1. **Edit `scripts/isi-panduan-aplikasi.mjs`:**
   - Gunakan kode berurutan `APP-xx` dan ikuti pola isi yang konsisten:
     `link ke menu > Tujuan > Siapa > Langkah > Aturan penting > Kalau ada masalah > Kata kunci`.
   - Tulis dengan bahasa Indonesia yang ramah pemula (untuk karyawan non-teknis).
   - Jika mengganti panduan lama, isi `replaces` agar tidak ganda saat skrip dijalankan ulang.
2. **Gambar ilustrasi (opsional):**
   - Tulis di markdown isi SOP sebagai `![keterangan](/prosedur/gambar/<nama>)`.
   - Simpan file PNG di `panduan-gambar/<nama>.png` (**bukan** `public/`, karena rute `/prosedur/gambar/[nama]` mewajibkan login).
   - Catat nama dan isi gambar di `panduan-gambar/README.md`.
   - Gunakan data contoh; jangan pernah memakai nomor rekening, nominal gaji asli, atau data pribadi nyata.
   - Gambar yang file-nya belum ada akan dilewati otomatis oleh `src/lib/procedure-images.ts` dan hanya muncul di halaman detail prosedur.
3. **Verifikasi & cara menjalankan:**
   - Pastikan sintaks skrip valid (`node --check scripts/isi-panduan-aplikasi.mjs`).
   - Beri tahu Athar perintah bernomor untuk memperbarui database (membutuhkan `SUPABASE_SECRET_KEY` di `.env.local`):
     `node --env-file=.env.local scripts/isi-panduan-aplikasi.mjs`
