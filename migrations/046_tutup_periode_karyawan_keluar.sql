-- 046: Tutup periode tetap membuat snapshot untuk karyawan yang keluar di periode itu (temuan audit K-2, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- Masalah: close_period (migrasi 002) hanya membuat snapshot untuk karyawan yang AKTIF saat tombol
-- "Tutup periode" ditekan. Karyawan yang keluar 15 Nov dan dinonaktifkan sebelum periode Nov ditutup
-- tidak punya snapshot, jadi gaji terakhirnya hilang dari Rekap gaji dan slip-nya tidak bisa terbit.
--
-- Perbaikan: snapshot juga dibuat untuk karyawan wajib ATS yang sudah nonaktif bila
--   (a) tanggal keluarnya (left_at) jatuh di periode ini atau sesudahnya, atau
--   (b) ia punya log kerja di periode ini.
-- Aturan lain tidak berubah: snapshot yang sudah ada tidak dihitung ulang (on conflict do nothing).
--
-- Untuk periode yang SUDAH ditutup dan ada karyawan keluar yang tertinggal: Admin > Buka ulang periode,
-- lalu Tutup lagi. Snapshot lama tetap dipakai apa adanya; hanya yang belum punya yang dibuatkan.

create or replace function close_period(p_month date, p_reason text default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_end      date := (p_month + interval '27 days')::date;   -- tanggal 28
  v_new      int;
  v_existing int;
begin
  if my_role() is distinct from 'admin' then
    raise exception 'Hanya admin yang boleh melakukan ini.';
  end if;
  if extract(day from p_month) <> 1 then
    raise exception 'Periode tidak valid.';
  end if;
  if v_end >= (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Periode ini belum berakhir (berakhir %).', to_char(v_end, 'DD-MM-YYYY');
  end if;
  if is_period_locked(p_month) then
    raise exception 'Periode ini sudah ditutup.';
  end if;

  insert into periods (period_month) values (p_month) on conflict do nothing;
  select count(*) into v_existing from period_snapshots where period_month = p_month;

  insert into period_snapshots
    (employee_id, period_month, emp_status, total_hours, expected_hours, achievement, source)
  select e.id, p_month, e.emp_status,
         round(coalesce(sum(w.minutes), 0) / 60.0, 2),
         weekly_hours(e.emp_status) * 4,
         round(coalesce(sum(w.minutes), 0) / 60.0 / (weekly_hours(e.emp_status) * 4), 6),
         'app'
    from employees e
    left join work_logs w
      on w.employee_id = e.id and w.period_month = p_month and not w.is_correction
   where e.ats_required
     and (e.is_active                                            -- masih bekerja
          or (e.left_at is not null and period_of(e.left_at) >= p_month)   -- keluar di periode ini / sesudahnya
          or exists (select 1 from work_logs x                   -- tanggal keluar kosong, tetapi bekerja di periode ini
                      where x.employee_id = e.id and x.period_month = p_month))
   group by e.id, e.emp_status
  on conflict (employee_id, period_month) do nothing;
  get diagnostics v_new = row_count;

  update periods set locked_at = now(), locked_by = me() where period_month = p_month;

  insert into audit_log (table_name, row_id, action, old_data, new_data, actor, reason)
  values ('periods', p_month::text,
          case when v_existing > 0 then 'relock' else 'lock' end,
          null,
          jsonb_build_object('snapshot_baru', v_new, 'snapshot_lama_dipertahankan', v_existing),
          me(), nullif(trim(coalesce(p_reason, '')), ''));

  return v_new;
end $$;

-- Cek (opsional, hanya membaca): karyawan nonaktif wajib ATS yang belum punya snapshot di periode yang sudah ditutup.
-- select p.period_month, e.full_name, e.left_at
--   from periods p
--   join employees e on e.ats_required and not e.is_active
--  where p.locked_at is not null
--    and not exists (select 1 from period_snapshots s where s.employee_id = e.id and s.period_month = p.period_month)
--    and ((e.left_at is not null and period_of(e.left_at) >= p.period_month)
--         or exists (select 1 from work_logs w where w.employee_id = e.id and w.period_month = p.period_month))
--  order by p.period_month, e.full_name;
