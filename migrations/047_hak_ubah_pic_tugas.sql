-- 047: Hak menambah/melepas PIC & support tugas disamakan dengan hak mengubah tugas (temuan audit P-2, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data.
--
-- Masalah: aturan write_task_people (migrasi 018) mengizinkan SEMUA karyawan sebuah departemen
-- menambah/melepas PIC di tugas mana pun milik departemennya. Lewat API (atau "Tambah PIC" di ubah massal),
-- staf bisa menjadikan dirinya PIC tugas orang lain, lalu otomatis boleh mengubah tugas itu.
-- Jalur "Tambah PIC" di ubah massal juga tidak memeriksa hak dan tidak mengirim notifikasi delegasi.
--
-- Perbaikan:
--   1. can_edit_task(tugas): admin/CEO, head departemen tugas, atau PIC tugas itu
--      (sama dengan aturan update_tasks dan canEditTask di aplikasi).
--   2. PIC/support hanya boleh ditambah/dilepas oleh yang boleh mengubah tugasnya.
--      Pengecualian: pembuat tugas baru boleh mengisi PIC/support pertama kali (tugas belum punya
--      PIC/support sama sekali), karena form Tambah menyimpan tugas dulu, baru orangnya.
--   3. RPC delegate_tasks(daftar tugas, karyawan) untuk "Tambah PIC" di ubah massal: hak diperiksa per tugas,
--      karyawan harus aktif, dan PIC baru menerima notifikasi delegasi (sama dengan delegate_task satuan).
--      Mengembalikan id tugas yang benar-benar bertambah PIC-nya.
--
-- Akibat bagi pengguna: tidak ada yang berubah untuk admin, CEO, head, dan PIC. Staf yang bukan PIC
-- tidak bisa lagi mengubah PIC tugas lain di departemennya (di aplikasi memang tidak pernah bisa).
-- Bonus: PIC dari departemen lain kini bisa mengubah PIC/support tugas yang ia pegang
-- (sebelumnya data tugas tersimpan, lalu muncul pesan gagal; bagian dari P-3).

create or replace function can_edit_task(p_task_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (select my_role()) in ('admin', 'ceo')
      or ((select my_role()) = 'head' and task_dept(p_task_id) = (select my_dept()))
      or is_task_pic(p_task_id)
$$;

-- Tugas baru buatan saya yang belum punya PIC/support sama sekali (pengisian pertama dari form Tambah / impor Excel).
create or replace function is_new_task_by_me(p_task_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from task_people where task_id = p_task_id)
     and exists (select 1 from task_history
                  where task_id = p_task_id and action = 'create' and actor = me())
$$;

revoke execute on function can_edit_task(uuid) from public, anon;
revoke execute on function is_new_task_by_me(uuid) from public, anon;
grant execute on function can_edit_task(uuid) to authenticated;
grant execute on function is_new_task_by_me(uuid) to authenticated;

-- Aturan lama satu untuk semua (for all) dipecah: tambah, ubah, lepas. Aman bila Run ditekan dua kali.
drop policy if exists write_task_people on task_people;
drop policy if exists insert_task_people on task_people;
drop policy if exists update_task_people on task_people;
drop policy if exists delete_task_people on task_people;

create policy insert_task_people on task_people for insert
  with check (can_edit_task(task_id) or is_new_task_by_me(task_id));

create policy update_task_people on task_people for update
  using (can_edit_task(task_id))
  with check (can_edit_task(task_id));

create policy delete_task_people on task_people for delete
  using (can_edit_task(task_id));

-- Tambah satu orang sebagai PIC di banyak tugas sekaligus (ubah massal).
-- Tugas yang tidak boleh diubah, tidak ada, atau orangnya sudah PIC dilewati tanpa error.
create or replace function delegate_tasks(p_tasks uuid[], p_employee uuid) returns setof uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := me();
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  if coalesce(array_length(p_tasks, 1), 0) > 500 then
    raise exception 'Terlalu banyak tugas sekaligus (maks. 500).';
  end if;
  if not exists (select 1 from employees where id = p_employee and is_active) then
    raise exception 'Karyawan tidak ditemukan atau sudah nonaktif.';
  end if;

  return query
  with target as (
    select t.id, t.title
      from tasks t
     where t.id = any(p_tasks)
       and can_edit_task(t.id)
       and not exists (select 1 from task_people tp
                        where tp.task_id = t.id and tp.employee_id = p_employee and tp.role = 'pic')
  ), added as (
    insert into task_people (task_id, employee_id, role)
    select id, p_employee, 'pic' from target
    on conflict do nothing
    returning task_id
  ), notified as (
    insert into notifications (employee_id, kind, task_id, title, actor_id)
    select p_employee, 'delegation', t.id, t.title, v_me
      from target t
     where p_employee <> v_me and t.id in (select task_id from added)
  )
  select task_id from added;
end $$;

revoke execute on function delegate_tasks(uuid[], uuid) from public, anon;
grant execute on function delegate_tasks(uuid[], uuid) to authenticated;
