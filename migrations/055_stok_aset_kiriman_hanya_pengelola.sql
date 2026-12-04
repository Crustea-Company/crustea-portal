-- 055: Hanya TechOps / F&A / admin yang bisa membuat kiriman memotong stok atau memindahkan aset (temuan audit P-12, 4 Des 2026).
-- Jalankan sekali di Supabase SETELAH migrasi 037: SQL Editor > New query > tempel > Run.
-- Tidak menghapus atau mengubah data. Boleh dijalankan ulang. Baris terakhir = pemeriksaan (hanya membaca).
--
-- Masalah: stok dan aset hanya boleh diubah TechOps, F&A, dan admin (aturan stock_moves & assets, migrasi 012).
-- Tetapi karyawan mana pun bisa membuat kiriman sendiri dengan alat bertanda "Kurangi stok saat dikirim" atau
-- tertaut ke aset Crustea, lalu menggerakkan tahapnya sendiri: saat Dalam perjalanan stok terpotong, dan saat
-- Diterima lokasi & pemegang aset berpindah. Dua efek itu dijalankan fungsi database atas nama sistem.
--
-- Perbaikan: dari aplikasi/API, bila penyimpan BUKAN TechOps/F&A/admin (is_techops() or is_request_reviewer()):
--   - alat tidak bisa diberi tanda "Kurangi stok" (atau, bila sudah ditandai pengelola, diganti barang stok /
--     jumlahnya), dan
--   - alat tidak bisa ditautkan ke aset Crustea (atau diganti asetnya).
-- Melepas tanda / tautan dan menghapus baris tetap boleh (itu mengurangi efek, bukan menambah). Tautan barang stok
-- tanpa tanda potong (mis. dari lead penjualan) tetap boleh: tidak mengubah stok. Peminta tetap bisa menggerakkan
-- tahap; efeknya hanya berjalan untuk tanda/tautan yang dipasang pengelola.

create or replace function can_move_stock_assets() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_techops() or is_request_reviewer(), false)
$$;
revoke execute on function can_move_stock_assets() from public, anon;
grant execute on function can_move_stock_assets() to authenticated;

create or replace function guard_shipment_item_effects() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') or can_move_stock_assets() then
    return new;
  end if;
  if new.deduct_stock and (tg_op = 'INSERT' or not old.deduct_stock or new.stock_item_id is distinct from old.stock_item_id
                           or new.qty is distinct from old.qty) then
    raise exception 'Alat "%": tanda "Kurangi stok saat dikirim" dan jumlahnya hanya bisa diatur TechOps atau F&A. Simpan tanpa tanda itu, lalu minta TechOps/F&A mengaturnya di halaman Ubah pengiriman.',
      new.name using errcode = '42501';
  end if;
  if new.asset_id is not null and (tg_op = 'INSERT' or new.asset_id is distinct from old.asset_id) then
    raise exception 'Alat "%": tautan ke aset Crustea hanya bisa diatur TechOps atau F&A (lokasi & pemegang aset ikut pindah saat diterima). Pilih sumber "lainnya", lalu minta TechOps/F&A menautkan asetnya.',
      new.name using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_shipment_item_effect_guard on shipment_items;
create trigger trg_shipment_item_effect_guard
before insert or update on shipment_items
for each row execute function guard_shipment_item_effects();

-- Pemeriksaan: kiriman yang efeknya BELUM berjalan, diminta oleh karyawan di luar TechOps/F&A/admin, dan memuat alat
-- bertanda potong stok atau tertaut aset. Tinjau satu per satu (TechOps/F&A): biarkan bila memang benar,
-- atau lepas tandanya di halaman Ubah pengiriman. Hasil kosong ("No rows returned") = tidak ada yang perlu ditinjau.
select s.number as kiriman, s.stage as tahap, e.full_name as peminta, i.name as alat,
       case when i.deduct_stock then 'potong stok' else 'pindah aset' end as efek
  from shipments s
  join shipment_items i on i.shipment_id = s.id
  left join employees e on e.id = s.requested_by
 where s.stage not in ('done', 'cancelled')
   and ((i.deduct_stock and i.stock_move_id is null and s.lead_id is null and s.stage not in ('in_transit', 'received'))
        or (i.asset_id is not null and s.stage <> 'received'))
   and not coalesce(e.dept_code in ('TO', 'FA') or e.app_role = 'admin', false)
 order by s.number, i.sort;
