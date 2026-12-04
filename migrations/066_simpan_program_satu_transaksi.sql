-- 066: Simpan program + anggota dalam satu langkah; anggota yang gagal dikeluarkan tidak dilaporkan berhasil (audit S-5).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: form program (program/actions.ts saveProgram) menyimpan dalam tiga langkah terpisah: data program,
-- lalu simpan anggota (termasuk status ketua), lalu keluarkan anggota yang dihapus. Ketua (bukan pengatur
-- prioritas) yang melepas status ketuanya sendiri sekaligus mengeluarkan anggota: di langkah ketiga ia sudah
-- bukan ketua, aturan akses diam-diam tidak menghapus apa pun (0 baris, tanpa galat), dan layar bilang berhasil.
-- Bila satu langkah gagal, langkah sebelumnya sudah terlanjur tersimpan.
--
-- Perbaikan: RPC save_program(id atau null untuk baru, data program, anggota) dalam satu transaksi.
-- Security invoker: aturan akses programs/program_people (029) dan penjaga prioritas (059) tetap berlaku.
-- - Anggota yang dihapus dikeluarkan LEBIH DULU (selagi pemanggil masih ketua), baru anggota disimpan.
-- - Bila jumlah yang terhapus kurang dari yang seharusnya (ditolak aturan akses), semuanya dibatalkan
--   dengan galat 42501.
-- - Minimal satu ketua; satu baris per karyawan.
-- p_row = {name, description, priority, status, start_date, end_date}
-- p_people = [{employee_id, role, is_lead}]

create or replace function save_program(p_id uuid, p_row jsonb, p_people jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id       uuid := p_id;
  v_keep     uuid[];
  v_expected int;
  v_deleted  int;
begin
  if me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_people, '[]'::jsonb)) <> 'array' then
    raise exception 'Daftar anggota tidak valid.';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_people) x where (x ->> 'is_lead')::boolean) then
    raise exception 'Pilih minimal satu ketua/PIC utama program.';
  end if;
  v_keep := array(select distinct (x ->> 'employee_id')::uuid from jsonb_array_elements(p_people) x);

  if v_id is null then
    insert into programs (name, description, priority, status, start_date, end_date, sort)
    values (trim(p_row ->> 'name'), nullif(trim(coalesce(p_row ->> 'description', '')), ''),
            (p_row ->> 'priority')::int, p_row ->> 'status',
            nullif(p_row ->> 'start_date', '')::date, nullif(p_row ->> 'end_date', '')::date, 999)
    returning id into v_id;
  else
    update programs
       set name        = trim(p_row ->> 'name'),
           description = nullif(trim(coalesce(p_row ->> 'description', '')), ''),
           priority    = (p_row ->> 'priority')::int,
           status      = p_row ->> 'status',
           start_date  = nullif(p_row ->> 'start_date', '')::date,
           end_date    = nullif(p_row ->> 'end_date', '')::date
     where id = v_id;
    if not found then
      raise exception 'Anda tidak berhak mengubah program ini.' using errcode = '42501';
    end if;
  end if;

  -- Keluarkan anggota yang dihapus dulu, selagi pemanggil masih ketua.
  select count(*) into v_expected
    from program_people where program_id = v_id and employee_id <> all(v_keep);
  delete from program_people where program_id = v_id and employee_id <> all(v_keep);
  get diagnostics v_deleted = row_count;
  if v_deleted < v_expected then
    raise exception 'Anda tidak berhak mengeluarkan anggota program ini.' using errcode = '42501';
  end if;

  insert into program_people (program_id, employee_id, role, is_lead)
  select distinct on (x.employee_id) v_id, x.employee_id, x.role, x.is_lead
    from (select (e.value ->> 'employee_id')::uuid as employee_id,
                 nullif(trim(coalesce(e.value ->> 'role', '')), '') as role,
                 coalesce((e.value ->> 'is_lead')::boolean, false) as is_lead,
                 e.ordinality
            from jsonb_array_elements(p_people) with ordinality as e(value, ordinality)) x
   order by x.employee_id, x.ordinality desc
  on conflict (program_id, employee_id) do update
     set role = excluded.role, is_lead = excluded.is_lead;

  return v_id;
end $$;

revoke execute on function save_program(uuid, jsonb, jsonb) from public, anon;
grant execute on function save_program(uuid, jsonb, jsonb) to authenticated;
