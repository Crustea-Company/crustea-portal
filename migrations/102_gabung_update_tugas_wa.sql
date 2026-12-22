-- =====================================================================
-- 102: Gabungkan Beberapa Update pada 1 Tugas di Antrean Bot WhatsApp
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Langsung aktif tanpa perlu deploy ulang server aplikasi.
-- Aman dijalankan ulang (idempoten). Tidak mengubah data tugas atau hak akses.
-- =====================================================================
--
-- Masalah sebelumnya:
--   Saat 1 tugas dibuat/diubah beserta beberapa PIC dan support, trigger
--   `wa_on_task_history` (migrasi 095) memasukkan 1 baris `wa_outbox` untuk
--   setiap orang (Baru + tiap PIC + tiap support), sehingga 2 tugas bisa pecah
--   menjadi 10 poin terpisah di pesan WA dan urutan "Baru:" bisa terbalik.
--
-- Perbaikan:
--   A. Tambah kolom pembantu `task_id` dan `task_meta` di `wa_outbox` (opsional,
--      tidak mengganggu aplikasi produksi yang sudah berjalan).
--   B. Fungsi bantu `wa_build_task_title(jsonb)`: merakit 1 judul ringkas yang
--      rapi untuk 1 tugas (Baru + Tambah PIC digabung koma + Tambah support
--      digabung koma + Status / Dihapus).
--   C. Perbarui trigger `wa_on_task_history()`: bila sudah ada baris `pending`
--      untuk tugas & divisi yang sama di `wa_outbox`, perbarui baris itu di tempat
--      alih-alih menambah baris baru.

-- ---------- A. Kolom pembantu & indeks penggabungan di `wa_outbox` ----------
alter table wa_outbox
  add column if not exists task_id uuid,
  add column if not exists task_meta jsonb;

create index if not exists idx_wa_outbox_pending_task
  on wa_outbox (dept_code, task_id)
  where status = 'pending' and module = 'tugas' and task_id is not null;

-- ---------- B. Perakit judul gabungan 1 tugas ----------
create or replace function wa_build_task_title(p_meta jsonb) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_label    text := coalesce(nullif(btrim(p_meta->>'label'), ''), 'Tugas');
  v_created  boolean := coalesce((p_meta->>'created')::boolean, false);
  v_deleted  boolean := coalesce((p_meta->>'deleted')::boolean, false);
  v_status   text := nullif(btrim(coalesce(p_meta->>'status', '')), '');
  v_pics     text[];
  v_supports text[];
  v_parts    text[] := '{}';
  v_head     text;
  v_full     text;
begin
  select array_agg(x)
    into v_pics
    from jsonb_array_elements_text(
      case when jsonb_typeof(p_meta->'pics') = 'array' then p_meta->'pics' else '[]'::jsonb end
    ) as x
   where nullif(btrim(x), '') is not null;

  select array_agg(x)
    into v_supports
    from jsonb_array_elements_text(
      case when jsonb_typeof(p_meta->'supports') = 'array' then p_meta->'supports' else '[]'::jsonb end
    ) as x
   where nullif(btrim(x), '') is not null;

  if coalesce(array_length(v_pics, 1), 0) > 0 then
    v_parts := array_append(v_parts, 'Tambah PIC: ' || array_to_string(v_pics, ', '));
  elsif coalesce((p_meta->>'pic_unnamed')::boolean, false) then
    v_parts := array_append(v_parts, 'Tambah PIC');
  end if;

  if coalesce(array_length(v_supports, 1), 0) > 0 then
    v_parts := array_append(v_parts, 'Tambah support: ' || array_to_string(v_supports, ', '));
  elsif coalesce((p_meta->>'support_unnamed')::boolean, false) then
    v_parts := array_append(v_parts, 'Tambah support');
  end if;

  if v_status is not null then
    -- Jika satu-satunya update adalah ubah status, pakai format singkat "Judul — Selesai".
    if not v_created and not v_deleted and coalesce(array_length(v_parts, 1), 0) = 0 then
      v_parts := array_append(v_parts, v_status);
    else
      v_parts := array_append(v_parts, 'Status: ' || v_status);
    end if;
  end if;

  if v_created then
    v_head := 'Tugas baru: ' || v_label;
    if v_deleted then
      v_parts := array_append(v_parts, 'Dihapus');
    end if;
  elsif v_deleted then
    if coalesce(array_length(v_parts, 1), 0) = 0 then
      v_head := 'Tugas dihapus: ' || v_label;
    else
      v_head := v_label;
      v_parts := array_append(v_parts, 'Dihapus');
    end if;
  else
    v_head := v_label;
  end if;

  if coalesce(array_length(v_parts, 1), 0) > 0 then
    v_full := v_head || ' — ' || array_to_string(v_parts, '; ');
  else
    v_full := v_head;
  end if;

  -- Batas lega 600 huruf agar daftar banyak PIC & support tidak terpotong;
  -- bagian judul sebelum " — " tetap diringkas otomatis oleh bot WA.
  return wa_clip(v_full, 600);
end $$;

revoke execute on function wa_build_task_title(jsonb) from public, anon, authenticated;

-- ---------- C. Trigger `wa_on_task_history` dengan penggabungan per tugas ----------
create or replace function wa_on_task_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_enabled        boolean;
  v_label          text;
  v_actor          text;
  v_person         text;
  v_role           text;
  v_status         text;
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

  -- Hanya tangani aksi penting yang sama dengan migrasi 095.
  if not (
    new.action in ('create', 'delete', 'add_person')
    or (new.action = 'update' and (new.changes ? 'status'))
  ) then
    return null;
  end if;

  -- Pastikan kanal WA divisi aktif dan punya ID grup (sama seperti wa_enqueue).
  select true
    into v_enabled
    from wa_channels c
   where c.dept_code = new.dept_code
     and c.enabled = true
     and nullif(btrim(coalesce(c.group_id, '')), '') is not null;

  if not coalesce(v_enabled, false) then
    return null;
  end if;

  v_label := coalesce(nullif(btrim(coalesce(new.task_code, '')), '') || ' ', '')
             || coalesce(new.task_title, 'Tugas');
  v_link := case
    when new.action = 'delete' or new.task_id is null then '/tugas?dept=' || new.dept_code
    else '/tugas?dept=' || new.dept_code || '&sprint=semua#task-' || new.task_id
  end;

  if new.actor is not null then
    select full_name into v_actor from employees where id = new.actor;
  end if;

  -- Cari baris pending yang sudah ada untuk tugas & divisi ini agar bisa digabung di tempat.
  if new.task_id is not null then
    select id, task_meta, actor_name, link
      into v_existing_id, v_existing_meta, v_existing_actor, v_existing_link
      from wa_outbox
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
    v_status := wa_task_status_label(new.changes->'status'->>1);
    v_meta := jsonb_set(v_meta, '{status}', to_jsonb(v_status), true);
  elsif new.action = 'add_person' then
    select nullif(btrim(full_name), '')
      into v_person
      from employees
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

  v_title := wa_build_task_title(v_meta);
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
    update wa_outbox
       set event_type = v_type,
           title      = v_title,
           actor_name = coalesce(v_existing_actor, v_actor),
           link       = case
                          when new.action = 'delete' then v_link
                          else coalesce(nullif(v_existing_link, ''), v_link)
                        end,
           task_meta  = v_meta
     where id = v_existing_id;
  else
    insert into wa_outbox (dept_code, module, event_type, title, actor_name, amount, note, link, task_id, task_meta)
    values (new.dept_code, 'tugas', v_type, v_title, v_actor, null, null, v_link, new.task_id, v_meta);
  end if;

  return null;
exception when others then
  raise warning 'wa_on_task_history gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_task_history() from public, anon, authenticated;

drop trigger if exists trg_wa_task_history on task_history;
create trigger trg_wa_task_history
after insert on task_history
for each row execute function wa_on_task_history();

-- ---------- D. Pemeriksaan ringan (tidak mengubah data) ----------
-- Harus menampilkan 2 contoh judul gabungan yang rapi untuk FA-67 & FA-68:
select
  wa_build_task_title(jsonb_build_object(
    'label', 'FA-67 Negosiasi skema bagi hasil lahan MSTP (Manajer MSTP UNDIP)',
    'created', true,
    'deleted', false,
    'pics', jsonb_build_array('Reza Siskana Lia'),
    'supports', jsonb_build_array('Rafi Niffari Athar', 'Roikhanatun Nafi''ah', 'Silviana AlyaniAzy'),
    'status', null
  )) as contoh_fa67,
  wa_build_task_title(jsonb_build_object(
    'label', 'FA-68 Penyusunan strategi & mekanisme penarikan (efektif Januari 2027)',
    'created', false,
    'deleted', false,
    'pics', jsonb_build_array('Farhah Diva', 'Reza Siskana Lia'),
    'supports', jsonb_build_array('Silviana AlyaniAzy', 'Yuliana'),
    'status', null
  )) as contoh_fa68;
