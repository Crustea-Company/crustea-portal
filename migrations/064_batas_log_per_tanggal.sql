-- 064: Log kerja maks. 24 jam per tanggal dan tidak boleh bertanggal masa depan (audit S-3).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: tidak ada batas menit per hari (mis. "99 jam" di satu tanggal langsung = ketercapaian/gaji penuh),
-- dan larangan tanggal masa depan hanya dicek di aplikasi; lewat API keduanya bisa dilewati.
-- Keputusan Athar 4 Des 2026: total semua log satu karyawan di satu tanggal maks. 24 jam (1.440 menit).
--
-- Perbaikan: trigger trg_work_log_limits (BEFORE INSERT / UPDATE tanggal, menit, karyawan) untuk permintaan
-- dari aplikasi/API (auth.jwt() ->> 'role' authenticated/anon), termasuk koreksi admin:
-- - log_date setelah hari ini (WIB) ditolak;
-- - total menit karyawan itu di tanggal itu (log lain + log ini, termasuk log koreksi) > 1.440 ditolak.
-- Kode galat 23514 (bukan 42501, yang di aplikasi berarti "periode sudah ditutup").
-- Kunci per karyawan+tanggal (pg_advisory_xact_lock) supaya dua simpan bersamaan tidak sama-sama lolos.
-- Security definer: penjumlahan membaca semua log karyawan itu tanpa terhalang aturan akses pemanggil.
-- SQL Editor/impor (tanpa JWT) tidak terpengaruh. Aturan yang sama di aplikasi: src/lib/work-log-form.ts.
-- Data lama tidak diubah. Akhir file = tanggal yang totalnya sudah lebih dari 24 jam (hanya membaca).

create or replace function check_work_log_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_total int;
begin
  if coalesce(auth.jwt() ->> 'role', '') not in ('authenticated', 'anon') then
    return new;
  end if;

  if new.log_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal log tidak boleh di masa depan.' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.employee_id::text || '|' || new.log_date::text, 64));

  select coalesce(sum(minutes), 0) + new.minutes into v_total
    from work_logs
   where employee_id = new.employee_id
     and log_date = new.log_date
     and id is distinct from new.id;

  if v_total > 1440 then
    raise exception 'Total log kerja tanggal % menjadi % jam % menit. Maksimal 24 jam per tanggal.',
      to_char(new.log_date, 'DD-MM-YYYY'), v_total / 60, v_total % 60
      using errcode = '23514';
  end if;

  return new;
end $$;

drop trigger if exists trg_work_log_limits on work_logs;
create trigger trg_work_log_limits
  before insert or update of log_date, minutes, employee_id on work_logs
  for each row execute function check_work_log_limits();

-- Pemeriksaan (hanya membaca): tanggal yang total lognya sudah lebih dari 24 jam, atau log bertanggal masa depan.
-- Log lama tidak ditolak, tetapi mengubah tanggal/menitnya nanti harus memenuhi batas.
select e.full_name as karyawan, w.log_date as tanggal, sum(w.minutes) as total_menit,
       round(sum(w.minutes) / 60.0, 1) as total_jam, count(*) as jumlah_log,
       case when w.log_date > (now() at time zone 'Asia/Jakarta')::date then 'masa depan' else 'lebih dari 24 jam' end as masalah
  from work_logs w
  join employees e on e.id = w.employee_id
 group by e.full_name, w.log_date
having sum(w.minutes) > 1440 or w.log_date > (now() at time zone 'Asia/Jakarta')::date
 order by w.log_date desc, e.full_name;
