-- 076: Email pagi tidak tertahan oleh perangkat yang jarang dibuka (audit S-31) dan sakelar email pagi
--      tercatat atas nama karyawan yang mengubahnya (audit S-32).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- S-31. Email pagi tidak dikirim kepada orang yang punya "perangkat notifikasi aktif". Dulu "aktif" = layanan
-- push (Google/Mozilla/Apple) menerima kiriman <= 14 hari terakhir. Layanan itu menerima kiriman walau laptopnya
-- tidak pernah dinyalakan, jadi orang yang hanya mengaktifkan notifikasi di laptop yang jarang dibuka tidak
-- mendapat apa-apa. Sekarang perangkat melapor sendiri saat notifikasi benar-benar sampai (public/sw.js ->
-- /api/push/diterima -> mark_push_seen), disimpan di push_subscriptions.last_seen_at; email pagi memakai kolom ini.
--
-- S-32. Sakelar "Email ringkasan pagi" di Profil dulu ditulis dengan kunci server, sehingga Riwayat karyawan
-- (audit_log, migrasi 005) mencatatnya tanpa pelaku. Sekarang lewat RPC set_my_daily_email (hanya baris sendiri,
-- hanya kolom daily_email), dipanggil dengan sesi login, jadi pelaku = karyawan itu.

-- ---------- S-31 ----------
alter table push_subscriptions add column if not exists last_seen_at timestamptz;

create or replace function mark_push_seen(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  update push_subscriptions set last_seen_at = now()
   where endpoint = p_endpoint and employee_id = me();
$$;
revoke execute on function mark_push_seen(text) from public, anon;
grant execute on function mark_push_seen(text) to authenticated;

-- ---------- S-32 ----------
create or replace function set_my_daily_email(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := me();
begin
  if v_me is null then
    raise exception 'Sesi login berakhir. Silakan login ulang.' using errcode = '42501';
  end if;
  update employees set daily_email = coalesce(p_on, true) where id = v_me and daily_email is distinct from coalesce(p_on, true);
end $$;
revoke execute on function set_my_daily_email(boolean) from public, anon;
grant execute on function set_my_daily_email(boolean) to authenticated;

-- Pemeriksaan (hanya membaca): perubahan sakelar email pagi yang sudah tercatat tanpa pelaku.
select a.at as waktu, e.full_name as karyawan,
       a.old_data->>'daily_email' as lama, a.new_data->>'daily_email' as baru
  from audit_log a
  join employees e on e.id::text = a.row_id
 where a.table_name = 'employees' and a.action = 'employee_update' and a.actor is null
   and a.old_data->>'daily_email' is distinct from a.new_data->>'daily_email'
 order by a.at desc;
