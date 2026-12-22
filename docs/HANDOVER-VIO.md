# Handover Crustea Portal untuk Vio (TechOps)

Disusun 27 Okt 2026, diperbarui setelah semua modul Fase 2-3 selesai. Pemilik produk: Athar (Head of Corporate Affairs, admin aplikasi, bukan programmer).
Aturan bisnis lengkap ada di `CLAUDE.md`. Rencana Fase 2-3 ada di `docs/fase-2-3/00-RENCANA.md`.

## 1. Ringkasan

Aplikasi web internal pengganti Google Sheets: tugas & sprint, log kerja harian (ATS), dashboard, admin
karyawan/periode, notifikasi, prosedur, pengajuan keuangan (reimburse, pembayaran, dinas, pengadaan,
komisi), penjualan/stok/aset, serta monitoring KPI & target kuartal. Saat ini hanya berjalan di
laptop Athar (`npm run dev`). **Tujuan handover: deploy ke server agar bisa dipakai semua karyawan.**

## 2. Stack

| Bagian | Isi |
|---|---|
| Frontend + server | Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS 4, PWA (manifest + service worker) |
| Database & login | Supabase (Postgres + Auth + Storage), region Sydney (ap-southeast-2) |
| Login | Magic link email. Hanya email di tabel `employees` dengan `is_active = true` yang bisa masuk; lainnya ke `/akses-ditolak` |
| Keamanan data | Row Level Security di semua tabel; logika sensitif di fungsi SQL `security definer` (lihat `schema.sql`, `migrations/`) |
| Lainnya | `exceljs` (unduh log kerja ke Excel), `react-markdown` (halaman Prosedur) |

Tidak ada backend terpisah: halaman server + server action Next.js memanggil Supabase dengan sesi pengguna
(kunci publishable), jadi semua hak akses ditegakkan oleh RLS.

## 3. Variabel lingkungan (`.env.local`, tidak masuk git)

| Nama | Dipakai | Catatan |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | aplikasi | URL proyek Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | aplikasi | kunci publik (aman di browser, dibatasi RLS) |
| `SESSION_SECRET` | aplikasi (server, saat berjalan) | kunci tanda tangan cookie sesi, acak min. 32 karakter; **rahasia**, beri lewat `docker run -e`, bukan build-arg. Kosong = pengecekan sesi aplikasi dilewati (ada peringatan di log) |
| `SUPABASE_SECRET_KEY` | skrip `scripts/*.mjs` **dan** halaman investor `/investor` (server, saat berjalan) | **rahasia**, beri lewat `docker run -e` (bukan build-arg, jangan pernah `NEXT_PUBLIC_`). Sejak migrasi 031 dipakai server untuk memanggil `investor_dashboard()` (sengaja hanya boleh dipanggil kunci server). Kosong = halaman investor menampilkan "Akses investor belum diaktifkan"; aplikasi karyawan tetap normal |

Semua di bawah ini diberikan saat `docker run -e` (kecuali dua `NEXT_PUBLIC_*` = build-arg). Per 5 Des 2026:

| Nama | Catatan |
|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | notifikasi HP/komputer (web push). Jangan diganti: perangkat yang sudah aktif harus mendaftar ulang |
| `CRON_SECRET` | rahasia pemanggil `/api/cron/*` (notifikasi tiap 5 menit, email pagi, pembersihan file sementara Google Drive `/api/cron/bersih-drive`). **Harus sama persis** dengan rahasia Vault Supabase `crustea_cron_secret` |
| `RESEND_API_KEY`, `EMAIL_FROM` | email ringkasan pagi (`Crustea Portal <info@crustea.id>`) |
| `EMAIL_TEST_TO` | opsional, hanya untuk uji email |
| `NEXT_PUBLIC_SITE_URL` | opsional; kosong = `https://internal.crustea.id` |
| `WAHA_URL`, `WAHA_API_KEY`, `WAHA_SESSION` | opsional, Bot WhatsApp aktivitas harian (container `devlikeapro/waha:latest` engine `NOWEB`/Baileys di jaringan Docker internal; panduan lengkap di `docs/PANDUAN-BOT-WHATSAPP.md`). Kosong = bot dilewati rapi tanpa error |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DRIVE_TOKEN_SECRET` | unggah lampiran ke Google Drive perusahaan (migrasi `104_lampiran_google_drive.sql`; OAuth scope `drive.file`, kunci enkripsi refresh token min. 32 karakter). **Wajib** ditambahkan ke Redirect URI Google Cloud Console: `https://internal.crustea.id/api/admin/drive/callback`. Kosong = tombol unggah file nonaktif (hanya link yang berjalan) |

**Cloudflare:** alamat IP untuk batas percobaan kode (investor, verifikasi slip, langganan kalender) dibaca dari `CF-Connecting-IP`. Port aplikasi (3001) di server **harus tertutup selain dari Cloudflare**, kalau tidak IP bisa dipalsukan.

**Repo GitHub:** riwayat lama masih memuat data pribadi (nomor HP pelanggan, email karyawan, log kerja). Jadikan repo privat; opsional tulis ulang riwayat (`git filter-repo` untuk `seed/`, `scripts/sekali-jalan/2026-10-29-impor-pipeline-order.sql`, `scripts/sekali-jalan/2026-11-06-backup-kpi.json`) lalu clone di server diambil ulang.

Minta nilainya langsung ke Athar lewat pesan pribadi (jangan lewat grup/GitHub).

## 3a. Sesi login & JWT (permintaan Vio, 27 Okt 2026)

- **JWT di setiap permintaan.** Login magic link menghasilkan JWT Supabase (access token, berlaku 1 jam,
  diperbarui otomatis dengan refresh token) yang disimpan di cookie. `src/middleware.ts` berjalan di
  **setiap** permintaan ke aplikasi (halaman, server action, route handler seperti unduh Excel) dan
  memverifikasi JWT itu dengan `supabase.auth.getClaims()` (tanda tangan + masa berlaku). Tanpa JWT valid:
  halaman dialihkan ke `/login`; server action / POST mendapat **401 JSON**. Semua query ke database juga
  membawa JWT pengguna (`Authorization: Bearer`), dan Postgres menyaring lewat RLS berdasarkan JWT itu.
  Tidak ada endpoint backend yang bisa dipakai tanpa JWT.
- **Sesi aplikasi (logika di kode, bukan hanya Supabase).** `src/lib/session.ts`: setelah login,
  `/auth/callback` membuat cookie `crustea_sesi` (httpOnly, `secure` di produksi, ditandatangani
  HMAC-SHA256 dengan `SESSION_SECRET`) yang terikat ke `sub` + `session_id` JWT. Middleware menolak bila
  cookie hilang/dipalsukan/tidak cocok dengan JWT, **tidak dipakai 7 hari** (`IDLE_TIMEOUT_MS`), atau
  **30 hari sejak login** (`MAX_SESSION_MS`, dihitung dari waktu login di JWT sehingga tidak bisa
  diperpanjang). Saat ditolak, sesi Supabase di perangkat itu ikut diakhiri dan pengguna melihat pesan
  "Sesi login Anda sudah berakhir". Keluar (`/auth/logout`) menghapus kedua sesi.
- Setelah fitur ini dipasang, pengguna yang sudah login sebelumnya diminta login ulang satu kali.
- **Pengecualian: `/investor` (migrasi 031, 9 Nov 2026).** Dashboard realisasi proyek untuk investor tanpa
  login karyawan, masuk di `PUBLIC_PATHS` middleware. Halaman ini tidak membaca tabel; server memanggil
  `investor_dashboard(kode, ip)` dengan `SUPABASE_SECRET_KEY` (`src/lib/supabase/service.ts`,
  `src/app/investor/`). Fungsi itu hanya mengembalikan data proyek milik kode (tanpa catatan internal,
  link bukti, nama pencatat), mencatat pemakaian, dan menolak setelah 10 kode salah / 15 menit per IP
  (IP dari `X-Forwarded-For`, jadi proxy wajib meneruskannya). Kode 15 karakter acak, disimpan hanya
  sebagai sha256 (`project_access_codes`), bisa dicabut/kedaluwarsa dan langsung berlaku. Kode disimpan
  di cookie httpOnly `crustea_investor` (path `/investor`, 30 hari) dan dicek ulang ke database setiap
  halaman dimuat.

## 4. Database

- **Update 5 Des 2026:** migrasi sudah sampai `091` dan semuanya sudah dijalankan Athar di Supabase; jadwal pg_cron/pg_net ada di `scripts/sekali-jalan/2026-12-0*-jadwal-*.sql` (dijalankan Athar setelah deploy). Daftar di bawah ini hanya sampai 031.
- Urutan menjalankan SQL: `schema.sql` → `migrations/002` … `020`. **Semua sudah dijalankan** di Supabase
  (dicek 27 Okt 2026: semua tabel/kolom ada, dan semua fungsi yang dipanggil aplikasi cocok nama &
  parameternya). Isi tiap migrasi: 002 koreksi admin & buka periode · 003 pending/catatan/delegasi/notifikasi ·
  004 perbaikan kode tugas · 005 riwayat karyawan · 006 prosedur · 007 mesin pengajuan + reimburse ·
  008 permintaan pembayaran · 009 perjalanan dinas · 010 pengadaan · 011 produk/komisi/referral ·
  012 penjualan/stok/aset · 013 KPI & target kuartal · 014 rincian/progres strategi + riwayat target Q1-Q3 2026 + impor pendapatan Jan-Sep 2026 · 015 Aquaculture Project Management (proyek, paket RAB `aqua_plan`, kontrak, dana masuk; dijalankan 28 Okt 2026) · 016 pendapatan ↔ lead penjualan · 017 percepat aturan akses RLS (`(select me())`) · 018 perbaiki rekursi aturan tugas (`is_task_pic`, `task_dept`) · 019 Struktur Organisasi (`org_pillars`, `org_units`, `org_people`, RPC `save_org_structure`) · 020 warna kartu (`org_units.colors`) + judul kolom boleh kosong (019-020 dijalankan 2 Nov 2026) · 021 Masukan & Komunitas · 022 `tasks.created_at` · 023 lead banyak produk · 024 Project Management: jenis proyek Grant & CSR (alur tanpa RAB, `grant_stage_rank`; fungsi alur lama diganti nama `change_aqua_stage_flow` dan dipanggil dari `change_aqua_stage`) + link notifikasi `/aquaculture` → `/projects` (dijalankan 5 Nov 2026) · 025 nomor proyek GR-/CSR-, notifikasi F&A saat proyek masuk Eksekusi, dana masuk Grant/CSR · 026 notifikasi komentar tugas ke PIC (`notify_task_comment`) · 027 realisasi angka KPI per kuartal (`kpi_realizations`, `set_kpi_realization`) + jenis proyek "Proyek lain" (`simple_stages`) · 028 daftar Mitra (`partners`) · 029 Program & Prioritas (`programs`, `program_people`, `program_milestones`, `program_updates`, `tasks.program_id`) · 030 jobdesc per karyawan (`employee_jobdesc`) · 031 dashboard realisasi proyek (`project_budget_lines`, `project_transactions`, `project_stock_items`, `project_stock_moves`, kode investor `project_access_codes` + `investor_dashboard()`; data awal Krasty Food: `scripts/sekali-jalan/2026-11-09-impor-krasty-food.sql`). Database Supabase ada di **Sydney**, server di Jakarta: tiap query ~0,2 detik. Migrasi baru ditulis berurutan di `migrations/` dan
  dijalankan Athar lewat SQL Editor setelah disetujui.
- Data awal: `seed/*.csv`, diimpor sekali dengan `scripts/import-seed.mjs` (sudah dilakukan).
- Lampiran pengajuan: **hanya link** (keputusan Athar, agar tetap di paket gratis). Bucket privat
  `request-files` (migrasi 007) ada tapi tombol unggah dimatikan di `FileOrLinkInput`.
- Fungsi penting: `me()`, `my_role()`, `period_of`, `weekly_hours`, tutup/buka periode + snapshot,
  `sync_my_notifications` (dipanggil aplikasi tiap menit dari lonceng), `change_request_status`
  (semua alur pengajuan), `workday_add` (SLA 2 hari kerja, tabel `holidays`), `change_lead_stage`,
  `change_asset_status`, `stock_overview`, `update_kpi_item`.
- **Aturan kritis:** snapshot periode yang sudah dikunci (`period_snapshots`) tidak boleh dihitung ulang
  (dasar remunerasi). Jangan menjalankan perubahan data massal tanpa persetujuan Athar.

## 5. Langkah deploy (yang perlu Vio kerjakan)

1. Clone repo, `npm install`, `npm run build` harus sukses. Cek juga `npx tsc --noEmit` dan `npx eslint src`.
2. Hosting Next.js: Vercel paling mudah (region Singapore `sin1`), atau server sendiri dengan
   `npm run build && npm run start` (Node 20+) di belakang reverse proxy **HTTPS** (wajib untuk PWA, kamera,
   dan login).
3. Pasang dua variabel `NEXT_PUBLIC_*` di hosting, plus `SESSION_SECRET` (rahasia, saat berjalan; lihat 3a). **Variabel ini ditanam ke kode browser saat build**, jadi
   harus tersedia ketika `npm run build` berjalan, bukan hanya saat container dijalankan.
   - **Docker:** pakai `Dockerfile` di repo dan beri `--build-arg NEXT_PUBLIC_SUPABASE_URL=...` dan
     `--build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...` saat `docker build` (contoh lengkap di atas
     `Dockerfile`; build menolak berjalan bila keduanya kosong). Container berjalan di port **3001**. Setiap kali nilai berubah, build ulang image.
   - Gejala bila terlewat: halaman tampil normal, tetapi tombol login macet di "Mengirim..." (versi terbaru
     menampilkan pesan "Aplikasi belum tersambung ke database"). Cara cek cepat: buka file JS halaman login
     di browser dan cari alamat proyek Supabase; kalau tidak ada, build belum menerima variabelnya.
   - **Reverse proxy** (nginx, dll.) wajib meneruskan header `Host` asli dan `X-Forwarded-Proto: https`
     (nginx: `proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme;`). Aplikasi memakai
     header ini untuk mengarahkan kembali setelah login dan logout; tanpa itu pengguna bisa diarahkan ke
     alamat internal container.
4. Supabase → Authentication → URL Configuration:
   - **Site URL** = `https://internal.crustea.id` (alamat utama saja, tanpa `/login`).
   - **Redirect URLs**: tambah `https://internal.crustea.id/**` (biarkan `http://localhost:3000/**` untuk pengembangan).
   - **Penting:** Site URL saat ini berisi `http://192.168.1.185:3000` (alamat Wi-Fi laptop Athar untuk uji dari HP;
     Supabase menolak alamat IP di Redirect URLs, jadi harus lewat Site URL). Wajib diganti ke domain produksi.
     Entri `http://192.168.1.185:3000/...` di Redirect URLs boleh dihapus.
5. Supabase → Authentication → SMTP: **sudah dipasang Athar** (pengirim sendiri, terverifikasi). Cek ulang
   batas "Rate limit for sending emails" di Authentication → Rate Limits cukup untuk semua karyawan.
6. Hapus/ubah `allowedDevOrigins` di `next.config.ts` (hanya untuk uji dari HP di Wi-Fi laptop).
7. Uji: login magic link, buka Tugas, catat Log Kerja (dari Dashboard), ajukan reimburse dengan link bukti,
   tinjau di Review F&A, lalu "Install app" di Chrome Android (PWA, harus terbuka layar penuh di https).
8. Atur cadangan database (Supabase plan berbayar = backup harian; plan gratis = jadwalkan `pg_dump`).

## 6. Struktur kode singkat

```
src/app/(app)/        halaman yang butuh login: dashboard, tugas, log-kerja, admin, prosedur, profil,
                      pengajuan (reimburse, pembayaran, dinas, pengadaan, komisi, review F&A),
                      penjualan, stok, aset, produk, kpi (+ target), projects (Project Management,
                      dulu /aquaculture; alamat lama dialihkan di next.config.ts; projects/dashboard =
                      dashboard realisasi), cuti-lembur (placeholder)
src/app/investor/     dashboard investor tanpa login (kode akses; lihat 3a)
src/app/login, auth/  magic link, callback, logout;  src/middleware.ts = penyegaran sesi
src/lib/              auth, format (tanggal/angka Indonesia), ats, tasks, requests, upload, travel,
                      commission, sales, kpi, aquaculture (proyek + RAB), project-xlsx (template Excel
                      peluang/RAB, dibaca di browser saja), project-ledger (+ -xlsx: anggaran vs realisasi,
                      laba rugi, stok proyek, impor template budidaya), search, request-origin, supabase/
src/components/       AppShell (sidebar + judul), NavLinks (menu), NotificationBell, requests/*
scripts/              generate-icons, import-seed, isi-prosedur, perbarui-link-prosedur
                      (tiga terakhir butuh SUPABASE_SECRET_KEY; sudah dijalankan, tidak perlu diulang)
docs/fase-2-3/        spesifikasi tiap modul Fase 2-3 (semua sudah dikerjakan)
Jalankan Crustea Portal.bat   hanya untuk pengembangan di laptop (npm run dev)
```

Konvensi: teks UI bahasa Indonesia; warna hanya kelas `brand-*` (`src/app/globals.css`); format tanggal &
angka dari `src/lib/format.ts`; mobile-first.

## 7. Status & pekerjaan berikutnya

- Fase 1 selesai. Semua modul Fase 2-3 di `00-RENCANA.md` selesai (27 Okt 2026); cuti & lembur masih
  halaman "sedang dalam pengembangan". Perlu uji pemakaian nyata oleh F&A, BDS, TO, dan head.
- Pemeriksaan pra-deploy (27 Okt 2026): `npx tsc --noEmit`, `npx next lint`, dan `npm run build` bersih;
  build produksi dijalankan dan halaman utama merespons benar.
- Belum ada: halaman admin untuk mengisi `holidays` (sementara isi lewat Table Editor Supabase);
  notifikasi push ke HP (sekarang hanya lonceng di aplikasi, dicek tiap 60 detik).
- Untuk review keamanan: aturan RLS `task_people` masih mengizinkan semua anggota departemen mengubah
  PIC/support tugas departemennya (lebih longgar dari aturan "PIC/head" di CLAUDE.md); Next.js 15 punya
  satu peringatan audit (postcss bawaan) yang baru hilang di Next.js 16; `npm audit` juga menandai `uuid@8`
  bawaan `exceljs` (moderate, hanya berlaku untuk uuid v3/v5/v6 dengan buffer, tidak dipakai exceljs;
  `audit fix --force` justru menurunkan exceljs, jadi jangan dijalankan).

## 8. Kontak

- Athar: pemilik produk, admin aplikasi, pemegang akses Supabase.
- Keputusan bisnis & persetujuan SQL: Athar. Kebijakan F&A: departemen FA.
