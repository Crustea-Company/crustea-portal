-- 085: PIC baru di tugas dan milestone otomatis dapat notifikasi (audit I-6).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
-- Jalankan SETELAH 084.
--
-- Masalah: orang yang ditambahkan sebagai PIC lewat form Tambah/Ubah tugas, impor Excel, atau ubah massal
-- tidak diberi tahu (notifikasi hanya muncul lewat tombol Delegasi). PIC milestone program juga diam.
--
-- Perbaikan (semua di database, jadi semua jalur ikut):
-- 1. Trigger trg_task_pic_notify (AFTER INSERT task_people, role pic): notifikasi "delegation" ke PIC baru.
--    Tidak dikirim bila yang menambah adalah orang itu sendiri, atau tanpa login (SQL Editor/impor data).
-- 2. Trigger trg_milestone_pic_notify (AFTER INSERT/UPDATE program_milestones): PIC milestone baru/berganti
--    dapat notifikasi jenis "program" yang membuka halaman programnya.
-- 3. Trigger trg_notification_no_dup_delegation (BEFORE INSERT notifications): notifikasi delegasi kembar
--    (orang + tugas sama) dalam satu transaksi dibuang, supaya delegate_task/delegate_tasks (yang sudah
--    mengirim sendiri) tidak jadi dobel.
-- 4. handover_work (084) menyalakan penanda sehingga trigger 1-2 diam saat serah terima (penerima sudah
--    mendapat notifikasi ringkasan + notifikasi delegasi per tugas dari fungsi itu sendiri). Satu baris
--    diganti dengan cara 073/083 (bertanda [085]).

-- ---------- 1. PIC tugas ----------
create or replace function notify_task_pic() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_title text;
begin
  if new.role <> 'pic' or v_me is null or new.employee_id = v_me then return null; end if;
  if coalesce(current_setting('crustea.no_pic_notify', true), '') = 'on' then return null; end if;
  select title into v_title from tasks where id = new.task_id;
  if v_title is null then return null; end if;
  insert into notifications (employee_id, kind, task_id, title, actor_id)
  values (new.employee_id, 'delegation', new.task_id, v_title, v_me);
  return null;
end $$;

drop trigger if exists trg_task_pic_notify on task_people;
create trigger trg_task_pic_notify after insert on task_people
  for each row execute function notify_task_pic();

-- ---------- 3. Tanpa notifikasi delegasi kembar dalam satu transaksi ----------
create or replace function skip_duplicate_delegation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'delegation' and new.task_id is not null and exists (
       select 1 from notifications n
        where n.employee_id = new.employee_id and n.kind = 'delegation'
          and n.task_id = new.task_id and n.created_at = now()) then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists trg_notification_no_dup_delegation on notifications;
create trigger trg_notification_no_dup_delegation before insert on notifications
  for each row execute function skip_duplicate_delegation();

-- ---------- 2. PIC milestone ----------
create or replace function notify_milestone_pic() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_prog  text;
begin
  if new.pic_id is null or v_me is null or new.pic_id = v_me then return null; end if;
  if tg_op = 'UPDATE' and new.pic_id is not distinct from old.pic_id then return null; end if;
  if new.done_at is not null then return null; end if;
  if coalesce(current_setting('crustea.no_pic_notify', true), '') = 'on' then return null; end if;
  select title into v_prog from programs where id = new.program_id;
  insert into notifications (employee_id, kind, title, link, actor_id)
  values (new.pic_id, 'program',
          'Anda ditunjuk sebagai PIC milestone "' || new.title || '"' || coalesce(' (' || v_prog || ')', ''),
          '/program/' || new.program_id, v_me);
  return null;
end $$;

drop trigger if exists trg_milestone_pic_notify on program_milestones;
create trigger trg_milestone_pic_notify after insert or update of pic_id on program_milestones
  for each row execute function notify_milestone_pic();

-- ---------- 4. Serah terima tidak membanjiri notifikasi ----------
do $$
declare
  def text;
  old_line text := '  if v_me is null or my_role() <> ''admin'' then raise exception ''Hanya admin yang boleh melakukan ini.''; end if;';
  new_line text := old_line || E'\n  perform set_config(''crustea.no_pic_notify'', ''on'', true);  -- [085]';
begin
  select pg_get_functiondef(p.oid) into def
    from pg_proc p where p.proname = 'handover_work' and p.pronamespace = 'public'::regnamespace;
  if def is null then raise exception 'Fungsi handover_work tidak ditemukan (jalankan 084 dulu).'; end if;
  if position('[085]' in def) > 0 then
    raise notice 'Bagian handover_work 085 sudah pernah dijalankan; tidak ada perubahan.';
    return;
  end if;
  if (length(def) - length(replace(def, old_line, ''))) / length(old_line) <> 1 then
    raise exception 'Baris pemeriksaan admin handover_work tidak ditemukan tepat satu kali; tidak ada yang diubah.';
  end if;
  execute replace(def, old_line, new_line);
end $$;

-- ---------- Pemeriksaan (hanya membaca): harus 3 baris trigger + handover bertanda [085] ----------
select tgname as trigger_terpasang from pg_trigger
 where tgname in ('trg_task_pic_notify', 'trg_milestone_pic_notify', 'trg_notification_no_dup_delegation')
   and not tgisinternal
union all
select 'handover_work memuat [085]: ' || (position('[085]' in pg_get_functiondef(p.oid)) > 0)::text
  from pg_proc p where p.proname = 'handover_work' and p.pronamespace = 'public'::regnamespace;
