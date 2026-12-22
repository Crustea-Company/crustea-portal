-- 101: Perketat keamanan fungsi SQL (tanpa perlu deploy ulang aplikasi).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang (idempoten). Tidak mengubah data maupun hak akses karyawan yang login.
--
-- Mencakup 3 perbaikan dari laporan Security Advisor (20 Des 2026):
--   A. Mengunci search_path (SET search_path = public, pg_temp) pada seluruh fungsi di
--      skema public yang belum mengaturnya (membereskan 41 peringatan function_search_path_mutable).
--   B. Mencabut izin EXECUTE dari anon & public pada seluruh fungsi SECURITY DEFINER
--      (membereskan seluruh peringatan anon_security_definer_function_executable).
--      Hak akses karyawan yang sudah login (authenticated) tetap dijaga utuh untuk semua
--      fungsi RPC & helper RLS yang memang dipanggil aplikasi.
--   C. Mencabut izin EXECUTE langsung dari authenticated khusus untuk fungsi TRIGGER
--      (trigger tetap berjalan otomatis oleh PostgreSQL, hanya tidak bisa dipanggil langsung
--      lewat API /rest/v1/rpc/...).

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
-- B & C. CABUT IZIN anon PADA SEMUA SECURITY DEFINER + CABUT API TRIGGER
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
      -- Fungsi trigger jalan otomatis oleh Postgres, tidak perlu dipanggil lewat API.
      execute format(
        'revoke execute on function public.%I(%s) from public, anon, authenticated',
        f.proname, f.args
      );
    else
      -- Cabut akses publik/anon, lalu pastikan authenticated & service_role tetap punya
      -- hak persis seperti sebelumnya bila memang sebelumnya diizinkan.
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

-- Muat ulang daftar fungsi di API Supabase.
notify pgrst, 'reload schema';

-- ============================================================================
-- D. VERIFIKASI RINGAN (target ketiganya = 0)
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
  ) as sisa_trigger_bisa_authenticated;
