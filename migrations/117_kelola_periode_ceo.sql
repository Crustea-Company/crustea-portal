-- =====================================================================
-- 117 - Hak Kelola Periode Bi-weekly Tugas untuk Admin & CEO
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Opsional: Admin sudah bisa mengelola periode dari web sejak awal;
-- migrasi ini memperluas hak kelola agar CEO juga bisa, serta
-- merapikan kebijakan RLS memakai (select ...).
-- Tidak menghapus atau mengubah data lama.
-- =====================================================================

drop policy if exists read_sprints on public.sprints;
create policy read_sprints on public.sprints for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists admin_sprints on public.sprints;
create policy admin_sprints on public.sprints for all
  to authenticated
  using ((select public.my_role()) in ('admin', 'ceo'))
  with check ((select public.my_role()) in ('admin', 'ceo'));

-- Pemeriksaan ringan (hanya membaca): daftar periode saat ini
select id, name, start_date, end_date
  from public.sprints
 order by start_date nulls last, id;
