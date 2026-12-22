-- Penjadwal bersih-bersih otomatis log sistem & notifikasi lama (tanpa deploy ulang).
-- Jalankan SEKALI di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang.
--
-- Yang dibersihkan otomatis tiap Minggu 03.00 WIB (Sabtu 20.00 UTC):
--   1. public.notifications          : HANYA yang SUDAH DIBACA > 90 hari lalu (yang belum dibaca aman).
--   2. public.investor_code_attempts : log percobaan kode investor > 30 hari lalu.
--   3. public.payslip_verify_attempts: log percobaan verifikasi slip > 30 hari lalu.
--   4. public.calendar_feed_attempts : log percobaan akses kalender > 30 hari lalu.
--   5. cron.job_run_details          : riwayat jalannya cron tiap 5 menit > 30 hari lalu.
--   6. net._http_response            : riwayat respons HTTP pg_net > 14 hari lalu.
--
-- TIDAK menyentuh data bisnis apa pun (tugas, log kerja, pengajuan, proyek, slip gaji, audit_log aman utuh).

-- 1. Fungsi pembersih (hanya bisa dipanggil database/pg_cron, tidak terbuka ke API).
create or replace function public.cleanup_old_system_logs() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_notif    int := 0;
  v_inv      int := 0;
  v_slip     int := 0;
  v_cal      int := 0;
  v_cron     int := 0;
  v_http     int := 0;
begin
  delete from public.notifications
   where read_at is not null
     and read_at < now() - interval '90 days';
  get diagnostics v_notif = row_count;

  delete from public.investor_code_attempts
   where created_at < now() - interval '30 days';
  get diagnostics v_inv = row_count;

  delete from public.payslip_verify_attempts
   where created_at < now() - interval '30 days';
  get diagnostics v_slip = row_count;

  delete from public.calendar_feed_attempts
   where created_at < now() - interval '30 days';
  get diagnostics v_cal = row_count;

  delete from cron.job_run_details
   where start_time < now() - interval '30 days';
  get diagnostics v_cron = row_count;

  delete from net._http_response
   where created < now() - interval '14 days';
  get diagnostics v_http = row_count;

  return jsonb_build_object(
    'notifications_deleted', v_notif,
    'investor_attempts_deleted', v_inv,
    'payslip_attempts_deleted', v_slip,
    'calendar_attempts_deleted', v_cal,
    'cron_runs_deleted', v_cron,
    'http_responses_deleted', v_http,
    'ran_at', now()
  );
end $$;

revoke execute on function public.cleanup_old_system_logs() from public, anon, authenticated;

-- 2. Jadwalkan tiap Minggu pukul 03.00 WIB (Sabtu 20.00 UTC).
select cron.schedule(
  'crustea-bersih-log',
  '0 20 * * 6',
  $$select public.cleanup_old_system_logs();$$
);

-- 3. Uji jalankan sekali sekarang + pastikan jadwal tercatat aktif.
select public.cleanup_old_system_logs() as hasil_bersih_pertama;
select jobname, schedule, active from cron.job where jobname = 'crustea-bersih-log';

-- Menghentikan jadwal suatu saat nanti:
--   select cron.unschedule('crustea-bersih-log');
