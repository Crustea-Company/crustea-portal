-- 035: Pelanggan (menggantikan Mitra).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
--
-- Isi:
--   A. Tabel customers (satu baris per pelanggan, termasuk tanda champion farmers).
--   B. sales_leads.customer_id: setiap lead otomatis tertaut ke pelanggan menurut nama (huruf besar/kecil
--      dan spasi ganda diabaikan). Nama baru = pelanggan baru dibuat otomatis.
--   C. Data awal: pelanggan dibuat dari lead yang sudah ada (kontak/lokasi/PIC dari lead terbaru).
--   D. Fungsi: ganti nama pelanggan (nama di lead ikut berubah), gabungkan dua pelanggan.
--   E. Tabel partners (Mitra) dihapus, HANYA bila masih kosong. Bila ada isinya, migrasi berhenti tanpa
--      mengubah apa pun.

-- ---------- E (cek dulu). Mitra harus kosong ----------
do $$
begin
  if exists (select 1 from partners) then
    raise exception 'Tabel Mitra (partners) masih berisi data. Migrasi dihentikan; tidak ada yang diubah.';
  end if;
end $$;

-- ---------- A. Tabel pelanggan ----------
create table customers (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(btrim(name)) > 0),
  name_key        text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  contact         text,
  location        text,
  pic_id          uuid references employees,           -- PIC sales / penanggung jawab hubungan
  is_champion     boolean not null default false,       -- champion farmers (target KPI BDS)
  champion_since  date,
  champion_terms  text,                                -- kesepakatan: beli langsung, rekap petambak, video, dll.
  notes           text,
  created_by      uuid references employees default me(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index customers_name_key on customers (name_key);

create function prepare_customer() returns trigger
language plpgsql set search_path = public as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  new.contact := nullif(btrim(coalesce(new.contact, '')), '');
  new.location := nullif(btrim(coalesce(new.location, '')), '');
  new.champion_terms := nullif(btrim(coalesce(new.champion_terms, '')), '');
  new.notes := nullif(btrim(coalesce(new.notes, '')), '');
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.created_by := me();
      if new.is_champion and not is_sales_manager() then
        raise exception 'Tanda champion hanya diberi head BDS, admin, atau CEO.';
      end if;
    else
      new.created_by := old.created_by;
      new.created_at := old.created_at;
      if (new.is_champion, new.champion_since, new.champion_terms)
         is distinct from (old.is_champion, old.champion_since, old.champion_terms)
         and not is_sales_manager() then
        raise exception 'Tanda champion hanya diubah head BDS, admin, atau CEO.';
      end if;
      if new.name is distinct from old.name then
        raise exception 'Ganti nama pelanggan lewat tombol Ganti nama.';
      end if;
    end if;
  end if;
  if new.is_champion and new.champion_since is null then
    new.champion_since := (now() at time zone 'Asia/Jakarta')::date;
  end if;
  if not new.is_champion then
    new.champion_since := null;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger trg_customer_prepare
before insert or update on customers
for each row execute function prepare_customer();

alter table customers enable row level security;
create policy read_customers on customers for select using ((select me()) is not null);
create policy insert_customers on customers for insert
  with check ((select my_dept()) in ('BDS', 'TO', 'AQ') or (select my_role()) in ('admin', 'ceo'));
create policy update_customers on customers for update
  using ((select my_dept()) in ('BDS', 'TO', 'AQ') or (select my_role()) in ('admin', 'ceo'))
  with check ((select my_dept()) in ('BDS', 'TO', 'AQ') or (select my_role()) in ('admin', 'ceo'));
-- Hapus hanya pelanggan tanpa lead (foreign key di bawah menolak bila masih ada lead).
create policy delete_customers on customers for delete using ((select is_sales_manager()));

-- ---------- B. Lead -> pelanggan ----------
alter table sales_leads add column customer_id uuid references customers on delete restrict;
create index sales_leads_customer_idx on sales_leads (customer_id);

-- ---------- C. Data awal dari lead yang sudah ada ----------
insert into customers (name, contact, location, pic_id, created_by, created_at)
select distinct on (lower(regexp_replace(btrim(customer), '\s+', ' ', 'g')))
       regexp_replace(btrim(customer), '\s+', ' ', 'g'), contact, location, sales_id, created_by, created_at
  from sales_leads
 order by lower(regexp_replace(btrim(customer), '\s+', ' ', 'g')), lead_date desc, created_at desc;

-- Kontak/lokasi kosong di lead terbaru: ambil dari lead lain pelanggan yang sama.
update customers c
   set contact = coalesce(c.contact, (select l.contact from sales_leads l
                                       where lower(regexp_replace(btrim(l.customer), '\s+', ' ', 'g')) = c.name_key
                                         and l.contact is not null order by l.lead_date desc limit 1)),
       location = coalesce(c.location, (select l.location from sales_leads l
                                         where lower(regexp_replace(btrim(l.customer), '\s+', ' ', 'g')) = c.name_key
                                           and l.location is not null order by l.lead_date desc limit 1));

-- Tanpa memicu trigger lead (agar updated_at lead tidak berubah).
alter table sales_leads disable trigger user;
update sales_leads l set customer_id = c.id
  from customers c
 where c.name_key = lower(regexp_replace(btrim(l.customer), '\s+', ' ', 'g'));
alter table sales_leads enable trigger user;

-- Lead baru / nama customer diubah: cari pelanggan bernama sama, atau buat baru.
create function link_lead_customer() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_key text := lower(regexp_replace(btrim(new.customer), '\s+', ' ', 'g'));
  v_id  uuid;
begin
  if tg_op = 'UPDATE' and new.customer is not distinct from old.customer and new.customer_id is not null then
    new.customer_id := old.customer_id;
    return new;
  end if;
  select id into v_id from customers where name_key = v_key;
  if v_id is null then
    insert into customers (name, contact, location, pic_id, created_by)
    values (new.customer, new.contact, new.location, new.sales_id, coalesce(me(), new.created_by))
    on conflict (name_key) do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from customers where name_key = v_key;
    end if;
  end if;
  new.customer_id := v_id;
  return new;
end $$;

-- Nama trigger diawali "trg_sales_lead_" + "z" agar berjalan setelah trg_sales_lead_prepare (urutan abjad).
create trigger trg_sales_lead_zcustomer
before insert or update on sales_leads
for each row execute function link_lead_customer();

alter table sales_leads alter column customer_id set not null;

-- ---------- D. Ganti nama & gabungkan ----------
create function rename_customer(p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if not ((select my_dept()) in ('BDS', 'TO', 'AQ') or (select my_role()) in ('admin', 'ceo')) then
    raise exception 'Anda tidak boleh mengubah data pelanggan.';
  end if;
  if v_name = '' then raise exception 'Nama pelanggan wajib diisi.'; end if;
  if exists (select 1 from customers where name_key = lower(v_name) and id <> p_id) then
    raise exception 'Sudah ada pelanggan bernama "%". Pakai Gabungkan bila itu orang yang sama.', v_name;
  end if;
  update customers set name = v_name where id = p_id;
  if not found then raise exception 'Pelanggan tidak ditemukan.'; end if;
  update sales_leads set customer = v_name where customer_id = p_id;
end $$;

-- Gabungkan p_from ke p_into: semua lead pindah, data kosong di p_into diisi dari p_from, lalu p_from dihapus.
create function merge_customers(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_from customers;
  v_into customers;
begin
  if not is_sales_manager() then raise exception 'Gabungkan pelanggan hanya oleh head BDS, admin, atau CEO.'; end if;
  if p_from = p_into then raise exception 'Pilih pelanggan lain untuk digabungkan.'; end if;
  select * into v_from from customers where id = p_from for update;
  select * into v_into from customers where id = p_into for update;
  if v_from.id is null or v_into.id is null then raise exception 'Pelanggan tidak ditemukan.'; end if;

  update customers
     set contact = coalesce(v_into.contact, v_from.contact),
         location = coalesce(v_into.location, v_from.location),
         pic_id = coalesce(v_into.pic_id, v_from.pic_id),
         is_champion = v_into.is_champion or v_from.is_champion,
         champion_since = least(v_into.champion_since, v_from.champion_since),
         champion_terms = coalesce(v_into.champion_terms, v_from.champion_terms),
         notes = nullif(concat_ws(E'\n', v_into.notes, v_from.notes), '')
   where id = p_into;
  -- Ubah dulu customer_id lalu nama, supaya trigger lead langsung menemukan p_into.
  update sales_leads set customer_id = p_into, customer = v_into.name where customer_id = p_from;
  delete from customers where id = p_from;
  insert into audit_log (table_name, row_id, action, old_data, new_data, actor, reason)
  values ('customers', p_into::text, 'customer_merge', to_jsonb(v_from), to_jsonb(v_into), me(),
          'Gabungkan pelanggan "' || v_from.name || '" ke "' || v_into.name || '"');
end $$;

revoke execute on function rename_customer(uuid, text) from public, anon;
revoke execute on function merge_customers(uuid, uuid) from public, anon;
grant execute on function rename_customer(uuid, text) to authenticated;
grant execute on function merge_customers(uuid, uuid) to authenticated;

-- ---------- E. Hapus Mitra (sudah dicek kosong di atas) ----------
drop table partners;
