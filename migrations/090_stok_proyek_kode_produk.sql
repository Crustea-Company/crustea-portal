-- 090: Stok proyek tertaut ke kode produk (audit D-2, usulan minimal).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak menghapus data lama.
-- Jalankan SETELAH 089.
--
-- Masalah: ada dua sistem stok, stok perusahaan (unit, tertaut produk) dan stok proyek (kg/toples, mis. Krasty Food).
-- Produk proyek tidak dikenal di Master produk.
--
-- Perbaikan (keputusan Athar 5 Des 2026, minimal): project_stock_items.product_code (opsional, hanya barang jenis
-- Produk jadi) = kode produk di Master produk (/produk). Kode wajib ada di tabel products. Halaman Produk menampilkan
-- stok proyek per kode; dashboard realisasi menampilkan nama produknya. Penjualan proyek tetap lewat jurnal proyek
-- (sejak 078 sudah masuk pendapatan & target).

alter table project_stock_items add column if not exists product_code text;
create index if not exists project_stock_items_product_idx on project_stock_items (product_code)
  where product_code is not null;

create or replace function check_project_stock_product() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.product_code := nullif(lower(btrim(coalesce(new.product_code, ''))), '');
  if new.product_code is null then return new; end if;
  if new.kind <> 'product' then
    raise exception 'Kode produk hanya untuk barang jenis Produk jadi.' using errcode = '23514';
  end if;
  if not exists (select 1 from products where code = new.product_code) then
    raise exception 'Kode produk % tidak ada di Master produk.', new.product_code using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists trg_project_stock_product on project_stock_items;
create trigger trg_project_stock_product before insert or update of product_code, kind on project_stock_items
  for each row execute function check_project_stock_product();

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Produk jadi di stok proyek yang belum punya kode produk (isi lewat Dashboard realisasi > Stok > Ubah barang).
select p.number as proyek, p.name as nama_proyek, i.name as barang, i.size as ukuran
  from project_stock_items i join aqua_projects p on p.id = i.project_id
 where i.kind = 'product' and i.product_code is null
 order by p.number, i.sort, i.name;
