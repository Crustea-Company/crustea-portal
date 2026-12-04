-- Jadwal kedua email ringkasan pagi: 07.30 WIB, hari kerja (audit P-21).
-- Memanggil alamat yang sama dengan jadwal 07.00 (2026-12-03-jadwal-ringkasan-pagi.sql). Tidak dobel:
-- karyawan yang emailnya sudah terkirim pagi itu sudah bertanda di daily_email_log dan dilewati. Yang
-- dikirim jadwal ini hanya yang gagal (Resend sibuk/gangguan) atau belum sempat dikirim pada 07.00,
-- ditambah orang yang pada 07.00 belum punya isi tetapi sekarang punya.
-- 07.30 WIB = 00.30 UTC; pg_cron memakai UTC.
--
-- Jalankan SEKALI di Supabase SQL Editor, setelah aplikasi versi P-21 online di server.
-- File ini TIDAK berisi rahasia (memakai rahasia Vault 'crustea_cron_secret' yang sudah ada).

select cron.schedule(
  'crustea-ringkasan-pagi-ulang',
  '30 0 * * 1-5',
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

-- Cek jadwal: select jobname, schedule, active from cron.job where jobname like 'crustea-%';
-- Cek hasil (setelah 07.30): select status_code, content, created from net._http_response order by created desc limit 5;
--   "sent" = terkirim, "alreadySent" = sudah terkirim pada 07.00, "failed"/"deferred" = gagal / belum sempat.
-- Menghentikan jadwal kedua: select cron.unschedule('crustea-ringkasan-pagi-ulang');
