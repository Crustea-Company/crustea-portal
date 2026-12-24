-- =====================================================================
-- 120 - Penyelarasan Workstream ke Proyek / Ruang Kerja (Satu Pintu)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 119. Aman dijalankan ulang (idempoten).
-- TIDAK menghapus kolom `tasks.workstream` maupun tabel `task_workstreams`
-- (disimpan sebagai arsip aman).
-- =====================================================================
-- Ringkasan perubahan:
-- 1. Menambahkan `task_recurrences.project_id` + memperbarui RPC
--    `save_task_recurrence` dan `spawn_task_from_recurrence` agar tugas
--    berulang langsung terhubung ke `aqua_projects`.
-- 2. Membuat 1 ruang kerja "Operasional Rutin" (jenis `workspace`,
--    `sort_order = -10`) untuk setiap departemen aktif bila belum ada.
-- 3. Menautkan tugas lama yang belum punya `project_id`:
--    - Workstream yang merujuk proyek eksisting (BUMDES Jepara,
--      Aquagrowth Serang, Krasty Food, Komdigi, P4G/CRFFS) ditautkan
--      langsung ke proyek bersangkutan.
--    - Sisa tugas lama yang memiliki `workstream` non-proyek ditautkan
--      ke ruang kerja "Operasional Rutin" milik departemennya.
-- 4. Menautkan jadwal tugas berulang lama (`task_recurrences`) ke
--    `project_id` yang sesuai.

-- ============================================================================
-- 1. TAMBAH project_id PADA task_recurrences & PERBARUI RPC TUGAS BERULANG
-- ============================================================================

alter table public.task_recurrences
  add column if not exists project_id uuid references public.aqua_projects(id) on delete set null;

create index if not exists task_recurrences_project_id_idx
  on public.task_recurrences (project_id) where project_id is not null;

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
  v_project_id  uuid := coalesce(nullif(p_row ->> 'project_id', '')::uuid, nullif(p_row ->> 'program_id', '')::uuid);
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
      dept_code, title, workstream, output, is_priority, program_id, project_id, kpi_item_id,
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
      null,
      v_project_id,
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
      program_id     = null,
      project_id     = v_project_id,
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

  select id into v_existing
    from public.tasks
   where recurrence_id = p_recurrence
     and recurrence_occurrence_date = p_occurrence_date
   limit 1;

  if v_existing is not null then
    return v_existing;
  end if;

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
    start_date, deadline, is_priority, sprint_id, program_id, project_id, kpi_item_id,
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
    null,
    coalesce(v_rec.project_id, v_rec.program_id),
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

-- ============================================================================
-- 2. BUAT RUANG KERJA "Operasional Rutin" PER DEPARTEMEN & PETAKAN TUGAS LAMA
-- ============================================================================

do $$
declare
  d         record;
  v_pic     uuid;
  v_color   text;
  v_ws_id   uuid;
  v_proj_id uuid;
begin
  -- A. Pastikan setiap departemen memiliki 1 ruang kerja "Operasional Rutin" (sort_order = -10)
  for d in select code, name from public.departments order by code loop
    select id into v_ws_id
      from public.aqua_projects
     where dept_code = d.code
       and type = 'workspace'
       and lower(btrim(name)) = 'operasional rutin'
     limit 1;

    if v_ws_id is null then
      -- Pilih PIC bawaan: Head departemen aktif -> staf aktif departemen -> Admin/CEO aktif
      select id into v_pic
        from public.employees
       where is_active = true
         and (
           (dept_code = d.code and app_role = 'head')
           or dept_code = d.code
           or app_role in ('admin', 'ceo')
         )
       order by
         case
           when dept_code = d.code and app_role = 'head' then 0
           when dept_code = d.code then 1
           else 2
         end,
         full_name asc
       limit 1;

      if v_pic is not null then
        v_color := case d.code
          when 'AQ'  then 'blue'
          when 'BDS' then 'brand'
          when 'TO'  then 'orange'
          when 'CA'  then 'amber'
          when 'DM'  then 'pink'
          when 'FA'  then 'red'
          when 'MGT' then 'slate'
          else 'purple'
        end;

        insert into public.aqua_projects (
          type, name, dept_code, pic_id, stage, health, color, priority, sort_order,
          description, created_by
        ) values (
          'workspace',
          'Operasional Rutin',
          d.code,
          v_pic,
          'execution',
          'on_track',
          v_color,
          2,
          -10,
          'Ruang kerja operasional harian & tugas rutin departemen ' || d.name || '.',
          v_pic
        )
        returning id into v_ws_id;

        insert into public.project_members (project_id, employee_id, is_lead)
        values (v_ws_id, v_pic, true)
        on conflict (project_id, employee_id) do update set is_lead = true;
      end if;
    end if;
  end loop;

  -- B. Petakan workstream lama yang jelas merujuk proyek eksisting (hanya tugas yg belum punya project_id)
  select id into v_proj_id from public.aqua_projects where number = 'AQ-2026-003' limit 1;
  if v_proj_id is not null then
    update public.tasks set project_id = v_proj_id
     where project_id is null and lower(btrim(coalesce(workstream, ''))) = 'bumdes jepara';
  end if;

  select id into v_proj_id from public.aqua_projects where number = 'AQ-2026-001' limit 1;
  if v_proj_id is not null then
    update public.tasks set project_id = v_proj_id
     where project_id is null and lower(btrim(coalesce(workstream, ''))) = 'aquagrowth serang';
  end if;

  select id into v_proj_id from public.aqua_projects where number = 'PL-2026-001' limit 1;
  if v_proj_id is not null then
    update public.tasks set project_id = v_proj_id
     where project_id is null and lower(btrim(coalesce(workstream, ''))) = 'krasty food';
  end if;

  select id into v_proj_id from public.aqua_projects where number = 'PL-2026-002' limit 1;
  if v_proj_id is not null then
    update public.tasks set project_id = v_proj_id
     where project_id is null and lower(btrim(coalesce(workstream, ''))) = 'komdigi';
  end if;

  select id into v_proj_id from public.aqua_projects where number = 'GR-2026-002' limit 1;
  if v_proj_id is not null then
    update public.tasks set project_id = v_proj_id
     where project_id is null and lower(btrim(coalesce(workstream, ''))) in ('p4g', 'crffs', 'crffs lampung');
  end if;

  -- C. Tautkan sisa tugas lama yang memiliki workstream non-proyek ke "Operasional Rutin" departemennya
  update public.tasks t
     set project_id = p.id
    from public.aqua_projects p
   where t.project_id is null
     and t.workstream is not null
     and btrim(t.workstream) <> ''
     and p.dept_code = t.dept_code
     and p.type = 'workspace'
     and lower(btrim(p.name)) = 'operasional rutin';

  -- D. Selaraskan jadwal tugas berulang (task_recurrences) ke project_id
  update public.task_recurrences r
     set project_id = r.program_id
   where r.project_id is null
     and r.program_id is not null
     and exists (select 1 from public.aqua_projects p where p.id = r.program_id);

  update public.task_recurrences r
     set project_id = p.id
    from public.aqua_projects p
   where r.project_id is null
     and r.workstream is not null
     and btrim(r.workstream) <> ''
     and p.dept_code = r.dept_code
     and p.type = 'workspace'
     and lower(btrim(p.name)) = 'operasional rutin';
end $$;

-- Pemeriksaan ringan (READ-ONLY)
select
  coalesce(p.dept_code, '(Lintas Divisi)') as dept_code,
  p.number                                 as kode,
  p.name                                   as nama,
  p.color                                  as warna,
  (select count(*) from public.tasks t where t.project_id = p.id) as jml_tugas
from public.aqua_projects p
where lower(btrim(p.name)) = 'operasional rutin'
order by p.dept_code;
