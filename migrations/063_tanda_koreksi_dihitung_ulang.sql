-- 063: Tanda "Koreksi" pada log kerja dihitung ulang saat log pindah periode (audit S-2).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah (pemicu set_work_log_period dari schema.sql):
--   A. is_correction hanya bisa dinyalakan, tidak pernah dimatikan. Log yang tanggalnya dipindah admin dari
--      periode tertutup ke periode terbuka tetap "Koreksi"; saat periode itu ditutup, close_period melewati
--      log bertanda koreksi, jadi jamnya hilang dari ketercapaian (dasar gaji).
--   B. Log yang dicatat/dipindah ke periode yang sedang DIBUKA ULANG tidak bertanda koreksi. Saat dikunci
--      ulang, snapshot lama dipakai apa adanya, jadi log itu tidak masuk snapshot dan juga tidak muncul
--      sebagai koreksi (Rekap gaji, label di Log Kerja): tidak terhitung di mana pun.
--
-- Perbaikan: saat log dibuat atau pindah periode, is_correction = periodenya terkunci ATAU karyawan itu
-- sudah punya snapshot di periode tersebut (nilainya sudah dikunci, walau periodenya sedang dibuka ulang).
-- - Log yang diubah tanpa pindah periode: tanda tidak berubah (log yang sudah masuk snapshot tetap bukan
--   koreksi; perubahannya tercatat di audit_log).
-- - Security definer: pembacaan period_snapshots tidak terhalang aturan akses pemanggil.
-- - Trigger trg_work_log_period tidak perlu dibuat ulang (tetap "before insert or update of log_date").
-- - Data lama tidak diubah. Akhir file = dua pemeriksaan (hanya membaca).

create or replace function set_work_log_period() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.period_month := period_of(new.log_date);
  if tg_op = 'INSERT' or new.period_month is distinct from old.period_month then
    new.is_correction :=
      exists (select 1 from periods p
               where p.period_month = new.period_month and p.locked_at is not null)
      or exists (select 1 from period_snapshots s
                  where s.employee_id = new.employee_id and s.period_month = new.period_month);
  end if;
  return new;
end $$;

-- Pemeriksaan A (hanya membaca): log bertanda koreksi di periode yang TERBUKA dan karyawannya belum punya
-- snapshot. Menurut aturan baru seharusnya bukan koreksi; bila periode itu ditutup, jamnya tidak terhitung.
select 'A: koreksi seharusnya tidak' as jenis, e.full_name as karyawan, w.period_month as periode,
       w.log_date as tanggal, w.minutes as menit, w.activity as aktivitas, w.id
  from work_logs w
  join employees e on e.id = w.employee_id
 where w.is_correction
   and not exists (select 1 from periods p where p.period_month = w.period_month and p.locked_at is not null)
   and not exists (select 1 from period_snapshots s
                    where s.employee_id = w.employee_id and s.period_month = w.period_month)
union all
-- Pemeriksaan B (hanya membaca): log BUKAN koreksi yang dicatat setelah snapshot karyawan itu dibuat,
-- jadi tidak termasuk di snapshot (biasanya dicatat saat periode dibuka ulang).
select 'B: tidak masuk snapshot, belum koreksi', e.full_name, w.period_month,
       w.log_date, w.minutes, w.activity, w.id
  from work_logs w
  join employees e on e.id = w.employee_id
  join period_snapshots s on s.employee_id = w.employee_id and s.period_month = w.period_month
 where not w.is_correction
   and w.created_at > s.locked_at
 order by 1, 3, 2, 4;
