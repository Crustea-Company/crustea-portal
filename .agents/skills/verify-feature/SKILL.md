---
name: verify-feature
description: >-
  Gunakan skill ini sebelum menyatakan suatu fitur, perbaikan bug, atau refactor
  selesai di Crustea Portal. Menjalankan pemeriksaan otomatis (Vitest, TypeScript,
  ESLint, dan build bila perlu) serta menyusun panduan uji browser untuk Athar.
---

# Verifikasi Fitur & Panduan Uji (Crustea Portal)

Setiap perubahan di `crustea-portal` harus teruji secara teknis lalu dijelaskan ke Athar (pemilik proyek, bukan programmer) dengan langkah uji yang konkret.

## Langkah

1. **Jalankan pemeriksaan otomatis** dari akar workspace:
   - `npm run test` (Vitest)
   - `npx tsc --noEmit` (pemeriksaan tipe TypeScript)
   - `npm run lint` (ESLint)
   - `npm run build` (jalankan juga jika menyentuh route baru, `next.config.ts`, `middleware.ts`, atau komponen server/client yang rawan error build)
2. **Periksa ulang aturan lintas-lapisan:**
   - Query halaman di Server Component dijalankan paralel dengan `Promise.all` (mengingat latensi database Sydney ~0,2 detik per permintaan).
   - File atau route publik baru tanpa login sudah masuk `config.matcher` di `src/middleware.ts` dan diuji di `src/middleware.test.ts`.
   - Warna memakai kelas `brand-*` (`src/app/globals.css`), bukan warna teal/biru hardcode.
   - Tidak ada kunci rahasia atau data sensitif yang masuk ke kode/repo publik.
3. **Susun jawaban akhir untuk Athar:**
   - Gunakan **bahasa Indonesia sederhana**, hindari istilah teknis yang tidak perlu.
   - Laporkan hasil cek otomatis yang benar-benar baru dijalankan setelah edit terakhir.
   - Berikan **langkah uji di browser bernomor dan spesifik** (halaman mana yang dibuka, tombol apa yang ditekan, hasil apa yang harus terlihat, termasuk cek tampilan HP jika relevan).
   - Jika ada file migrasi SQL yang belum dijalankan di Supabase, ingatkan dengan jelas di awal/akhir agar dijalankan sebelum menguji fitur terkait.
