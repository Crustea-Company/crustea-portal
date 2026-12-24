-- 122: Perketat keamanan fungsi & rapikan aturan akses ganda (tanpa perlu deploy ulang aplikasi).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang (idempoten). Tidak mengubah data maupun hak akses karyawan yang login.
--
-- Membereskan temuan Supabase Security & Performance Advisor (24 Des 2026):
--   A. Mengunci search_path pada fungsi yang belum mengaturnya (touch_home_banner).
--   B. Mencabut izin EXECUTE dari anon & public pada seluruh fungsi SECURITY DEFINER
--      yang baru ditambahkan setelah migrasi 101 (9 peringatan), serta mencabut izin API
--      langsung pada fungsi trigger (trigger tetap berjalan otomatis oleh PostgreSQL).
--   C. Memecah aturan RLS "FOR ALL" & menghapus aturan lama yang tersisa pada 3 tabel
--      (home_banner, procedure_reads, procedures) agar seluruh 18 peringatan
--      multiple_permissive_policies hilang.

-- ============================================================================
-- A. KUNCI search_path PADA SEMUA FUNGSI DI SKEMA public
-- ============================================================================
do $$
declare
  f record;
begin
  for f in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and not exists (
         select 1
           from unnest(coalesce(p.proconfig, '{}'::text[])) cfg
          where cfg like 'search_path=%'
       )
  loop
    execute format(
      'alter function public.%I(%s) set search_path = public, pg_temp',
      f.proname, f.args
    );
  end loop;
end $$;

-- ============================================================================
-- B. CABUT IZIN anon PADA SEMUA SECURITY DEFINER + CABUT API TRIGGER
-- ============================================================================
do $$
declare
  f record;
  v_auth_had_exec boolean;
  v_srv_had_exec  boolean;
begin
  for f in
    select p.oid,
           p.proname,
           pg_get_function_identity_arguments(p.oid) as args,
           (p.prorettype = 'trigger'::regtype) as is_trigger
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.prosecdef = true
  loop
    v_auth_had_exec := has_function_privilege('authenticated', f.oid, 'EXECUTE');
    v_srv_had_exec  := has_function_privilege('service_role', f.oid, 'EXECUTE');

    if f.is_trigger then
      -- Fungsi trigger berjalan otomatis oleh Postgres, tidak perlu dipanggil lewat API.
      execute format(
        'revoke execute on function public.%I(%s) from public, anon, authenticated',
        f.proname, f.args
      );
    else
      -- Cabut akses publik/anon, pertahankan izin authenticated & service_role yang sudah ada.
      execute format(
        'revoke execute on function public.%I(%s) from public, anon',
        f.proname, f.args
      );
      if v_auth_had_exec then
        execute format(
          'grant execute on function public.%I(%s) to authenticated',
          f.proname, f.args
        );
      end if;
      if v_srv_had_exec then
        execute format(
          'grant execute on function public.%I(%s) to service_role',
          f.proname, f.args
        );
      end if;
    end if;
  end loop;
end $$;

-- ============================================================================
-- C. RAPIKAN ATURAN RLS GANDA (home_banner, procedure_reads, procedures)
-- ============================================================================

-- C.1. home_banner
drop policy if exists read_home_banner on public.home_banner;
drop policy if exists manage_home_banner on public.home_banner;
drop policy if exists manage_home_banner_insert on public.home_banner;
drop policy if exists manage_home_banner_update on public.home_banner;
drop policy if exists manage_home_banner_delete on public.home_banner;

create policy read_home_banner on public.home_banner
  for select to authenticated
  using ((select me()) is not null);

create policy manage_home_banner_insert on public.home_banner
  for insert to authenticated
  with check ((select can_manage_procedures()));

create policy manage_home_banner_update on public.home_banner
  for update to authenticated
  using ((select can_manage_procedures()))
  with check ((select can_manage_procedures()));

create policy manage_home_banner_delete on public.home_banner
  for delete to authenticated
  using ((select can_manage_procedures()));

-- C.2. procedure_reads
drop policy if exists read_procedure_reads on public.procedure_reads;
drop policy if exists write_procedure_reads on public.procedure_reads;
drop policy if exists write_procedure_reads_insert on public.procedure_reads;
drop policy if exists write_procedure_reads_update on public.procedure_reads;
drop policy if exists write_procedure_reads_delete on public.procedure_reads;

create policy read_procedure_reads on public.procedure_reads
  for select to authenticated
  using (employee_id = (select me()) or (select can_manage_procedures()));

create policy write_procedure_reads_insert on public.procedure_reads
  for insert to authenticated
  with check (employee_id = (select me()));

create policy write_procedure_reads_update on public.procedure_reads
  for update to authenticated
  using (employee_id = (select me()))
  with check (employee_id = (select me()));

create policy write_procedure_reads_delete on public.procedure_reads
  for delete to authenticated
  using (employee_id = (select me()));

-- C.3. procedures (sekalian hapus sisa aturan lama admin_procedures_* dari migrasi 100)
drop policy if exists read_procedures on public.procedures;
drop policy if exists admin_procedures on public.procedures;
drop policy if exists admin_procedures_insert on public.procedures;
drop policy if exists admin_procedures_update on public.procedures;
drop policy if exists admin_procedures_delete on public.procedures;
drop policy if exists manage_procedures on public.procedures;
drop policy if exists manage_procedures_insert on public.procedures;
drop policy if exists manage_procedures_update on public.procedures;
drop policy if exists manage_procedures_delete on public.procedures;

create policy read_procedures on public.procedures
  for select to authenticated
  using ((select me()) is not null);

create policy manage_procedures_insert on public.procedures
  for insert to authenticated
  with check ((select can_manage_procedures()));

create policy manage_procedures_update on public.procedures
  for update to authenticated
  using ((select can_manage_procedures()))
  with check ((select can_manage_procedures()));

create policy manage_procedures_delete on public.procedures
  for delete to authenticated
  using ((select can_manage_procedures()));

-- Muat ulang daftar fungsi & aturan API Supabase.
notify pgrst, 'reload schema';

-- ============================================================================
-- D. VERIFIKASI RINGAN (target keempatnya = 0)
-- ============================================================================
select
  (select count(*)
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) cfg
         where cfg like 'search_path=%'
      )
  ) as sisa_tanpa_search_path,
  (select count(*)
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.prosecdef = true
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ) as sisa_security_definer_bisa_anon,
  (select count(*)
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.prosecdef = true
      and p.prorettype = 'trigger'::regtype
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ) as sisa_trigger_bisa_authenticated,
  (select count(*)
     from (
       select tablename, cmd
         from pg_policies
        where schemaname = 'public'
          and tablename in ('home_banner', 'procedure_reads', 'procedures')
        group by tablename, cmd
       having count(*) > 1 or cmd = 'ALL'
     ) dup
  ) as sisa_policy_ganda_prosedur_banner;
