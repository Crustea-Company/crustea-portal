-- 100: Optimasi performa database (tanpa perlu deploy ulang aplikasi).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang (idempoten). Tidak mengubah data maupun hak akses karyawan.
--
-- Mencakup 3 perbaikan utama dari laporan Performance Advisor & Query Performance (20 Des 2026):
--   A. Mempercepat sync_notifications_for() (menyumbang 61% beban CPU database lewat
--      sync_my_notifications & sync_all_notifications):
--        - Saring status pengajuan aktif & peran karyawan DULU sebelum memanggil sla_due(r).
--        - Ubah filter deadline tugas & jadwal kalender agar memakai indeks.
--   B. Menghapus 180 peringatan "Multiple Permissive Policies" pada 34 tabel:
--        - Memecah aturan tulis (FOR ALL) pada 32 tabel menjadi khusus INSERT/UPDATE/DELETE
--          agar tidak ikut mengecek saat halaman hanya membaca data (SELECT) — langsung
--          mempercepat baca project_budget_lines (~199ms) & project_transactions (~164ms).
--        - Menggabungkan aturan kembar pada requests (SELECT & UPDATE) dan work_logs
--          (UPDATE & DELETE) dengan (select ...).
--   C. Menambahkan indeks untuk query paling sibuk (notifications, employees, tasks,
--      requests, calendar_events) serta seluruh 83 foreign key yang belum terindeks.

-- ============================================================================
-- A. PERCEPAT sync_notifications_for(uuid)
--    Logika bisnis 100% sama dengan migrasi 069 + 083 (termasuk 045 & 051).
-- ============================================================================
create or replace function public.sync_notifications_for(p_emp uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role     app_role;
  v_dept     text;
  v_reviewer boolean;
  v_hr       boolean;
  v_today    date := (now() at time zone 'Asia/Jakarta')::date;
  v_tom_from timestamptz := ((v_today + 1)::timestamp at time zone 'Asia/Jakarta');
  v_tom_to   timestamptz := ((v_today + 2)::timestamp at time zone 'Asia/Jakarta');
  v_total    int := 0;
  v_n        int;
begin
  select app_role, dept_code into v_role, v_dept from employees where id = p_emp and is_active;
  if not found then return 0; end if;
  v_reviewer := coalesce(v_dept = 'FA' or v_role = 'admin', false);
  v_hr       := coalesce(v_dept = 'CA' or v_role = 'admin', false);

  -- 1. Pengingat pribadi tugas.
  insert into notifications (employee_id, kind, task_id, title, dedupe_key)
  select p_emp, 'reminder', r.task_id, t.title,
         'reminder:' || r.id || ':' || extract(epoch from r.remind_at)::bigint
    from task_reminders r join tasks t on t.id = r.task_id
   where r.employee_id = p_emp and r.remind_at <= now()
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 2. Deadline tugas H-3..H-1 (PIC) — filter tanggal ramah indeks.
  insert into notifications (employee_id, kind, task_id, title, dedupe_key)
  select p_emp, 'deadline', t.id, t.title,
         'deadline:' || t.id || ':' || t.deadline || ':' || (t.deadline - v_today)
    from tasks t
    join task_people tp on tp.task_id = t.id and tp.employee_id = p_emp and tp.role = 'pic'
   where t.status <> 'done'
     and t.deadline between (v_today + 1) and (v_today + 3)
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 3. Pengajuan yang lewat SLA, sekali per status, untuk pihak yang sedang memegang tahap itu.
  --    Saring status aktif & peran karyawan DULU (materialized) agar sla_due(r) tidak
  --    dipanggil pada pengajuan yang sudah selesai/ditolak/draf atau bukan tugas karyawan ini.
  with cand as materialized (
    select r.*
      from requests r
     where r.requester_id <> p_emp
       and r.status in (
         'submitted', 'in_review', 'approved', 'ceo_review',
         'assigner_approved', 'st_issued',
         'head_approved', 'vendor_compared', 'fa_verified',
         'fa_approved', 'ceo_approved', 'received', 'payment_approved', 'paid'
       )
       and (r.status <> 'paid' or r.kind = 'procurement')
       and (
         (v_reviewer and ((r.kind in ('reimburse', 'payment', 'commission') and r.status in ('submitted', 'in_review'))
                          or (r.kind in ('reimburse', 'payment') and r.status = 'approved')  -- [083] komisi: slip gaji
                          or (r.kind = 'aqua_plan' and r.status in ('submitted', 'in_review'))
                          or (r.kind = 'travel' and r.status in ('st_issued', 'approved'))
                          or (r.kind = 'procurement' and r.status in ('vendor_compared', 'fa_approved', 'ceo_approved',
                                                                      'payment_approved', 'paid'))))
         or (v_role = 'ceo' and r.status = 'ceo_review')
         or (r.kind = 'travel' and r.status = 'submitted' and r.assigner_id = p_emp)
         or (r.kind = 'travel' and r.status = 'assigner_approved' and v_hr)
         or (r.kind = 'procurement' and r.status = 'submitted' and v_role = 'head' and v_dept = r.dept_code)
         or (r.kind = 'procurement' and r.status = 'head_approved' and v_dept = 'TO')
         or (r.kind = 'procurement' and r.status in ('fa_verified', 'received') and v_dept = 'FA' and v_role = 'head')
         or (v_role = 'admin' and request_needs_admin(r))
       )
  )
  insert into notifications (employee_id, kind, request_id, title, dedupe_key)
  select p_emp, 'sla', r.id,
         r.number || ' · ' || request_status_label(r.status, r.kind) || ': ' || r.title,
         'sla:' || r.id || ':' || r.status || ':' || extract(epoch from r.status_since)::bigint
    from cand r
   where sla_due(r) < now()
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 4. Pemohon dinas: batas FPTD & laporan misi sudah lewat.
  insert into notifications (employee_id, kind, request_id, title, dedupe_key)
  select p_emp, 'sla', r.id, r.number || ' · Batas FPTD & laporan misi lewat: ' || r.title, 'fptd:' || r.id
    from requests r
   where r.requester_id = p_emp and r.kind = 'travel' and r.status in ('approved', 'paid')
     and coalesce(r.data->'calc'->>'report_due', r.data->>'report_due')::date < v_today
     and not exists (select 1 from request_files f where f.request_id = r.id and f.purpose = 'report')
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 5. Pengingat acara (pembuat + peserta): H-1 (rentang WIB ramah indeks) & 30 menit sebelum mulai.
  insert into notifications (employee_id, kind, title, link, dedupe_key)
  select p_emp, 'event',
         'Besok: ' || e.title || case when e.all_day then ' (sepanjang hari)'
                                      else ' · ' || to_char(e.starts_at at time zone 'Asia/Jakarta', 'HH24.MI') end,
         '/kalender?acara=' || e.id,
         'event-h1:' || e.id || ':' || extract(epoch from e.starts_at)::bigint
    from calendar_events e
   where e.starts_at >= v_tom_from and e.starts_at < v_tom_to
     and (e.created_by = p_emp
          or exists (select 1 from calendar_event_people p where p.event_id = e.id and p.employee_id = p_emp))
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into notifications (employee_id, kind, title, link, dedupe_key)
  select p_emp, 'event',
         'Mulai ' || to_char(e.starts_at at time zone 'Asia/Jakarta', 'HH24.MI') || ': ' || e.title
           || coalesce(' · ' || nullif(btrim(e.location), ''), ''),
         '/kalender?acara=' || e.id,
         'event-soon:' || e.id || ':' || extract(epoch from e.starts_at)::bigint
    from calendar_events e
   where not e.all_day
     and e.starts_at > now() and e.starts_at <= now() + interval '30 minutes'
     and (e.created_by = p_emp
          or exists (select 1 from calendar_event_people p where p.event_id = e.id and p.employee_id = p_emp))
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  return v_total;
end $$;

revoke execute on function public.sync_notifications_for(uuid) from public, anon, authenticated;

-- ============================================================================
-- B. HAPUS 180 PERINGATAN ATURAN AKSES GANDA (Multiple Permissive Policies)
-- ============================================================================

-- B.1. Pecah aturan tulis FOR ALL pada 32 tabel menjadi khusus INSERT/UPDATE/DELETE
--      (mempertahankan syarat USING & WITH CHECK asli yang sudah ada di produksi).
do $$
declare
  p record;
  v_using text;
  v_check text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and cmd = 'ALL'
       and tablename in (
         'delivery_book', 'departments', 'employee_aliases', 'employee_bank_accounts',
         'employee_jobdesc', 'employee_salaries', 'employees', 'holidays',
         'kpi_items', 'org_people', 'org_pillars', 'org_units',
         'payroll_slips', 'period_snapshots', 'periods', 'procedures',
         'products', 'program_milestones', 'program_people', 'project_budget_lines',
         'project_stock_items', 'project_transactions', 'quarter_targets', 'revenue_leads',
         'revenues', 'shipment_items', 'shipping_rates', 'sprints',
         'stock_items', 'target_sources', 'target_strategies', 'wa_channels'
       )
  loop
    v_using := coalesce(p.qual, 'true');
    v_check := coalesce(p.with_check, p.qual, 'true');

    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    execute format('drop policy if exists %I on %I.%I', p.policyname || '_insert', p.schemaname, p.tablename);
    execute format('drop policy if exists %I on %I.%I', p.policyname || '_update', p.schemaname, p.tablename);
    execute format('drop policy if exists %I on %I.%I', p.policyname || '_delete', p.schemaname, p.tablename);

    execute format(
      'create policy %I on %I.%I for insert to authenticated with check (%s)',
      p.policyname || '_insert', p.schemaname, p.tablename, v_check
    );
    execute format(
      'create policy %I on %I.%I for update to authenticated using (%s) with check (%s)',
      p.policyname || '_update', p.schemaname, p.tablename, v_using, v_check
    );
    execute format(
      'create policy %I on %I.%I for delete to authenticated using (%s)',
      p.policyname || '_delete', p.schemaname, p.tablename, v_using
    );
  end loop;
end $$;

-- B.2. Gabungkan aturan kembar pada requests (SELECT & UPDATE).
drop policy if exists read_aqua_plans on public.requests;
drop policy if exists read_requests on public.requests;
create policy read_requests on public.requests for select using (
  (kind = 'aqua_plan' and (select me()) is not null)
  or requester_id = (select me())
  or (select is_request_reviewer())
  or (select my_role()) = 'ceo'
  or assigner_id = (select me())
  or (kind = 'travel' and (select is_travel_hr()))
  or (kind = 'procurement' and ((select is_techops()) or ((select my_role()) = 'head' and (select my_dept()) = dept_code)))
);

drop policy if exists update_aqua_plans on public.requests;
drop policy if exists update_own_requests on public.requests;
create policy update_own_requests on public.requests for update using (
  status in ('draft', 'needs_revision')
  and (
    requester_id = (select me())
    or (kind = 'aqua_plan' and (select is_aqua_editor()))
  )
) with check (
  status in ('draft', 'needs_revision')
  and (
    requester_id = (select me())
    or (kind = 'aqua_plan' and (select is_aqua_editor()))
  )
);

-- B.3. Gabungkan aturan kembar pada work_logs (UPDATE & DELETE).
drop policy if exists admin_update_logs on public.work_logs;
drop policy if exists update_own_logs on public.work_logs;
create policy update_own_logs on public.work_logs for update using (
  (select my_role()) = 'admin'
  or (
    employee_id = (select me())
    and not exists (select 1 from periods p where p.period_month = work_logs.period_month and p.locked_at is not null)
  )
) with check (
  (select my_role()) = 'admin'
  or (
    employee_id = (select me())
    and not exists (select 1 from periods p where p.period_month = work_logs.period_month and p.locked_at is not null)
  )
);

drop policy if exists admin_delete_logs on public.work_logs;
drop policy if exists delete_own_logs on public.work_logs;
create policy delete_own_logs on public.work_logs for delete using (
  (select my_role()) = 'admin'
  or (
    employee_id = (select me())
    and not exists (select 1 from periods p where p.period_month = work_logs.period_month and p.locked_at is not null)
  )
);

-- ============================================================================
-- C. TAMBAHKAN INDEKS PERFORMA & SELURUH FOREIGN KEY YANG BELUM TERINDEKS
-- ============================================================================

-- C.1. Indeks khusus untuk query paling sibuk dari laporan Query Performance.
create index if not exists idx_notifications_unread_emp
  on public.notifications (employee_id) where read_at is null;

create index if not exists idx_notifications_emp_created
  on public.notifications (employee_id, created_at desc, id desc);

create index if not exists idx_employees_lower_email_active
  on public.employees (lower(email)) where is_active;

create index if not exists idx_tasks_open_deadline
  on public.tasks (deadline) where status <> 'done' and deadline is not null;

create index if not exists idx_requests_status_kind
  on public.requests (status, kind);

-- C.2. Indeks otomatis untuk seluruh foreign key di skema public yang belum punya indeks.
do $$
declare
  fk record;
  v_idx_name text;
  v_cols text;
begin
  for fk in
    select
      c.conname,
      c.conrelid,
      cl.relname as table_name,
      c.conkey
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace ns on ns.oid = cl.relnamespace
    where ns.nspname = 'public'
      and c.contype = 'f'
      and not exists (
        select 1
          from pg_index i
         where i.indrelid = c.conrelid
           and i.indisvalid
           and (string_to_array(i.indkey::text, ' ')::smallint[])[1:array_length(c.conkey, 1)] = c.conkey
      )
  loop
    select string_agg(quote_ident(a.attname), ', ' order by u.ord)
      into v_cols
      from unnest(fk.conkey) with ordinality as u(attnum, ord)
      join pg_attribute a on a.attrelid = fk.conrelid and a.attnum = u.attnum;

    v_idx_name := left('idx_' || fk.conname, 63);
    execute format('create index if not exists %I on public.%I (%s)', v_idx_name, fk.table_name, v_cols);
  end loop;
end $$;

-- Perbarui statistik perencana query & muat ulang skema API Supabase.
analyze;
notify pgrst, 'reload schema';

-- ============================================================================
-- D. VERIFIKASI RINGAN (target keduanya = 0)
-- ============================================================================
select
  (select count(*) from (
     select tablename, cmd
       from pg_policies
      where schemaname = 'public' and permissive = 'PERMISSIVE'
      group by tablename, cmd
     having count(*) > 1
  ) dup) as sisa_aturan_ganda_per_aksi,
  (select count(*)
     from pg_constraint c
     join pg_class cl on cl.oid = c.conrelid
     join pg_namespace ns on ns.oid = cl.relnamespace
    where ns.nspname = 'public'
      and c.contype = 'f'
      and not exists (
        select 1 from pg_index i
         where i.indrelid = c.conrelid
           and i.indisvalid
           and (string_to_array(i.indkey::text, ' ')::smallint[])[1:array_length(c.conkey, 1)] = c.conkey
      )
  ) as sisa_fk_tanpa_indeks;
