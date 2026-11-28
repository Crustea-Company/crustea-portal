-- 038: Gaji bulanan karyawan untuk "Estimasi gaji" di halaman Log Kerja.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak mengubah data lain.
--
-- - Tabel terpisah dari `employees`, karena `employees` bisa dibaca semua karyawan.
-- - Baca: hanya pemilik gaji itu sendiri dan admin. CEO/head/staf lain TIDAK bisa membaca gaji orang lain.
-- - Isi/ubah/hapus: hanya admin (Admin > Gaji).
-- - Estimasi dihitung di aplikasi: gaji x min(100%, ketercapaian ATS periode berjalan). Tidak ada lembur.

create table employee_salaries (
  employee_id    uuid primary key references employees on delete cascade,
  monthly_salary bigint not null check (monthly_salary > 0),
  updated_by     uuid references employees default me(),
  updated_at     timestamptz not null default now()
);

alter table employee_salaries enable row level security;

create policy read_own_salary on employee_salaries for select
  using (employee_id = (select me()) or (select my_role()) = 'admin');
create policy admin_write_salary on employee_salaries for all
  using ((select my_role()) = 'admin')
  with check ((select my_role()) = 'admin');
