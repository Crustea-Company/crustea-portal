-- =====================================================================
-- 119 - Peleburan Proyek & Program (Workspace Terpadu ala ClickUp)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 118. Aman dijalankan ulang (idempoten).
-- TIDAK menghapus tabel `programs` lama (disimpan sebagai cadangan aman)
-- dan TIDAK mengubah data keuangan, RAB, jurnal, stok, atau portal investor.
-- =====================================================================
-- Ringkasan perubahan:
-- 1. Memperluas `aqua_projects` agar mendukung jenis baru `'workspace'`
--    ("Ruang Kerja / Program", kode PRG-YYYY-NNN) serta kolom:
--    `dept_code` (kelompok sidebar per departemen / NULL = Lintas Divisi),
--    `priority`, `sort_order`, `health`, `start_date`, `end_date`, `color`.
-- 2. Menambah tabel `project_members`, `project_milestones`, `project_updates`
--    (dengan notifikasi otomatis & pembaruan `health`).
-- 3. Menambah kolom `tasks.project_id` dan `kpi_items.project_id`.
-- 4. Memperbarui hak akses (RLS & RPC):
--    - Semua karyawan aktif boleh membuat Proyek / Ruang Kerja di departemennya.
--    - Semua anggota proyek boleh langsung mengubah & menambah tugas di dalam
--      proyeknya (status, PIC, deadline, prioritas, sub-tugas/checklist).
--    - Hapus tugas tetap khusus Admin, Head departemen tugas, atau Ketua Proyek.
-- 5. Menambahkan RPC `save_project_workspace` (satu transaksi) serta
--    memperbarui `save_task`, `bulk_update_tasks`, dan `change_aqua_stage`.
-- 6. Memigrasikan seluruh data lama dari `programs`, `program_people`,
--    `program_milestones`, `program_updates`, serta tautan `tasks.program_id`
--    dan `kpi_items.program_id` dengan mempertahankan UUID yang sama persis.

-- ============================================================================
-- 1. PERLUAS SKEMA aqua_projects (KOLOM, JENIS, TAHAP, PENOMORAN)
-- ============================================================================

alter table public.aqua_projects
  add column if not exists dept_code  text references public.departments(code) on delete set null,
  add column if not exists priority   int  not null default 2,
  add column if not exists sort_order int  not null default 0,
  add column if not exists health     text not null default 'on_track',
  add column if not exists start_date date,
  add column if not exists end_date   date,
  add column if not exists color      text not null default 'brand';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'aqua_projects_priority_check' and conrelid = 'public.aqua_projects'::regclass
  ) then
    alter table public.aqua_projects
      add constraint aqua_projects_priority_check check (priority between 1 and 3);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'aqua_projects_health_check' and conrelid = 'public.aqua_projects'::regclass
  ) then
    alter table public.aqua_projects
      add constraint aqua_projects_health_check check (health in ('on_track', 'at_risk', 'off_track'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'aqua_projects_dates_check' and conrelid = 'public.aqua_projects'::regclass
  ) then
    alter table public.aqua_projects
      add constraint aqua_projects_dates_check check (end_date is null or start_date is null or end_date >= start_date);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'aqua_projects_color_check' and conrelid = 'public.aqua_projects'::regclass
  ) then
    alter table public.aqua_projects
      add constraint aqua_projects_color_check
      check (color in ('brand', 'blue', 'purple', 'amber', 'pink', 'orange', 'red', 'slate'));
  end if;
end $$;

-- Perbarui simple_stages: tambahkan alur ringan untuk 'workspace' (Ruang Kerja / Program).
create or replace function public.simple_stages(p_type text) returns text[]
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_type = 'workspace'        then array['planned', 'execution', 'on_hold', 'completed']
    when p_type = 'other'            then array['opportunity', 'proposal', 'execution', 'reporting', 'completed']
    when p_type in ('grant', 'csr')  then array['opportunity', 'proposal', 'submitted', 'execution', 'reporting', 'completed']
  end
$$;

-- Perbarui constraint type & stage di aqua_projects.
alter table public.aqua_projects drop constraint if exists aqua_projects_type_check;
alter table public.aqua_projects add constraint aqua_projects_type_check
  check (type in ('workspace', 'aquagrowth', 'mini_ras', 'workshop', 'training', 'grant', 'csr', 'other'));

alter table public.aqua_projects drop constraint if exists aqua_projects_stage_check;
alter table public.aqua_projects add constraint aqua_projects_stage_check
  check (
    stage = 'cancelled'
    or case
         when public.simple_stages(type) is not null
           then array_position(public.simple_stages(type), stage) is not null
         else public.aqua_stage_rank(stage) is not null
       end
  );

-- Awalan nomor proyek: workspace = PRG-2026-001.
create or replace function public.aqua_number_prefix(p_type text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_type
    when 'workspace' then 'PRG'
    when 'grant'     then 'GR'
    when 'csr'       then 'CSR'
    when 'other'     then 'PL'
    else 'AQ'
  end
$$;

-- Label tahap dalam bahasa Indonesia (termasuk tahap baru 'planned' & 'on_hold').
create or replace function public.aqua_stage_label(s text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case s
    when 'planned'     then 'Direncanakan'
    when 'on_hold'     then 'Ditunda'
    when 'opportunity' then 'Identifikasi peluang'
    when 'plan'        then 'Kelayakan & RAB'
    when 'fa_review'   then 'Review F&A'
    when 'ceo_review'  then 'Menunggu CEO'
    when 'approved'    then 'Disetujui CEO'
    when 'negotiation' then 'Presentasi & negosiasi'
    when 'contract'    then 'Proses kontrak'
    when 'signed'      then 'Kontrak ditandatangani'
    when 'execution'   then 'Eksekusi & monitoring'
    when 'harvest'     then 'Panen & penjualan hasil'
    when 'completed'   then 'Selesai'
    when 'cancelled'   then 'Batal'
    when 'proposal'    then 'Konsep & proposal'
    when 'submitted'   then 'Proposal diajukan'
    when 'reporting'   then 'Laporan & pertanggungjawaban'
    else s
  end
$$;

create index if not exists aqua_projects_dept_type_idx
  on public.aqua_projects (dept_code, type, stage);

-- ============================================================================
-- 2. TABEL ANAK BARU: project_members, project_milestones, project_updates
-- ============================================================================

create table if not exists public.project_members (
  project_id  uuid not null references public.aqua_projects(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  role        text,
  is_lead     boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (project_id, employee_id)
);

create index if not exists project_members_employee_idx
  on public.project_members (employee_id, project_id);

create table if not exists public.project_milestones (
  id          bigserial primary key,
  project_id  uuid not null references public.aqua_projects(id) on delete cascade,
  title       text not null check (length(trim(title)) > 0),
  due_date    date,
  pic_id      uuid references public.employees(id) on delete set null,
  done_at     timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists project_milestones_project_due_idx
  on public.project_milestones (project_id, due_date);
create index if not exists project_milestones_pic_idx
  on public.project_milestones (pic_id) where pic_id is not null;

create table if not exists public.project_updates (
  id          bigserial primary key,
  project_id  uuid not null references public.aqua_projects(id) on delete cascade,
  author_id   uuid not null references public.employees(id) default public.me(),
  health      text not null check (health in ('on_track', 'at_risk', 'off_track')),
  body        text not null check (length(trim(body)) > 0),
  created_at  timestamptz not null default now()
);

create index if not exists project_updates_project_created_idx
  on public.project_updates (project_id, created_at desc);
create index if not exists project_updates_author_idx
  on public.project_updates (author_id);

-- ============================================================================
-- 3. TAUTAN tasks.project_id & kpi_items.project_id
-- ============================================================================

alter table public.tasks
  add column if not exists project_id uuid references public.aqua_projects(id) on delete set null;

create index if not exists tasks_project_id_idx
  on public.tasks (project_id) where project_id is not null;

alter table public.kpi_items
  add column if not exists project_id uuid references public.aqua_projects(id) on delete set null;

create index if not exists kpi_items_project_id_idx
  on public.kpi_items (project_id) where project_id is not null;

-- ============================================================================
-- 4. FUNGSI PEMBANTU HAK AKSES PROYEK & TUGAS (SECURITY DEFINER, BEBAS REKURSI)
-- ============================================================================

create or replace function public.is_project_member(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_project_id is not null and (
    exists (
      select 1 from public.project_members
       where project_id = p_project_id and employee_id = public.me()
    )
    or exists (
      select 1 from public.aqua_projects
       where id = p_project_id and pic_id = public.me()
    )
  )
$$;

create or replace function public.is_project_lead(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_project_id is not null and (
    exists (
      select 1 from public.project_members
       where project_id = p_project_id and employee_id = public.me() and is_lead
    )
    or exists (
      select 1 from public.aqua_projects
       where id = p_project_id and pic_id = public.me()
    )
  )
$$;

create or replace function public.project_dept(p_project_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select dept_code from public.aqua_projects where id = p_project_id
$$;

create or replace function public.can_manage_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_project_id is not null and (
    public.my_role() in ('admin', 'ceo')
    or public.is_project_lead(p_project_id)
    or (
      public.my_role() = 'head'
      and exists (
        select 1 from public.aqua_projects
         where id = p_project_id and dept_code = public.my_dept()
      )
    )
    or (
      public.my_dept() = 'AQ'
      and exists (
        select 1 from public.aqua_projects
         where id = p_project_id
           and type in ('aquagrowth', 'mini_ras', 'workshop', 'training')
      )
    )
  )
$$;

create or replace function public.can_prioritize_project(p_dept_code text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    public.my_role() in ('admin', 'ceo')
    or (public.my_role() = 'head' and public.my_dept() in ('TO', 'BDS'))
    or (public.my_role() = 'head' and p_dept_code is not null and p_dept_code = public.my_dept()),
    false
  )
$$;

create or replace function public.is_new_project_by_me(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_project_id is not null
     and not exists (select 1 from public.project_members where project_id = p_project_id)
     and exists (select 1 from public.aqua_projects where id = p_project_id and created_by = public.me())
$$;

create or replace function public.task_project(p_task_id uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select project_id from public.tasks where id = p_task_id
$$;

-- Perbarui can_edit_task (dari migrasi 047):
-- Admin/CEO, Head departemen tugas, PIC tugas, ATAU anggota proyek dari tugas tersebut.
create or replace function public.can_edit_task(p_task_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select (select public.my_role()) in ('admin', 'ceo')
      or ((select public.my_role()) = 'head' and public.task_dept(p_task_id) = (select public.my_dept()))
      or public.is_task_pic(p_task_id)
      or public.is_project_member(public.task_project(p_task_id))
$$;

revoke execute on function public.is_project_member(uuid) from public, anon;
revoke execute on function public.is_project_lead(uuid) from public, anon;
revoke execute on function public.project_dept(uuid) from public, anon;
revoke execute on function public.can_manage_project(uuid) from public, anon;
revoke execute on function public.can_prioritize_project(text) from public, anon;
revoke execute on function public.is_new_project_by_me(uuid) from public, anon;
revoke execute on function public.task_project(uuid) from public, anon;
revoke execute on function public.can_edit_task(uuid) from public, anon;

grant execute on function public.is_project_member(uuid) to authenticated;
grant execute on function public.is_project_lead(uuid) to authenticated;
grant execute on function public.project_dept(uuid) to authenticated;
grant execute on function public.can_manage_project(uuid) to authenticated;
grant execute on function public.can_prioritize_project(text) to authenticated;
grant execute on function public.is_new_project_by_me(uuid) to authenticated;
grant execute on function public.task_project(uuid) to authenticated;
grant execute on function public.can_edit_task(uuid) to authenticated;

-- ============================================================================
-- 5. TRIGGER & PENJAGA PROYEK, MILESTONE, DAN LAPORAN STATUS
-- ============================================================================

-- Trigger penjaga API (security invoker, berjalan SEBELUM trg_aqua_project_prepare).
-- Mempertahankan seluruh pengaman migrasi 058 + pengaman prioritas migrasi 059.
create or replace function public.guard_aqua_project_api() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if new.type is distinct from old.type then
    if old.type = 'workspace' or new.type = 'workspace' then
      raise exception 'Jenis Ruang Kerja / Program tidak bisa diubah ke atau dari proyek ber-pipeline.'
        using errcode = '42501';
    end if;
    if old.stage <> 'opportunity' or old.plan_id is not null then
      raise exception 'Jenis proyek hanya bisa diganti di tahap Identifikasi peluang (sebelum ada paket RAB). Untuk jenis lain, buat proyek baru.'
        using errcode = '42501';
    end if;
  end if;

  if (new.number, new.stage, new.stage_since, new.plan_id, new.investors, new.contract_number,
      new.contract_signed_on, new.contract_value, new.cancel_reason, new.created_by, new.created_at)
     is distinct from
     (old.number, old.stage, old.stage_since, old.plan_id, old.investors, old.contract_number,
      old.contract_signed_on, old.contract_value, old.cancel_reason, old.created_by, old.created_at) then
    raise exception 'Kolom ini hanya bisa diubah lewat alur proyek.' using errcode = '42501';
  end if;

  if (new.priority, new.sort_order) is distinct from (old.priority, old.sort_order)
     and not public.can_prioritize_project(coalesce(new.dept_code, old.dept_code)) then
    raise exception 'Prioritas proyek hanya bisa diubah oleh Admin, CEO, CTO, CMO, atau Head departemen terkait.'
      using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists trg_aqua_project_api_guard on public.aqua_projects;
create trigger trg_aqua_project_api_guard
before update on public.aqua_projects
for each row execute function public.guard_aqua_project_api();

-- Perbarui prepare_aqua_project: dukung jenis 'workspace' dan mode migrasi aman.
create or replace function public.prepare_aqua_project() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_migrating boolean := coalesce(current_setting('crustea.migrating_programs', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if new.number is null or not v_migrating then
      new.number := public.next_aqua_number(new.type);
    end if;
    if not v_migrating then
      if new.type = 'workspace' then
        if new.stage is null or new.stage not in ('planned', 'execution', 'on_hold') then
          new.stage := 'execution';
        end if;
      else
        new.stage := 'opportunity';
      end if;
      new.stage_since := now();
      new.plan_id := null;
      new.investors := '[]';
      new.contract_number := null;
      new.contract_signed_on := null;
      new.contract_value := null;
      new.cancel_reason := null;
      new.created_by := coalesce(public.me(), new.created_by);
      new.created_at := now();
    end if;
  else
    if public.aqua_number_prefix(new.type) <> public.aqua_number_prefix(old.type) then
      new.number := public.next_aqua_number(new.type);
    end if;
  end if;
  new.name := trim(new.name);
  if not v_migrating then
    new.updated_at := now();
  end if;
  return new;
end $$;

-- Perbarui log_aqua_project: link ke /projects/<id>, tidak spam dept AQ saat workspace dibuat,
-- dan menghormati flag skip saat migrasi data lama.
create or replace function public.log_aqua_project() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('crustea.skip_project_log', true), '') = 'on' then
    return null;
  end if;

  if tg_op = 'INSERT' then
    insert into public.aqua_project_events (project_id, actor, action, to_stage)
    values (new.id, coalesce(public.me(), new.created_by), 'create', new.stage);

    if new.type in ('aquagrowth', 'mini_ras', 'workshop', 'training') then
      perform public.notify_people(
        public.dept_people('AQ', true), 'aqua',
        new.number || ' · Peluang proyek baru: ' || new.name, '/projects/' || new.id
      );
    end if;
  elsif new.stage = old.stage
     and (new.type, new.name, new.location, new.partner, new.contact, new.source, new.description,
          new.estimated_value, new.estimated_start, new.pic_id, new.dept_code, new.start_date, new.end_date)
         is distinct from
         (old.type, old.name, old.location, old.partner, old.contact, old.source, old.description,
          old.estimated_value, old.estimated_start, old.pic_id, old.dept_code, old.start_date, old.end_date) then
    insert into public.aqua_project_events (project_id, actor, action)
    values (new.id, public.me(), 'edit');
  end if;
  return null;
end $$;

-- Trigger laporan status proyek: perbarui health proyek & kirim notifikasi ke anggota.
create or replace function public.after_project_update() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text;
begin
  if coalesce(current_setting('crustea.skip_project_log', true), '') = 'on' then
    return null;
  end if;

  update public.aqua_projects
     set health = new.health, updated_at = now()
   where id = new.project_id
  returning name into v_name;

  perform public.notify_people(
    array(
      select distinct emp from (
        select employee_id as emp from public.project_members where project_id = new.project_id
        union
        select pic_id as emp from public.aqua_projects where id = new.project_id and pic_id is not null
      ) s
    ),
    'program',
    'Laporan status: ' || coalesce(v_name, 'Proyek'),
    '/projects/' || new.project_id
  );
  return null;
end $$;

drop trigger if exists trg_project_update_after on public.project_updates;
create trigger trg_project_update_after
after insert on public.project_updates
for each row execute function public.after_project_update();

-- Trigger notifikasi PIC milestone proyek (sama dengan 087).
create or replace function public.notify_project_milestone_pic() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me   uuid := public.me();
  v_name text;
begin
  if coalesce(current_setting('crustea.skip_project_log', true), '') = 'on' then return null; end if;
  if coalesce(current_setting('crustea.no_pic_notify', true), '') = 'on' then return null; end if;
  if new.pic_id is null or v_me is null or new.pic_id = v_me then return null; end if;
  if tg_op = 'UPDATE' and new.pic_id is not distinct from old.pic_id then return null; end if;
  if new.done_at is not null then return null; end if;

  select name into v_name from public.aqua_projects where id = new.project_id;
  insert into public.notifications (employee_id, kind, title, link, actor_id)
  values (
    new.pic_id,
    'program',
    'Anda ditunjuk sebagai PIC milestone "' || new.title || '"' || coalesce(' (' || v_name || ')', ''),
    '/projects/' || new.project_id,
    v_me
  );
  return null;
end $$;

drop trigger if exists trg_project_milestone_pic on public.project_milestones;
create trigger trg_project_milestone_pic
after insert or update of pic_id on public.project_milestones
for each row execute function public.notify_project_milestone_pic();

-- Cabut izin EXECUTE langsung dari API untuk fungsi trigger (aturan migrasi 101).
revoke execute on function public.guard_aqua_project_api() from public, anon, authenticated;
revoke execute on function public.prepare_aqua_project() from public, anon, authenticated;
revoke execute on function public.log_aqua_project() from public, anon, authenticated;
revoke execute on function public.after_project_update() from public, anon, authenticated;
revoke execute on function public.notify_project_milestone_pic() from public, anon, authenticated;

-- ============================================================================
-- 6. ROW LEVEL SECURITY (RLS): PROYEK, ANGGOTA, MILESTONE, UPDATE, TUGAS
-- ============================================================================

-- 6A. aqua_projects: semua karyawan aktif boleh buat di dept sendiri; pengelola boleh ubah.
drop policy if exists read_aqua_projects on public.aqua_projects;
drop policy if exists insert_aqua_projects on public.aqua_projects;
drop policy if exists update_aqua_projects on public.aqua_projects;
drop policy if exists delete_aqua_projects on public.aqua_projects;

create policy read_aqua_projects on public.aqua_projects for select to authenticated
  using ((select public.me()) is not null);

create policy insert_aqua_projects on public.aqua_projects for insert to authenticated
  with check (
    (select public.my_role()) in ('admin', 'ceo')
    or (select public.is_aqua_editor())
    or ((select public.my_role()) = 'head' and (dept_code is null or dept_code = (select public.my_dept())))
    or (dept_code is not null and dept_code = (select public.my_dept()))
  );

create policy update_aqua_projects on public.aqua_projects for update to authenticated
  using (public.can_manage_project(id))
  with check (
    public.can_manage_project(id)
    and (
      (select public.my_role()) in ('admin', 'ceo')
      or (select public.is_aqua_editor())
      or ((select public.my_role()) = 'head' and (dept_code is null or dept_code = (select public.my_dept())))
      or dept_code is not distinct from public.project_dept(id)
    )
  );

create policy delete_aqua_projects on public.aqua_projects for delete to authenticated
  using (
    (
      type <> 'workspace'
      and stage = 'opportunity'
      and plan_id is null
      and (
        (select public.is_aqua_manager())
        or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
      )
    )
    or (
      type = 'workspace'
      and (
        (select public.my_role()) in ('admin', 'ceo')
        or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
        or public.is_project_lead(id)
      )
      and not exists (select 1 from public.project_transactions pt where pt.project_id = aqua_projects.id)
      and not exists (select 1 from public.revenues r where r.aqua_project_id = aqua_projects.id)
    )
  );

-- 6B. project_members (pecah per operasi, tanpa FOR ALL sesuai migrasi 100).
alter table public.project_members enable row level security;

drop policy if exists read_project_members on public.project_members;
drop policy if exists insert_project_members on public.project_members;
drop policy if exists update_project_members on public.project_members;
drop policy if exists delete_project_members on public.project_members;

create policy read_project_members on public.project_members for select to authenticated
  using ((select public.me()) is not null);

create policy insert_project_members on public.project_members for insert to authenticated
  with check (public.can_manage_project(project_id) or public.is_new_project_by_me(project_id));

create policy update_project_members on public.project_members for update to authenticated
  using (public.can_manage_project(project_id))
  with check (public.can_manage_project(project_id));

create policy delete_project_members on public.project_members for delete to authenticated
  using (public.can_manage_project(project_id));

-- 6C. project_milestones: semua anggota & pengelola proyek boleh mengelola milestone.
alter table public.project_milestones enable row level security;

drop policy if exists read_project_milestones on public.project_milestones;
drop policy if exists insert_project_milestones on public.project_milestones;
drop policy if exists update_project_milestones on public.project_milestones;
drop policy if exists delete_project_milestones on public.project_milestones;

create policy read_project_milestones on public.project_milestones for select to authenticated
  using ((select public.me()) is not null);

create policy insert_project_milestones on public.project_milestones for insert to authenticated
  with check (public.is_project_member(project_id) or public.can_manage_project(project_id));

create policy update_project_milestones on public.project_milestones for update to authenticated
  using (public.is_project_member(project_id) or public.can_manage_project(project_id))
  with check (public.is_project_member(project_id) or public.can_manage_project(project_id));

create policy delete_project_milestones on public.project_milestones for delete to authenticated
  using (public.is_project_member(project_id) or public.can_manage_project(project_id));

-- 6D. project_updates: anggota & pengelola proyek menulis laporan; penulis/admin boleh hapus.
alter table public.project_updates enable row level security;

drop policy if exists read_project_updates on public.project_updates;
drop policy if exists insert_project_updates on public.project_updates;
drop policy if exists delete_project_updates on public.project_updates;

create policy read_project_updates on public.project_updates for select to authenticated
  using ((select public.me()) is not null);

create policy insert_project_updates on public.project_updates for insert to authenticated
  with check (
    author_id = (select public.me())
    and (public.is_project_member(project_id) or public.can_manage_project(project_id))
  );

create policy delete_project_updates on public.project_updates for delete to authenticated
  using (author_id = (select public.me()) or (select public.my_role()) = 'admin');

-- 6E. tasks: anggota proyek boleh langsung tambah & update tugas di dalam proyeknya;
--     hapus tugas tetap khusus Admin, Head departemen tugas, atau Ketua Proyek.
drop policy if exists insert_tasks on public.tasks;
create policy insert_tasks on public.tasks for insert to authenticated
  with check (
    (select public.my_role()) in ('admin', 'ceo')
    or dept_code = (select public.my_dept())
    or (project_id is not null and public.is_project_member(project_id))
  );

drop policy if exists update_tasks on public.tasks;
create policy update_tasks on public.tasks for update to authenticated
  using (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
    or public.is_task_pic(id)
    or (project_id is not null and public.is_project_member(project_id))
  )
  with check (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
    or public.is_task_pic(id)
    or (project_id is not null and public.is_project_member(project_id))
  );

drop policy if exists delete_tasks on public.tasks;
create policy delete_tasks on public.tasks for delete to authenticated
  using (
    (select public.my_role()) = 'admin'
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
    or (project_id is not null and public.is_project_lead(project_id))
  );

-- ============================================================================
-- 7. RPC: change_aqua_stage, save_project_workspace, save_task, bulk_update_tasks
-- ============================================================================

-- 7A. Perbarui change_aqua_stage:
--     - Mendukung 'workspace' (status bebas pindah antar planned/execution/on_hold/completed/cancelled
--       oleh pengelola proyek; tidak memicu notifikasi dana masuk F&A).
--     - Untuk Grant/CSR/Proyek lain: Ketua Proyek & Head dept proyek ikut bisa menggerakkan tahap.
create or replace function public.change_aqua_stage(
  p_id   uuid,
  p_to   text,
  p_note text default null,
  p_data jsonb default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me         uuid := public.me();
  v_p          public.aqua_projects;
  v_note       text := nullif(trim(coalesce(p_note, '')), '');
  v_from       int;
  v_to         int;
  v_ok         boolean := false;
  v_stage      text;
  v_is_manager boolean;
  v_is_editor  boolean;
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  select * into v_p from public.aqua_projects where id = p_id for update;
  if not found then raise exception 'Proyek tidak ditemukan.'; end if;

  if v_p.type = 'workspace' then
    if not public.can_manage_project(p_id) then
      raise exception 'Anda tidak berhak mengubah status ruang kerja ini.' using errcode = '42501';
    end if;

    if p_to = 'reopen' then
      if v_p.stage <> 'cancelled' then
        raise exception 'Hanya ruang kerja berstatus Batal yang bisa dibuka kembali.';
      end if;
      select from_stage into p_to from public.aqua_project_events
       where project_id = p_id and to_stage = 'cancelled' order by created_at desc, id desc limit 1;
      p_to := coalesce(p_to, 'execution');
      update public.aqua_projects set stage = p_to, stage_since = now(), cancel_reason = null where id = p_id;
    else
      if p_to not in ('planned', 'execution', 'on_hold', 'completed', 'cancelled') then
        raise exception 'Status ruang kerja tidak valid.';
      end if;
      if p_to = 'cancelled' and v_note is null then
        raise exception 'Tuliskan alasan pembatalan.';
      end if;
      update public.aqua_projects
         set stage = p_to,
             stage_since = now(),
             cancel_reason = case when p_to = 'cancelled' then v_note else null end
       where id = p_id;
    end if;

    insert into public.aqua_project_events (project_id, actor, action, from_stage, to_stage, note)
    values (p_id, v_me, 'stage', v_p.stage, p_to, v_note);
    return;
  end if;

  if public.simple_stages(v_p.type) is null then
    perform public.change_aqua_stage_flow(p_id, p_to, p_note, p_data);
  else
    v_is_manager := public.is_aqua_manager()
                 or (public.my_role() = 'head' and v_p.dept_code is not null and v_p.dept_code = public.my_dept());
    v_is_editor  := public.is_aqua_editor()
                 or public.is_project_lead(p_id)
                 or (public.my_role() = 'head' and v_p.dept_code is not null and v_p.dept_code = public.my_dept());

    v_from := array_position(public.simple_stages(v_p.type), v_p.stage);
    v_to   := array_position(public.simple_stages(v_p.type), p_to);

    if p_to = 'reopen' then
      v_ok := v_is_manager and v_p.stage = 'cancelled';
    elsif v_p.stage = 'cancelled' then
      v_ok := false;
    elsif p_to = 'cancelled' then
      v_ok := v_is_editor and v_p.stage <> 'completed';
    elsif v_to = v_from + 1 then
      v_ok := v_is_editor;
    elsif v_to < v_from then
      v_ok := v_is_manager;
    end if;

    if not coalesce(v_ok, false) then
      raise exception 'Tahap tidak bisa diubah dari "%" ke "%".',
        public.aqua_stage_label(v_p.stage), public.aqua_stage_label(p_to);
    end if;
    if v_note is null then raise exception 'Tuliskan catatan perubahan status.'; end if;

    if p_to = 'reopen' then
      select from_stage into p_to from public.aqua_project_events
       where project_id = p_id and to_stage = 'cancelled' order by created_at desc, id desc limit 1;
      p_to := coalesce(p_to, 'opportunity');
      update public.aqua_projects set cancel_reason = null where id = p_id;
    elsif p_to = 'cancelled' then
      update public.aqua_projects set cancel_reason = v_note where id = p_id;
    end if;

    update public.aqua_projects set stage = p_to, stage_since = now() where id = p_id;
    insert into public.aqua_project_events (project_id, actor, action, from_stage, to_stage, note)
    values (p_id, v_me, 'stage', v_p.stage, p_to, v_note);
    perform public.notify_people(
      array[v_p.pic_id, v_p.created_by], 'aqua',
      v_p.number || ' · ' || public.aqua_stage_label(p_to) || ': ' || v_p.name, '/projects/' || p_id
    );
  end if;

  select stage into v_stage from public.aqua_projects where id = p_id;
  if v_stage = 'execution' and v_p.stage <> 'execution' then
    perform public.notify_people(
      public.dept_people('FA'), 'aqua',
      v_p.number || ' · Masuk eksekusi, catat dana masuk: ' || v_p.name, '/projects/' || p_id || '#dana-masuk'
    );
  end if;
end $$;

revoke execute on function public.change_aqua_stage(uuid, text, text, jsonb) from public, anon;
grant execute on function public.change_aqua_stage(uuid, text, text, jsonb) to authenticated;

-- 7B. RPC save_project_workspace(p_id, p_row, p_members) — satu transaksi (security invoker).
--     Menyimpan Ruang Kerja / Proyek beserta anggota tim (project_members) sekaligus.
create or replace function public.save_project_workspace(
  p_id      uuid,
  p_row     jsonb,
  p_members jsonb default null
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_me       uuid := public.me();
  v_id       uuid := p_id;
  v_type     text := coalesce(nullif(trim(coalesce(p_row ->> 'type', '')), ''), 'workspace');
  v_name     text := trim(coalesce(p_row ->> 'name', ''));
  v_dept     text := nullif(trim(coalesce(p_row ->> 'dept_code', '')), '');
  v_pic      uuid := coalesce(nullif(p_row ->> 'pic_id', '')::uuid, v_me);
  v_prio     int  := coalesce(nullif(p_row ->> 'priority', '')::int, 2);
  v_color    text := coalesce(nullif(trim(coalesce(p_row ->> 'color', '')), ''), 'brand');
  v_stage    text := nullif(trim(coalesce(p_row ->> 'stage', '')), '');
  v_old_type text;
  v_keep     uuid[];
  v_expected int;
  v_deleted  int;
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if v_name = '' then raise exception 'Nama proyek / ruang kerja wajib diisi.'; end if;

  -- Jika anggota tidak dikirim saat membuat baru, otomatis daftarkan PIC (dan pembuat) sebagai ketua.
  if p_id is null then
    if p_members is null or jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) = 0 then
      p_members := jsonb_build_array(
        jsonb_build_object('employee_id', v_pic, 'role', null, 'is_lead', true)
      );
      if v_me is distinct from v_pic then
        p_members := p_members || jsonb_build_array(
          jsonb_build_object('employee_id', v_me, 'role', null, 'is_lead', true)
        );
      end if;
    end if;

    insert into public.aqua_projects (
      type, name, dept_code, description, category, location, partner, contact, source,
      estimated_value, estimated_start, start_date, end_date, pic_id,
      priority, sort_order, color, stage
    ) values (
      v_type,
      v_name,
      v_dept,
      nullif(trim(coalesce(p_row ->> 'description', '')), ''),
      nullif(trim(coalesce(p_row ->> 'category', '')), ''),
      nullif(trim(coalesce(p_row ->> 'location', '')), ''),
      nullif(trim(coalesce(p_row ->> 'partner', '')), ''),
      nullif(trim(coalesce(p_row ->> 'contact', '')), ''),
      nullif(trim(coalesce(p_row ->> 'source', '')), ''),
      coalesce(nullif(p_row ->> 'estimated_value', '')::bigint, 0),
      nullif(p_row ->> 'estimated_start', '')::date,
      nullif(p_row ->> 'start_date', '')::date,
      nullif(p_row ->> 'end_date', '')::date,
      v_pic,
      v_prio,
      coalesce(nullif(p_row ->> 'sort_order', '')::int, 999),
      v_color,
      case when v_type = 'workspace' and v_stage in ('planned', 'execution', 'on_hold') then v_stage
           when v_type = 'workspace' then 'execution'
           else 'opportunity' end
    )
    returning id into v_id;
  else
    select type into v_old_type from public.aqua_projects where id = v_id;
    if not found then raise exception 'Proyek tidak ditemukan.'; end if;

    update public.aqua_projects
       set name            = v_name,
           dept_code       = case when p_row ? 'dept_code' then v_dept else dept_code end,
           description     = case when p_row ? 'description' then nullif(trim(coalesce(p_row ->> 'description', '')), '') else description end,
           category        = case when p_row ? 'category' then nullif(trim(coalesce(p_row ->> 'category', '')), '') else category end,
           location        = case when p_row ? 'location' then nullif(trim(coalesce(p_row ->> 'location', '')), '') else location end,
           partner         = case when p_row ? 'partner' then nullif(trim(coalesce(p_row ->> 'partner', '')), '') else partner end,
           contact         = case when p_row ? 'contact' then nullif(trim(coalesce(p_row ->> 'contact', '')), '') else contact end,
           source          = case when p_row ? 'source' then nullif(trim(coalesce(p_row ->> 'source', '')), '') else source end,
           estimated_value = case when p_row ? 'estimated_value' then coalesce(nullif(p_row ->> 'estimated_value', '')::bigint, 0) else estimated_value end,
           estimated_start = case when p_row ? 'estimated_start' then nullif(p_row ->> 'estimated_start', '')::date else estimated_start end,
           start_date      = case when p_row ? 'start_date' then nullif(p_row ->> 'start_date', '')::date else start_date end,
           end_date        = case when p_row ? 'end_date' then nullif(p_row ->> 'end_date', '')::date else end_date end,
           pic_id          = case when p_row ? 'pic_id' then v_pic else pic_id end,
           priority        = case when p_row ? 'priority' then v_prio else priority end,
           color           = case when p_row ? 'color' then v_color else color end
     where id = v_id;

    if not found then
      raise exception 'Anda tidak berhak mengubah proyek ini.' using errcode = '42501';
    end if;

    -- Perubahan status ruang kerja (bila dikirim) lewat change_aqua_stage agar tercatat di riwayat.
    if v_old_type = 'workspace' and v_stage is not null then
      if v_stage is distinct from (select stage from public.aqua_projects where id = v_id) then
        perform public.change_aqua_stage(v_id, v_stage, nullif(trim(coalesce(p_row ->> 'stage_note', '')), ''));
      end if;
    end if;
  end if;

  -- Sinkronkan anggota bila p_members dikirim.
  if p_members is not null then
    if jsonb_typeof(p_members) <> 'array' then
      raise exception 'Daftar anggota tidak valid.';
    end if;

    -- Pastikan PIC utama proyek selalu tercatat sebagai ketua (is_lead = true).
    select pic_id into v_pic from public.aqua_projects where id = v_id;
    if not exists (
      select 1 from jsonb_array_elements(p_members) x
       where (x ->> 'employee_id')::uuid = v_pic and coalesce((x ->> 'is_lead')::boolean, false)
    ) then
      p_members := p_members || jsonb_build_array(
        jsonb_build_object('employee_id', v_pic, 'role', null, 'is_lead', true)
      );
    end if;

    v_keep := array(select distinct (x ->> 'employee_id')::uuid from jsonb_array_elements(p_members) x);

    -- Keluarkan anggota yang dihapus lebih dulu (pola aman migrasi 066).
    select count(*) into v_expected
      from public.project_members
     where project_id = v_id and employee_id <> all(v_keep);

    delete from public.project_members
     where project_id = v_id and employee_id <> all(v_keep);
    get diagnostics v_deleted = row_count;

    if v_deleted < v_expected then
      raise exception 'Anda tidak berhak mengeluarkan anggota proyek ini.' using errcode = '42501';
    end if;

    insert into public.project_members (project_id, employee_id, role, is_lead)
    select distinct on (x.employee_id) v_id, x.employee_id, x.role, x.is_lead
      from (
        select (e.value ->> 'employee_id')::uuid as employee_id,
               nullif(trim(coalesce(e.value ->> 'role', '')), '') as role,
               coalesce((e.value ->> 'is_lead')::boolean, false) as is_lead,
               e.ordinality
          from jsonb_array_elements(p_members) with ordinality as e(value, ordinality)
      ) x
     order by x.employee_id, x.ordinality desc
    on conflict (project_id, employee_id) do update
       set role = excluded.role, is_lead = excluded.is_lead;
  end if;

  return v_id;
end $$;

revoke execute on function public.save_project_workspace(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_project_workspace(uuid, jsonb, jsonb) to authenticated;

-- 7C. Perbarui save_task (salinan 098 + dukungan project_id & sinkronisasi program_id lama).
create or replace function public.save_task(
  p_task     uuid,
  p_row      jsonb,
  p_pics     uuid[],
  p_supports uuid[]
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_id         uuid := p_task;
  v_old_dept   text;
  v_pics       uuid[] := array(select distinct e from unnest(coalesce(p_pics, '{}')) e where e is not null);
  v_supports   uuid[];
  v_program_id uuid := nullif(p_row ->> 'program_id', '')::uuid;
  v_project_id uuid := nullif(p_row ->> 'project_id', '')::uuid;
begin
  if public.me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if cardinality(v_pics) = 0 then raise exception 'Pilih minimal satu PIC.'; end if;
  v_supports := array(select distinct e from unnest(coalesce(p_supports, '{}')) e
                       where e is not null and e <> all(v_pics));

  -- Kompatibilitas transisi: jika form lama hanya mengirim program_id, salin ke project_id
  -- apabila UUID tersebut ada di aqua_projects.
  if v_project_id is null and v_program_id is not null then
    if exists (select 1 from public.aqua_projects where id = v_program_id) then
      v_project_id := v_program_id;
    end if;
  end if;

  if v_id is null then
    insert into public.tasks (
      dept_code, title, workstream, output, status, start_date, deadline,
      is_priority, sprint_id, program_id, project_id, kpi_item_id, notes
    ) values (
      p_row ->> 'dept_code',
      p_row ->> 'title',
      p_row ->> 'workstream',
      p_row ->> 'output',
      coalesce((p_row ->> 'status')::public.task_status, 'not_started'),
      nullif(p_row ->> 'start_date', '')::date,
      nullif(p_row ->> 'deadline', '')::date,
      coalesce((p_row ->> 'is_priority')::boolean, false),
      nullif(p_row ->> 'sprint_id', '')::int,
      v_program_id,
      v_project_id,
      nullif(p_row ->> 'kpi_item_id', '')::int,
      p_row ->> 'notes'
    )
    returning id into v_id;
  else
    select dept_code into v_old_dept from public.tasks where id = v_id;
    if not found then raise exception 'Tugas tidak ditemukan.'; end if;
    if (p_row ->> 'dept_code') is distinct from v_old_dept
       and coalesce(public.my_role()::text, '') not in ('admin', 'ceo') then
      raise exception 'Hanya admin dan CEO yang boleh memindahkan tugas ke departemen lain.' using errcode = '42501';
    end if;

    update public.tasks set
      dept_code   = p_row ->> 'dept_code',
      title       = p_row ->> 'title',
      workstream  = p_row ->> 'workstream',
      output      = p_row ->> 'output',
      status      = coalesce((p_row ->> 'status')::public.task_status, status),
      start_date  = nullif(p_row ->> 'start_date', '')::date,
      deadline    = nullif(p_row ->> 'deadline', '')::date,
      is_priority = coalesce((p_row ->> 'is_priority')::boolean, false),
      sprint_id   = nullif(p_row ->> 'sprint_id', '')::int,
      program_id  = case when p_row ? 'program_id' then v_program_id else program_id end,
      project_id  = case when p_row ? 'project_id' or p_row ? 'program_id' then v_project_id else project_id end,
      kpi_item_id = case when p_row ? 'kpi_item_id' then nullif(p_row ->> 'kpi_item_id', '')::int else kpi_item_id end,
      notes       = p_row ->> 'notes'
    where id = v_id;
    if not found then raise exception 'Anda tidak berhak mengubah tugas ini.' using errcode = '42501'; end if;
  end if;

  insert into public.task_people (task_id, employee_id, role)
  select v_id, e, 'pic' from unnest(v_pics) e
  union all
  select v_id, e, 'support' from unnest(v_supports) e
  on conflict do nothing;

  delete from public.task_people
   where task_id = v_id
     and not ((role = 'pic' and employee_id = any(v_pics))
           or (role = 'support' and employee_id = any(v_supports)));

  return v_id;
end $$;

-- 7D. Perbarui bulk_update_tasks (salinan 116 + dukungan project_id).
create or replace function public.bulk_update_tasks(
  p_ids     uuid[],
  p_fields  jsonb,
  p_add_pic uuid
) returns setof uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_changed uuid[] := '{}';
  v_fields  jsonb := coalesce(p_fields, '{}');
begin
  if public.me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) > 500 then
    raise exception 'Terlalu banyak tugas sekaligus (maks. 500).';
  end if;

  if v_fields <> '{}'::jsonb then
    with u as (
      update public.tasks set
        status      = case when v_fields ? 'status' then (v_fields ->> 'status')::public.task_status else status end,
        sprint_id   = case when v_fields ? 'sprint_id' then nullif(v_fields ->> 'sprint_id', '')::int else sprint_id end,
        deadline    = case when v_fields ? 'deadline' then nullif(v_fields ->> 'deadline', '')::date else deadline end,
        is_priority = case when v_fields ? 'is_priority' then (v_fields ->> 'is_priority')::boolean else is_priority end,
        kpi_item_id = case when v_fields ? 'kpi_item_id' then nullif(v_fields ->> 'kpi_item_id', '')::int else kpi_item_id end,
        workstream  = case when v_fields ? 'workstream' then nullif(trim(coalesce(v_fields ->> 'workstream', '')), '') else workstream end,
        project_id  = case when v_fields ? 'project_id' then nullif(v_fields ->> 'project_id', '')::uuid else project_id end
      where id = any(p_ids)
      returning id
    )
    select coalesce(array_agg(id), '{}') into v_changed from u;
  end if;

  if p_add_pic is not null then
    v_changed := v_changed || array(select public.delegate_tasks(p_ids, p_add_pic));
  end if;

  return query select distinct x from unnest(v_changed) x;
end $$;

revoke execute on function public.save_task(uuid, jsonb, uuid[], uuid[]) from public, anon;
revoke execute on function public.bulk_update_tasks(uuid[], jsonb, uuid) from public, anon;
grant execute on function public.save_task(uuid, jsonb, uuid[], uuid[]) to authenticated;
grant execute on function public.bulk_update_tasks(uuid[], jsonb, uuid) to authenticated;

-- ============================================================================
-- 8. MIGRASI DATA LAMA (AMAN & IDEMPOTEN — TIDAK MENGHAPUS TABEL programs)
-- ============================================================================

do $$
declare
  v_fallback_pic uuid;
  v_pic          uuid;
  v_stage        text;
  pr             record;
begin
  perform set_config('crustea.migrating_programs', 'on', true);
  perform set_config('crustea.skip_project_log', 'on', true);

  -- 8A. Isi dept_code awal untuk proyek aqua_projects lama yang belum punya dept_code.
  update public.aqua_projects p
     set dept_code = 'AQ'
   where p.dept_code is null
     and p.type in ('aquagrowth', 'mini_ras', 'workshop', 'training');

  update public.aqua_projects p
     set dept_code = e.dept_code
    from public.employees e
   where p.dept_code is null
     and p.type in ('grant', 'csr', 'other')
     and e.id = p.pic_id
     and e.dept_code is not null;

  -- Daftarkan PIC utama proyek lama ke project_members (is_lead = true).
  insert into public.project_members (project_id, employee_id, is_lead)
  select p.id, p.pic_id, true
    from public.aqua_projects p
   where p.pic_id is not null
  on conflict (project_id, employee_id) do update set is_lead = true;

  -- 8B. Salin seluruh baris `programs` lama ke `aqua_projects` (UUID SAMA PERSIS).
  --     Memakai FOR ... LOOP agar setiap baris mendapat nomor PRG-YYYY-NNN berurutan tanpa bentrok.
  if to_regclass('public.programs') is not null then
    select id into v_fallback_pic
      from public.employees
     where is_active = true
     order by (app_role = 'admin') desc, (app_role = 'ceo') desc, full_name
     limit 1;

    for pr in
      select *
        from public.programs p
       where not exists (select 1 from public.aqua_projects ap where ap.id = p.id)
       order by p.created_at, p.id
    loop
      select pp.employee_id into v_pic
        from public.program_people pp
       where pp.program_id = pr.id
       order by pp.is_lead desc, pp.employee_id
       limit 1;
      v_pic := coalesce(v_pic, pr.created_by, v_fallback_pic);

      v_stage := case pr.status
        when 'planned'   then 'planned'
        when 'active'    then 'execution'
        when 'on_hold'   then 'on_hold'
        when 'done'      then 'completed'
        when 'cancelled' then 'cancelled'
        else 'execution'
      end;

      insert into public.aqua_projects (
        id, number, type, name, dept_code, description, estimated_value,
        start_date, end_date, pic_id, stage, stage_since,
        priority, sort_order, health, color, created_by, created_at, updated_at
      ) values (
        pr.id,
        null, -- diisi otomatis oleh prepare_aqua_project() menjadi PRG-YYYY-NNN
        'workspace',
        pr.name,
        null, -- program lama lintas tim -> masuk kelompok Lintas Divisi (bisa dipindah kapan saja)
        pr.description,
        0,
        pr.start_date,
        pr.end_date,
        v_pic,
        v_stage,
        coalesce(pr.updated_at, pr.created_at, now()),
        pr.priority,
        pr.sort,
        pr.health,
        'brand',
        pr.created_by,
        pr.created_at,
        pr.updated_at
      );
    end loop;

    -- 8C. Salin anggota program -> project_members.
    insert into public.project_members (project_id, employee_id, role, is_lead)
    select pp.program_id, pp.employee_id, pp.role, pp.is_lead
      from public.program_people pp
     where exists (select 1 from public.aqua_projects ap where ap.id = pp.program_id)
    on conflict (project_id, employee_id) do nothing;

    -- 8D. Salin milestone program -> project_milestones (idempoten: cek judul + tanggal + proyek).
    insert into public.project_milestones (project_id, title, due_date, pic_id, done_at, created_at)
    select pm.program_id, pm.title, pm.due_date, pm.pic_id, pm.done_at, pm.created_at
      from public.program_milestones pm
     where exists (select 1 from public.aqua_projects ap where ap.id = pm.program_id)
       and not exists (
         select 1 from public.project_milestones x
          where x.project_id = pm.program_id
            and x.title = pm.title
            and x.created_at = pm.created_at
       );

    -- 8E. Salin laporan status program -> project_updates (idempoten).
    insert into public.project_updates (project_id, author_id, health, body, created_at)
    select pu.program_id, pu.author_id, pu.health, pu.body, pu.created_at
      from public.program_updates pu
     where exists (select 1 from public.aqua_projects ap where ap.id = pu.program_id)
       and not exists (
         select 1 from public.project_updates x
          where x.project_id = pu.program_id
            and x.author_id = pu.author_id
            and x.created_at = pu.created_at
       );

    -- 8F. Tautkan tasks.project_id & kpi_items.project_id dari program_id lama.
    update public.tasks t
       set project_id = t.program_id
     where t.project_id is null
       and t.program_id is not null
       and exists (select 1 from public.aqua_projects ap where ap.id = t.program_id);

    update public.kpi_items k
       set project_id = k.program_id
     where k.project_id is null
       and k.program_id is not null
       and exists (select 1 from public.aqua_projects ap where ap.id = k.program_id);
  end if;
end $$;

-- Segarkan cache skema API Supabase (PostgREST) agar tabel & fungsi baru langsung terbaca.
notify pgrst, 'reload schema';

-- ============================================================================
-- 9. PEMERIKSAAN RINGAN (HANYA MEMBACA)
-- ============================================================================
select
  (select count(*) from public.aqua_projects) as total_proyek_terpadu,
  (select count(*) from public.aqua_projects where type = 'workspace') as jumlah_ruang_kerja_program,
  (select count(*) from public.programs) as jumlah_program_lama,
  (select count(*) from public.programs p where not exists (select 1 from public.aqua_projects a where a.id = p.id)) as program_belum_pindah_harus_0,
  (select count(*) from public.project_members) as total_anggota_proyek,
  (select count(*) from public.project_milestones) as total_milestone_proyek,
  (select count(*) from public.project_updates) as total_laporan_proyek,
  (select count(*) from public.tasks where project_id is not null) as tugas_tertaut_proyek;
