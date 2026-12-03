-- 048: Simpan tugas + PIC/support dalam satu langkah: berhasil semua atau batal semua (temuan audit P-3, 4 Des 2026).
-- Jalankan sekali di Supabase SETELAH migrasi 047: SQL Editor > New query > tempel > Run.
-- Tidak menghapus atau mengubah data, dan tidak mengubah siapa boleh mengubah apa.
--
-- Masalah: form Tambah/Ubah tugas, impor Excel, dan ubah massal menyimpan dalam beberapa langkah terpisah
-- (data tugas, lalu tambah PIC/support, lalu lepas yang dihapus; ubah massal: kolom, lalu Tambah PIC).
-- Kalau satu langkah gagal, langkah sebelumnya sudah tersimpan tetapi layar menampilkan "gagal",
-- sehingga pengguna mengira tidak ada yang berubah.
--
-- Perbaikan: dua fungsi yang menjalankan semua langkah dalam satu transaksi. Keduanya "security invoker":
-- berjalan dengan hak pengguna yang memanggil, jadi aturan akses (RLS) tugas dan PIC/support tetap berlaku
-- persis seperti sebelumnya. Bila satu langkah ditolak atau gagal, seluruh perubahan dibatalkan.
--   save_task(id tugas atau null untuk baru, data tugas, PIC, support) -> id tugas
--   bulk_update_tasks(daftar tugas, kolom yang diubah, PIC tambahan) -> id tugas yang diubah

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
  -- Orang yang sudah PIC tidak dicatat lagi sebagai support.
  v_supports := array(select distinct e from unnest(coalesce(p_supports, '{}')) e
                       where e is not null and e <> all(v_pics));

  if v_id is null then
    insert into tasks (dept_code, title, workstream, output, status, start_date, deadline,
                       is_priority, sprint_id, program_id, notes)
    values (p_row->>'dept_code', p_row->>'title', p_row->>'workstream', p_row->>'output',
            coalesce((p_row->>'status')::task_status, 'not_started'),
            (p_row->>'start_date')::date, (p_row->>'deadline')::date,
            coalesce((p_row->>'is_priority')::boolean, false),
            (p_row->>'sprint_id')::int, (p_row->>'program_id')::uuid, p_row->>'notes')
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
      notes       = p_row->>'notes'
    where id = v_id;
    -- Aturan update_tasks menyaring tugas yang tidak boleh diubah: tidak ada baris = tidak berhak.
    if not found then raise exception 'Anda tidak berhak mengubah tugas ini.' using errcode = '42501'; end if;
  end if;

  -- Tambah dulu, baru lepas: PIC yang mengganti dirinya sendiri masih berhak saat menambah penggantinya.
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

-- Ubah massal: kolom yang ada di p_fields saja yang diubah (status, sprint_id (null = tanpa sprint),
-- deadline, is_priority), lalu Tambah PIC lewat delegate_tasks (047). Tugas yang tidak boleh diubah dilewati.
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
        is_priority = case when v_fields ? 'is_priority' then (v_fields->>'is_priority')::boolean else is_priority end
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
