-- =====================================================================
-- Migrasi 097: Sub-tugas (Checklist) pada modul Tugas (/tugas)
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run
-- =====================================================================

-- 1. Tambah kolom checklist pada tabel tasks (maks. 50 sub-tugas per tugas)
-- Format tiap elemen: { "id": "st-...", "text": "Langkah...", "done": false, "done_at": "2026-12-17" | null }
alter table tasks
  add column if not exists checklist jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tasks_checklist_is_array' and conrelid = 'tasks'::regclass
  ) then
    alter table tasks
      add constraint tasks_checklist_is_array
      check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 50);
  end if;
end $$;

-- 2. RPC simpan sub-tugas (security invoker agar aturan RLS update_tasks tetap berlaku:
--    hanya admin, CEO, head departemen tugas, atau PIC tugas yang boleh mengubah)
create or replace function save_task_checklist(
  p_task uuid,
  p_items jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_me uuid := me();
  v_clean jsonb := '[]'::jsonb;
  v_item jsonb;
  v_text text;
  v_id text;
  v_done boolean;
  v_done_at text;
  v_idx int := 0;
  v_saved jsonb;
begin
  if v_me is null then
    raise exception 'Sesi login tidak ditemukan.' using errcode = '42501';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Daftar sub-tugas tidak valid.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception 'Maksimal 50 sub-tugas per tugas.' using errcode = '22023';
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

    v_done := coalesce((v_item ->> 'done')::boolean, false);
    v_done_at := case
      when v_done and coalesce(v_item ->> 'done_at', '') ~ '^\d{4}-\d{2}-\d{2}$'
        then v_item ->> 'done_at'
      when v_done
        then to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD')
      else null
    end;

    v_clean := v_clean || jsonb_build_array(
      jsonb_build_object(
        'id', v_id,
        'text', v_text,
        'done', v_done,
        'done_at', v_done_at
      )
    );
  end loop;

  update tasks
  set checklist = v_clean,
      updated_by = v_me,
      updated_at = now()
  where id = p_task
  returning checklist into v_saved;

  if not found then
    raise exception 'Anda tidak berhak mengubah sub-tugas ini atau tugas tidak ditemukan.' using errcode = '42501';
  end if;

  return v_saved;
end;
$$;

revoke all on function save_task_checklist(uuid, jsonb) from public;
grant execute on function save_task_checklist(uuid, jsonb) to authenticated;

-- 3. Verifikasi ringan
select
  count(*) as total_tugas,
  count(*) filter (where jsonb_array_length(checklist) > 0) as punya_subtugas
from tasks;
