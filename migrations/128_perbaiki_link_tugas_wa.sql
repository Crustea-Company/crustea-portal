-- Migrasi 128: Perbaiki Link Tugas di Notifikasi WA & Mention agar Langsung Membuka Detail Tugas
-- Jalankan file ini di Supabase -> SQL Editor setelah ditinjau oleh Athar.
-- Tidak perlu redeploy aplikasi: halaman /projects yang sudah live sudah mendukung parameter ?tugas=<id>.
--
-- Masalah yang diperbaiki:
-- Trigger WA tugas (`wa_on_task_history` dan `wa_on_task_note`) sebelumnya menghasilkan tautan
-- format lama `/tugas?dept=TO&sprint=semua#task-<uuid>`. Karena `/tugas` kini mengalihkan ke
-- `/projects?tab=tasks`, bagian `#task-<uuid>` hilang saat pengalihan sehingga pop-up detail
-- tugas tidak ikut terbuka.
--
-- Solusi:
-- 1. Buat helper `wa_task_link(task_id, project_id)` yang menghasilkan:
--    - Jika tugas punya proyek : `/projects?proyek=<project_id>&tab=list&tugas=<task_id>#task-<task_id>`
--    - Jika tugas tanpa proyek : `/projects?proyek=semua&tab=tasks&tugas=<task_id>#task-<task_id>`
--    - Jika tugas dihapus      : `/projects?proyek=semua&tab=tasks`
--    Bagian `#task-<task_id>` tetap dipertahankan di ujung agar penggabungan beberapa update
--    pada 1 tugas yang sama di `wa-digest.ts` (server produksi) tetap berjalan tanpa redeploy.
-- 2. Perbarui `wa_on_task_history()`, `wa_on_task_note()`, dan `notify_comment_mentions()`.
-- 3. Perbarui baris `wa_outbox` yang masih berstatus `pending` agar langsung memakai format baru.

-- ---------- A. Helper pembuat tautan tugas ----------
create or replace function public.wa_task_link(
  p_task_id    uuid,
  p_project_id uuid default null
) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_task_id is null then '/projects?proyek=semua&tab=tasks'
    when p_project_id is not null then
      '/projects?proyek=' || p_project_id || '&tab=list&tugas=' || p_task_id || '#task-' || p_task_id
    else
      '/projects?proyek=semua&tab=tasks&tugas=' || p_task_id || '#task-' || p_task_id
  end;
$$;

revoke execute on function public.wa_task_link(uuid, uuid) from public, anon, authenticated;

-- ---------- B. Perbarui trigger `wa_on_task_history` ----------
create or replace function public.wa_on_task_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_enabled        boolean;
  v_label          text;
  v_actor          text;
  v_person         text;
  v_role           text;
  v_status         text;
  v_project_id     uuid;
  v_link           text;
  v_type           text;
  v_title          text;
  v_existing_id    bigint;
  v_existing_meta  jsonb;
  v_existing_actor text;
  v_existing_link  text;
  v_meta           jsonb;
  v_arr            jsonb;
begin
  if current_setting('crustea.skip_wa_log', true) = 'on' then
    return null;
  end if;

  if new.dept_code is null then
    return null;
  end if;

  -- Hanya tangani aksi penting yang sama dengan migrasi 095 & 102.
  if not (
    new.action in ('create', 'delete', 'add_person')
    or (new.action = 'update' and (new.changes ? 'status'))
  ) then
    return null;
  end if;

  -- Pastikan kanal WA divisi aktif dan punya ID grup (sama seperti wa_enqueue).
  select true
    into v_enabled
    from public.wa_channels c
   where c.dept_code = new.dept_code
     and c.enabled = true
     and nullif(btrim(coalesce(c.group_id, '')), '') is not null;

  if not coalesce(v_enabled, false) then
    return null;
  end if;

  if new.task_id is not null and new.action <> 'delete' then
    select project_id
      into v_project_id
      from public.tasks
     where id = new.task_id;
  end if;

  v_label := coalesce(nullif(btrim(coalesce(new.task_code, '')), '') || ' ', '')
             || coalesce(new.task_title, 'Tugas');
  v_link := case
    when new.action = 'delete' or new.task_id is null then public.wa_task_link(null, null)
    else public.wa_task_link(new.task_id, v_project_id)
  end;

  if new.actor is not null then
    select full_name into v_actor from public.employees where id = new.actor;
  end if;

  -- Cari baris pending yang sudah ada untuk tugas & divisi ini agar bisa digabung di tempat.
  if new.task_id is not null then
    select id, task_meta, actor_name, link
      into v_existing_id, v_existing_meta, v_existing_actor, v_existing_link
      from public.wa_outbox
     where status = 'pending'
       and dept_code = new.dept_code
       and module = 'tugas'
       and task_id = new.task_id
     order by id desc
     limit 1
     for update;
  end if;

  v_meta := coalesce(
    v_existing_meta,
    jsonb_build_object(
      'label', v_label,
      'created', false,
      'deleted', false,
      'pics', '[]'::jsonb,
      'supports', '[]'::jsonb,
      'status', null
    )
  );

  -- Selalu simpan judul/kode terbaru dari riwayat tugas.
  v_meta := jsonb_set(v_meta, '{label}', to_jsonb(v_label), true);

  if new.action = 'create' then
    v_meta := jsonb_set(v_meta, '{created}', 'true'::jsonb, true);
  elsif new.action = 'delete' then
    v_meta := jsonb_set(v_meta, '{deleted}', 'true'::jsonb, true);
  elsif new.action = 'update' and (new.changes ? 'status') then
    v_status := public.wa_task_status_label(new.changes->'status'->>1);
    v_meta := jsonb_set(v_meta, '{status}', to_jsonb(v_status), true);
  elsif new.action = 'add_person' then
    select nullif(btrim(full_name), '')
      into v_person
      from public.employees
     where id = nullif(new.changes->>'employee_id', '')::uuid;

    v_role := case when new.changes->>'role' = 'pic' then 'pics' else 'supports' end;

    if v_person is not null then
      v_arr := case when jsonb_typeof(v_meta->v_role) = 'array' then v_meta->v_role else '[]'::jsonb end;
      if not (v_arr @> jsonb_build_array(v_person)) then
        v_arr := v_arr || jsonb_build_array(v_person);
        v_meta := jsonb_set(v_meta, array[v_role], v_arr, true);
      end if;
    else
      v_meta := jsonb_set(
        v_meta,
        array[case when v_role = 'pics' then 'pic_unnamed' else 'support_unnamed' end],
        'true'::jsonb,
        true
      );
    end if;
  end if;

  v_title := public.wa_build_task_title(v_meta);
  if v_title is null then
    return null;
  end if;

  v_type := case
    when coalesce((v_meta->>'created')::boolean, false) then 'create'
    when nullif(btrim(coalesce(v_meta->>'status', '')), '') is not null
         and not coalesce((v_meta->>'deleted')::boolean, false) then 'status'
    else 'update'
  end;

  if v_existing_id is not null then
    update public.wa_outbox
       set event_type = v_type,
           title      = v_title,
           actor_name = coalesce(v_existing_actor, v_actor),
           link       = case
                          when new.action = 'delete' then v_link
                          when v_existing_link is null or v_existing_link = '' or v_existing_link like '/tugas%' then v_link
                          else v_existing_link
                        end,
           task_meta  = v_meta
     where id = v_existing_id;
  else
    insert into public.wa_outbox (dept_code, module, event_type, title, actor_name, amount, note, link, task_id, task_meta)
    values (new.dept_code, 'tugas', v_type, v_title, v_actor, null, null, v_link, new.task_id, v_meta);
  end if;

  return null;
exception when others then
  raise warning 'wa_on_task_history gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function public.wa_on_task_history() from public, anon, authenticated;

-- ---------- C. Perbarui trigger `wa_on_task_note` (komentar tugas) ----------
create or replace function public.wa_on_task_note() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_t     public.tasks;
  v_label text;
begin
  select * into v_t from public.tasks where id = new.task_id;
  if not found or v_t.dept_code is null then
    return null;
  end if;

  v_label := coalesce(nullif(btrim(coalesce(v_t.code, '')), '') || ' ', '') || v_t.title;

  perform public.wa_enqueue(
    array[v_t.dept_code],
    'tugas',
    'note',
    'Komentar tugas: ' || v_label,
    new.author_id,
    null,
    new.body,
    public.wa_task_link(v_t.id, v_t.project_id)
  );
  return null;
exception when others then
  raise warning 'wa_on_task_note gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function public.wa_on_task_note() from public, anon, authenticated;

-- ---------- D. Perbarui `notify_comment_mentions` agar tautan tugas ikut rapi ----------
create or replace function public.notify_comment_mentions(
  p_recipient_ids uuid[],
  p_module        text,
  p_record_title  text,
  p_link          text,
  p_snippet       text default null,
  p_is_private    boolean default false,
  p_task_id       uuid default null
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me          uuid := public.me();
  v_actor_name  text;
  v_mod_label   text;
  v_wa_mod      text;
  v_clean_title text;
  v_notif_title text;
  v_rec_ids     uuid[];
  v_count       integer := 0;
  v_dept_row    record;
  v_has_wa      boolean;
  v_existing_id bigint;
  v_existing_t  text;
  v_merged_t    text;
  v_project_id  uuid;
  v_link        text;
begin
  if v_me is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;
  if p_link is null or left(p_link, 1) <> '/' or left(p_link, 2) = '//' then
    raise exception 'Alamat tautan notifikasi tidak valid.';
  end if;
  if p_module not in ('tugas', 'pengajuan', 'proyek', 'penjualan', 'komunitas') then
    raise exception 'Modul mention tidak dikenali.';
  end if;

  select full_name into v_actor_name
    from public.employees
   where id = v_me and is_active;
  if v_actor_name is null then
    raise exception 'Akun karyawan tidak aktif.';
  end if;

  -- Saring penerima: hanya karyawan aktif, unik, bukan diri sendiri, maks. 15 orang per komentar.
  select coalesce(array_agg(id), '{}')
    into v_rec_ids
    from (
      select distinct e.id
        from unnest(coalesce(p_recipient_ids, '{}')) as r(rid)
        join public.employees e on e.id = r.rid
       where e.is_active
         and e.id <> v_me
       limit 15
    ) s;

  v_count := coalesce(array_length(v_rec_ids, 1), 0);
  if v_count = 0 then
    return 0;
  end if;

  -- Untuk modul tugas, arahkan langsung ke /projects?...&tugas=<id>#task-<id>
  if p_module = 'tugas' and p_task_id is not null then
    select project_id into v_project_id from public.tasks where id = p_task_id;
    v_link := public.wa_task_link(p_task_id, v_project_id);
  else
    v_link := p_link;
  end if;

  v_mod_label := case p_module
    when 'tugas'      then 'Tugas'
    when 'pengajuan'  then 'Pengajuan'
    when 'proyek'     then 'Proyek'
    when 'penjualan'  then 'Penjualan'
    when 'komunitas'  then 'Komunitas'
    else p_module
  end;

  v_clean_title := left(btrim(coalesce(p_record_title, '')), 120);
  v_notif_title := v_actor_name || ' menyebut Anda di ' || v_mod_label ||
                   case when v_clean_title <> '' then ': ' || v_clean_title else '' end;

  -- Anti-dobel Lonceng/Push khusus Tugas.
  if p_module = 'tugas' and p_task_id is not null then
    delete from public.notifications
     where kind = 'comment'
       and task_id = p_task_id
       and actor_id = v_me
       and employee_id = any(v_rec_ids)
       and created_at >= now() - interval '15 seconds';
  end if;

  -- 1. Kirim ke Lonceng Portal (otomatis ikut dikirim ke Push Notifikasi HP oleh /api/cron/notifikasi).
  insert into public.notifications (employee_id, kind, title, link, task_id, actor_id)
  select rid, 'mention', v_notif_title, v_link, p_task_id, v_me
    from unnest(v_rec_ids) as rid;

  -- 2. Kirim / gabungkan ringkasan ke Grup WA divisi orang yang disebut — HANYA untuk modul non-privat!
  if not coalesce(p_is_private, false) and p_module <> 'pengajuan' then
    v_has_wa := to_regprocedure('public.wa_enqueue(text[],text,text,text,uuid,bigint,text,text)') is not null;
    if v_has_wa then
      v_wa_mod := case when p_module = 'komunitas' then 'masukan' else p_module end;
      for v_dept_row in
        select e.dept_code,
               string_agg(split_part(e.full_name, ' ', 1), ', ' order by e.full_name) as names
          from public.employees e
         where e.id = any(v_rec_ids)
           and e.dept_code is not null
         group by e.dept_code
      loop
        v_existing_id := null;
        v_existing_t := null;
        select id, title
          into v_existing_id, v_existing_t
          from public.wa_outbox
         where status = 'pending'
           and dept_code = v_dept_row.dept_code
           and module = v_wa_mod
           and event_type = 'note'
           and actor_name = v_actor_name
           and (link = v_link or link = p_link)
           and created_at >= now() - interval '30 seconds'
         order by id desc
         limit 1;

        if v_existing_id is not null then
          if v_existing_t ~* '^Komentar tugas:\s*' then
            v_merged_t := 'Komentar (tag ' || v_dept_row.names || '): ' ||
                          regexp_replace(v_existing_t, '^Komentar tugas:\s*', '', 'i');
          elsif v_existing_t ~* '^Komentar:\s*' then
            v_merged_t := 'Komentar (tag ' || v_dept_row.names || '): ' ||
                          regexp_replace(v_existing_t, '^Komentar:\s*', '', 'i');
          elsif v_existing_t ~* '^Catatan\s+' then
            v_merged_t := regexp_replace(v_existing_t, '^Catatan\s+', 'Catatan (tag ' || v_dept_row.names || ') ', 'i');
          elsif v_existing_t not ilike '%(tag %' then
            v_merged_t := '(Tag ' || v_dept_row.names || ') ' || v_existing_t;
          else
            v_merged_t := v_existing_t;
          end if;

          update public.wa_outbox
             set title = v_merged_t,
                 link  = v_link
           where id = v_existing_id;
        else
          perform public.wa_enqueue(
            array[v_dept_row.dept_code],
            v_wa_mod,
            'note',
            'Menyebut ' || v_dept_row.names || ' di ' || v_mod_label ||
              case when v_clean_title <> '' then ': ' || v_clean_title else '' end,
            v_me,
            null,
            left(btrim(coalesce(p_snippet, '')), 160),
            v_link
          );
        end if;
      end loop;
    end if;
  end if;

  return v_count;
end
$$;

revoke execute on function public.notify_comment_mentions(uuid[], text, text, text, text, boolean, uuid) from public, anon;
grant execute on function public.notify_comment_mentions(uuid[], text, text, text, text, boolean, uuid) to authenticated;

-- ---------- E. Perbarui antrean WA `pending` yang masih memakai link `/tugas?...` ----------
update public.wa_outbox w
   set link = public.wa_task_link(
                coalesce(w.task_id, (regexp_match(w.link, '#task-([0-9a-f-]{36})', 'i'))[1]::uuid),
                (
                  select t.project_id
                    from public.tasks t
                   where t.id = coalesce(w.task_id, (regexp_match(w.link, '#task-([0-9a-f-]{36})', 'i'))[1]::uuid)
                )
              )
 where w.status = 'pending'
   and w.module = 'tugas'
   and w.link like '/tugas%';

-- ---------- F. Pemeriksaan ringan ----------
select
  public.wa_task_link('0f7a999f-3372-4168-8bb5-1cc0d904a513'::uuid, null) as contoh_tanpa_proyek,
  public.wa_task_link('0f7a999f-3372-4168-8bb5-1cc0d904a513'::uuid, '11111111-1111-1111-1111-111111111111'::uuid) as contoh_dengan_proyek,
  public.wa_task_link(null, null) as contoh_hapus;
