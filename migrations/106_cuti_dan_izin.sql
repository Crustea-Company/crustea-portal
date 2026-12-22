-- Migrasi 106: Modul Pengajuan Cuti, Izin, & Sakit (/cuti-lembur)
-- Jalankan file ini di Supabase -> SQL Editor setelah ditinjau oleh Athar.
--
-- Tujuan:
-- 1. Tabel `leave_quotas`: pengaturan jatah cuti tahunan per karyawan per tahun
--    (bawaan sistem: 12 hari untuk PKWTT, 0 untuk PKWT/Intern; HR/Admin dapat ubah manual).
-- 2. Tabel `leave_requests` & `leave_request_events`: pengajuan Cuti Tahunan, Sakit,
--    Izin Khusus, dan Izin Pribadi (tanpa gaji) dengan alur 2 tahap:
--    Atasan/Head Departemen (atau CEO bila Head/tanpa Head) -> Corporate Affairs (HR).
-- 3. Perluasan `notifications`, `drive_uploads`, dan `module_attachments` agar mendukung
--    jenis/modul `leave` dengan privasi ketat (surat dokter & alasan hanya untuk pemohon,
--    atasan peninjau, Corporate Affairs, CEO, dan Admin).
-- 4. Fungsi `calendar_approved_leaves(from, to)` untuk menampilkan Cuti/Izin yang sudah
--    disetujui di Kalender semua karyawan & Morning Brief WA TANPA alasan pribadi/dokumen.

-- ---------- 1. Notifikasi: tambah jenis 'leave' ----------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'reminder', 'delegation', 'deadline', 'request', 'sla', 'sales', 'asset',
    'aqua', 'feedback', 'comment', 'program', 'delivery', 'event', 'leave'
  ));

-- ---------- 2. Helper hak akses HR / Corporate Affairs ----------
create or replace function public.is_hr_reviewer() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
      from public.employees
     where id = public.me()
       and is_active
       and (dept_code = 'CA' or app_role = 'admin')
  )
$$;
revoke execute on function public.is_hr_reviewer() from public, anon;
grant execute on function public.is_hr_reviewer() to authenticated, service_role;

-- ---------- 3. Tabel Kuota Cuti Tahunan (override manual oleh HR/Admin) ----------
create table if not exists public.leave_quotas (
  employee_id uuid not null references public.employees(id) on delete cascade,
  year        integer not null check (year >= 2024 and year <= 2100),
  annual_days integer not null check (annual_days >= 0 and annual_days <= 60),
  note        text check (note is null or length(note) <= 300),
  updated_by  uuid references public.employees(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (employee_id, year)
);

create index if not exists leave_quotas_updated_by_idx
  on public.leave_quotas (updated_by) where updated_by is not null;

alter table public.leave_quotas enable row level security;

drop policy if exists "leave_quotas_select" on public.leave_quotas;
create policy "leave_quotas_select"
  on public.leave_quotas for select
  to authenticated
  using (
    employee_id = (select public.me())
    or (select public.is_hr_reviewer())
    or (select public.my_role()) = 'ceo'
  );

drop policy if exists "leave_quotas_insert" on public.leave_quotas;
create policy "leave_quotas_insert"
  on public.leave_quotas for insert
  to authenticated
  with check ((select public.is_hr_reviewer()));

drop policy if exists "leave_quotas_update" on public.leave_quotas;
create policy "leave_quotas_update"
  on public.leave_quotas for update
  to authenticated
  using ((select public.is_hr_reviewer()))
  with check ((select public.is_hr_reviewer()));

drop policy if exists "leave_quotas_delete" on public.leave_quotas;
create policy "leave_quotas_delete"
  on public.leave_quotas for delete
  to authenticated
  using ((select public.is_hr_reviewer()));

-- ---------- 4. Tabel Pengajuan Cuti, Izin, & Sakit ----------
create table if not exists public.leave_requests (
  id              uuid primary key default gen_random_uuid(),
  number          text unique not null,
  employee_id     uuid not null references public.employees(id) on delete restrict,
  dept_code       text,
  leave_type      text not null check (leave_type in ('annual', 'sick', 'special', 'unpaid')),
  start_date      date not null,
  end_date        date not null check (end_date >= start_date),
  work_days       integer not null check (work_days >= 1 and work_days <= 60),
  reason          text not null check (length(trim(reason)) > 0 and length(reason) <= 1000),
  backup_id       uuid references public.employees(id) on delete set null,
  approver_id     uuid references public.employees(id) on delete set null,
  status          text not null default 'submitted' check (
    status in ('submitted', 'head_approved', 'approved', 'needs_revision', 'rejected', 'cancelled')
  ),
  status_since    timestamptz not null default now(),
  head_decided_by uuid references public.employees(id) on delete set null,
  head_decided_at timestamptz,
  hr_decided_by   uuid references public.employees(id) on delete set null,
  hr_decided_at   timestamptz,
  decision_note   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists leave_requests_employee_idx on public.leave_requests (employee_id, created_at desc);
create index if not exists leave_requests_status_idx on public.leave_requests (status, status_since);
create index if not exists leave_requests_dates_idx on public.leave_requests (start_date, end_date);
create index if not exists leave_requests_approver_idx on public.leave_requests (approver_id) where approver_id is not null;
create index if not exists leave_requests_backup_idx on public.leave_requests (backup_id) where backup_id is not null;
create index if not exists leave_requests_head_decided_idx on public.leave_requests (head_decided_by) where head_decided_by is not null;
create index if not exists leave_requests_hr_decided_idx on public.leave_requests (hr_decided_by) where hr_decided_by is not null;

create or replace function public.can_view_leave(p_emp uuid, p_dept text, p_approver uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select
    p_emp = public.me()
    or p_approver = public.me()
    or public.is_hr_reviewer()
    or public.my_role() = 'ceo'
    or (public.my_role() = 'head' and p_dept is not null and p_dept = public.my_dept())
$$;
revoke execute on function public.can_view_leave(uuid, text, uuid) from public, anon;
grant execute on function public.can_view_leave(uuid, text, uuid) to authenticated, service_role;

alter table public.leave_requests enable row level security;

drop policy if exists "leave_requests_select" on public.leave_requests;
create policy "leave_requests_select"
  on public.leave_requests for select
  to authenticated
  using (public.can_view_leave(employee_id, dept_code, approver_id));

-- Penulisan pengajuan cuti dilakukan lewat RPC tervalidasi (submit_leave_request / change_leave_status / cancel_leave_request).

-- ---------- 5. Tabel Riwayat Event Pengajuan Cuti ----------
create table if not exists public.leave_request_events (
  id         uuid primary key default gen_random_uuid(),
  leave_id   uuid not null references public.leave_requests(id) on delete cascade,
  actor_id   uuid references public.employees(id) on delete set null,
  action     text not null check (
    action in ('submitted', 'resubmitted', 'head_approved', 'approved', 'needs_revision', 'rejected', 'cancelled')
  ),
  note       text,
  created_at timestamptz not null default now()
);

create index if not exists leave_request_events_leave_idx on public.leave_request_events (leave_id, created_at);
create index if not exists leave_request_events_actor_idx on public.leave_request_events (actor_id) where actor_id is not null;

alter table public.leave_request_events enable row level security;

drop policy if exists "leave_request_events_select" on public.leave_request_events;
create policy "leave_request_events_select"
  on public.leave_request_events for select
  to authenticated
  using (exists (select 1 from public.leave_requests lr where lr.id = leave_id));

-- ---------- 6. Perluas Google Drive & Lampiran untuk modul 'leave' (Privat!) ----------
alter table public.drive_uploads drop constraint if exists drive_uploads_module_check;
alter table public.drive_uploads add constraint drive_uploads_module_check
  check (module in ('request', 'shipment', 'project_journal', 'project_report', 'work_log', 'asset', 'kpi', 'leave'));

drop policy if exists read_drive_uploads on public.drive_uploads;
create policy read_drive_uploads on public.drive_uploads for select
  to authenticated
  using (
    (select public.me()) is not null
    and status <> 'trashed'
    and (
      (status = 'pending' and uploaded_by = (select public.me()))
      or (
        status = 'attached'
        and (
          (module = 'request' and (
            exists (select 1 from public.requests r where r.id = drive_uploads.record_id)
            or uploaded_by = (select public.me())
          ))
          or (module = 'leave' and (
            exists (select 1 from public.leave_requests lr where lr.id = drive_uploads.record_id)
            or uploaded_by = (select public.me())
          ))
          or (module = 'shipment' and (
            purpose <> 'nota' or (select public.can_manage_shipments())
          ))
          or module in ('project_journal', 'project_report', 'work_log', 'asset', 'kpi')
        )
      )
    )
  );

alter table public.module_attachments drop constraint if exists module_attachments_module_check;
alter table public.module_attachments add constraint module_attachments_module_check
  check (module in ('shipment', 'project_journal', 'project_report', 'work_log', 'asset', 'kpi', 'leave'));

drop policy if exists read_module_attachments on public.module_attachments;
create policy read_module_attachments on public.module_attachments for select
  to authenticated
  using (
    (select public.me()) is not null
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
    and (
      module <> 'leave'
      or uploaded_by = (select public.me())
      or exists (select 1 from public.leave_requests lr where lr.id = module_attachments.record_id)
    )
  );

-- ---------- 7. Fungsi bantu hitung hari kerja, kuota, nomor, dan peninjau ----------
create or replace function public.count_leave_workdays(p_start date, p_end date) returns integer
language sql stable set search_path = public, pg_temp as $$
  select case
    when p_start is null or p_end is null or p_end < p_start then 0
    else (
      select count(*)::integer
        from generate_series(p_start, p_end, interval '1 day') as g(d)
       where extract(isodow from g.d) between 1 and 5
         and not exists (select 1 from public.holidays h where h.date = g.d::date)
    )
  end
$$;
revoke execute on function public.count_leave_workdays(date, date) from public, anon;
grant execute on function public.count_leave_workdays(date, date) to authenticated, service_role;

create or replace function public.leave_annual_quota_of(p_emp uuid, p_year integer) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select q.annual_days from public.leave_quotas q where q.employee_id = p_emp and q.year = p_year),
    (select case when e.emp_status = 'PKWTT' then 12 else 0 end from public.employees e where e.id = p_emp),
    0
  )
$$;
revoke execute on function public.leave_annual_quota_of(uuid, integer) from public, anon;
grant execute on function public.leave_annual_quota_of(uuid, integer) to authenticated, service_role;

create or replace function public.resolve_leave_approver(p_emp uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_dept text;
  v_role text;
  v_head uuid;
  v_ceo  uuid;
begin
  select dept_code, app_role into v_dept, v_role from public.employees where id = p_emp;
  -- Jika pemohon adalah CEO sendiri, langsung ke tahap verifikasi HR/CA.
  if v_role = 'ceo' then
    return null;
  end if;
  -- Jika pemohon staf biasa di suatu departemen, cari Head aktif departemen tersebut.
  if v_role <> 'head' and v_dept is not null then
    select id into v_head
      from public.employees
     where is_active
       and app_role = 'head'
       and dept_code = v_dept
       and id <> p_emp
     order by full_name
     limit 1;
    if v_head is not null then
      return v_head;
    end if;
  end if;
  -- Pemohon adalah Head atau departemen belum punya Head aktif -> ke CEO.
  select id into v_ceo
    from public.employees
   where is_active
     and app_role = 'ceo'
     and id <> p_emp
   order by full_name
   limit 1;
  return v_ceo;
end
$$;
revoke execute on function public.resolve_leave_approver(uuid) from public, anon;
grant execute on function public.resolve_leave_approver(uuid) to authenticated, service_role;

create or replace function public.next_leave_number(p_year integer) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prefix text := 'CT-' || p_year::text || '-';
  v_max    integer;
begin
  perform pg_advisory_xact_lock(hashtext('leave_num_' || p_year::text));
  select coalesce(max(nullif(regexp_replace(number, '^CT-\d{4}-', ''), '')::integer), 0)
    into v_max
    from public.leave_requests
   where number like v_prefix || '%';
  return v_prefix || lpad((v_max + 1)::text, 3, '0');
end
$$;
revoke execute on function public.next_leave_number(integer) from public, anon, authenticated;

create or replace function public.leave_type_label_id(p_type text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_type
    when 'annual' then 'Cuti Tahunan'
    when 'sick' then 'Sakit'
    when 'special' then 'Izin Khusus'
    when 'unpaid' then 'Izin Pribadi'
    else p_type
  end
$$;

-- ---------- 8. RPC: Ajukan / Kirim Ulang Cuti & Izin ----------
create or replace function public.submit_leave_request(
  p_leave_type text,
  p_start_date date,
  p_end_date   date,
  p_reason     text,
  p_backup_id  uuid default null,
  p_edit_id    uuid default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me       uuid := public.me();
  v_emp      record;
  v_days     integer;
  v_year     integer;
  v_quota    integer;
  v_used     integer;
  v_approver uuid;
  v_status   text;
  v_number   text;
  v_id       uuid;
  v_existing record;
  v_hr_ids   uuid[];
  v_label    text;
begin
  if v_me is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;
  if p_leave_type not in ('annual', 'sick', 'special', 'unpaid') then
    raise exception 'Jenis cuti/izin tidak valid.';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Rentang tanggal tidak valid.';
  end if;
  if p_reason is null or length(trim(p_reason)) = 0 then
    raise exception 'Alasan cuti/izin wajib diisi.';
  end if;
  if p_backup_id = v_me then
    raise exception 'Rekan pengganti tidak boleh diri sendiri.';
  end if;

  select id, full_name, dept_code, is_active into v_emp from public.employees where id = v_me;
  if not found or not v_emp.is_active then
    raise exception 'Akun karyawan tidak aktif.';
  end if;

  if p_backup_id is not null then
    if not exists (select 1 from public.employees where id = p_backup_id and is_active) then
      raise exception 'Rekan pengganti yang dipilih tidak aktif.';
    end if;
  end if;

  v_days := public.count_leave_workdays(p_start_date, p_end_date);
  if v_days <= 0 then
    raise exception 'Rentang tanggal tersebut hanya jatuh pada akhir pekan / hari libur (0 hari kerja).';
  end if;
  if v_days > 60 then
    raise exception 'Maksimal 60 hari kerja dalam satu pengajuan.';
  end if;

  -- Cek bentrok tanggal dengan pengajuan aktif milik sendiri.
  if exists (
    select 1
      from public.leave_requests lr
     where lr.employee_id = v_me
       and lr.status in ('submitted', 'head_approved', 'approved')
       and (p_edit_id is null or lr.id <> p_edit_id)
       and lr.start_date <= p_end_date
       and lr.end_date >= p_start_date
  ) then
    raise exception 'Tanggal yang dipilih bertumpuk dengan pengajuan cuti/izin lain yang masih aktif atau sudah disetujui.';
  end if;

  -- Cek kuota untuk Cuti Tahunan.
  v_year := extract(year from p_start_date)::integer;
  if p_leave_type = 'annual' then
    v_quota := public.leave_annual_quota_of(v_me, v_year);
    select coalesce(sum(work_days), 0)::integer
      into v_used
      from public.leave_requests
     where employee_id = v_me
       and leave_type = 'annual'
       and extract(year from start_date)::integer = v_year
       and status in ('submitted', 'head_approved', 'approved')
       and (p_edit_id is null or id <> p_edit_id);

    if v_used + v_days > v_quota then
      raise exception 'Sisa jatah Cuti Tahunan tahun % tidak mencukupi (jatah: % hari, terpakai/menunggu: % hari, diajukan: % hari).',
        v_year, v_quota, v_used, v_days;
    end if;
  end if;

  v_approver := public.resolve_leave_approver(v_me);
  v_status := case when v_approver is null then 'head_approved' else 'submitted' end;
  v_label := public.leave_type_label_id(p_leave_type);

  if p_edit_id is not null then
    select * into v_existing from public.leave_requests where id = p_edit_id for update;
    if not found or v_existing.employee_id <> v_me then
      raise exception 'Pengajuan cuti tidak ditemukan.';
    end if;
    if v_existing.status <> 'needs_revision' then
      raise exception 'Hanya pengajuan berstatus Perlu Perbaikan yang dapat diubah dan dikirim ulang.';
    end if;

    update public.leave_requests
       set leave_type      = p_leave_type,
           start_date      = p_start_date,
           end_date        = p_end_date,
           work_days       = v_days,
           reason          = trim(p_reason),
           backup_id       = p_backup_id,
           approver_id     = v_approver,
           status          = v_status,
           status_since    = now(),
           head_decided_by = null,
           head_decided_at = null,
           hr_decided_by   = null,
           hr_decided_at   = null,
           decision_note   = null,
           updated_at      = now()
     where id = p_edit_id;

    v_id := p_edit_id;
    v_number := v_existing.number;

    insert into public.leave_request_events (leave_id, actor_id, action, note)
    values (v_id, v_me, 'resubmitted', 'Dikirim ulang setelah perbaikan.');
  else
    v_number := public.next_leave_number(v_year);
    insert into public.leave_requests (
      number, employee_id, dept_code, leave_type, start_date, end_date,
      work_days, reason, backup_id, approver_id, status
    )
    values (
      v_number, v_me, v_emp.dept_code, p_leave_type, p_start_date, p_end_date,
      v_days, trim(p_reason), p_backup_id, v_approver, v_status
    )
    returning id into v_id;

    insert into public.leave_request_events (leave_id, actor_id, action, note)
    values (v_id, v_me, 'submitted', null);
  end if;

  -- Kirim notifikasi ke peninjau tahap pertama.
  if v_status = 'submitted' and v_approver is not null then
    perform public.notify_people_as(
      array[v_approver],
      'leave',
      v_emp.full_name || ' mengajukan ' || v_label || ' (' || v_days || ' hari kerja) · ' || v_number,
      '/cuti-lembur?tab=tinjau&id=' || v_id::text,
      v_me
    );
  else
    select coalesce(array_agg(id), '{}') into v_hr_ids
      from public.employees
     where is_active and (dept_code = 'CA' or app_role = 'admin');
    perform public.notify_people_as(
      v_hr_ids,
      'leave',
      v_emp.full_name || ' mengajukan ' || v_label || ' (' || v_days || ' hari kerja) · menunggu verifikasi HR · ' || v_number,
      '/cuti-lembur?tab=tinjau&id=' || v_id::text,
      v_me
    );
  end if;

  if p_backup_id is not null then
    perform public.notify_people_as(
      array[p_backup_id],
      'leave',
      v_emp.full_name || ' menunjuk Anda sebagai rekan pengganti selama ' || v_label || ' (' || v_number || ')',
      '/cuti-lembur',
      v_me
    );
  end if;

  return v_id;
end
$$;
revoke execute on function public.submit_leave_request(text, date, date, text, uuid, uuid) from public, anon;
grant execute on function public.submit_leave_request(text, date, date, text, uuid, uuid) to authenticated;

-- ---------- 9. RPC: Ubah Status Pengajuan (Persetujuan Atasan / Verifikasi HR) ----------
create or replace function public.change_leave_status(
  p_leave_id    uuid,
  p_next_status text,
  p_note        text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me         uuid := public.me();
  v_role       text := public.my_role();
  v_dept       text := public.my_dept();
  v_is_hr      boolean := public.is_hr_reviewer();
  v_row        record;
  v_emp_name   text;
  v_actor_name text;
  v_label      text;
  v_year       integer;
  v_quota      integer;
  v_used       integer;
  v_hr_ids     uuid[];
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
  v_can_head   boolean;
begin
  if v_me is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;
  if p_next_status not in ('head_approved', 'approved', 'needs_revision', 'rejected') then
    raise exception 'Status tujuan tidak valid.';
  end if;

  select * into v_row from public.leave_requests where id = p_leave_id for update;
  if not found then
    raise exception 'Pengajuan cuti tidak ditemukan.';
  end if;

  select full_name into v_emp_name from public.employees where id = v_row.employee_id;
  select full_name into v_actor_name from public.employees where id = v_me;
  v_label := public.leave_type_label_id(v_row.leave_type);

  v_can_head := (
    v_me = v_row.approver_id
    or v_role in ('ceo', 'admin')
    or (v_role = 'head' and v_row.dept_code is not null and v_dept = v_row.dept_code)
  ) and (v_me <> v_row.employee_id or v_role = 'admin');

  if p_next_status in ('needs_revision', 'rejected') and v_clean_note is null then
    raise exception 'Catatan/alasan wajib diisi saat meminta perbaikan atau menolak pengajuan.';
  end if;

  if v_row.status = 'submitted' then
    if not v_can_head then
      raise exception 'Anda tidak memiliki wewenang meninjau tahap atasan untuk pengajuan ini.';
    end if;
    if p_next_status = 'approved' then
      raise exception 'Pengajuan harus melewati persetujuan atasan lalu diverifikasi Corporate Affairs (HR).';
    end if;

    update public.leave_requests
       set status          = p_next_status,
           status_since    = now(),
           head_decided_by = v_me,
           head_decided_at = now(),
           decision_note   = v_clean_note,
           updated_at      = now()
     where id = p_leave_id;

    insert into public.leave_request_events (leave_id, actor_id, action, note)
    values (p_leave_id, v_me, p_next_status, v_clean_note);

    if p_next_status = 'head_approved' then
      -- Kabari tim HR/CA untuk verifikasi akhir.
      select coalesce(array_agg(id), '{}') into v_hr_ids
        from public.employees
       where is_active and (dept_code = 'CA' or app_role = 'admin');
      perform public.notify_people_as(
        v_hr_ids,
        'leave',
        v_row.number || ' (' || v_emp_name || ' · ' || v_label || ') disetujui atasan — menunggu verifikasi HR',
        '/cuti-lembur?tab=tinjau&id=' || p_leave_id::text,
        v_me
      );
      perform public.notify_people_as(
        array[v_row.employee_id],
        'leave',
        v_row.number || ' disetujui ' || coalesce(v_actor_name, 'atasan') || ', diteruskan ke Corporate Affairs (HR)',
        '/cuti-lembur?id=' || p_leave_id::text,
        v_me
      );
    else
      perform public.notify_people_as(
        array[v_row.employee_id],
        'leave',
        v_row.number || ' (' || v_label || ') ' ||
        case when p_next_status = 'needs_revision' then 'perlu perbaikan: ' else 'ditolak: ' end || v_clean_note,
        '/cuti-lembur?id=' || p_leave_id::text,
        v_me
      );
    end if;

  elsif v_row.status = 'head_approved' then
    if not v_is_hr then
      raise exception 'Tahap verifikasi akhir hanya dapat dilakukan oleh Corporate Affairs (HR) atau Admin.';
    end if;
    if p_next_status = 'head_approved' then
      raise exception 'Pengajuan ini sudah melewati tahap persetujuan atasan.';
    end if;

    if p_next_status = 'approved' and v_row.leave_type = 'annual' then
      v_year := extract(year from v_row.start_date)::integer;
      v_quota := public.leave_annual_quota_of(v_row.employee_id, v_year);
      select coalesce(sum(work_days), 0)::integer
        into v_used
        from public.leave_requests
       where employee_id = v_row.employee_id
         and leave_type = 'annual'
         and extract(year from start_date)::integer = v_year
         and status = 'approved'
         and id <> p_leave_id;

      if v_used + v_row.work_days > v_quota then
        raise exception 'Jatah Cuti Tahunan % tahun % tidak mencukupi (jatah: % hari, terpakai: % hari, diajukan: % hari).',
          v_emp_name, v_year, v_quota, v_used, v_row.work_days;
      end if;
    end if;

    update public.leave_requests
       set status        = p_next_status,
           status_since  = now(),
           hr_decided_by = v_me,
           hr_decided_at = now(),
           decision_note = v_clean_note,
           updated_at    = now()
     where id = p_leave_id;

    insert into public.leave_request_events (leave_id, actor_id, action, note)
    values (p_leave_id, v_me, p_next_status, v_clean_note);

    perform public.notify_people_as(
      array[v_row.employee_id],
      'leave',
      v_row.number || ' (' || v_label || ') ' ||
      case
        when p_next_status = 'approved' then 'disetujui HR dan masuk Kalender'
        when p_next_status = 'needs_revision' then 'perlu perbaikan dari HR: ' || v_clean_note
        else 'ditolak oleh HR: ' || v_clean_note
      end,
      '/cuti-lembur?id=' || p_leave_id::text,
      v_me
    );

    if p_next_status = 'approved' and v_row.backup_id is not null then
      perform public.notify_people_as(
        array[v_row.backup_id],
        'leave',
        'Cuti/Izin ' || v_emp_name || ' telah disetujui (' || to_char(v_row.start_date, 'DD/MM/YYYY') ||
        case when v_row.end_date > v_row.start_date then ' s.d. ' || to_char(v_row.end_date, 'DD/MM/YYYY') else '' end ||
        ') — Anda tercatat sebagai rekan pengganti',
        '/kalender',
        v_me
      );
    end if;

  else
    raise exception 'Pengajuan ini sudah berstatus akhir (%) dan tidak bisa diproses lagi.', v_row.status;
  end if;
end
$$;
revoke execute on function public.change_leave_status(uuid, text, text) from public, anon;
grant execute on function public.change_leave_status(uuid, text, text) to authenticated;

-- ---------- 10. RPC: Batalkan / Tarik Pengajuan ----------
create or replace function public.cancel_leave_request(
  p_leave_id uuid,
  p_note     text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me         uuid := public.me();
  v_is_hr      boolean := public.is_hr_reviewer();
  v_row        record;
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
  v_today_wib  date := (now() at time zone 'Asia/Jakarta')::date;
  v_notify_ids uuid[];
  v_emp_name   text;
begin
  if v_me is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;

  select * into v_row from public.leave_requests where id = p_leave_id for update;
  if not found then
    raise exception 'Pengajuan cuti tidak ditemukan.';
  end if;

  if v_row.status in ('rejected', 'cancelled') then
    raise exception 'Pengajuan ini sudah tidak aktif.';
  end if;

  if v_row.employee_id = v_me then
    if v_row.status = 'approved' and v_row.start_date <= v_today_wib then
      raise exception 'Cuti yang sudah mulai berjalan tidak dapat dibatalkan sendiri. Hubungi Corporate Affairs (HR).';
    end if;
  elsif not v_is_hr then
    raise exception 'Hanya pemohon atau Corporate Affairs (HR) yang dapat membatalkan pengajuan ini.';
  else
    if v_clean_note is null then
      raise exception 'Alasan pembatalan wajib diisi oleh HR/Admin.';
    end if;
  end if;

  update public.leave_requests
     set status        = 'cancelled',
         status_since  = now(),
         decision_note = coalesce(v_clean_note, 'Dibatalkan oleh pemohon'),
         updated_at    = now()
   where id = p_leave_id;

  insert into public.leave_request_events (leave_id, actor_id, action, note)
  values (p_leave_id, v_me, 'cancelled', coalesce(v_clean_note, 'Dibatalkan oleh pemohon'));

  select full_name into v_emp_name from public.employees where id = v_row.employee_id;
  v_notify_ids := array[v_row.employee_id, v_row.approver_id, v_row.backup_id];
  perform public.notify_people_as(
    v_notify_ids,
    'leave',
    v_row.number || ' (' || coalesce(v_emp_name, 'Karyawan') || ') dibatalkan' ||
    case when v_clean_note is not null then ': ' || v_clean_note else '' end,
    '/cuti-lembur?id=' || p_leave_id::text,
    v_me
  );
end
$$;
revoke execute on function public.cancel_leave_request(uuid, text) from public, anon;
grant execute on function public.cancel_leave_request(uuid, text) to authenticated;

-- ---------- 11. RPC: Atur Jatah Cuti Tahunan (khusus HR / CA / Admin) ----------
create or replace function public.set_leave_quota(
  p_employee_id uuid,
  p_year        integer,
  p_annual_days integer,
  p_note        text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.me();
begin
  if not public.is_hr_reviewer() then
    raise exception 'Hanya Corporate Affairs (HR) atau Admin yang dapat mengatur jatah cuti.';
  end if;
  if p_year < 2024 or p_year > 2100 then
    raise exception 'Tahun tidak valid.';
  end if;
  if p_annual_days < 0 or p_annual_days > 60 then
    raise exception 'Jatah cuti tahunan harus antara 0 sampai 60 hari.';
  end if;

  insert into public.leave_quotas (employee_id, year, annual_days, note, updated_by, updated_at)
  values (p_employee_id, p_year, p_annual_days, nullif(trim(coalesce(p_note, '')), ''), v_me, now())
  on conflict (employee_id, year) do update
    set annual_days = excluded.annual_days,
        note        = excluded.note,
        updated_by  = excluded.updated_by,
        updated_at  = now();
end
$$;
revoke execute on function public.set_leave_quota(uuid, integer, integer, text) from public, anon;
grant execute on function public.set_leave_quota(uuid, integer, integer, text) to authenticated;

-- ---------- 12. Fungsi Kalender & Morning Brief WA (Privat: TANPA alasan & TANPA lampiran) ----------
create or replace function public.calendar_approved_leaves(p_from date, p_to date)
returns table (
  id            uuid,
  employee_id   uuid,
  employee_name text,
  dept_code     text,
  start_date    date,
  end_date      date,
  backup_name   text
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    lr.id,
    lr.employee_id,
    e.full_name as employee_name,
    coalesce(lr.dept_code, e.dept_code) as dept_code,
    lr.start_date,
    lr.end_date,
    b.full_name as backup_name
  from public.leave_requests lr
  join public.employees e on e.id = lr.employee_id
  left join public.employees b on b.id = lr.backup_id
  where lr.status = 'approved'
    and lr.start_date <= p_to
    and lr.end_date >= p_from
  order by lr.start_date, e.full_name
$$;
revoke execute on function public.calendar_approved_leaves(date, date) from public, anon;
grant execute on function public.calendar_approved_leaves(date, date) to authenticated, service_role;

-- Pemeriksaan ringan setelah migrasi dijalankan (harus mengembalikan 3 tabel dengan rowsecurity = true)
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('leave_quotas', 'leave_requests', 'leave_request_events')
order by tablename;
