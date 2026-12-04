-- 070: Stok tidak bisa minus lewat catatan manual; potongan otomatis yang membuat minus diberitahukan (audit S-13).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: stok keluar (manual di /stok, work order lead, kiriman berangkat) tidak pernah memeriksa sisa stok.
-- Stok bisa menjadi minus tanpa ada yang tahu, sampai seseorang membuka halaman Stok.
--
-- Perbaikan:
-- 1. Trigger trg_stock_move_check (BEFORE INSERT, security invoker): catatan Keluar / penyesuaian minus yang
--    datang LANGSUNG dari aplikasi/API (current_user authenticated/anon) ditolak bila stok tercatat menjadi
--    minus. Pesan memuat stok tersedia; catat barang masuk atau stock opname dulu.
--    Potongan otomatis (work order lead 023, kiriman berangkat 037) berjalan di fungsi security definer
--    (current_user = pemilik), jadi TIDAK ditolak: barangnya memang sudah keluar.
-- 2. Trigger trg_stock_move_negative (AFTER INSERT, security definer): bila sebuah catatan membuat stok barang
--    berubah dari >= 0 menjadi minus, TechOps dan F&A mendapat notifikasi (jenis 'asset', ke /stok).
-- stock_on_hand(barang) = jumlah semua mutasi (sama dengan stock_overview), security definer.
-- Data lama tidak diubah. Akhir file = barang yang saat ini minus (hanya membaca).

create or replace function stock_on_hand(p_item uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0)::bigint from stock_moves where item_id = p_item
$$;
revoke execute on function stock_on_hand(uuid) from public, anon;
grant execute on function stock_on_hand(uuid) to authenticated;

create or replace function check_stock_move() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  v_have bigint;
  v_item stock_items;
begin
  if current_user not in ('authenticated', 'anon') or new.qty >= 0 then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stock:' || new.item_id::text, 70));
  v_have := stock_on_hand(new.item_id);
  if v_have + new.qty < 0 then
    select * into v_item from stock_items where id = new.item_id;
    raise exception 'Stok % tersedia % %, tidak cukup untuk dikurangi %. Catat barang masuk atau stock opname dulu.',
      coalesce(v_item.name, 'barang ini'), v_have, coalesce(v_item.unit, ''), -new.qty
      using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists trg_stock_move_check on stock_moves;
create trigger trg_stock_move_check
  before insert on stock_moves
  for each row execute function check_stock_move();

create or replace function notify_stock_negative() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_after bigint;
  v_item  stock_items;
begin
  if new.qty >= 0 then return null; end if;
  v_after := stock_on_hand(new.item_id);
  if v_after < 0 and v_after - new.qty >= 0 then
    select * into v_item from stock_items where id = new.item_id;
    perform notify_people(dept_people('TO') || dept_people('FA'), 'asset',
      'Stok minus: ' || v_item.name || ' ' || v_after || ' ' || v_item.unit
        || coalesce(' (' || new.reference || ')', '') || '. Cek barang masuk / stock opname.',
      '/stok');
  end if;
  return null;
end $$;

drop trigger if exists trg_stock_move_negative on stock_moves;
create trigger trg_stock_move_negative
  after insert on stock_moves
  for each row execute function notify_stock_negative();

-- Pemeriksaan (hanya membaca): barang yang stok tercatatnya saat ini minus.
select i.code as kode, i.name as barang, stock_on_hand(i.id) as stok, i.unit as satuan
  from stock_items i
 where stock_on_hand(i.id) < 0
 order by i.code;
