# Kalender & Reminder — rencana detail

## Konteks
Athar ingin dua fitur: **Kalender** dan **Reminder**, efektif, efisien, ringan.

Kondisi sekarang (sudah dicek di kode):
- Tanggal tersebar di banyak modul: tenggat tugas (`tasks.deadline`), milestone (`program_milestones`), akhir program (`programs.end_date`), tenggat pengajuan (`sla_due(requests)`), hari libur (`holidays`), kiriman (`shipments`). Belum ada satu tampilan bersama.
- Pengingat pribadi (`task_reminders`) dan `notifications` sudah ada, tetapi notifikasi waktu (pengingat, tenggat H-3..H-1, lewat SLA) **baru dibuat saat orang membuka aplikasi**: `src/app/(app)/notifications.ts:26` memanggil RPC `sync_my_notifications()` (versi terakhir `migrations/010_pengadaan.sql:472`), yang bergantung pada sesi login (`me()`, `my_role()`, `my_dept()`, `is_request_reviewer()`). Orang yang tidak membuka aplikasi tidak tahu apa-apa.
- Service worker sudah ada (`public/sw.js`, didaftarkan `src/components/ServiceWorkerRegister.tsx` di semua halaman) → bisa ditambah kemampuan menerima notifikasi **tanpa install PWA**.

Keputusan Athar (3 Des 2026):
- Kalender **di dalam webapp**: gabungan semua tenggat + acara sendiri; "langganan" hanya-baca ke Google Calendar. Tidak sinkron 2 arah Google.
- Reminder: **notifikasi browser/HP** (cukup klik "Izinkan", tanpa install) + **1 email ringkasan pagi** hanya untuk yang belum mengaktifkan notifikasi.
- Catatan: Android Chrome menerima notifikasi tanpa install; iPhone hanya bila situs ditambah ke Layar Utama → iPhone mengandalkan email pagi.

## Pembagian model (Opus vs Sonnet)

Prinsip: **Opus** untuk langkah yang menyentuh keamanan/database (RLS, halaman publik tanpa login, fungsi yang jalan untuk semua karyawan, penjadwal) — salah sedikit bisa membocorkan data atau mengirim notifikasi ke orang yang salah. **Sonnet** untuk langkah tampilan & yang meniru pola yang sudah ada di kode.

| Langkah | Isi | Model | Effort | Alasan |
|---|---|---|---|---|
| 1 | Halaman Kalender (baca saja) | **Sonnet 5.5** | High | Banyak sumber data tapi tanpa migrasi; hak lihat sudah dijaga RLS lama. High karena tampilan HP + desktop dan banyak query. |
| 2 | Acara + peserta (migrasi 041) | **Opus 5.5** | Medium | RLS 3 tingkat (semua/departemen/pribadi) + notifikasi peserta. Polanya biasa, jadi Medium cukup. |
| 3 | Langganan Google Calendar (.ics) | **Opus 5.5** | High | Alamat publik tanpa login + kunci server; harus dipastikan hanya data pemilik kode yang keluar. |
| 4 | Notifikasi browser/HP + penjadwal | **Opus 5.5** | High | Menulis ulang `sync_my_notifications` agar jalan untuk semua orang (logika hak per peran rumit), web push, keamanan route cron. Bagian paling berisiko. |
| 5 | Email ringkasan pagi | **Sonnet 5.5** | Medium | Memakai ulang `loadFlash`/`groupFlash` dan route cron dari Langkah 4; sisanya templat email. |
| — | Panduan APP-16 + catat di CLAUDE.md (tiap akhir langkah) | **Sonnet 5.5** | Medium | Teks & pola yang sudah baku. |
| — | Review sebelum commit langkah Sonnet | **Opus 5.5** | Medium | `/code-review medium` singkat untuk menangkap kesalahan hak akses. |

Perkiraan: ±40% pekerjaan bisa Sonnet.

## Cara berpindah model antar langkah (hemat token)

Kunci hemat: **satu langkah = satu sesi baru**. Sesi panjang membawa seluruh riwayat percakapan di setiap pesan (mahal); sesi baru hanya membaca file rencana (murah). Karena itu rencana ini disalin ke dalam proyek dulu.

**Persiapan (sekali, dikerjakan saya di sesi ini setelah rencana disetujui):**
1. Salin rencana ini ke `docs/fase-2-3/12-kalender-reminder.md` dan commit, supaya sesi mana pun bisa membacanya.
2. Tambah baris di `CLAUDE.md` bagian Fase 2-3: "Kalender & Reminder: rencana di `docs/fase-2-3/12-kalender-reminder.md`, dikerjakan per langkah."
3. Sesi ini selesai di sini (tidak ikut mengerjakan Langkah 1).

**Setiap langkah, Athar melakukan:**
1. Klik **New session** (sesi baru) di sidebar aplikasi Claude, folder `crustea-portal`.
2. Di kotak pesan, klik **pemilih model** (di bawah kotak pesan) → pilih model sesuai tabel (mis. Sonnet 5.5 untuk Langkah 1).
3. Di pemilih yang sama, atur **effort** sesuai tabel (Medium/High).
4. Ketik pesan pendek ini (ganti angkanya):
   > Kerjakan Langkah 1 dari `docs/fase-2-3/12-kalender-reminder.md`. Baca hanya bagian langkah itu dan file yang disebut. Setelah selesai dan diuji, beri tahu cara saya mengujinya, lalu commit.
5. Uji di browser sesuai petunjuk. Bila ada perbaikan, minta di **sesi yang sama** (konteksnya masih ada).
6. Bila langkah selesai dan sudah di-commit → kembali ke nomor 1 untuk langkah berikutnya (sesi lama boleh diarsipkan).

**Review langkah Sonnet (Langkah 1 & 5) sebelum lanjut:** di sesi langkah itu juga, ganti pemilih model ke **Opus 5.5, Medium**, lalu ketik `/code-review medium`. Cukup satu review per langkah.

**Kapan naik ke Opus di tengah langkah Sonnet:** bila Sonnet dua kali gagal memperbaiki error yang sama, ganti pemilih model ke Opus (High) di sesi yang sama dan minta "lanjutkan perbaikan". Tidak perlu sesi baru.

Ringkas urutan: L1 Sonnet High → review Opus Medium → L2 Opus Medium → L3 Opus High → L4 Opus High → L5 Sonnet Medium → review Opus Medium.

---

## Langkah 1 — Halaman Kalender (tanpa migrasi) · Sonnet High · **selesai 3 Des 2026**
**Hasil:** menu **Kalender** → `/kalender?bulan=2026-12&cakupan=saya|dept|semua&jenis=...`

1. `src/lib/calendar.ts` (inti murni, tanpa database):
   - tipe `CalItem { id, kind: 'task'|'milestone'|'program'|'request'|'shipment'|'holiday'|'event', date, end?, allDay, title, href, overdue, dept? }`;
   - `monthGrid(bulan)` (minggu Senin–Minggu, sesuai aturan ATS), `groupByDay(items)`, `kindStyle(kind)` (kelas `brand-*`/warna netral; libur = merah muda), label jenis bahasa Indonesia.
   - Tes `src/lib/calendar.test.ts` (pergantian bulan, minggu mulai Senin, tanggal 29–31, urutan dalam hari).
2. `src/lib/calendar-data.ts` → `loadCalendar(supabase, me, { from, to, scope, kinds })`: semua query dalam **satu `Promise.all`**, hanya rentang tanggal grid:
   - tugas (deadline dalam rentang; `saya` = saya PIC/support via `task_people`, `dept` = departemen saya),
   - milestone & program (`program_milestones.due`, `programs.end_date`),
   - pengajuan yang saya ajukan/pegang (hanya nomor + status, **tanpa rupiah**, sama aturan Reminder),
   - kiriman (tanggal kirim/diterima), `holidays`.
   - Hak cakupan dicek di server meniru `resolveScope` (`src/lib/reminder-brief-data.ts`): `semua` hanya admin/CEO, `dept` head/anggota, lainnya dipaksa `saya`.
3. Halaman `src/app/(app)/kalender/page.tsx` (server) + `CalendarView.tsx` (client):
   - HP: daftar agenda per hari (hari ini di atas), tombol ‹ bulan ›; desktop (`md:`): grid bulan, maks. 3 item per sel + "+n lagi".
   - Klik item → halaman asalnya (`/tugas?...`, `/program/[id]`, `/pengajuan/[id]`, `/pengiriman/[id]`).
   - Tanpa pustaka kalender tambahan.
4. Tambah menu di navigasi (komponen menu yang sama dengan `/reminder`) + tautan "Lihat kalender" di kartu Reminder Beranda.

**Uji:** `npm test`, `npm run build`; preview `/kalender` ukuran HP & desktop; cek satu tugas ber-tenggat muncul di tanggal benar; akun staff tidak bisa `?cakupan=semua`.

## Langkah 2 — Acara (migrasi 041) · Opus Medium · **selesai 3 Des 2026**
1. `migrations/041_kalender_acara.sql`:
   - `calendar_events (id, title, starts_at timestamptz, ends_at, all_day bool, location, meet_url, note, visibility check in ('company','dept','private'), dept_code, created_by default me(), created_at)`;
   - `calendar_event_people (event_id, employee_id, primary key both)`;
   - RLS baca: `company` semua; `dept` anggota dept + admin/CEO + peserta; `private` pembuat + peserta. Tulis/hapus: pembuat, admin, CEO. Semua kebijakan memakai `(select me())` (aturan migrasi 017).
   - tambah `'event'` ke cek `notifications.kind` (ikuti pola `036_pengiriman.sql:28`); trigger saat peserta ditambahkan → notifikasi `event` dengan `link = '/kalender?acara=<id>'`.
2. `kalender/EventForm.tsx` + `kalender/actions.ts` (`saveEvent`, `deleteEvent`), pilih peserta (pemilih karyawan yang sudah dipakai di form Tugas).
3. `loadCalendar` ikut memuat acara; klik acara = panel detail (ubah/hapus bila berhak).

**Uji:** buat acara "departemen" sebagai head → staff dept lain tidak melihat; peserta dapat notifikasi lonceng.
**Athar:** jalankan migrasi 041 di SQL Editor (langkah bernomor diberikan saat itu).

## Langkah 3 — Langganan Google Calendar (migrasi 042) · Opus High · **selesai 3 Des 2026**
1. `migrations/042_kalender_feed.sql`: `calendar_feeds (employee_id unique, code_hash, created_at, last_used_at)`; RPC `create_calendar_feed()` (buat kode acak 32 karakter, simpan sha256, kembalikan kode **sekali**), `revoke_calendar_feed()`; fungsi `calendar_feed_items(p_code text)` hanya untuk kunci server → item milik pemilik kode saja (tugas saya, milestone saya, acara yang saya ikuti/umum/dept saya, libur). Pola sama dengan kode investor (`create_project_access_code` / `investor_dashboard()`, migrasi 031).
2. Route `src/app/kalender/feed/[kode]/route.ts` → teks iCal (`text/calendar`), dibuat tangan di `src/lib/ics.ts` (tanpa pustaka; escape koma/titik-koma, UID stabil per item, zona Asia/Jakarta). Ditambahkan ke daftar publik `src/middleware.ts` seperti `/investor`; batas kode salah (10 per 15 menit per IP, pola yang sama).
3. Tombol di `/kalender` dan Profil: "Tampilkan di Google Calendar" → salin alamat + langkah singkat; tombol "Cabut & buat baru".
4. Panduan `APP-16` di `scripts/isi-panduan-aplikasi.mjs`.

**Uji:** buka alamat .ics → file valid (cek dengan validator iCal), kode dicabut → 404; isi tidak memuat rupiah/catatan internal.
**Athar:** jalankan migrasi 042. Langganan di Google baru bisa dicoba setelah aplikasi online di server.

## Langkah 4 — Notifikasi browser/HP (migrasi 043) · Opus High · **selesai 3 Des 2026**
1. `migrations/043_push_notifikasi.sql`:
   - `push_subscriptions (id, employee_id default me(), endpoint unique, p256dh, auth, user_agent, created_at, last_ok_at)`; RLS hanya pemilik.
   - `notifications.pushed_at timestamptz`; `employees.daily_email boolean default true` (dipakai Langkah 5).
   - **Pecah** `sync_my_notifications()` menjadi `sync_notifications_for(p_emp uuid)` yang membaca peran/dept dari tabel `employees` (bukan dari sesi), lalu `sync_my_notifications()` = `sync_notifications_for(me())` (perilaku lama tetap sama). Tambah pengingat acara (H-1 dan 30 menit sebelum).
   - `sync_all_notifications()` = loop semua karyawan aktif; hanya bisa dipanggil peran service (revoke dari `authenticated`).
2. `src/lib/push.ts` dengan pustaka `web-push` (satu dependensi kecil, hanya di server); kunci `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` + `CRON_SECRET` di `.env.local` (tambah nama kosong ke `.env.example`).
3. Route `src/app/api/cron/notifikasi/route.ts` (cek header `Authorization: Bearer CRON_SECRET`, publik di middleware tanpa sesi): `sync_all_notifications()` → ambil notifikasi `pushed_at is null` dibuat < 24 jam → kirim ke semua perangkat pemiliknya → isi `pushed_at`; endpoint 404/410 dihapus. Jam tenang 21.00–06.00 WIB (ditunda). Maks. 1 push per notifikasi; bila >3 untuk satu orang sekaligus, digabung "Anda punya 5 pemberitahuan baru".
4. `public/sw.js`: event `push` (judul, isi, ikon logo, `data.url`) dan `notificationclick` (fokus tab yang ada atau buka `url`). Naikkan `CACHE` ke `crustea-v2`.
5. Tombol `components/PushToggle.tsx` di menu lonceng & Profil: "Aktifkan notifikasi di perangkat ini" → minta izin hanya saat diklik → simpan langganan lewat server action; status "Aktif di perangkat ini" + "Matikan".
6. Penjadwal tiap 5 menit: **Supabase `pg_cron` + `pg_net`** memanggil `https://<alamat aplikasi>/api/cron/notifikasi`, rahasia di Supabase Vault (skrip SQL terpisah di `scripts/sekali-jalan/`, tidak di-commit bila berisi rahasia). Alternatif: crontab di EC2 oleh Vio.

**Uji:** aktifkan di Chrome laptop & HP Android (tanpa install); panggil route manual dengan `CRON_SECRET` → notifikasi muncul, klik membuka tugas; tanpa header → 401; `sync_my_notifications` lama tetap menghasilkan notifikasi yang sama (bandingkan sebelum/sesudah).
**Athar:** jalankan migrasi 043; aktifkan ekstensi pg_cron & pg_net (Dashboard → Database → Extensions); salin kunci ke `.env.local` & server (langkah bernomor diberikan saat itu). Push hanya jalan di https, jadi uji HP setelah aplikasi online.

## Langkah 5 — Email ringkasan pagi · Sonnet Medium · **selesai 3 Des 2026** (domain Resend terverifikasi; aktif setelah deploy + jadwal pg_cron)
1. `src/lib/email.ts` → kirim lewat API **Resend** dengan `fetch` biasa (tanpa SDK); kunci `RESEND_API_KEY`, pengirim `EMAIL_FROM` (mis. `portal@crustea.id`).
2. Route `src/app/api/cron/ringkasan-pagi/route.ts` (CRON_SECRET), hari kerja 07.00 WIB (bukan Sabtu/Minggu/`holidays`): untuk karyawan aktif dengan `daily_email = true` dan **tanpa** `push_subscriptions` yang aktif (sukses ≤ 14 hari) → isi = `loadFlash` + `groupFlash` (`src/lib/reminder-brief*.ts`, sama dengan kartu Reminder) + acara hari ini. Tidak dikirim bila kosong. HTML sederhana + teks biasa, tombol "Buka Crustea Portal".
3. Profil: sakelar "Email ringkasan pagi" (`employees.daily_email`).
4. Mode uji `?uji=1&untuk=<email karyawan>` → hanya mengirim ke satu orang itu untuk dicek (route dilindungi CRON_SECRET, tidak ada sesi admin). `&kirim_ke=` hanya ke `EMAIL_TEST_TO`. Kiriman harian ditandai di `daily_email_log` (migrasi 044) supaya tidak dobel bila route terpanggil dua kali.

**Uji:** mode uji terkirim ke email Athar; orang yang punya push aktif tidak dikirimi.
**Athar:** daftar Resend (gratis 100 email/hari), minta Vio menambah catatan DNS domain `crustea.id`; jadwal pg_cron 07.00 WIB (= 00.00 UTC).

## Setelah semua langkah
- Catat fitur di `CLAUDE.md` (bagian Fase 2-3) dan panduan `APP-16`.
- Satu commit per langkah; tidak menulis kunci ke kode/GitHub (repo publik).
