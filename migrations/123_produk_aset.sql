-- 123: Kolom opsional Produk / Model pada tabel assets (terhubung ke master products.code).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang; tidak mengubah data atau kode aset (AST-YYYY-NNN) yang sudah ada.

alter table assets
  add column if not exists product_code text;

create index if not exists assets_product_code_idx
  on assets (product_code)
  where product_code is not null;

comment on column assets.product_code is
  'Kode produk/model opsional yang merujuk ke products.code (mis. aerator-brush-3f, aerator-mini, ebii-system).';
