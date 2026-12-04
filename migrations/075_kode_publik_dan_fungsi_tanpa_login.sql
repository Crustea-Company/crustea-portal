-- 075: Batas kode salah tidak mengunci langganan kalender yang sah (audit S-25) dan
--      4 fungsi database tidak bisa lagi dipanggil tanpa login (audit S-26).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- S-25. Batas "10 kode salah per 15 menit per IP" dicek SEBELUM kode diperiksa, jadi IP yang sudah kena batas
-- juga ditolak untuk kode yang benar. Google Calendar mengambil semua langganan dari sekumpulan IP yang sama;
-- siapa pun bisa mendaftarkan 10 alamat langganan palsu di Google Calendar-nya sendiri dan membuat langganan
-- semua karyawan gagal dimuat. Perbaikan: di calendar_feed_items, kode yang dikenal (32 huruf/angka, ~165 bit,
-- mustahil ditebak) selalu dilayani; batas hanya menolak kode yang tidak dikenal.
-- (Bagian aplikasi: alamat IP kini dari header Cloudflare, src/lib/client-ip.ts, sehingga tidak bisa dipalsukan.
-- Halaman investor & verifikasi slip tetap memblokir semua percobaan dari IP yang kena batas.)
--
-- S-26. Fungsi baru di Supabase otomatis boleh dipanggil siapa saja (termasuk tanpa login, peran anon).
-- dept_people (daftar ID karyawan per departemen), make_referral_code, workday_add, is_period_locked
-- hanya dipakai aplikasi/fungsi lain: hak anon dicabut, pengguna login tetap boleh (aturan RLS/trigger memakainya).

-- ---------- S-25 ----------
do $$
declare
  def text;
  old_part text := 'if (select count(*) from calendar_feed_attempts';
  new_part text := 'if not exists (select 1 from calendar_feeds f where length(v_code) = 32'
                   || ' and f.code_hash = encode(extensions.digest(v_code, ''sha256''), ''hex''))  -- [075]'
                   || E'\n     and (select count(*) from calendar_feed_attempts';
begin
  select pg_get_functiondef(p.oid) into def
    from pg_proc p where p.proname = 'calendar_feed_items' and p.pronamespace = 'public'::regnamespace;
  if def is null then raise exception 'Fungsi calendar_feed_items tidak ditemukan.'; end if;
  if position('[075]' in def) > 0 then
    raise notice 'Bagian S-25 migrasi 075 sudah pernah dijalankan; tidak ada perubahan.';
    return;
  end if;
  if (length(def) - length(replace(def, old_part, ''))) / length(old_part) <> 1 then
    raise exception 'Pemeriksaan batas di calendar_feed_items tidak ditemukan tepat satu kali; tidak ada yang diubah.';
  end if;
  execute replace(def, old_part, new_part);
end $$;

-- ---------- S-26 ----------
revoke execute on function dept_people(text, boolean) from public, anon;
grant  execute on function dept_people(text, boolean) to authenticated, service_role;
revoke execute on function make_referral_code(text, uuid) from public, anon;
grant  execute on function make_referral_code(text, uuid) to authenticated, service_role;
revoke execute on function workday_add(timestamptz, int) from public, anon;
grant  execute on function workday_add(timestamptz, int) to authenticated, service_role;
revoke execute on function is_period_locked(date) from public, anon;
grant  execute on function is_period_locked(date) to authenticated, service_role;

-- Pemeriksaan (hanya membaca): fungsi security definer lain di skema public yang masih bisa dipanggil tanpa
-- login. Fungsi yang memang untuk umum/aplikasi bisa muncul di sini; daftar ini untuk ditinjau, bukan diubah otomatis.
select p.proname as fungsi, pg_get_function_identity_arguments(p.oid) as argumen
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.prosecdef
   and has_function_privilege('anon', p.oid, 'execute')
 order by 1;
