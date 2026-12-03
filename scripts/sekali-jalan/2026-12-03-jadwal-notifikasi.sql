-- Penjadwal notifikasi (Langkah 4 docs/fase-2-3/12-kalender-reminder.md).
-- Setiap 5 menit Supabase memanggil https://internal.crustea.id/api/cron/notifikasi, yang membuat notifikasi
-- waktu (pengingat, deadline, SLA, acara) untuk semua karyawan lalu mengirimnya ke HP/komputer.
--
-- Jalankan SEKALI di Supabase SQL Editor, SETELAH:
--   1. migrasi 043 dijalankan;
--   2. ekstensi pg_cron dan pg_net aktif (Dashboard > Database > Extensions > cari "pg_cron" dan "pg_net" > Enable);
--   3. aplikasi versi baru sudah online di server dengan CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY terisi.
--
-- File ini TIDAK berisi rahasia. Ganti GANTI_DENGAN_CRON_SECRET di SQL Editor saja (jangan simpan ke file ini):
-- isinya sama persis dengan CRON_SECRET di .env.local / server. Rahasia disimpan terenkripsi di Supabase Vault.

-- 1. Simpan rahasia di Vault (sekali). Bila sudah pernah: lewati baris ini, atau ganti nilainya dengan
--    select vault.update_secret((select id from vault.secrets where name = 'crustea_cron_secret'), 'NILAI_BARU');
select vault.create_secret('GANTI_DENGAN_CRON_SECRET', 'crustea_cron_secret', 'Rahasia route /api/cron Crustea Portal');

-- 2. Jadwal tiap 5 menit (nama jadwal sama = jadwal lama diganti).
select cron.schedule(
  'crustea-notifikasi',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://internal.crustea.id/api/cron/notifikasi',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'crustea_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);

-- Cek hasil (beberapa menit kemudian): status 200 = berhasil; 401 = rahasia tidak sama; 503 = kunci server belum diisi.
--   select status_code, content, created from net._http_response order by created desc limit 5;
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Menghentikan jadwal:
--   select cron.unschedule('crustea-notifikasi');
