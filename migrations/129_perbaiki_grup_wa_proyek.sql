-- =====================================================================
-- 129: Perbaiki Tujuan Grup WA Proyek & Ruang Kerja per Departemen
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Langsung aktif tanpa perlu deploy ulang server aplikasi.
-- Aman dijalankan ulang (idempoten). Tidak mengubah data proyek/tugas.
-- =====================================================================
--
-- Masalah yang diperbaiki:
-- 1. Trigger WA `wa_on_aqua_project_event()` (dari migrasi 095) dibuat saat
--    tabel `aqua_projects` hanya dipakai divisi Aquaculture, sehingga tujuan
--    grupnya dikunci ke `AQ` (`array['AQ']`) dan otomatis menambahkan `FA`
--    setiap kali statusnya `execution`.
-- 2. Setelah peleburan Proyek & Program (migrasi 119), Ruang Kerja divisi
--    lain (seperti TechOps `PRG-2026-xxx` dengan `dept_code = 'TO'` dan
--    status awal `execution`) ikut tersimpan di `aqua_projects`, sehingga
--    notifikasinya salah masuk ke grup WA Aquaculture (dan Finance) bukan
--    ke grup WA departemen pemilik proyek.
--
-- Solusi:
-- A. Tambah helper internal `wa_project_depts(aqua_projects)` & `wa_project_link(aqua_projects)`:
--    - Jika proyek punya `dept_code` (mis. TO, CA, BDS, DM, FA, AQ, MGT) ->
--      kirim ke grup departemen itu saja.
--    - Jika `dept_code` kosong dan jenisnya proyek Aquaculture murni
--      (`aquagrowth`, `mini_ras`, `workshop`, `training`) -> kirim ke `AQ`.
--    - Jika `dept_code` kosong dan jenisnya Ruang Kerja / Lintas Divisi ->
--      kirim ke grup departemen anggota proyek (atau departemen PIC) + `MGT`.
--    - Untuk jenis `workspace`, tidak otomatis menambahkan `FA` / `MGT`
--      pada status `execution` (hanya `FA` bila ada event `income`/`ledger`/`plan`).
--    - Untuk proyek ber-pipeline (Aquagrowth, Grant, CSR, dll.), aturan lintas
--      divisi (FA, CA, MGT pada tahap terkait) tetap dipertahankan.
--    - Tautan `workspace` langsung mengarah ke `/projects?proyek=<id>` tanpa
--      perlu pengalihan tambahan; proyek ber-pipeline tetap ke `/projects/<id>`.
-- B. Perbarui trigger `wa_on_aqua_project_event()`.
-- C. Tambah trigger WA untuk tabel peleburan baru `project_updates` (laporan
--    status) dan `project_milestones` (milestone selesai) mengikuti routing
--    departemen yang sama.
-- D. Bersihkan antrean `wa_outbox` berstatus `pending` yang terlanjur salah
--    masuk ke grup `AQ` untuk proyek milik departemen lain.

-- ---------- A. Helper penentuan grup WA & tautan proyek ----------
create or replace function public.wa_project_depts(p_proj public.aqua_projects)
returns text[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_depts    text[] := '{}';
  v_pic_dept text;
begin
  -- 1. Proyek dengan departemen eksplisit -> kirim ke grup departemen tersebut.
  if p_proj.dept_code is not null then
    return array[p_proj.dept_code];
  end if;

  -- 2. Proyek Aquaculture lama tanpa dept_code -> tetap ke AQ.
  if p_proj.type in ('aquagrowth', 'mini_ras', 'workshop', 'training') then
    return array['AQ'];
  end if;

  -- 3. Proyek Lintas Divisi (dept_code NULL): kumpulkan departemen anggota aktif.
  select coalesce(array_agg(distinct e.dept_code), '{}')
    into v_depts
    from public.project_members pm
    join public.employees e on e.id = pm.employee_id
   where pm.project_id = p_proj.id
     and e.is_active
     and e.dept_code is not null;

  -- Saat proyek baru dibuat lewat save_project_workspace, project_members diisi
  -- tepat setelah INSERT aqua_projects, jadi sertakan juga departemen PIC utama.
  if p_proj.pic_id is not null then
    select dept_code into v_pic_dept
      from public.employees
     where id = p_proj.pic_id
       and is_active;
    if v_pic_dept is not null and not (v_pic_dept = any(v_depts)) then
      v_depts := array_append(v_depts, v_pic_dept);
    end if;
  end if;

  if not ('MGT' = any(v_depts)) then
    v_depts := array_append(v_depts, 'MGT');
  end if;

  return v_depts;
end $$;

create or replace function public.wa_project_link(p_proj public.aqua_projects)
returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_proj.type = 'workspace' then '/projects?proyek=' || p_proj.id
    else '/projects/' || p_proj.id
  end
$$;

revoke execute on function public.wa_project_depts(public.aqua_projects) from public, anon, authenticated;
revoke execute on function public.wa_project_link(public.aqua_projects) from public, anon, authenticated;

-- ---------- B. Perbarui trigger `wa_on_aqua_project_event` ----------
create or replace function public.wa_on_aqua_project_event() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_p      public.aqua_projects;
  v_stage  text;
  v_depts  text[];
  v_amount bigint;
  v_title  text;
  v_type   text := 'status';
begin
  if new.action = 'edit' then
    return null;
  end if;

  select * into v_p from public.aqua_projects where id = new.project_id;
  if not found then
    return null;
  end if;

  v_stage := coalesce(new.to_stage, v_p.stage);
  v_depts := public.wa_project_depts(v_p);

  -- Aturan lintas departemen:
  -- - Untuk Ruang Kerja (`workspace`): hanya tambahkan FA bila ada event keuangan.
  -- - Untuk proyek ber-pipeline (Aquagrowth, Grant, CSR, dll.): pertahankan alur
  --   FA (review/eksekusi/panen/keuangan), CA (kontrak), dan MGT (tahap/RAB/laporan/dana).
  if v_p.type = 'workspace' then
    if new.action in ('income', 'ledger', 'plan') then
      v_depts := array_append(v_depts, 'FA');
    end if;
  else
    if new.action in ('income', 'ledger', 'plan')
       or v_stage in ('fa_review', 'execution', 'harvest', 'completed')
    then
      v_depts := array_append(v_depts, 'FA');
    end if;

    if v_stage in ('contract', 'signed') then
      v_depts := array_append(v_depts, 'CA');
    end if;

    if new.action in ('stage', 'plan', 'report', 'income') then
      v_depts := array_append(v_depts, 'MGT');
    end if;
  end if;

  v_amount := coalesce(
    case when new.amount is not null and new.amount <> 0 then abs(new.amount) else null end,
    nullif(v_p.contract_value, 0),
    nullif(v_p.estimated_value, 0)
  );

  if new.action = 'note' then
    v_type := 'note';
    v_title := 'Catatan proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'report' then
    v_type := 'update';
    v_title := 'Laporan bulanan ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'income' then
    v_type := 'update';
    v_title := 'Dana masuk proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'ledger' then
    v_type := 'update';
    v_title := 'Jurnal/anggaran proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'plan' then
    v_type := 'update';
    v_title := 'Paket RAB proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'create' then
    v_type := 'create';
    v_title := 'Proyek baru ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  else
    v_title := coalesce(v_p.number, 'Proyek') || ' · ' || v_p.name
               || ' — ' || public.aqua_stage_label(v_stage);
  end if;

  perform public.wa_enqueue(
    v_depts,
    'proyek',
    v_type,
    v_title,
    new.actor,
    v_amount,
    new.note,
    public.wa_project_link(v_p)
  );
  return null;
exception when others then
  raise warning 'wa_on_aqua_project_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function public.wa_on_aqua_project_event() from public, anon, authenticated;

drop trigger if exists trg_wa_aqua_project_event on public.aqua_project_events;
create trigger trg_wa_aqua_project_event
after insert on public.aqua_project_events
for each row execute function public.wa_on_aqua_project_event();

-- ---------- C. Trigger WA untuk `project_updates` & `project_milestones` (hasil migrasi 119) ----------
create or replace function public.wa_on_project_update() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_p      public.aqua_projects;
  v_depts  text[];
  v_health text;
begin
  if coalesce(current_setting('crustea.skip_project_log', true), '') = 'on' then
    return null;
  end if;

  select * into v_p from public.aqua_projects where id = new.project_id;
  if not found then
    return null;
  end if;

  v_depts := public.wa_project_depts(v_p);
  v_health := case new.health
    when 'on_track'  then 'Sesuai jadwal'
    when 'at_risk'   then 'Berisiko'
    when 'off_track' then 'Terlambat'
    else new.health
  end;

  perform public.wa_enqueue(
    v_depts,
    'proyek',
    'note',
    'Laporan status ' || coalesce(v_p.number || ' · ', '') || v_p.name || ' (' || v_health || ')',
    new.author_id,
    null,
    new.body,
    public.wa_project_link(v_p)
  );
  return null;
exception when others then
  raise warning 'wa_on_project_update gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function public.wa_on_project_update() from public, anon, authenticated;

drop trigger if exists trg_wa_project_update on public.project_updates;
create trigger trg_wa_project_update
after insert on public.project_updates
for each row execute function public.wa_on_project_update();

create or replace function public.wa_on_project_milestone_done() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_p        public.aqua_projects;
  v_depts    text[];
  v_pic_dept text;
begin
  if coalesce(current_setting('crustea.skip_project_log', true), '') = 'on' then
    return null;
  end if;
  if old.done_at is not null or new.done_at is null then
    return null;
  end if;

  select * into v_p from public.aqua_projects where id = new.project_id;
  if not found then
    return null;
  end if;

  -- Jika proyek milik 1 departemen, kirim ke grup departemen itu;
  -- jika Lintas Divisi, prioritaskan departemen PIC milestone (+ MGT), atau anggota proyek.
  if v_p.dept_code is not null then
    v_depts := array[v_p.dept_code];
  else
    if new.pic_id is not null then
      select dept_code into v_pic_dept from public.employees where id = new.pic_id and is_active;
    end if;
    if v_pic_dept is not null then
      v_depts := array[v_pic_dept, 'MGT'];
    else
      v_depts := public.wa_project_depts(v_p);
    end if;
  end if;

  perform public.wa_enqueue(
    v_depts,
    'proyek',
    'status',
    'Milestone selesai: ' || new.title || ' (' || v_p.name || ')',
    public.me(),
    null,
    null,
    public.wa_project_link(v_p)
  );
  return null;
exception when others then
  raise warning 'wa_on_project_milestone_done gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function public.wa_on_project_milestone_done() from public, anon, authenticated;

drop trigger if exists trg_wa_project_milestone_done on public.project_milestones;
create trigger trg_wa_project_milestone_done
after update of done_at on public.project_milestones
for each row execute function public.wa_on_project_milestone_done();

-- ---------- D. Bersihkan antrean `pending` yang salah masuk ke grup AQ ----------
update public.wa_outbox o
   set status = 'skipped',
       error  = 'Salah tujuan grup AQ sebelum perbaikan migrasi 129.'
  from public.aqua_projects p
 where o.status = 'pending'
   and o.module = 'proyek'
   and o.dept_code = 'AQ'
   and o.link = '/projects/' || p.id
   and p.dept_code is not null
   and p.dept_code <> 'AQ';

-- ---------- E. Pemeriksaan ringan (hanya membaca) ----------
-- Cek tujuan grup WA untuk 15 proyek terbaru (termasuk PRG-2026-022):
select p.number,
       p.name,
       p.type,
       coalesce(p.dept_code, '(Lintas Divisi)') as departemen,
       public.wa_project_depts(p) as grup_wa_tujuan,
       public.wa_project_link(p) as tautan_wa
  from public.aqua_projects p
 order by p.created_at desc
 limit 15;
