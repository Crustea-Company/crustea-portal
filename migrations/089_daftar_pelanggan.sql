-- 089: Satu daftar pelanggan (audit D-3).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak menghapus data lama.
-- Jalankan SETELAH 088.
--
-- Masalah: nama/kontak pelanggan tersebar di lead (customer), proyek (partner), penerima kiriman (receiver_name),
-- dan pemegang aset (holder). Satu pelanggan bisa ditulis berbeda di tiap modul dan riwayatnya tidak bisa dilihat utuh.
--
-- Keputusan Athar 5 Des 2026: "daftar ringan". Form tetap seperti sekarang (tetap mengetik nama); database menautkan
-- setiap baris ke satu pelanggan menurut nama (huruf besar/kecil dan spasi ganda diabaikan). Nama baru = pelanggan baru
-- dibuat otomatis. Pelanggan bisa diganti nama dan digabungkan (nama lama tetap menunjuk ke pelanggan yang sama lewat
-- tabel customer_names, jadi isian berikutnya dengan nama lama tidak membuat pelanggan baru).
--   - Lead            : sales_leads.customer
--   - Proyek          : aqua_projects.partner (mitra / klien)
--   - Kiriman         : pelanggan lead-nya bila tertaut lead; selain itu receiver_name
--   - Aset            : pelanggan lead penempatannya bila ada; selain itu teks holder bila pemegangnya bukan karyawan
-- Nama yang sama dengan nama karyawan (mis. kiriman ke karyawan sendiri) tidak dijadikan pelanggan.
-- Buku alamat (delivery_book) tetap sebagai buku alamat pengiriman; isinya berasal dari kiriman yang kini tertaut.
--
-- Berbeda dengan Pelanggan lama (035, dihapus di 036): tidak ada tanda champion/PIC/catatan wajib, tidak mengubah
-- teks di lead, dan tidak ada form baru yang wajib diisi.

-- ---------- A. Tabel ----------
create or replace function customer_key(p text) returns text
language sql immutable as $$
  select nullif(lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')), '')
$$;

create table if not exists customers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) > 0),
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Semua nama (termasuk nama lama setelah ganti nama / digabung) yang menunjuk ke satu pelanggan.
create table if not exists customer_names (
  name_key    text primary key,
  customer_id uuid not null references customers on delete cascade
);
create index if not exists customer_names_customer_idx on customer_names (customer_id);

alter table customers      enable row level security;
alter table customer_names enable row level security;
drop policy if exists read_customers on customers;
create policy read_customers on customers for select using ((select me()) is not null);
drop policy if exists read_customer_names on customer_names;
create policy read_customer_names on customer_names for select using ((select me()) is not null);
-- Tidak ada policy tulis: pelanggan dibuat oleh trigger dan diubah hanya lewat RPC di bawah.

-- Siapa yang boleh mengganti nama / menggabungkan: pengelola penjualan (CMO/CEO/admin) dan pengelola pengiriman (TO/F&A).
create or replace function can_manage_customers() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_sales_manager() or can_manage_shipments(), false)
$$;

-- Cari pelanggan menurut nama; belum ada = dibuat. p_external = lewati nama yang sama dengan karyawan.
create or replace function customer_for(p_name text, p_external boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_key text := customer_key(p_name);
  v_id uuid;
begin
  if v_key is null then return null; end if;
  select customer_id into v_id from customer_names where name_key = v_key;
  if v_id is not null then return v_id; end if;
  if p_external and exists (select 1 from employees e where customer_key(e.full_name) = v_key) then
    return null;
  end if;
  insert into customers (name) values (regexp_replace(btrim(p_name), '\s+', ' ', 'g')) returning id into v_id;
  insert into customer_names (name_key, customer_id) values (v_key, v_id)
    on conflict (name_key) do nothing;
  -- Bersamaan dibuat orang lain: pakai yang sudah ada, buang yang baru.
  if not exists (select 1 from customer_names where name_key = v_key and customer_id = v_id) then
    delete from customers where id = v_id;
    select customer_id into v_id from customer_names where name_key = v_key;
  end if;
  return v_id;
end $$;
revoke execute on function customer_for(text, boolean) from public, anon, authenticated;

-- ---------- B. Kolom + trigger penaut ----------
alter table sales_leads   add column if not exists customer_id uuid references customers on delete set null;
alter table aqua_projects add column if not exists customer_id uuid references customers on delete set null;
alter table shipments     add column if not exists customer_id uuid references customers on delete set null;
alter table assets        add column if not exists customer_id uuid references customers on delete set null;
create index if not exists sales_leads_customer_idx   on sales_leads (customer_id);
create index if not exists aqua_projects_customer_idx on aqua_projects (customer_id);
create index if not exists shipments_customer_idx     on shipments (customer_id);
create index if not exists assets_customer_idx        on assets (customer_id);

-- Nama trigger diawali trg_*_zz_ supaya berjalan paling akhir (trigger BEFORE berjalan menurut abjad), setelah
-- trigger lain merapikan isian. customer_id selalu dihitung ulang dari teks, jadi tidak bisa diisi sembarangan lewat API.
create or replace function link_lead_customer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.customer_id := customer_for(new.customer);
  return new;
end $$;
drop trigger if exists trg_sales_lead_zz_customer on sales_leads;
create trigger trg_sales_lead_zz_customer before insert or update on sales_leads
  for each row execute function link_lead_customer();

create or replace function link_project_customer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.customer_id := customer_for(new.partner, true);
  return new;
end $$;
drop trigger if exists trg_aqua_project_zz_customer on aqua_projects;
create trigger trg_aqua_project_zz_customer before insert or update on aqua_projects
  for each row execute function link_project_customer();

create or replace function link_shipment_customer() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if new.lead_id is not null then
    select customer_id into v_id from sales_leads where id = new.lead_id;
  end if;
  new.customer_id := coalesce(v_id, customer_for(new.receiver_name, true));
  return new;
end $$;
drop trigger if exists trg_shipment_zz_customer on shipments;
create trigger trg_shipment_zz_customer before insert or update on shipments
  for each row execute function link_shipment_customer();

create or replace function link_asset_customer() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if new.lead_id is not null then
    select customer_id into v_id from sales_leads where id = new.lead_id;
  end if;
  if v_id is null and new.holder_id is null then
    v_id := customer_for(new.holder, true);
  end if;
  new.customer_id := v_id;
  return new;
end $$;
drop trigger if exists trg_asset_zz_customer on assets;
create trigger trg_asset_zz_customer before insert or update on assets
  for each row execute function link_asset_customer();

-- Nama pelanggan di lead diubah: kiriman & aset yang tertaut lead itu ikut pindah (update kosong = trigger di atas).
create or replace function relink_lead_customer_children() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update shipments set customer_id = customer_id where lead_id = new.id and customer_id is distinct from new.customer_id;
  update assets    set customer_id = customer_id where lead_id = new.id and customer_id is distinct from new.customer_id;
  return null;
end $$;
drop trigger if exists trg_sales_lead_customer_children on sales_leads;
create trigger trg_sales_lead_customer_children after update on sales_leads
  for each row when (old.customer_id is distinct from new.customer_id)
  execute function relink_lead_customer_children();

-- ---------- C. Ganti nama, catatan, gabungkan ----------
create or replace function update_customer(p_id uuid, p_name text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_key text := customer_key(p_name);
  v_other uuid;
begin
  if not can_manage_customers() then
    raise exception 'Hanya CMO, CEO, admin, TechOps, atau F&A yang bisa mengubah pelanggan.' using errcode = '42501';
  end if;
  if v_key is null then raise exception 'Nama pelanggan wajib diisi.'; end if;
  if not exists (select 1 from customers where id = p_id) then raise exception 'Pelanggan tidak ditemukan.'; end if;
  select customer_id into v_other from customer_names where name_key = v_key;
  if v_other is not null and v_other <> p_id then
    raise exception 'Nama itu sudah dipakai pelanggan lain. Pakai Gabungkan bila keduanya pelanggan yang sama.';
  end if;
  update customers set name = regexp_replace(btrim(p_name), '\s+', ' ', 'g'),
                       note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
   where id = p_id;
  insert into customer_names (name_key, customer_id) values (v_key, p_id) on conflict (name_key) do nothing;
  insert into audit_log (table_name, row_id, action, new_data, actor)
  values ('customers', p_id::text, 'customer_update', jsonb_build_object('name', p_name, 'note', p_note), me());
end $$;
revoke execute on function update_customer(uuid, text, text) from public, anon;
grant execute on function update_customer(uuid, text, text) to authenticated;

-- Gabungkan p_from ke p_into: semua nama dan tautan pindah, p_from dihapus.
create or replace function merge_customers(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_from text;
  v_into text;
begin
  if not can_manage_customers() then
    raise exception 'Hanya CMO, CEO, admin, TechOps, atau F&A yang bisa menggabungkan pelanggan.' using errcode = '42501';
  end if;
  if p_from = p_into then raise exception 'Pilih dua pelanggan yang berbeda.'; end if;
  select name into v_from from customers where id = p_from;
  select name into v_into from customers where id = p_into;
  if v_from is null or v_into is null then raise exception 'Pelanggan tidak ditemukan.'; end if;
  update customer_names set customer_id = p_into where customer_id = p_from;
  update sales_leads   set customer_id = p_into where customer_id = p_from;
  update aqua_projects set customer_id = p_into where customer_id = p_from;
  update shipments     set customer_id = p_into where customer_id = p_from;
  update assets        set customer_id = p_into where customer_id = p_from;
  update customers c set note = concat_ws(E'\n', c.note, f.note), updated_at = now()
    from customers f where c.id = p_into and f.id = p_from and f.note is not null;
  delete from customers where id = p_from;
  insert into audit_log (table_name, row_id, action, old_data, new_data, actor)
  values ('customers', p_into::text, 'customer_merge',
          jsonb_build_object('id', p_from, 'name', v_from), jsonb_build_object('id', p_into, 'name', v_into), me());
end $$;
revoke execute on function merge_customers(uuid, uuid) from public, anon;
grant execute on function merge_customers(uuid, uuid) to authenticated;

-- ---------- D. Data lama ----------
-- customer_id diisi langsung dengan aturan yang sama dengan trigger di atas. Trigger lain (pemeriksaan isian lama,
-- updated_at, riwayat) dimatikan HANYA selama pengisian ini, supaya data lama yang tidak lolos aturan baru (mis. produk
-- yang sudah dihapus) tidak menggagalkan migrasi. Bila ada error, seluruh file batal (termasuk bagian ini).
alter table sales_leads   disable trigger user;
alter table aqua_projects disable trigger user;
alter table shipments     disable trigger user;
alter table assets        disable trigger user;

update sales_leads set customer_id = customer_for(customer) where customer_id is null;
update aqua_projects set customer_id = customer_for(partner, true)
 where customer_id is null and customer_key(partner) is not null;
update shipments s set customer_id = coalesce((select l.customer_id from sales_leads l where l.id = s.lead_id),
                                               customer_for(s.receiver_name, true))
 where s.customer_id is null;
update assets a set customer_id = coalesce((select l.customer_id from sales_leads l where l.id = a.lead_id),
                                            case when a.holder_id is null then customer_for(a.holder, true) end)
 where a.customer_id is null;

alter table sales_leads   enable trigger user;
alter table aqua_projects enable trigger user;
alter table shipments     enable trigger user;
alter table assets        enable trigger user;

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Nama pelanggan yang mirip (sama setelah tanda baca dibuang): calon untuk Gabungkan di halaman Pelanggan.
select string_agg(name, '  |  ' order by name) as mungkin_pelanggan_sama, count(*) as jumlah
  from customers
 group by regexp_replace(lower(name), '[^a-z0-9]', '', 'g')
having count(*) > 1
 order by 2 desc;
