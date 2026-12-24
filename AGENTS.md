# Crustea Portal

Aplikasi web internal PT Eco Karya Teknologi (Crustea) (`internal.crustea.id`) untuk menggantikan Google Sheets: to-do & sprint, log kerja harian (ATS), pengajuan keuangan, penjualan/stok/aset, pengiriman alat, KPI & target kuartal, Project Management, program & prioritas, kalender & pengingat, komunitas, serta slip gaji. Bukan untuk absensi.

> **Referensi lengkap tiap modul & riwayat migrasi (`002`–`091`, seluruhnya sudah dijalankan & di-deploy per 5 Des 2026):** baca bagian yang relevan di [docs/referensi-modul.md](docs/referensi-modul.md) dan spesifikasi modul di `docs/fase-2-3/` (`00-RENCANA.md`). Jangan memuat seluruh referensi sekaligus kalau hanya mengerjakan satu modul.

## Tentang pemilik proyek & cara kerja

Pemilik proyek (**Athar**, Head of Corporate Affairs) **bukan programmer**. Karena itu wajib mengikuti aturan berikut:
- Jelaskan setiap langkah dengan **bahasa Indonesia sederhana**, tanpa istilah teknis yang tidak perlu.
- Kerjakan **satu fitur kecil per langkah**, lalu beri tahu cara mengujinya di browser.
- Kalau Athar harus melakukan sesuatu sendiri (klik di dashboard Supabase, menyalin kunci, menjalankan perintah), tulis langkahnya **bernomor dan sangat spesifik**.
- **Selalu minta konfirmasi** sebelum menghapus file, menghapus data, atau mengubah skema database.
- Jangan pernah menulis kunci rahasia, data gaji, atau data pribadi karyawan/pelanggan ke kode atau ke GitHub (repo bersifat publik). Semua kunci ada di `.env.local`, dan file sensitif harus tercantum di `.gitignore`.

## Stack, kinerja & keamanan

- **Frontend & server:** Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS 4, bisa dipasang sebagai PWA di Android (`public/sw.js`).
- **Database & login:** Supabase (PostgreSQL, Auth magic link email, Row Level Security / RLS). Region database **Sydney (`ap-southeast-2`)**, server aplikasi **Docker di AWS EC2 Jakarta** (bukan ECS; di belakang Cloudflare). Setiap query ke database memakan waktu ~0,2 detik, jadi **selalu jalankan query halaman bersamaan (`Promise.all`)** dan hindari query berurutan.
- **Dev server lokal & build:** jangan menjalankan dua `npm run dev` sekaligus di folder yang sama (keduanya menimpa `.next` dan merusak CSS/interaksi). Cek port `3000`/`3001` sebelum menyalakan server uji; jika Athar sudah menjalankan server, pakai `distDir` sementara (`.next-uji`) lalu kembalikan `next.config.ts` dan `tsconfig.json`. Selalu jalankan `npx eslint src` sebelum push karena `docker build` menjalankan ESLint.
- **Repo GitHub publik:** repo `Crustea-Company/crustea-portal` berstatus publik (Athar tidak punya akses Settings untuk menjadikannya privat). Jangan pernah commit data pribadi/gaji/nomor HP/alamat; masukkan file sensitif ke `.gitignore` dan ingatkan Athar sebelum push bila menyentuh data sensitif.
- **Hak akses & RLS:**
  - Kebijakan RLS memakai fungsi tanpa argumen dalam bentuk `(select me())` (migrasi `017`).
  - Hanya email di tabel `employees` dengan `is_active = true` yang boleh memakai aplikasi; email lain diarahkan ke `/akses-ditolak`.
  - **Jebakan fungsi SQL:** pemeriksaan `current_user in ('authenticated', 'anon')` **hanya benar di fungsi `security invoker`**; di `security definer`, `current_user` adalah pemilik fungsi (pakai `auth.jwt() ->> 'role'` bila perlu, dan ingat trigger `BEFORE` berjalan menurut abjad).
- **Sesi & middleware (`src/middleware.ts`):**
  - Memverifikasi JWT Supabase di setiap permintaan (server action / POST tanpa JWT sah = 401) dan cookie sesi `crustea_sesi` (`src/lib/session.ts`, kunci `SESSION_SECRET`, habis 7 hari tidak dipakai atau 30 hari sejak login).
  - Halaman/route publik (mis. `/investor`, `/verifikasi-slip`, `/kalender/feed/`, `/api/cron/`) dan file statis publik diatur eksplisit di `config.matcher` — file publik baru tanpa login wajib didaftarkan ke `matcher` (teruji di `src/middleware.test.ts`).
  - Route publik yang memakai `SUPABASE_SECRET_KEY` (`src/lib/supabase/service.ts`) memakai `clientIp` (`src/lib/client-ip.ts`) untuk pembatasan percobaan; port aplikasi di server harus tertutup selain dari Cloudflare.
- **Skema & data awal:** `schema.sql`, lalu perubahan berurutan di `migrations/` (dijalankan Athar manual lewat SQL Editor Supabase setelah disetujui). Data awal di `seed/` (CSV lokal, tidak di GitHub). Panduan deployment ada di `docs/HANDOVER-VIO.md`.

## Aturan bisnis inti (lintas modul)

- **Departemen:** `MGT`, `CA`, `FA`, `BDS`, `DM`, `AQ`, `TO`.
- **Peran:** `admin` (Athar), `ceo` (Nafi'ah), `head` (kepala departemen), `staff`.
- **Status kerja & jam mingguan (`weekly_hours`):** `PKWTT` (40 jam), `PKWT` (20 jam), `INTERN` (10 jam). Ekspektasi bulanan = jam mingguan × 4. `ats_required = false` untuk CEO, CTO, dan Head of Corporate Affairs.
- **Periode ATS:** tanggal **29 bulan sebelumnya s.d. tanggal 28** (`period_of`). **Snapshot periode yang sudah dikunci (`period_snapshots`) tidak boleh dihitung ulang** karena dipakai sebagai dasar remunerasi. Log setelah periode dikunci bertanda `is_correction = true`. Total log per karyawan per tanggal maks. 24 jam (1.440 menit) dan tidak boleh tanggal masa depan (WIB).
- **To-do & sprint:** semua karyawan dapat melihat semua tugas (transparansi lintas departemen). Status tampilan: *Belum Mulai* (`not_started`), *Berjalan* (`on_going`), *Pending* (`pending`), *Selesai* (`done`).
- **Lampiran (6 modul):** unggah multi-file langsung ke Google Drive perusahaan (privat, maks. 25 MB/file, 10 lampiran/bagian, foto otomatis dikompres) berdampingan dengan tempel link lewat `FileOrLinkInput` (`src/lib/gdrive.ts`, `drive-attachments.ts`, `module-attachments.ts`, migrasi `104_lampiran_google_drive.sql`). > 1 file otomatis masuk 1 sub-folder di Drive + tampilan galeri privat di portal; pembersihan file pending > 24 jam lewat `/api/cron/bersih-drive`.
- **Alur status sensitif:** perubahan status/tahap (pengajuan, penjualan, proyek, aset, pengiriman, KPI, struktur organisasi) wajib lewat RPC database khusus, bukan update tabel langsung.
- **Keputusan bisnis audit Des 2026 (tetap dipertahankan):**
  - Dana masuk Aquagrowth (`record_aqua_income`) = **modal investor**, bukan penjualan (tidak menaikkan realisasi target).
  - Hasil panen Aquagrowth **tidak** masuk target; yang masuk target hanya **bagi hasil Crustea** (investor 70 : Crustea 30), dicatat F&A sebagai pendapatan biasa beralokasi Aquagrowth.
  - Komisi yang disetujui dibayar **lewat slip gaji** (bukan ditandai ditransfer terpisah).
  - Admin **boleh** menyetujui pengajuannya sendiri hingga tahap CEO (disengaja, bukan bug).
  - Hari libur **tidak** mengurangi jam mingguan ATS.

## Gaya tampilan

- **Bahasa Indonesia** di seluruh tampilan, label status, dan pesan error untuk pengguna.
- **Mobile-first:** wajib nyaman dipakai di layar HP Android.
- **Format:** tanggal Indonesia (mis. `26 Okt 2026`), nominal rupiah bulat dengan titik ribuan.
- **Warna & ikon:** sederhana dan bersih. Warna utama hanya diatur di satu tempat: `--color-brand-*` di `src/app/globals.css` (+ `BRAND_HEX` di `src/lib/brand.ts`). Gunakan kelas `brand-*`, jangan menulis warna teal/biru langsung. Warna logo: `logo-lime`, `logo-leaf`. Logo di `public/brand/crustea-logo.png`; buat ulang ikon dengan `node scripts/generate-icons.mjs`.
- **Aturan kartu vs tabel:** bila memakai tampilan **kartu**, kartu **wajib bisa diklik** (untuk membuka/expand detail di tempat atau menuju halaman detail). Jika baris data tidak perlu dibuka detailnya, gunakan **tabel biasa yang ringkas dan padat**, bukan kartu statis.
- **Urutan opsi dropdown:** seluruh dropdown yang tidak punya urutan alami/khusus (seperti alur tahap status, urutan kronologis periode, atau prioritas khusus departemen—misalnya PIC tim BDS di paling atas pada modul lead penjualan) **wajib diurutkan secara alfabetis (A–Z)**, dengan opsi netral (`Semua ...`, `Tanpa ...`, `Otomatis ...`) di posisi paling atas atau paling bawah secara konsisten.

## Skill & panduan proyek (`.agents/skills/`)

Gunakan skill proyek yang sesuai saat mengerjakan tugas berikut:
- `supabase-migration`: sebelum membuat atau mengubah file SQL di `migrations/`.
- `verify-feature`: sebelum menyatakan fitur/perbaikan selesai (tes otomatis, typecheck, lint, dan format panduan uji browser untuk Athar).
- `app-guide-updater`: saat menambah atau memperbarui panduan pengguna pemula (`APP-xx` di `scripts/isi-panduan-aplikasi.mjs` dan `panduan-gambar/`).
