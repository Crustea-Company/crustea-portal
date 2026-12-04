-- 054: Ongkir, pembayar, dan nota kiriman hanya diisi pengelola pengiriman (temuan audit P-11, 4 Des 2026).
-- Jalankan sekali di Supabase SETELAH migrasi 036: SQL Editor > New query > tempel > Run.
-- Tidak menghapus atau mengubah data. Boleh dijalankan ulang.
--
-- Masalah: peminta pengiriman (karyawan mana pun) bisa mengubah ongkir, biaya tambahan, pembayar, yang menalangi,
-- dan link nota kirimannya sendiri lewat impor Excel atau langsung lewat API, juga setelah F&A menyetujui ongkir.
-- Di alur aplikasi, kolom-kolom ini diisi F&A saat menyetujui (ongkir) dan TechOps/F&A/admin/CEO saat menandai
-- Selesai (nota, pembayar, biaya akhir).
--
-- Perbaikan: untuk aplikasi/API, bila yang menyimpan BUKAN pengelola pengiriman (can_manage_shipments():
-- TechOps, F&A, admin, CEO), kolom shipping_cost, extra_cost, paid_by, payer_name, nota_url dikosongkan saat
-- kiriman dibuat dan dikembalikan ke nilai lama saat diubah. Ekspedisi, resi, dan link serah terima tetap boleh
-- diisi peminta (memang diisinya saat Booking / Dalam perjalanan / Diterima). Fungsi alur (change_shipment_stage),
-- SQL Editor, dan pengelola tidak terpengaruh.

create or replace function guard_shipment_money() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not coalesce(can_manage_shipments(), false) then
    if tg_op = 'INSERT' then
      new.shipping_cost := null;
      new.extra_cost := null;
      new.paid_by := null;
      new.payer_name := null;
      new.nota_url := null;
    else
      new.shipping_cost := old.shipping_cost;
      new.extra_cost := old.extra_cost;
      new.paid_by := old.paid_by;
      new.payer_name := old.payer_name;
      new.nota_url := old.nota_url;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_shipment_money_guard on shipments;
create trigger trg_shipment_money_guard
before insert or update on shipments
for each row execute function guard_shipment_money();
