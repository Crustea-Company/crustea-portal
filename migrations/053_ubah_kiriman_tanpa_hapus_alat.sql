-- 053: Mengubah kiriman tidak lagi menghapus & membuat ulang daftar alat (temuan audit P-10, 4 Des 2026).
-- Jalankan sekali di Supabase SETELAH migrasi 037: SQL Editor > New query > tempel > Run.
-- Tidak menghapus atau mengubah data. Boleh dijalankan ulang.
--
-- Masalah: tombol Simpan di Ubah pengiriman (dan impor Excel) menghapus semua baris alat lalu memasukkannya lagi.
-- Untuk kiriman yang sudah berangkat, tanda "stok sudah dipotong" (stock_move_id) ikut hilang, dan jumlah
-- yang diubah tidak menyesuaikan stok. Data kiriman dan daftar alat juga disimpan dalam dua langkah terpisah.
--
-- Perbaikan:
--   A. save_shipment(id atau null, data kiriman, daftar alat) -> id kiriman. Satu transaksi: berhasil semua
--      atau batal semua. Baris alat yang membawa id-nya diubah di tempat (tanda potong stok tetap), baris baru
--      ditambahkan, baris yang tidak ada lagi dihapus. "security invoker": aturan akses (RLS) tetap sama.
--   B. Pengaman di shipment_items (hanya untuk aplikasi/API; SQL Editor tidak terpengaruh):
--      - alat yang stoknya SUDAH dipotong tidak bisa dihapus, dan barang stok, jumlah, serta tanda potong
--        stoknya tidak bisa diubah (nama & satuan tetap bisa). Selisih jumlah dicatat TechOps/F&A di menu Stok;
--      - setelah kiriman berangkat (Dalam perjalanan / Diterima), alat tidak bisa diberi tanda "Kurangi stok"
--        lagi, karena stok hanya dipotong sekali saat berangkat.

-- ---------- B. Pengaman baris alat ----------
create or replace function guard_departed_shipment_items() returns trigger
language plpgsql set search_path = public as $$
declare
  v_s     shipments;
  v_moved boolean;
begin
  if current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.stock_move_id is not null then
    select * into v_s from shipments where id = old.shipment_id;
    if tg_op = 'DELETE' then
      raise exception 'Alat "%" sudah memotong stok saat % berangkat, jadi tidak bisa dihapus. Bila barangnya ternyata tidak ikut dikirim, minta TechOps/F&A mencatat penyesuaian di menu Stok.',
        old.name, coalesce(v_s.number, 'kiriman');
    end if;
    if new.shipment_id is distinct from old.shipment_id or new.stock_item_id is distinct from old.stock_item_id
       or new.qty is distinct from old.qty or new.deduct_stock is distinct from old.deduct_stock then
      raise exception 'Alat "%" sudah memotong stok saat % berangkat, jadi jumlah dan barang stoknya tidak bisa diubah. Bila jumlah yang dikirim berbeda, minta TechOps/F&A mencatat penyesuaian di menu Stok.',
        old.name, coalesce(v_s.number, 'kiriman');
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') and new.deduct_stock then
    v_moved := tg_op = 'UPDATE' and old.stock_move_id is not null;
    if not v_moved and (tg_op = 'INSERT' or not old.deduct_stock or new.stock_item_id is distinct from old.stock_item_id
                        or new.qty is distinct from old.qty) then
      select * into v_s from shipments where id = new.shipment_id;
      if v_s.lead_id is null and v_s.stage in ('in_transit', 'received', 'done') then
        raise exception 'Alat "%": % sudah berangkat, jadi stok tidak bisa dipotong otomatis lagi. Hapus centang "Kurangi stok" dan minta TechOps/F&A mencatat barang keluar di menu Stok.',
          new.name, coalesce(v_s.number, 'kiriman');
      end if;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists trg_shipment_item_departed_guard on shipment_items;
create trigger trg_shipment_item_departed_guard
before insert or update or delete on shipment_items
for each row execute function guard_departed_shipment_items();

-- ---------- A. Simpan kiriman + alat sekaligus ----------
-- p_row: kolom kiriman seperti yang dikirim aplikasi (kunci yang tidak ada = tidak diubah).
-- p_items: [{id?, name, qty, unit, asset_id, stock_item_id, deduct_stock}] urut sesuai tampilan.
create or replace function save_shipment(p_id uuid, p_row jsonb, p_items jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id   uuid := p_id;
  v_it   jsonb;
  v_sort int := 0;
  v_iid  bigint;
  v_keep bigint[] := '{}';
  v_name text;
begin
  if me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if coalesce(jsonb_typeof(p_items), '') <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Isi minimal satu alat yang dikirim.';
  end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Maksimal 30 baris alat.'; end if;

  if v_id is null then
    insert into shipments (purpose, lead_id, project_id, ship_date, weight, weight_unit,
                           sender_name, sender_phone, sender_location, sender_address,
                           receiver_name, receiver_phone, receiver_location, receiver_address, options, notes,
                           courier, tracking_no, shipping_cost, extra_cost, paid_by, payer_name, nota_url, handover_url)
    select r.purpose, r.lead_id, r.project_id, r.ship_date, r.weight, coalesce(r.weight_unit, 'kg'),
           r.sender_name, r.sender_phone, r.sender_location, r.sender_address,
           r.receiver_name, r.receiver_phone, r.receiver_location, r.receiver_address, coalesce(r.options, '[]'), r.notes,
           r.courier, r.tracking_no, r.shipping_cost, r.extra_cost, r.paid_by, r.payer_name, r.nota_url, r.handover_url
      from jsonb_populate_record(null::shipments, p_row) r
    returning id into v_id;
  else
    update shipments s
       set (purpose, lead_id, project_id, ship_date, weight, weight_unit,
            sender_name, sender_phone, sender_location, sender_address,
            receiver_name, receiver_phone, receiver_location, receiver_address, options, notes,
            courier, tracking_no, shipping_cost, extra_cost, paid_by, payer_name, nota_url, handover_url)
         = (select r.purpose, r.lead_id, r.project_id, r.ship_date, r.weight, r.weight_unit,
                   r.sender_name, r.sender_phone, r.sender_location, r.sender_address,
                   r.receiver_name, r.receiver_phone, r.receiver_location, r.receiver_address, r.options, r.notes,
                   r.courier, r.tracking_no, r.shipping_cost, r.extra_cost, r.paid_by, r.payer_name, r.nota_url, r.handover_url
              from jsonb_populate_record(s, p_row) r)
     where s.id = v_id
    returning s.id into v_id;
    if v_id is null then raise exception 'Anda tidak berhak mengubah pengiriman ini.' using errcode = '42501'; end if;
  end if;

  for v_it in select e from jsonb_array_elements(p_items) e loop
    v_name := btrim(coalesce(v_it->>'name', ''));
    v_iid := null;
    -- Baris lama (id milik kiriman ini, belum dipakai baris lain): ubah di tempat.
    if nullif(v_it->>'id', '') is not null and not ((v_it->>'id')::bigint = any(v_keep)) then
      update shipment_items
         set name = v_name, qty = nullif(v_it->>'qty', '')::numeric, unit = nullif(btrim(coalesce(v_it->>'unit', '')), ''),
             asset_id = nullif(v_it->>'asset_id', '')::uuid, stock_item_id = nullif(v_it->>'stock_item_id', '')::uuid,
             deduct_stock = coalesce((v_it->>'deduct_stock')::boolean, false), sort = v_sort
       where id = (v_it->>'id')::bigint and shipment_id = v_id
      returning id into v_iid;
    end if;
    if v_iid is null then
      insert into shipment_items (shipment_id, name, qty, unit, asset_id, stock_item_id, deduct_stock, sort)
      values (v_id, v_name, nullif(v_it->>'qty', '')::numeric, nullif(btrim(coalesce(v_it->>'unit', '')), ''),
              nullif(v_it->>'asset_id', '')::uuid, nullif(v_it->>'stock_item_id', '')::uuid,
              coalesce((v_it->>'deduct_stock')::boolean, false), v_sort)
      returning id into v_iid;
    end if;
    v_keep := v_keep || v_iid;
    v_sort := v_sort + 1;
  end loop;

  delete from shipment_items where shipment_id = v_id and not (id = any(v_keep));
  return v_id;
end $$;

revoke execute on function save_shipment(uuid, jsonb, jsonb) from public, anon;
grant execute on function save_shipment(uuid, jsonb, jsonb) to authenticated;
