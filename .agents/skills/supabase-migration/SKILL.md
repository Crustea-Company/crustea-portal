---
name: supabase-migration
description: >-
  Gunakan skill ini sebelum membuat atau mengubah file SQL di folder migrations/
  untuk Crustea Portal (aturan penomoran, RLS, security invoker vs definer, dan
  konfirmasi ke Athar sebelum dijalankan di Supabase SQL Editor).
---

# Alur Migrasi SQL Supabase (Crustea Portal)

Perubahan skema database di proyek ini **tidak dijalankan otomatis**. Semua migrasi ditulis berurutan di `migrations/` lalu ditinjau dan dijalankan oleh Athar lewat **Supabase → SQL Editor**.

## Langkah

1. **Minta konfirmasi dulu** sebelum membuat perubahan skema atau menghapus data/kolom/tabel.
2. **Cek nomor urut terakhir** di `migrations/` (mis. `082_...sql`) dan periksa `docs/referensi-modul.md` agar tidak bentrok dengan fungsi, trigger, atau kebijakan RLS yang sudah ada.
3. **Terapkan aturan keamanan & kinerja Postgres/Supabase:**
   - Kebijakan RLS memanggil helper tanpa argumen dalam bentuk `(select me())` (bukan `me()` langsung per baris).
   - **Penting (`security invoker` vs `security definer`):** pemeriksaan `current_user in ('authenticated', 'anon')` **hanya benar di fungsi `security invoker`**. Di fungsi `security definer`, `current_user` adalah pemilik fungsi; gunakan `auth.jwt() ->> 'role'` bila perlu membedakan panggilan API/aplikasi dari SQL Editor.
   - Ingat urutan trigger `BEFORE`: Postgres menjalankan trigger secara alfabetis — beri nama trigger penjaga (`guard_...`) sebelum trigger pengisi (`prepare_...`) jika perlu berjalan lebih dulu.
   - Jika aturan bisnis diduplikasi di TypeScript (`src/lib/`) dan SQL (mis. `request_charge_kinds` vs `CHARGE_KINDS`, `cancelModeOf`, `isPushEndpoint`, `requestActionFor`), perbarui keduanya dan pastikan unit test tetap cocok.
   - Jangan pernah mengubah atau menghitung ulang `period_snapshots` untuk periode yang sudah dikunci.
4. **Sertakan kueri verifikasi ringan** di bagian akhir file SQL (jika relevan) untuk mengecek data lama yang perlu diperhatikan setelah migrasi dijalankan.
5. **Tampilkan SQL & jelaskan ke Athar** dengan bahasa Indonesia sederhana:
   - Apa tujuan perubahan ini,
   - Bagian mana di `migrations/NNN_nama.sql` yang perlu disalin ke **Supabase → SQL Editor**,
   - Langkah bernomor yang sangat spesifik untuk menjalankannya,
   - Catat status migrasi (*belum dijalankan* / *sudah dijalankan*) di `docs/referensi-modul.md`.
