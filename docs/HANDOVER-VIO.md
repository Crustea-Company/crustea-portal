# Handover & Panduan Deploy Crustea Portal untuk Vio (TechOps)

Diperbarui **26 Des 2026** (mencakup migrasi hingga `125`, integrasi Google Drive & Google Sheets, Bot WhatsApp WAHA, Dockerfile multi-stage standalone, dan optimasi performa). Pemilik produk: Athar (Head of Corporate Affairs, admin aplikasi, bukan programmer).
Aturan bisnis & rincian modul ada di `AGENTS.md` dan `docs/referensi-modul.md`.

## 1. Ringkasan

Aplikasi web internal PT Eco Karya Teknologi (Crustea) di `https://internal.crustea.id` sebagai pengganti Google Sheets: Beranda & Reminder, Proyek & Tugas terpadu (termasuk tugas berulang & timer kerja), log kerja harian (ATS) + slip gaji, pengajuan keuangan (reimburse, pembayaran, dinas, pengadaan, komisi, meja kerja F&A), cuti & izin, penjualan & tiket after-sales (termasuk link publik vendor), pelanggan, stok/aset/pengiriman, survei & lapangan, Digital Marketing & perpustakaan template, Legal & Persuratan (sinkron Google Sheets), KPI & target kuartal, kalender & pengingat, komunitas, serta prosedur/SOP.

## 2. Stack & Arsitektur

| Bagian | Isi |
|---|---|
| Frontend + server | Next.js 15 (App Router, TypeScript, **`output: "standalone"`**), React 19, Tailwind CSS 4, PWA (`public/sw.js`) |
| Docker | Multi-stage build (`Dockerfile`: `deps` → `builder` → `runner` minimal dengan `node server.js`, port `3001`) |
| Database & login | Supabase (Postgres + Auth + Storage), region Sydney (`ap-southeast-2`). Query halaman dijalankan paralel (`Promise.all`) |
| Login & akses | Magic link email. Hanya email di tabel `employees` dengan `is_active = true` yang bisa masuk; lainnya ke `/akses-ditolak` |
| Keamanan data | Row Level Security (RLS) di semua tabel; logika sensitif di fungsi SQL `security definer` (`schema.sql`, `migrations/`) |
| Integrasi eksternal | Google Drive & Google Sheets API (via `fetch` standar), Resend (email pagi), Web Push (`web-push`), WAHA opsional (Bot WA) |
| Pustaka dokumen | `exceljs` (ekspor/impor Excel), `jspdf` + `qrcode` (slip gaji & PDF after-sales), `react-markdown` (SOP sisi server) |

Tidak ada backend terpisah: halaman server + server action Next.js memanggil Supabase dengan sesi pengguna (kunci publishable), jadi seluruh hak akses ditegakkan oleh RLS.

## 3. Variabel lingkungan (`.env.local`, TIDAK masuk git)

Minta nilainya langsung ke Athar lewat **pesan pribadi (DM)** — jangan pernah lewat grup atau GitHub (repo bersifat publik).

### A. Build-arg (`docker build --build-arg ...`, ditanam ke kode browser saat build)

| Nama | Catatan |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL proyek Supabase (wajib; build berhenti bila kosong) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Kunci publik Supabase (aman di browser, dibatasi RLS; wajib) |

### B. Runtime env (`docker run -e ...`, JANGAN dijadikan `--build-arg`)

| Nama | Wajib / Opsional | Catatan |
|---|---|---|
| `SUPABASE_SECRET_KEY` | **Wajib** | Kunci server (`sb_secret_...`, jangan pernah `NEXT_PUBLIC_`). Dipakai server untuk **Google Drive/Sheets**, halaman publik `/investor`, `/verifikasi-slip`, `/kalender/feed/...`, `/vendor-tiket/[token]`, dan semua `/api/cron/*` |
| `GOOGLE_CLIENT_ID` | **Wajib (Drive & Sheets)** | OAuth 2.0 Client ID (Web application) milik akun Gmail pusat perusahaan untuk unggah lampiran Google Drive (migrasi `104`) dan sinkronisasi Google Sheets Legal (migrasi `121`). Scope OAuth: `drive` dan `spreadsheets` |
| `GOOGLE_CLIENT_SECRET` | **Wajib (Drive & Sheets)** | Pasangan rahasia dari `GOOGLE_CLIENT_ID`. Kosong = tombol unggah file nonaktif (hanya tempel link yang berjalan) |
| `DRIVE_TOKEN_SECRET` | **Wajib (Drive & Sheets)** | Kunci enkripsi AES-256-GCM (min. 32 karakter) untuk menyimpan refresh token Google di database. **Harus sama persis** dengan nilai yang dipakai saat akun Google Drive disambungkan ke Supabase (bila berbeda, Admin harus klik *Hubungkan Google Drive* ulang di `/admin?bagian=drive`) |
| `CRON_SECRET` | **Wajib** | Rahasia pemanggil 5 endpoint `/api/cron/*`: `notifikasi`, `ringkasan-pagi`, `whatsapp`, `bersih-drive`, dan `tugas-berulang`. **Harus sama persis** dengan rahasia Vault Supabase `crustea_cron_secret` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | **Wajib (Push)** | Notifikasi HP/komputer (web push). Jangan diganti: perangkat yang sudah aktif harus mendaftar ulang |
| `RESEND_API_KEY`, `EMAIL_FROM` | **Wajib (Email pagi)** | Email ringkasan pagi (`Crustea Portal <info@crustea.id>`) |
| `SESSION_SECRET` | **Disarankan** | Kunci tanda tangan cookie sesi aplikasi (`crustea_sesi`, acak min. 32 karakter; lihat bagian 3a). Kosong = pengecekan sesi aplikasi dilewati (ada peringatan di log). Saat pertama kali diaktifkan, karyawan cukup login ulang 1 kali |
| `NEXT_PUBLIC_SITE_URL` | Opsional | Kosong = default `https://internal.crustea.id`. **Jangan pernah diisi `http://...` di produksi**, karena flag `Secure` pada cookie otomatis nonaktif hanya bila alamat dimulai `http://` (khusus Mode Demo lokal) |
| `EMAIL_TEST_TO` | Opsional | Hanya untuk mode uji email `?kirim_ke=` |
| `WAHA_URL`, `WAHA_API_KEY`, `WAHA_SESSION` | Opsional | Bot WhatsApp aktivitas harian & Morning/Afternoon Brief (container `devlikeapro/waha:latest` engine `NOWEB`/Baileys di jaringan Docker internal; panduan lengkap di `docs/PANDUAN-BOT-WHATSAPP.md`). Kosong = bot dilewati rapi tanpa error |

### C. Reverse Proxy (Nginx) & Cloudflare

- **Batas ukuran upload (`client_max_body_size`) — PENTING:** portal mendukung unggah lampiran ke Google Drive hingga **25 MB/file** lewat `POST /api/drive/upload`. Pastikan di konfigurasi Nginx reverse proxy terpasang minimal:
  ```nginx
  client_max_body_size 30M;
  ```
  *(Default Nginx hanya 1 MB; bila belum dinaikkan, unggah foto/PDF > 1 MB akan gagal dengan `413 Request Entity Too Large`.)*
- **Header wajib diteruskan reverse proxy:**
  ```nginx
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  ```
  Dipakai aplikasi untuk menyusun URL redirect login, logout, dan callback OAuth Google Drive (`/api/admin/drive/callback`).
- **Cloudflare & pembatasan IP:** alamat IP untuk batas percobaan di halaman publik (`/investor`, `/verifikasi-slip`, `/kalender/feed/...`, `/vendor-tiket/[token]`) dibaca dari `CF-Connecting-IP` (`src/lib/client-ip.ts`). Port aplikasi (`3001`) di server **harus tertutup selain dari Cloudflare**, kalau tidak IP bisa dipalsukan.
- **Repo GitHub:** riwayat lama masih memuat data pribadi (nomor HP pelanggan, email karyawan, log kerja). Jadikan repo privat bila akses Settings sudah tersedia; opsional tulis ulang riwayat (`git filter-repo` untuk `seed/`, `scripts/sekali-jalan/2026-10-29-impor-pipeline-order.sql`, `scripts/sekali-jalan/2026-11-06-backup-kpi.json`) lalu clone di server diambil ulang.

## 3a. Sesi login, JWT, & Route Publik

- **JWT di setiap permintaan.** Login magic link menghasilkan JWT Supabase (access token, berlaku 1 jam, diperbarui otomatis dengan refresh token) yang disimpan di cookie. `src/middleware.ts` berjalan di setiap permintaan ke halaman, server action, dan route handler serta memverifikasi JWT dengan `supabase.auth.getClaims()`. Tanpa JWT sah: halaman dialihkan ke `/login`; server action / POST mendapat **401 JSON**.
- **Sesi aplikasi (`src/lib/session.ts`).** Bila `SESSION_SECRET` (min. 32 karakter) dipasang, `/auth/callback` membuat cookie `crustea_sesi` (`httpOnly`, `secure: true` di HTTPS produksi, HMAC-SHA256) terikat ke `sub` + `session_id` JWT dengan batas **7 hari tidak aktif** (`IDLE_TIMEOUT_MS`) dan **30 hari sejak login** (`MAX_SESSION_MS`).
- **Route publik (tanpa login karyawan, diatur eksplisit di `src/middleware.ts`):**
  - `/investor` — dashboard realisasi proyek untuk investor (kode akses 15 karakter sha256, maks. 10 salah/15 menit/IP).
  - `/verifikasi-slip` — verifikasi kode QR slip gaji terbit (maks. 10 salah/15 menit/IP).
  - `/kalender/feed/<kode>.ics` — langganan iCal Google Calendar pribadi.
  - `/vendor-tiket/[token]` & `/api/vendor-tiket/[token]` — form update & proxy lampiran khusus vendor after-sales bertoken acak (rate limit per IP).
  - `/api/cron/*` — 5 endpoint penjadwal Supabase (`notifikasi`, `ringkasan-pagi`, `whatsapp`, `bersih-drive`, `tugas-berulang`), seluruhnya wajib header `Authorization: Bearer <CRON_SECRET>`.

## 4. Database & Jadwal Otomatis (Supabase)

- **Migrasi SQL:** seluruh skema awal ada di `schema.sql`, dilanjutkan perubahan berurutan di `migrations/002` s.d. `125` (dijalankan Athar manual lewat Supabase SQL Editor; daftar status rinci ada di `docs/referensi-modul.md`).
- **Lampiran file:** sejak migrasi `104_lampiran_google_drive.sql`, lampiran multi-file (maks. 25 MB/file, 10 file/bagian, foto dikompres otomatis di browser) diunggah langsung ke **Google Drive perusahaan** (privat, diakses lewat proxy berizin RLS `/api/drive/file/[id]`) berdampingan dengan opsi tempel link.
- **Jadwal otomatis (`pg_cron` + `pg_net` di Supabase, memakai Vault `crustea_cron_secret`):**
  - `scripts/sekali-jalan/2026-12-03-jadwal-notifikasi.sql` — `/api/cron/notifikasi` tiap 5 menit (sekalian memproses antrean Bot WA & Morning/Afternoon Brief WA bila WAHA aktif).
  - `scripts/sekali-jalan/2026-12-03-jadwal-ringkasan-pagi.sql` (+ `...-ulang.sql`) — `/api/cron/ringkasan-pagi` hari kerja 07.00 WIB.
  - `scripts/sekali-jalan/2026-12-21-jadwal-bersih-drive.sql` — `/api/cron/bersih-drive` tiap hari 02.00 WIB (memindahkan file sementara `pending` > 24 jam ke Trash Google Drive & menyegarkan info kuota).
  - `scripts/sekali-jalan/2026-12-22-jadwal-tugas-berulang.sql` — `/api/cron/tugas-berulang` tiap hari 06.00 WIB (membuat kartu tugas rutin yang jatuh tempo hari itu; butuh migrasi `118`).
- **Aturan kritis:** snapshot periode yang sudah dikunci (`period_snapshots`) tidak boleh dihitung ulang (dasar remunerasi). Jangan menjalankan perubahan data massal tanpa persetujuan Athar.

## 5. Langkah Update Deploy (Vio) & Koordinasi Pasca-Deploy (Athar)

### A. Yang dikerjakan Vio di server produksi

1. **Tarik kode terbaru:**
   ```bash
   git pull origin main
   ```
2. **Build ulang image Docker** *(perintah 100% sama; `Dockerfile` kini multi-stage standalone sehingga image akhir jauh lebih ramping dan `npm run build` otomatis menjalankan ESLint)*:
   ```bash
   docker build \
     --build-arg NEXT_PUBLIC_SUPABASE_URL=https://<proyek>.supabase.co \
     --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key> \
     -t crustea-portal .
   ```
   *(Gejala bila `--build-arg` terlewat: build akan langsung gagal di tahap validasi, atau login menampilkan "Aplikasi belum tersambung ke database".)*
3. **Jalankan ulang container** (stop & hapus container lama `crustea-portal`, lalu jalankan yang baru di port `3001:3001` dengan seluruh `-e` dari Bagian 3B — pastikan 3 variabel baru `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `DRIVE_TOKEN_SECRET` ikut dipasang).
4. **Cek Nginx reverse proxy:** pastikan `client_max_body_size 30M;`, `proxy_set_header Host $host;`, `proxy_set_header X-Forwarded-Proto $scheme;`, lalu reload Nginx bila ada perubahan.

### B. Yang dikerjakan Athar (Google Cloud Console & pasca-deploy)

1. **Google Cloud Console (cukup sekali untuk domain produksi):**
   - Buka OAuth 2.0 Client ID yang sama dengan `GOOGLE_CLIENT_ID` → bagian **Authorized redirect URIs** → pastikan sudah memuat persis:
     `https://internal.crustea.id/api/admin/drive/callback`
   - Pastikan **Google Drive API** dan **Google Sheets API** dalam status *Enabled*.
   - Cek **OAuth consent screen**: bila masih berstatus *Testing*, token Google dapat kedaluwarsa tiap 7 hari (disarankan *Publish App* bila siap dipakai permanen).
2. **Uji setelah Vio selesai deploy:**
   - Buka `https://internal.crustea.id/admin?bagian=drive` → klik **Uji koneksi** (atau klik **Hubungkan Google Drive** bila diminta sambung ulang).
   - Coba unggah 1 file lampiran berukuran > 1 MB (misalnya di draf pengajuan atau log kerja) untuk memastikan batas upload Nginx (`30M`) dan proxy download berjalan normal.
   - Jalankan skrip jadwal cron baru di Supabase SQL Editor: `scripts/sekali-jalan/2026-12-21-jadwal-bersih-drive.sql` (dan `2026-12-22-jadwal-tugas-berulang.sql` bila migrasi `118` sudah dijalankan).

### C. Pengaturan awal (sudah dilakukan saat setup pertama — cukup cek ulang bila migrasi server)

- **Supabase → Authentication → URL Configuration:** Site URL = `https://internal.crustea.id`; Redirect URLs = `https://internal.crustea.id/**` (+ `http://localhost:3000/**` untuk pengembangan).
- **Supabase → Authentication → SMTP:** sudah dipasang Athar (pengirim terverifikasi); cek Rate Limits cukup untuk semua karyawan.
- **Cadangan database:** Supabase plan berbayar = backup harian otomatis; plan gratis = jadwalkan `pg_dump`.

## 6. Struktur kode singkat

```
src/app/(app)/        halaman yang butuh login: Beranda (/), dashboard, projects (Proyek & Tugas terpadu),
                      log-kerja, cuti-lembur, pengajuan (+ review F&A), penjualan (+ tiket after-sales),
                      pelanggan, stok, aset, pengiriman, produk, survei, digital-marketing, template,
                      legal (Persuratan & Dokumen), kpi (+ target), kalender, reminder, komunitas,
                      prosedur, struktur-organisasi, tanggung-jawab, cari, profil, admin
src/app/investor/     dashboard investor tanpa login (kode akses)
src/app/vendor-tiket/ form update & lampiran publik bertoken untuk vendor after-sales
src/app/verifikasi-slip/ verifikasi QR slip gaji tanpa login
src/app/api/          drive (connect/callback/upload/file), cron (5 endpoint), push, legal, vendor-tiket
src/app/login, auth/  magic link, callback, logout;  src/middleware.ts = verifikasi JWT & sesi
src/lib/              aturan bisnis, helper Google Drive/Sheets, WAHA, email, push, PDF, Excel, Supabase
src/components/       AppShell, NavLinks, NotificationBell, WorkTimerProvider, ServerProcedureReader, drive/*, bulk/*
scripts/              isi-panduan-aplikasi, generate-icons, dan scripts/sekali-jalan/* (jadwal cron & impor)
Jalankan Crustea Portal.bat   server pengembangan lokal di laptop (npm run dev, folder .next)
Jalankan Mode Demo.bat        server Mode Demo cepat (standalone di .next-demo + database tiruan lokal)
```

Konvensi: teks UI bahasa Indonesia; warna hanya kelas `brand-*` (`src/app/globals.css`); format tanggal & angka dari `src/lib/format.ts`; mobile-first.

## 7. Catatan Keamanan & Pemeliharaan

- Sebelum push ke GitHub, selalu jalankan `npx eslint src` (juga dijalankan otomatis di dalam `docker build`), `npx tsc --noEmit`, dan `npx vitest run`.
- `npm audit`: peringatan bawaan `uuid@8` di dalam `exceljs` hanya berlaku untuk `uuid v3/v5/v6` dengan buffer (tidak dipakai `exceljs`); jangan jalankan `npm audit fix --force` karena akan menurunkan versi `exceljs`.
- File sensitif lokal (`.env.local`, `seed/*.csv|xlsx|sql`, `impor-gaji/`, `video-tutorial/`, `persuratan/`, `.next-demo/`) sudah dicantumkan di `.gitignore` dan `.dockerignore`.

## 8. Kontak

- **Athar:** pemilik produk, admin aplikasi, pemegang akses Supabase & Google Cloud Console.
- **Vio (TechOps):** pengelolaan server produksi Docker EC2, Nginx reverse proxy, dan container WAHA.
- **Keputusan bisnis & persetujuan SQL:** Athar. **Kebijakan F&A:** departemen FA.
