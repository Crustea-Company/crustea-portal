-- 039: Potongan/tambahan gaji per periode dan slip gaji.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak mengubah data lain.
--
-- payroll_adjustments: potongan (BPJS, PPh 21, kasbon, denda, ...) dan tambahan (tunjangan, bonus, ...)
--   per karyawan per periode ATS. Diisi admin di Admin > Rekap gaji. Hanya admin yang bisa membaca/mengubah.
-- payroll_slips: slip yang sudah DITERBITKAN admin. Isinya salinan beku (gaji, ketercapaian, potongan,
--   tambahan, gaji bersih) saat diterbitkan, jadi tidak ikut berubah bila gaji/potongan diubah kemudian.
--   Dibaca pemilik slip (Log Kerja) dan admin; ditulis hanya admin. Terbitkan ulang = menimpa slip.

create table payroll_adjustments (
  id           bigserial primary key,
  employee_id  uuid not null references employees on delete cascade,
  period_month date not null references periods,
  kind         text not null check (kind in ('deduction', 'addition')),
  label        text not null check (length(trim(label)) between 1 and 80),
  amount       bigint not null check (amount > 0),
  note         text check (length(note) <= 300),
  created_by   uuid references employees default me(),
  created_at   timestamptz not null default now()
);
create index payroll_adjustments_period on payroll_adjustments (period_month, employee_id);

alter table payroll_adjustments enable row level security;
create policy admin_payroll_adjustments on payroll_adjustments for all
  using ((select my_role()) = 'admin')
  with check ((select my_role()) = 'admin');

create table payroll_slips (
  employee_id  uuid not null references employees on delete cascade,
  period_month date not null references periods,
  data         jsonb not null,
  net          bigint not null,
  published_by uuid references employees default me(),
  published_at timestamptz not null default now(),
  primary key (employee_id, period_month)
);

alter table payroll_slips enable row level security;
create policy read_own_slip on payroll_slips for select
  using (employee_id = (select me()) or (select my_role()) = 'admin');
create policy admin_write_slip on payroll_slips for all
  using ((select my_role()) = 'admin')
  with check ((select my_role()) = 'admin');
