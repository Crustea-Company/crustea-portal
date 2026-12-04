-- 056: Kiriman untuk lead hanya bila lead sudah closing; lead gagal = TechOps/F&A diberi tahu (temuan audit P-13, 4 Des 2026).
-- Jalankan sekali di Supabase SETELAH migrasi 037: SQL Editor > New query > tempel > Run.
-- Tidak menghapus atau mengubah data. Boleh dijalankan ulang. Baris terakhir = pemeriksaan (hanya membaca).
--
-- Masalah: kiriman yang tertaut ke lead penjualan tidak pernah memotong stok, karena stok penjualan dipotong saat lead
-- masuk Work order. Tetapi:
--   - lewat impor Excel / API, kiriman bisa ditautkan ke lead yang BELUM closing (mis. masih Penawaran), dan
--   - lead yang sudah Closing (won) masih bisa ditandai Gagal (lost).
-- Pada kedua kasus barang keluar tanpa pernah dipotong dari stok: tidak oleh kiriman, tidak oleh Work order.
--
-- Perbaikan:
--   A. Dari aplikasi/API, No. lead kiriman hanya boleh lead yang sudah closing (Closing, Lunas, Work order, Terpasang,
--      Follow-up; sama dengan pilihan di form, SHIPPABLE_LEAD_STAGES).
--   B. Kiriman bertautan lead yang belum closing / sudah gagal tidak bisa masuk Dalam perjalanan (dari mana pun),
--      dengan pesan cara menyelesaikannya.
--   C. Saat lead ditandai Gagal, TechOps, F&A, dan peminta setiap kiriman aktif lead itu diberi notifikasi:
--      yang sudah berangkat = cek barang kembali atau catat stok keluar; yang belum = batalkan / kosongkan No. lead.

create or replace function lead_can_ship(p_stage text) returns boolean
language sql immutable as $$
  select coalesce(p_stage in ('won', 'paid', 'work_order', 'installed', 'feedback'), false)
$$;

-- Nomor & tahap lead tanpa batas RLS (hanya untuk trigger di bawah).
create or replace function shipment_lead_info(p_lead uuid, out number text, out stage text)
language sql stable security definer set search_path = public as $$
  select l.number, l.stage from sales_leads l where l.id = p_lead
$$;
revoke execute on function shipment_lead_info(uuid) from public, anon, authenticated;

create or replace function check_shipment_lead() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_api  boolean := coalesce(auth.jwt() ->> 'role', '') in ('authenticated', 'anon');
  v_lead record;
begin
  if new.lead_id is null then return new; end if;
  select * into v_lead from shipment_lead_info(new.lead_id);
  if lead_can_ship(v_lead.stage) then return new; end if;

  -- A. Menautkan / mengganti lead dari aplikasi.
  if v_api and (tg_op = 'INSERT' or new.lead_id is distinct from old.lead_id) then
    raise exception 'Lead % belum closing (tahap: %), jadi belum bisa dikirim sebagai penjualan. Untuk sampel/demo sebelum closing, kosongkan No. lead (TechOps/F&A menandai Kurangi stok).',
      coalesce(v_lead.number, '?'), coalesce(lead_stage_label(v_lead.stage), '?');
  end if;
  -- B. Berangkat.
  if tg_op = 'UPDATE' and new.stage = 'in_transit' and old.stage is distinct from 'in_transit' then
    raise exception 'Lead % belum closing atau sudah gagal (tahap: %), jadi stok kiriman ini tidak akan terpotong di mana pun. Kosongkan No. lead di Ubah pengiriman (lalu TechOps/F&A menandai Kurangi stok), atau tunggu lead closing.',
      coalesce(v_lead.number, '?'), coalesce(lead_stage_label(v_lead.stage), '?');
  end if;
  return new;
end $$;

drop trigger if exists trg_shipment_lead_check on shipments;
create trigger trg_shipment_lead_check
before insert or update on shipments
for each row execute function check_shipment_lead();

-- C. Lead ditandai Gagal: beri tahu kiriman aktifnya.
create or replace function notify_lost_lead_shipments() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_s shipments;
begin
  for v_s in select * from shipments where lead_id = new.id and stage not in ('cancelled') order by number loop
    perform notify_people(array[v_s.requested_by] || dept_people('TO') || dept_people('FA'), 'delivery',
      v_s.number || ' · Lead ' || new.number || ' gagal: ' ||
      case when v_s.stage in ('in_transit', 'received', 'done')
           then 'barang sudah dikirim tanpa potong stok. Cek apakah kembali; bila tidak, catat stok keluar di menu Stok.'
           else 'batalkan kiriman ini atau kosongkan No. lead-nya.' end,
      '/pengiriman/' || v_s.id);
  end loop;
  return new;
end $$;

drop trigger if exists trg_lead_lost_shipments on sales_leads;
create trigger trg_lead_lost_shipments
after update of stage on sales_leads
for each row when (new.stage = 'lost' and old.stage is distinct from 'lost')
execute function notify_lost_lead_shipments();

-- Pemeriksaan: kiriman (selain Batal) yang tertaut ke lead belum closing / gagal. Hasil kosong = aman.
-- "sudah berangkat" = barang keluar tanpa potong stok: cek barang kembali atau catat stok keluar di menu Stok.
-- Selain itu: kosongkan No. lead atau tunggu lead closing (kiriman tidak bisa berangkat sebelum itu).
select s.number as kiriman, shipment_stage_label(s.stage) as tahap_kiriman, l.number as lead,
       lead_stage_label(l.stage) as tahap_lead,
       case when s.stage in ('in_transit', 'received', 'done') then 'sudah berangkat' else 'belum berangkat' end as keterangan
  from shipments s
  join sales_leads l on l.id = s.lead_id
 where s.stage <> 'cancelled' and not lead_can_ship(l.stage)
 order by s.number;
