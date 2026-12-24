-- Penjadwal otomatis pembuatan kartu Tugas Berulang (migrasi 118).
-- Setiap hari pukul 06.00 WIB (= 23.00 UTC), Supabase memanggil https://internal.crustea.id/api/cron/tugas-berulang
-- untuk melahirkan kartu tugas siklus baru bagi jadwal rutin yang jatuh tempo hari itu,
-- sebelum jam kerja dimulai dan sebelum cron email ringkasan pagi (07.00 WIB).
--
-- Jalankan SEKALI di Supabase SQL Editor, SETELAH:
--   1. migrasi 118_tugas_berulang.sql sudah dijalankan;
--   2. rahasia Vault 'crustea_cron_secret' sudah ada (dibuat saat jadwal notifikasi 2026-12-03-jadwal-notifikasi.sql);
--   3. versi aplikasi dengan /api/cron/tugas-berulang sudah ter-deploy di server produksi.
-- File ini TIDAK berisi rahasia. Aman dijalankan ulang.

select cron.schedule(
  'crustea-tugas-berulang',
  '0 23 * * *',
  $$
  select net.http_post(
    url := 'https://internal.crustea.id/api/cron/tugas-berulang',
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
select jobname, schedule, active from cron.job where jobname = 'crustea-tugas-berulang';

-- Cek hasil (setelah jam 06.00 WIB): status 200 = berhasil; 401 = rahasia tidak cocok; 503 = CRON_SECRET belum diatur.
--   select status_code, content, created from net._http_response order by created desc limit 5;
-- Menghentikan jadwal suatu saat nanti:
--   select cron.unschedule('crustea-tugas-berulang');
