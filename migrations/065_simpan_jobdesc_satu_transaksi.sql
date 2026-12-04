-- 065: Simpan jobdesc dalam satu langkah: berhasil semua atau batal semua (audit S-4).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: tombol Simpan jobdesc (tanggung-jawab/actions.ts) menghapus semua uraian lama, lalu menulis yang
-- baru dalam permintaan terpisah. Bila penulisan gagal (koneksi putus, isian ditolak), uraian lama sudah
-- terhapus dan jobdesc karyawan itu hilang.
--
-- Perbaikan: RPC save_jobdesc(karyawan, daftar uraian) menjalankan hapus + tulis dalam satu transaksi.
-- Security invoker: berjalan dengan hak pemanggil, jadi aturan akses write_jobdesc (admin & CEO) tetap
-- berlaku; bila satu langkah ditolak, semuanya dibatalkan dan jobdesc lama tetap utuh.
-- p_items = [{"item": "...", "keywords": "..."}], urutan = urutan daftar; uraian kosong dilewati.

create or replace function save_jobdesc(p_employee uuid, p_items jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare
  v_count int;
begin
  if me() is null or my_role() not in ('admin', 'ceo') then
    raise exception 'Hanya admin dan CEO yang bisa mengubah jobdesc.' using errcode = '42501';
  end if;
  if not exists (select 1 from employees where id = p_employee) then
    raise exception 'Karyawan tidak ditemukan.';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception 'Daftar jobdesc tidak valid.';
  end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 100 then
    raise exception 'Jobdesc maksimal 100 baris.';
  end if;

  delete from employee_jobdesc where employee_id = p_employee;

  insert into employee_jobdesc (employee_id, item, keywords, sort)
  select p_employee, trim(x.value ->> 'item'), nullif(trim(coalesce(x.value ->> 'keywords', '')), ''),
         row_number() over (order by x.ordinality)
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as x(value, ordinality)
   where trim(coalesce(x.value ->> 'item', '')) <> '';
  get diagnostics v_count = row_count;

  return v_count;
end $$;

revoke execute on function save_jobdesc(uuid, jsonb) from public, anon;
grant execute on function save_jobdesc(uuid, jsonb) to authenticated;
