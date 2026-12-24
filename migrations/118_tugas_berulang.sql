-- =====================================================================
-- 118 - Tugas Berulang (Recurring Tasks) untuk Modul Tugas (/tugas)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 117. Aman dijalankan ulang, tidak menghapus
-- atau mengubah data tugas lama.
-- =====================================================================
-- Apa yang ditambahkan:
-- 1. Tabel `public.task_recurrences`: jadwal induk (template) tugas rutin
--    per departemen beserta pola pengulangan (harian hari kerja, mingguan,
--    tiap 2 minggu, bulanan, kuartalan, atau X hari setelah selesai),
--    daftar PIC/support, checklist bawaan, dan aturan pengaman.
-- 2. Kolom opsional `tasks.recurrence_id` dan `tasks.recurrence_occurrence_date`
--    + indeks unik parsial agar satu siklus tidak pernah tercipta ganda.
-- 3. Kebijakan RLS pada `task_recurrences` (memakai `(select public.me())`
--    dan rekan-rekannya): semua karyawan aktif boleh melihat; pembuat, PIC,
--    Head departemen, Admin, dan CEO boleh mengelola; Admin & Head boleh hapus.
-- 4. RPC `save_task_recurrence` (security invoker) dan
--    `spawn_task_from_recurrence` (security definer dengan pengecekan hak
--    eksplisit) untuk melahirkan kartu tugas siklus baru secara atomik.

-- ---------- 1. Tabel task_recurrences ----------
create table if not exists public.task_recurrences (
  id                uuid primary key default gen_random_uuid(),
  dept_code         text not null references public.departments(code) on delete cascade,
  title             text not null check (length(trim(title)) > 0 and length(title) <= 300),
  workstream        text check (workstream is null or length(workstream) <= 100),
  output            text,
  is_priority       boolean not null default false,
  program_id        uuid references public.programs(id) on delete set null,
  kpi_item_id       int references public.kpi_items(id) on delete set null,
  notes             text,
  checklist         jsonb not null default '[]'::jsonb
                      check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 50),
  pic_ids           uuid[] not null check (cardinality(pic_ids) >= 1),
  support_ids       uuid[] not null default '{}',
  frequency         text not null check (
                      frequency in (
                        'daily_workday',
                        'weekly',
                        'biweekly',
                        'monthly',
                        'quarterly',
                        'after_completion'
                      )
                    ),
  interval_value    smallint not null default 1 check (interval_value between 1 and 365),
  weekdays          smallint[] not null default '{}',
  day_of_month      smallint check (day_of_month is null or day_of_month between 1 and 31),
  is_month_end      boolean not null default false,
  duration_days     smallint not null default 0 check (duration_days between 0 and 90),
  shift_holiday     text not null default 'next_workday'
                      check (shift_holiday in ('next_workday', 'prev_workday', 'none')),
  skip_if_open      boolean not null default true,
  start_on          date not null default (now() at time zone 'Asia/Jakarta')::date,
  end_on            date,
  next_run_on       date,
  last_generated_on date,
  is_active         boolean not null default true,
  created_by        uuid references public.employees(id) on delete set null default public.me(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint task_recurrences_end_after_start check (end_on is null or end_on >= start_on)
);

create index if not exists task_recurrences_due_idx
  on public.task_recurrences (is_active, next_run_on)
  where is_active = true;

create index if not exists task_recurrences_dept_idx
  on public.task_recurrences (dept_code, is_active, created_at desc);

-- ---------- 2. Tautan pada tabel tasks ----------
alter table public.tasks
  add column if not exists recurrence_id uuid references public.task_recurrences(id) on delete set null;

alter table public.tasks
  add column if not exists recurrence_occurrence_date date;

create unique index if not exists tasks_recurrence_occurrence_uidx
  on public.tasks (recurrence_id, recurrence_occurrence_date)
  where recurrence_id is not null and recurrence_occurrence_date is not null;

create index if not exists tasks_recurrence_open_idx
  on public.tasks (recurrence_id, status)
  where recurrence_id is not null;

-- ---------- 3. Row Level Security (RLS) ----------
alter table public.task_recurrences enable row level security;

drop policy if exists read_task_recurrences on public.task_recurrences;
create policy read_task_recurrences on public.task_recurrences for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists insert_task_recurrences on public.task_recurrences;
create policy insert_task_recurrences on public.task_recurrences for insert
  to authenticated
  with check (
    (select public.my_role()) in ('admin', 'ceo')
    or dept_code = (select public.my_dept())
  );

drop policy if exists update_task_recurrences on public.task_recurrences;
create policy update_task_recurrences on public.task_recurrences for update
  to authenticated
  using (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
    or created_by = (select public.me())
    or (select public.me()) = any(pic_ids)
  )
  with check (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
    or created_by = (select public.me())
    or (select public.me()) = any(pic_ids)
  );

drop policy if exists delete_task_recurrences on public.task_recurrences;
create policy delete_task_recurrences on public.task_recurrences for delete
  to authenticated
  using (
    (select public.my_role()) = 'admin'
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
  );

-- ---------- 4. Helper pembersih checklist template ----------
create or replace function public.clean_recurrence_checklist(p_items jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_clean jsonb := '[]'::jsonb;
  v_item  jsonb;
  v_text  text;
  v_id    text;
  v_idx   int := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return '[]'::jsonb;
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'Maksimal 50 sub-tugas bawaan per jadwal rutin.' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_idx := v_idx + 1;
    v_text := left(btrim(coalesce(v_item ->> 'text', '')), 300);
    if v_text = '' then
      continue;
    end if;
    v_id := left(btrim(coalesce(v_item ->> 'id', '')), 60);
    if v_id = '' then
      v_id := 'st-' || v_idx::text;
    end if;
    v_clean := v_clean || jsonb_build_array(
      jsonb_build_object(
        'id', v_id,
        'text', v_text,
        'done', false,
        'done_at', null
      )
    );
  end loop;

  return v_clean;
end;
$$;

revoke all on function public.clean_recurrence_checklist(jsonb) from public;
grant execute on function public.clean_recurrence_checklist(jsonb) to authenticated;

-- ---------- 5. RPC save_task_recurrence (security invoker) ----------
create or replace function public.save_task_recurrence(
  p_id  uuid,
  p_row jsonb
) returns public.task_recurrences
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_me          uuid := public.me();
  v_old         public.task_recurrences;
  v_saved       public.task_recurrences;
  v_dept        text := nullif(btrim(coalesce(p_row ->> 'dept_code', '')), '');
  v_title       text := btrim(coalesce(p_row ->> 'title', ''));
  v_freq        text := btrim(coalesce(p_row ->> 'frequency', ''));
  v_pics        uuid[];
  v_supports    uuid[];
  v_weekdays    smallint[];
  v_checklist   jsonb;
  v_start_on    date;
  v_end_on      date;
  v_next_run_on date;
  v_interval    smallint;
  v_day         smallint;
  v_month_end   boolean;
  v_duration    smallint;
  v_shift       text;
  v_skip_open   boolean;
  v_active      boolean;
begin
  if v_me is null then
    raise exception 'Akses ditolak.' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'Judul tugas rutin wajib diisi.';
  end if;
  if length(v_title) > 300 then
    raise exception 'Judul tugas rutin maksimal 300 karakter.';
  end if;
  if v_dept is null then
    raise exception 'Departemen wajib dipilih.';
  end if;
  if v_freq not in ('daily_workday', 'weekly', 'biweekly', 'monthly', 'quarterly', 'after_completion') then
    raise exception 'Frekuensi pengulangan tidak dikenal.';
  end if;

  select coalesce(array_agg(distinct x::uuid), '{}')
    into v_pics
    from jsonb_array_elements_text(coalesce(p_row -> 'pic_ids', '[]'::jsonb)) as t(x)
   where btrim(x) <> '';
  if cardinality(v_pics) = 0 then
    raise exception 'Pilih minimal satu PIC.';
  end if;

  select coalesce(array_agg(distinct x::uuid), '{}')
    into v_supports
    from jsonb_array_elements_text(coalesce(p_row -> 'support_ids', '[]'::jsonb)) as t(x)
   where btrim(x) <> ''
     and x::uuid <> all(v_pics);

  select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}')
    into v_weekdays
    from jsonb_array_elements_text(coalesce(p_row -> 'weekdays', '[]'::jsonb)) as t(x)
   where x ~ '^[1-7]$';

  v_checklist   := public.clean_recurrence_checklist(p_row -> 'checklist');
  v_interval    := greatest(1, least(365, coalesce(nullif(p_row ->> 'interval_value', '')::int, 1)))::smallint;
  v_month_end   := coalesce((p_row ->> 'is_month_end')::boolean, false);
  v_day         := case when v_month_end then null else nullif(p_row ->> 'day_of_month', '')::smallint end;
  v_duration    := greatest(0, least(90, coalesce(nullif(p_row ->> 'duration_days', '')::int, 0)))::smallint;
  v_shift       := coalesce(nullif(btrim(p_row ->> 'shift_holiday'), ''), 'next_workday');
  v_skip_open   := coalesce((p_row ->> 'skip_if_open')::boolean, true);
  v_start_on    := coalesce(nullif(p_row ->> 'start_on', '')::date, (now() at time zone 'Asia/Jakarta')::date);
  v_end_on      := nullif(p_row ->> 'end_on', '')::date;
  v_next_run_on := nullif(p_row ->> 'next_run_on', '')::date;
  v_active      := coalesce((p_row ->> 'is_active')::boolean, true);

  if v_end_on is not null and v_end_on < v_start_on then
    raise exception 'Tanggal berhenti tidak boleh sebelum tanggal mulai berlaku.';
  end if;

  if p_id is null then
    insert into public.task_recurrences (
      dept_code, title, workstream, output, is_priority, program_id, kpi_item_id,
      notes, checklist, pic_ids, support_ids,
      frequency, interval_value, weekdays, day_of_month, is_month_end,
      duration_days, shift_holiday, skip_if_open,
      start_on, end_on, next_run_on, is_active, created_by
    ) values (
      v_dept,
      v_title,
      nullif(btrim(coalesce(p_row ->> 'workstream', '')), ''),
      nullif(btrim(coalesce(p_row ->> 'output', '')), ''),
      coalesce((p_row ->> 'is_priority')::boolean, false),
      nullif(p_row ->> 'program_id', '')::uuid,
      nullif(p_row ->> 'kpi_item_id', '')::int,
      nullif(btrim(coalesce(p_row ->> 'notes', '')), ''),
      v_checklist,
      v_pics,
      v_supports,
      v_freq,
      v_interval,
      v_weekdays,
      v_day,
      v_month_end,
      v_duration,
      v_shift,
      v_skip_open,
      v_start_on,
      v_end_on,
      v_next_run_on,
      v_active,
      v_me
    )
    returning * into v_saved;
  else
    select * into v_old from public.task_recurrences where id = p_id;
    if not found then
      raise exception 'Jadwal tugas rutin tidak ditemukan.';
    end if;
    if v_dept is distinct from v_old.dept_code
       and coalesce(public.my_role()::text, '') not in ('admin', 'ceo') then
      raise exception 'Hanya admin dan CEO yang boleh memindahkan jadwal rutin ke departemen lain.'
        using errcode = '42501';
    end if;

    update public.task_recurrences set
      dept_code      = v_dept,
      title          = v_title,
      workstream     = nullif(btrim(coalesce(p_row ->> 'workstream', '')), ''),
      output         = nullif(btrim(coalesce(p_row ->> 'output', '')), ''),
      is_priority    = coalesce((p_row ->> 'is_priority')::boolean, false),
      program_id     = nullif(p_row ->> 'program_id', '')::uuid,
      kpi_item_id    = nullif(p_row ->> 'kpi_item_id', '')::int,
      notes          = nullif(btrim(coalesce(p_row ->> 'notes', '')), ''),
      checklist      = case when p_row ? 'checklist' then v_checklist else checklist end,
      pic_ids        = v_pics,
      support_ids    = v_supports,
      frequency      = v_freq,
      interval_value = v_interval,
      weekdays       = v_weekdays,
      day_of_month   = v_day,
      is_month_end   = v_month_end,
      duration_days  = v_duration,
      shift_holiday  = v_shift,
      skip_if_open   = v_skip_open,
      start_on       = v_start_on,
      end_on         = v_end_on,
      next_run_on    = case when p_row ? 'next_run_on' then v_next_run_on else next_run_on end,
      is_active      = case when p_row ? 'is_active' then v_active else is_active end,
      updated_at     = now()
    where id = p_id
    returning * into v_saved;

    if not found then
      raise exception 'Anda tidak berhak mengubah jadwal tugas rutin ini.' using errcode = '42501';
    end if;
  end if;

  return v_saved;
end;
$$;

revoke all on function public.save_task_recurrence(uuid, jsonb) from public;
grant execute on function public.save_task_recurrence(uuid, jsonb) to authenticated;

-- ---------- 6. RPC spawn_task_from_recurrence (security definer dengan cek hak eksplisit) ----------
-- Melahirkan satu kartu tugas baru dari jadwal induk secara atomik (tasks + task_people + update jadwal).
-- Dipakai oleh tombol "Buat sekarang", opsi "Langsung buat kartu sekarang", dan otomatis saat tugas
-- berpola `after_completion` ditandai Selesai. Idempotent terhadap (recurrence_id, p_occurrence_date).
create or replace function public.spawn_task_from_recurrence(
  p_recurrence      uuid,
  p_occurrence_date date,
  p_start_date      date,
  p_deadline        date,
  p_sprint_id       int default null,
  p_next_run_on     date default null,
  p_deactivate      boolean default false
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me         uuid := public.me();
  v_role       text := coalesce(public.my_role()::text, '');
  v_my_dept    text := public.my_dept();
  v_jwt_role   text := coalesce(auth.jwt() ->> 'role', '');
  v_rec        public.task_recurrences;
  v_existing   uuid;
  v_task_id    uuid;
  v_pics       uuid[];
  v_supports   uuid[];
  v_clean_cl   jsonb;
begin
  select * into v_rec from public.task_recurrences where id = p_recurrence;
  if not found then
    raise exception 'Jadwal tugas rutin tidak ditemukan.';
  end if;

  -- Cek hak akses untuk panggilan dari aplikasi/API pengguna (bukan service_role / SQL Editor).
  if v_jwt_role in ('authenticated', 'anon') then
    if v_me is null then
      raise exception 'Akses ditolak.' using errcode = '42501';
    end if;
    if not (
      v_role in ('admin', 'ceo')
      or (v_role = 'head' and v_rec.dept_code = v_my_dept)
      or v_rec.created_by = v_me
      or v_me = any(v_rec.pic_ids)
    ) then
      raise exception 'Anda tidak berhak membuat kartu dari jadwal tugas rutin ini.' using errcode = '42501';
    end if;
  end if;

  if p_occurrence_date is null then
    raise exception 'Tanggal siklus wajib diisi.';
  end if;

  -- Idempotent: jika kartu untuk siklus ini sudah pernah dibuat, kembalikan ID-nya.
  select id into v_existing
    from public.tasks
   where recurrence_id = p_recurrence
     and recurrence_occurrence_date = p_occurrence_date
   limit 1;

  if v_existing is not null then
    return v_existing;
  end if;

  -- Saring hanya karyawan yang masih aktif sebagai PIC & Support.
  select coalesce(array_agg(e.id), '{}')
    into v_pics
    from public.employees e
   where e.id = any(v_rec.pic_ids)
     and e.is_active = true;

  if cardinality(v_pics) = 0 then
    raise exception 'Semua PIC pada jadwal rutin ini sudah nonaktif. Ubah PIC jadwal terlebih dahulu.';
  end if;

  select coalesce(array_agg(e.id), '{}')
    into v_supports
    from public.employees e
   where e.id = any(v_rec.support_ids)
     and e.is_active = true
     and e.id <> all(v_pics);

  v_clean_cl := public.clean_recurrence_checklist(v_rec.checklist);

  insert into public.tasks (
    dept_code, title, workstream, output, status,
    start_date, deadline, is_priority, sprint_id, program_id, kpi_item_id,
    notes, checklist, recurrence_id, recurrence_occurrence_date
  ) values (
    v_rec.dept_code,
    v_rec.title,
    v_rec.workstream,
    v_rec.output,
    'not_started',
    p_start_date,
    p_deadline,
    v_rec.is_priority,
    p_sprint_id,
    v_rec.program_id,
    v_rec.kpi_item_id,
    v_rec.notes,
    v_clean_cl,
    v_rec.id,
    p_occurrence_date
  )
  returning id into v_task_id;

  insert into public.task_people (task_id, employee_id, role)
  select v_task_id, e, 'pic' from unnest(v_pics) e
  union all
  select v_task_id, e, 'support' from unnest(v_supports) e
  on conflict do nothing;

  update public.task_recurrences set
    last_generated_on = greatest(coalesce(last_generated_on, p_occurrence_date), p_occurrence_date),
    next_run_on       = p_next_run_on,
    is_active         = case when p_deactivate then false else is_active end,
    updated_at        = now()
  where id = v_rec.id;

  return v_task_id;
end;
$$;

revoke all on function public.spawn_task_from_recurrence(uuid, date, date, date, int, date, boolean) from public;
grant execute on function public.spawn_task_from_recurrence(uuid, date, date, date, int, date, boolean) to authenticated;

-- ---------- 7. Pemeriksaan ringan (hanya membaca) ----------
select
  (select count(*) from public.task_recurrences) as total_jadwal_rutin,
  (select count(*) from public.tasks where recurrence_id is not null) as total_tugas_dari_rutin;
