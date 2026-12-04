-- 060: Alamat perangkat notifikasi (web push) hanya ke layanan push resmi browser (audit P-19).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: save_push_subscription (migrasi 043) hanya mengecek alamat diawali "https://". Server
-- (penjadwal notifikasi, tombol "Kirim notifikasi uji") mengirim permintaan ke alamat itu, jadi lewat API
-- karyawan bisa menyuruh server menghubungi alamat mana pun (termasuk alamat internal).
--
-- Perbaikan: alamat wajib host layanan push resmi (atau subdomainnya), langsung diikuti "/", tanpa port
-- dan tanpa nama pengguna:
--   fcm.googleapis.com, android.googleapis.com (Chrome, Edge Android, Samsung, Opera)
--   push.services.mozilla.com (Firefox), notify.windows.com (Edge Windows), push.apple.com (Safari)
-- Aturan yang sama ada di aplikasi: src/lib/push-endpoint.ts (ubah daftar = ubah keduanya).
-- - is_push_endpoint(text): pemeriksa bersama.
-- - save_push_subscription: sama dengan 043, hanya pemeriksaan alamatnya diganti.
-- - Constraint push_subscriptions_endpoint_host (NOT VALID): berlaku untuk baris baru/diubah, baris lama
--   tidak diperiksa (tidak dihapus). Aplikasi tidak pernah mengirim ke baris lama yang tidak sesuai.
-- Akhir file = daftar perangkat lama yang alamatnya tidak sesuai (harus kosong).

create or replace function is_push_endpoint(p text) returns boolean
language sql immutable set search_path = public as $$
  select p is not null and length(p) <= 1000
     and p ~* '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)/';
$$;

create or replace function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := me();
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  -- [060] dulu: p_endpoint !~* '^https://'
  if not is_push_endpoint(p_endpoint) then
    raise exception 'Browser ini belum didukung untuk notifikasi. Coba Chrome, Edge, Firefox, atau Safari.';
  end if;
  if coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Kunci perangkat tidak valid.';
  end if;
  insert into push_subscriptions (employee_id, endpoint, p256dh, auth, user_agent, last_ok_at)
  values (v_me, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), now())
  on conflict (endpoint) do update
     set employee_id = excluded.employee_id,
         p256dh      = excluded.p256dh,
         auth        = excluded.auth,
         user_agent  = excluded.user_agent,
         created_at  = case when push_subscriptions.employee_id = excluded.employee_id
                            then push_subscriptions.created_at else now() end,
         last_ok_at  = now();
end $$;
revoke execute on function save_push_subscription(text, text, text, text) from public, anon;
grant execute on function save_push_subscription(text, text, text, text) to authenticated;

alter table push_subscriptions drop constraint if exists push_subscriptions_endpoint_host;
alter table push_subscriptions
  add constraint push_subscriptions_endpoint_host check (is_push_endpoint(endpoint)) not valid;

-- Pemeriksaan (hanya membaca): perangkat tersimpan yang alamatnya bukan layanan push resmi.
-- Hasil kosong ("No rows returned") = aman. Bila ada, perangkat itu tidak akan pernah dikirimi notifikasi;
-- pemiliknya cukup menekan Matikan lalu Aktifkan lagi di Profil (atau hapus barisnya setelah dicek).
select e.full_name as karyawan, s.user_agent as perangkat, s.created_at as dibuat,
       split_part(split_part(s.endpoint, '://', 2), '/', 1) as host_alamat
  from push_subscriptions s
  join employees e on e.id = s.employee_id
 where not is_push_endpoint(s.endpoint)
 order by s.created_at;
