-- 062: Mengubah/menghapus log kerja milik orang lain wajib alasan (audit S-1).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: aturan akses admin_update_logs / admin_delete_logs (migrasi 002) membolehkan admin mengubah atau
-- menghapus log siapa pun langsung dari aplikasi/API. Pencatat audit (audit_work_log_change) mewajibkan alasan
-- hanya untuk periode yang sudah ditutup, jadi log orang lain di periode terbuka bisa dihapus lewat tombol
-- hapus biasa (deleteWorkLog) tanpa alasan. Aturan bisnis: log orang lain hanya boleh diubah/dihapus admin,
-- wajib alasan, tercatat di audit_log.
--
-- Perbaikan: fungsi audit_work_log_change = salinan 002 + satu syarat [062]: perubahan log milik orang lain
-- yang datang dari aplikasi/API (auth.jwt() ->> 'role' authenticated/anon) ditolak bila tanpa alasan.
-- - admin_update_work_log / admin_delete_work_log (tombol koreksi admin) sudah mengisi alasan: tetap jalan.
-- - Karyawan mengubah/menghapus log sendiri di periode terbuka: tidak berubah (tanpa alasan).
-- - SQL Editor/impor (tanpa JWT): tidak berubah (alasan tetap wajib hanya untuk periode tertutup).
-- - Fungsi ini security definer, jadi pemeriksaan memakai auth.jwt() ->> 'role', bukan current_user.
-- Trigger trg_work_log_audit tidak perlu dibuat ulang (tetap memanggil fungsi ini).

create or replace function audit_work_log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(current_setting('app.change_reason', true), '');
  v_locked boolean;
  v_other  boolean := old.employee_id is distinct from me();
begin
  v_locked := is_period_locked(old.period_month)
              or (tg_op = 'UPDATE' and is_period_locked(new.period_month));

  if v_locked and v_reason is null then
    raise exception 'Perubahan log di periode yang sudah ditutup wajib disertai alasan.';
  end if;

  -- [062] Log milik orang lain dari aplikasi/API: hanya lewat koreksi admin (wajib alasan).
  if v_other and v_reason is null
     and coalesce(auth.jwt() ->> 'role', '') in ('authenticated', 'anon') then
    raise exception 'Log milik orang lain hanya bisa diubah/dihapus lewat koreksi admin (wajib alasan).'
      using errcode = '42501';
  end if;

  if v_locked or v_other then
    insert into audit_log (table_name, row_id, action, old_data, new_data, actor, reason)
    values ('work_logs', old.id::text, lower(tg_op), to_jsonb(old),
            case when tg_op = 'UPDATE' then to_jsonb(new) end, me(), v_reason);
  end if;

  return null;
end $$;

-- Pemeriksaan (hanya membaca): perubahan log milik orang lain yang sudah terlanjur tercatat tanpa alasan.
-- Tidak perlu tindakan bila kosong; bila ada, cek isinya (data lama ada di kolom old_data).
select a.at as waktu, pelaku.full_name as pelaku, a.action as aksi,
       pemilik.full_name as pemilik_log, a.old_data ->> 'log_date' as tanggal_log,
       a.old_data ->> 'activity' as aktivitas, a.old_data ->> 'minutes' as menit
  from audit_log a
  left join employees pelaku  on pelaku.id = a.actor
  left join employees pemilik on pemilik.id = (a.old_data ->> 'employee_id')::uuid
 where a.table_name = 'work_logs'
   and a.reason is null
   and a.actor is distinct from (a.old_data ->> 'employee_id')::uuid
 order by a.at desc;
