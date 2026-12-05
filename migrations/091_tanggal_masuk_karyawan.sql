-- 091: Tanggal masuk karyawan (temuan audit P-1, 5 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- Masalah: karyawan yang baru masuk bulan ini muncul di Rekap gaji SEMUA periode lama (gaji penuh untuk yang
-- tidak wajib ATS, "belum dihitung" untuk yang wajib ATS) dan slip-nya ikut terbit di periode itu.
--
-- Perbaikan:
--   1. Kolom baru employees.joined_at (tanggal masuk kerja). Kosong = karyawan lama (dianggap sejak awal),
--      jadi data lama tidak berubah. Diisi admin di Admin > Karyawan (wajib untuk karyawan baru).
--   2. close_period (salinan 046 + satu baris [091]): tidak membuat snapshot untuk karyawan yang tanggal
--      masuknya jatuh di periode sesudahnya.
--   Rekap gaji memakai aturan yang sama (onPayroll di src/lib/payroll.ts).

alter table employees add column if not exists joined_at date;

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
     and (e.joined_at is null or period_of(e.joined_at) <= p_month)   -- [091] sudah masuk kerja di periode ini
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

-- Cek (opsional, hanya membaca): karyawan aktif tanpa tanggal masuk. Isi tanggalnya di Admin > Karyawan
-- untuk yang masuk setelah Juli 2026 (periode gaji pertama di aplikasi).
-- select full_name, emp_status from employees where is_active and joined_at is null order by full_name;
