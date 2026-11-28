-- 037: Pengiriman alat <-> Stok.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- - Baris alat bisa ditautkan ke barang stok (shipment_items.stock_item_id).
-- - Tanda "Kurangi stok saat dikirim" (deduct_stock): untuk barang yang benar-benar keluar dari perusahaan tanpa
--   penjualan (sampel, hibah, ganti unit). Stok berkurang SEKALI saat kiriman masuk tahap Dalam perjalanan;
--   mutasinya tercatat di Stok dengan nomor K-… (stock_moves.shipment_id).
-- - Kiriman yang tertaut ke lead penjualan TIDAK pernah mengurangi stok (sudah dikurangi saat Work order).

alter table shipment_items add column if not exists stock_item_id uuid references stock_items on delete set null;
alter table shipment_items add column if not exists deduct_stock boolean not null default false;
alter table shipment_items add column if not exists stock_move_id bigint references stock_moves on delete set null;
alter table shipment_items add constraint shipment_items_one_source check (asset_id is null or stock_item_id is null);
alter table shipment_items add constraint shipment_items_deduct_needs_stock check (not deduct_stock or stock_item_id is not null);

alter table stock_moves add column if not exists shipment_id uuid references shipments on delete set null;
create index if not exists stock_moves_shipment_idx on stock_moves (shipment_id) where shipment_id is not null;

-- Kolom penghubung tidak boleh diisi langsung dari aplikasi.
create function guard_shipment_stock_links() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_table_name = 'stock_moves' then
      new.shipment_id := null;
    elsif tg_op = 'INSERT' then
      new.stock_move_id := null;
    else
      new.stock_move_id := old.stock_move_id;
    end if;
  end if;
  return new;
end $$;

create trigger trg_stock_move_shipment_guard
before insert on stock_moves
for each row execute function guard_shipment_stock_links();

create trigger trg_shipment_item_stock_guard
before insert or update on shipment_items
for each row execute function guard_shipment_stock_links();

-- Masuk tahap Dalam perjalanan: kurangi stok untuk alat bertanda deduct_stock (sekali saja).
create function after_shipment_in_transit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_it   record;
  v_move bigint;
  v_qty  int;
begin
  if new.lead_id is not null then
    return new;
  end if;
  for v_it in
    select i.id, i.stock_item_id, i.qty, i.name
      from shipment_items i
     where i.shipment_id = new.id and i.deduct_stock and i.stock_item_id is not null and i.stock_move_id is null
  loop
    v_qty := round(coalesce(v_it.qty, 0))::int;
    if v_qty <= 0 then
      raise exception 'Alat "%": isi jumlah (angka bulat) agar stok bisa dikurangi.', v_it.name;
    end if;
    insert into stock_moves (item_id, kind, qty, moved_on, reference, note, actor, shipment_id)
    values (v_it.stock_item_id, 'out', -v_qty,
            least(coalesce(new.ship_date, (now() at time zone 'Asia/Jakarta')::date), (now() at time zone 'Asia/Jakarta')::date),
            new.number, 'Dikirim: ' || new.purpose, me(), new.id)
    returning id into v_move;
    update shipment_items set stock_move_id = v_move where id = v_it.id;
  end loop;
  return new;
end $$;

create trigger trg_shipment_in_transit
after update of stage on shipments
for each row when (new.stage = 'in_transit' and old.stage is distinct from 'in_transit')
execute function after_shipment_in_transit();
