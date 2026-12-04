-- 061: Karyawan nonaktif (sudah keluar) tidak menerima notifikasi baru (audit P-20).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: notifikasi dibuat di lebih dari seratus tempat (notify_people, trigger tugas/pengajuan/acara, dll.)
-- tanpa memeriksa apakah penerimanya masih aktif. Karyawan yang sudah keluar tetapi masih tercatat sebagai
-- PIC/peserta tetap mendapat notifikasi, dan penjadwal mengirimnya ke HP mereka (judul tugas, nomor
-- pengajuan, undangan acara). Pengingat waktu (sync_notifications_for) sudah melewati karyawan nonaktif.
--
-- Perbaikan: satu trigger BEFORE INSERT di notifications membuang baris untuk penerima yang tidak aktif,
-- jadi semua pembuat notifikasi (lama dan baru) ikut. Penjadwal (api/cron/notifikasi) juga tidak mengirim
-- ke perangkat karyawan nonaktif untuk notifikasi yang sudah terlanjur ada.
-- - Baris dibuang diam-diam (return null): "insert ... on conflict do nothing" dan hitungan row_count tetap
--   berjalan seperti biasa, tidak ada pesan galat.
-- - Security definer: pembacaan employees tidak terhalang aturan akses pemanggil.
-- - Notifikasi lama milik karyawan nonaktif tidak dihapus. Perangkat (push_subscriptions) juga tidak dihapus:
--   bila karyawan diaktifkan lagi, notifikasi berjalan lagi.
-- Akhir file = jumlah notifikasi lama milik karyawan nonaktif yang belum dibaca (hanya informasi).

create or replace function skip_inactive_notification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from employees where id = new.employee_id and is_active) then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists trg_notification_active_only on notifications;
create trigger trg_notification_active_only
  before insert on notifications
  for each row execute function skip_inactive_notification();

-- Pemeriksaan (hanya membaca): notifikasi milik karyawan nonaktif yang belum dibaca.
-- Tidak perlu tindakan: tidak akan dikirim ke perangkat (penjadwal menandainya terlewati).
select e.full_name as karyawan, e.left_at as tanggal_keluar, count(*) as notifikasi_belum_dibaca
  from notifications n
  join employees e on e.id = n.employee_id
 where not e.is_active and n.read_at is null
 group by e.full_name, e.left_at
 order by e.full_name;
