# Panduan Setup Bot WhatsApp (`internal.crustea.id`)

Dokumen ini memandu pemasangan container **WAHA (WhatsApp HTTP API)** di server untuk fitur Bot WhatsApp log aktivitas harian per modul di Crustea Portal. **File ini tidak memuat kunci rahasia maupun nomor telepon.**

---

## 1. Arsitektur & Library yang Dipakai

* **Di aplikasi Next.js (`crustea-portal`):** **0 paket NPM tambahan.** Server Next.js memanggil REST API WAHA memakai `fetch` standar Node.js (`src/lib/waha.ts`).
* **Di container terpisah (`waha`):** memakai image open-source **`devlikeapro/waha:latest`** (WAHA Core, gratis).
  * **Engine yang dipakai:** **`NOWEB`** (berbasis **Baileys** — koneksi WebSocket langsung tanpa browser Chromium, hemat RAM ~250–400 MB untuk 1 sesi).
  * Alternatif engine jika diperlukan: `GOWS` (Go/whatsmeow, lebih hemat RAM lagi) atau `WEBJS` (whatsapp-web.js + Chromium). Cukup ganti variabel `WHATSAPP_DEFAULT_ENGINE` di container WAHA tanpa mengubah kode Next.js.
* **Alur pengiriman:**
  1. Trigger database (`migrations/095_bot_whatsapp_aktivitas.sql`) mencatat aktivitas penting & komentar per modul ke tabel `wa_outbox` (hanya untuk divisi yang kanalnya aktif).
  2. Jadwal 5 menit yang sudah berjalan (`/api/cron/notifikasi`, lewat `pg_cron` Supabase) otomatis memanggil `flushWhatsAppOutbox()`, menggabungkan aktivitas dalam 5 menit menjadi **1 pesan rapi berpoin per grup divisi**, lalu mengirimkannya ke WAHA lewat jaringan Docker internal.
  3. Pengaturan grup per divisi, sakelar aktif/mati, tombol **Ambil daftar grup WA**, **Kirim Tes**, dan riwayat kirim dikelola langsung dari halaman **`/admin?bagian=whatsapp`**.

---

## 2. Langkah Setup Server untuk Vio (Docker di EC2)

> **Penting:** Jangan sentuh container lain di server (hanya tambah container baru `waha` dan perbarui `.env` container `crustea-portal`). Jangan buka port WAHA ke internet publik.

### Langkah 1 — Cek sisa RAM & buat jaringan Docker internal
```bash
free -h
docker network create crustea-net 2>/dev/null || true
```
*(Pastikan sisa RAM minimal ~500 MB agar `waha` berjalan stabil.)*

### Langkah 2 — Buat kunci rahasia WAHA (simpan aman, jangan commit ke Git)
```bash
openssl rand -hex 24
```
Catat hasilnya sebagai `WAHA_API_KEY` (dan buat juga password acak untuk `WAHA_DASHBOARD_PASSWORD`).

### Langkah 3 — Jalankan container WAHA
Ganti `<WAHA_API_KEY>` dan `<DASHBOARD_PASS>` sebelum menjalankan:
```bash
mkdir -p ~/Apps/waha-sessions

docker run -d \
  --name waha \
  --restart unless-stopped \
  --network crustea-net \
  -p 127.0.0.1:3000:3000 \
  -v ~/Apps/waha-sessions:/app/.sessions \
  -e WHATSAPP_DEFAULT_ENGINE=NOWEB \
  -e WAHA_API_KEY=<WAHA_API_KEY> \
  -e WAHA_DASHBOARD_USERNAME=admin \
  -e WAHA_DASHBOARD_PASSWORD=<DASHBOARD_PASS> \
  -e WAHA_DASHBOARD_ENABLED=True \
  -e WHATSAPP_START_SESSION=default \
  devlikeapro/waha:latest
```
Catatan keamanan:
* `-p 127.0.0.1:3000:3000` hanya membuka port di `localhost` server (tidak terbuka ke internet publik).
* `-v ~/Apps/waha-sessions:/app/.sessions` menyimpan sesi login WhatsApp agar tidak perlu scan QR ulang saat server/container restart.

### Langkah 4 — Sambungkan container `crustea-portal` ke jaringan yang sama & tambah `.env`
Tambahkan 3 variabel lingkungan berikut saat menjalankan container `crustea-portal` (lewat `docker run -e` / `--env-file`, **bukan** `--build-arg`):

| Variabel | Nilai | Keterangan |
|---|---|---|
| `WAHA_URL` | `http://waha:3000` | Alamat internal container WAHA di jaringan `crustea-net` |
| `WAHA_API_KEY` | *(sama dengan Langkah 2)* | Kunci otorisasi header `X-Api-Key` |
| `WAHA_SESSION` | `default` | Opsional; bawaan `default` |

Pastikan container `crustea-portal` juga terhubung ke `--network crustea-net` (atau sambungkan container yang sedang berjalan dengan `docker network connect crustea-net crustea-portal`).

### Langkah 5 — Scan QR nomor WhatsApp Business Bot (aman lewat SSH Tunnel)
Dari laptop Vio (bukan membuka port publik di AWS Security Group):
```bash
ssh -L 3000:127.0.0.1:3000 ubuntu@<IP_SERVER>
```
1. Buka di browser laptop: `http://localhost:3000/dashboard/`
2. Login dengan `admin` + `<DASHBOARD_PASS>`.
3. Pastikan sesi `default` aktif (jika memakai engine `NOWEB`, nyalakan opsi **Store** di pengaturan sesi agar endpoint daftar grup bekerja cepat).
4. Klik tombol **QR** → Athar/Vio memindai QR dari aplikasi **WhatsApp Business** di HP bot (`Perangkat Tertaut` → `Tautkan Perangkat`).
5. Tunggu hingga status sesi berubah menjadi **`WORKING`**.

---

## 3. Langkah Aktivasi oleh Athar di Portal (`internal.crustea.id`)

1. Jalankan migrasi `migrations/095_bot_whatsapp_aktivitas.sql` di **Supabase → SQL Editor** (cukup 1 kali).
2. Pastikan nomor WhatsApp Business bot sudah dimasukkan ke 7 Grup WA divisi (`FA`, `TO`, `CA`, `BDS`, `DM`, `AQ`, `MGT`) secara bertahap.
3. Buka **`https://internal.crustea.id/admin?bagian=whatsapp`**.
4. Pastikan badge koneksi menunjukkan **Terhubung** (hijau).
5. Klik tombol **Ambil daftar grup WA**.
6. Untuk tiap divisi:
   * Pilih grup WA dari dropdown.
   * Centang **Aktifkan bot**.
   * Pastikan **Tampilkan nominal rupiah** hanya dicentang untuk **FA** dan **MGT**.
   * Klik **Simpan**, lalu klik **Kirim Tes** untuk memastikan pesan masuk ke grup yang tepat.

---

## 4. Uji Manual Endpoint Cron (Opsional untuk Vio)

Endpoint pengiriman antrean juga bisa dipanggil manual (memakai `CRON_SECRET` yang sama dengan cron notifikasi):
```bash
curl -X POST https://internal.crustea.id/api/cron/whatsapp \
  -H "Authorization: Bearer <CRON_SECRET>"
```
Respons normal: `{"configured":true,"batches":...,"sentGroups":...,"sentItems":...}`.
Tidak perlu membuat jadwal `pg_cron` baru karena `/api/cron/notifikasi` (setiap 5 menit) otomatis memanggil pengiriman antrean WhatsApp di akhir prosesnya.
