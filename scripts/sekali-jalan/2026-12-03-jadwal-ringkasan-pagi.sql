-- Penjadwal email ringkasan pagi (Langkah 5 docs/fase-2-3/12-kalender-reminder.md).
-- Setiap hari kerja pukul 07.00 WIB, Supabase memanggil https://internal.crustea.id/api/cron/ringkasan-pagi.
-- 07.00 WIB = 00.00 UTC; pg_cron memakai UTC. Senin-Jumat saja (libur nasional disaring oleh aplikasi).
--
-- Jalankan SEKALI di Supabase SQL Editor, SETELAH:
--   1. jadwal notifikasi (2026-12-03-jadwal-notifikasi.sql) sudah dijalankan (rahasia Vault 'crustea_cron_secret' sudah ada);
--   2. aplikasi versi baru online di server dengan RESEND_API_KEY dan EMAIL_FROM terisi.
-- File ini TIDAK berisi rahasia dan tidak membuat ulang rahasia.

select cron.schedule(
  'crustea-ringkasan-pagi',
  '0 0 * * 1-5',
  $$
  select net.http_post(
    url := 'https://internal.crustea.id/api/cron/ringkasan-pagi',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'crustea_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);

-- Cek hasil (setelah jam 07.00): status 200 = berhasil; 401 = rahasia tidak sama; 503 = kunci server/Resend belum diisi.
--   select status_code, content, created from net._http_response order by created desc limit 5;
-- Menghentikan jadwal:
--   select cron.unschedule('crustea-ringkasan-pagi');
