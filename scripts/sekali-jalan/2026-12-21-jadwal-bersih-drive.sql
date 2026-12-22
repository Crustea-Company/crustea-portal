-- Penjadwal pembersihan otomatis file sementara Google Drive (Tahap 6).
-- Setiap hari pukul 02.00 WIB (= 19.00 UTC), Supabase memanggil https://internal.crustea.id/api/cron/bersih-drive
-- untuk memindahkan file sementara (drive_uploads status = 'pending' > 24 jam, mis. batal isi form)
-- ke Sampah (Trash) Google Drive dan menyegarkan info kuota penyimpanan.
--
-- Jalankan SEKALI di Supabase SQL Editor, SETELAH:
--   1. migrasi 104_lampiran_google_drive.sql sudah dijalankan;
--   2. rahasia Vault 'crustea_cron_secret' sudah ada (dibuat saat jadwal notifikasi 2026-12-03-jadwal-notifikasi.sql);
--   3. versi aplikasi dengan /api/cron/bersih-drive sudah ter-deploy di server produksi.
-- File ini TIDAK berisi rahasia. Aman dijalankan ulang.

select cron.schedule(
  'crustea-bersih-drive',
  '0 19 * * *',
  $$
  select net.http_post(
    url := 'https://internal.crustea.id/api/cron/bersih-drive',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'crustea_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);

-- Cek jadwal aktif:
select jobname, schedule, active from cron.job where jobname = 'crustea-bersih-drive';

-- Cek hasil (setelah jam 02.00 WIB): status 200 = berhasil; 401 = rahasia tidak cocok; 503 = CRON_SECRET belum diatur.
--   select status_code, content, created from net._http_response order by created desc limit 5;
-- Menghentikan jadwal suatu saat nanti:
--   select cron.unschedule('crustea-bersih-drive');
