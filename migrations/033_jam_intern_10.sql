-- Jam kerja mingguan: PKWTT 40, PKWT 20, Intern 10. Ekspektasi bulanan = x4.
-- Snapshot periode yang sudah dikunci TIDAK berubah (nilainya tersimpan di period_snapshots).
create or replace function weekly_hours(s emp_status) returns int
language sql immutable as $$
  select case s when 'PKWTT' then 40 when 'INTERN' then 10 else 20 end
$$;
