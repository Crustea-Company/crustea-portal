-- 098: Sambungkan Tugas dan Log Kerja ke item KPI (interconnected KPI <-> Tugas <-> Log Kerja).
-- Jalankan sekali di Supabase SETELAH migrasi 097: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang. Tidak menghapus data lama dan tidak mengubah perhitungan ATS / slip gaji.
--
-- Yang ditambahkan:
--   1. Kolom opsional tasks.kpi_item_id     -> menautkan Tugas ke satu item KPI.
--   2. Kolom opsional work_logs.kpi_item_id -> menautkan Log Kerja ke satu item KPI (langsung atau otomatis dari Tugas).
--   3. Pembaruan fungsi save_task dan bulk_update_tasks agar ikut menyimpan kpi_item_id.
-- Bila suatu item KPI dihapus, Tugas dan Log Kerja tetap aman dan tautannya dikosongkan (on delete set null).

alter table tasks add column if not exists kpi_item_id int references kpi_items(id) on delete set null;
alter table work_logs add column if not exists kpi_item_id int references kpi_items(id) on delete set null;

create index if not exists tasks_kpi_item_idx on tasks (kpi_item_id) where kpi_item_id is not null;
create index if not exists work_logs_kpi_item_idx on work_logs (kpi_item_id) where kpi_item_id is not null;

-- Perbarui save_task (salinan 048 + dukungan kpi_item_id). Tetap security invoker agar RLS berlaku penuh.
create or replace function save_task(p_task uuid, p_row jsonb, p_pics uuid[], p_supports uuid[]) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id       uuid := p_task;
  v_old_dept text;
  v_pics     uuid[] := array(select distinct e from unnest(coalesce(p_pics, '{}')) e where e is not null);
  v_supports uuid[];
begin
  if me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if cardinality(v_pics) = 0 then raise exception 'Pilih minimal satu PIC.'; end if;
  v_supports := array(select distinct e from unnest(coalesce(p_supports, '{}')) e
                       where e is not null and e <> all(v_pics));

  if v_id is null then
    insert into tasks (dept_code, title, workstream, output, status, start_date, deadline,
                       is_priority, sprint_id, program_id, kpi_item_id, notes)
    values (p_row->>'dept_code', p_row->>'title', p_row->>'workstream', p_row->>'output',
            coalesce((p_row->>'status')::task_status, 'not_started'),
            (p_row->>'start_date')::date, (p_row->>'deadline')::date,
            coalesce((p_row->>'is_priority')::boolean, false),
            (p_row->>'sprint_id')::int, (p_row->>'program_id')::uuid,
            nullif(p_row->>'kpi_item_id', '')::int,
            p_row->>'notes')
    returning id into v_id;
  else
    select dept_code into v_old_dept from tasks where id = v_id;
    if not found then raise exception 'Tugas tidak ditemukan.'; end if;
    if (p_row->>'dept_code') is distinct from v_old_dept
       and coalesce(my_role()::text, '') not in ('admin', 'ceo') then
      raise exception 'Hanya admin dan CEO yang boleh memindahkan tugas ke departemen lain.' using errcode = '42501';
    end if;

    update tasks set
      dept_code   = p_row->>'dept_code',
      title       = p_row->>'title',
      workstream  = p_row->>'workstream',
      output      = p_row->>'output',
      status      = coalesce((p_row->>'status')::task_status, status),
      start_date  = (p_row->>'start_date')::date,
      deadline    = (p_row->>'deadline')::date,
      is_priority = coalesce((p_row->>'is_priority')::boolean, false),
      sprint_id   = (p_row->>'sprint_id')::int,
      program_id  = (p_row->>'program_id')::uuid,
      kpi_item_id = case when p_row ? 'kpi_item_id' then nullif(p_row->>'kpi_item_id', '')::int else kpi_item_id end,
      notes       = p_row->>'notes'
    where id = v_id;
    if not found then raise exception 'Anda tidak berhak mengubah tugas ini.' using errcode = '42501'; end if;
  end if;

  insert into task_people (task_id, employee_id, role)
  select v_id, e, 'pic' from unnest(v_pics) e
  union all
  select v_id, e, 'support' from unnest(v_supports) e
  on conflict do nothing;

  delete from task_people
   where task_id = v_id
     and not ((role = 'pic' and employee_id = any(v_pics))
           or (role = 'support' and employee_id = any(v_supports)));

  return v_id;
end $$;

-- Perbarui bulk_update_tasks (salinan 048 + dukungan kpi_item_id). Tetap security invoker.
create or replace function bulk_update_tasks(p_ids uuid[], p_fields jsonb, p_add_pic uuid) returns setof uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_changed uuid[] := '{}';
  v_fields  jsonb := coalesce(p_fields, '{}');
begin
  if me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) > 500 then
    raise exception 'Terlalu banyak tugas sekaligus (maks. 500).';
  end if;

  if v_fields <> '{}'::jsonb then
    with u as (
      update tasks set
        status      = case when v_fields ? 'status' then (v_fields->>'status')::task_status else status end,
        sprint_id   = case when v_fields ? 'sprint_id' then (v_fields->>'sprint_id')::int else sprint_id end,
        deadline    = case when v_fields ? 'deadline' then (v_fields->>'deadline')::date else deadline end,
        is_priority = case when v_fields ? 'is_priority' then (v_fields->>'is_priority')::boolean else is_priority end,
        kpi_item_id = case when v_fields ? 'kpi_item_id' then nullif(v_fields->>'kpi_item_id', '')::int else kpi_item_id end
      where id = any(p_ids)
      returning id
    )
    select coalesce(array_agg(id), '{}') into v_changed from u;
  end if;

  if p_add_pic is not null then
    v_changed := v_changed || array(select delegate_tasks(p_ids, p_add_pic));
  end if;

  return query select distinct x from unnest(v_changed) x;
end $$;

revoke execute on function save_task(uuid, jsonb, uuid[], uuid[]) from public, anon;
revoke execute on function bulk_update_tasks(uuid[], jsonb, uuid) from public, anon;
grant execute on function save_task(uuid, jsonb, uuid[], uuid[]) to authenticated;
grant execute on function bulk_update_tasks(uuid[], jsonb, uuid) to authenticated;

-- ---------- Pemeriksaan (hanya membaca): pastikan 2 kolom baru terpasang ----------
select
  (select count(*) from information_schema.columns
    where table_name = 'tasks' and column_name = 'kpi_item_id') as kolom_tugas_harus_1,
  (select count(*) from information_schema.columns
    where table_name = 'work_logs' and column_name = 'kpi_item_id') as kolom_log_kerja_harus_1;
