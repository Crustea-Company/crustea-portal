-- 036: Pengiriman alat (menggantikan Pelanggan dari migrasi 035).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
--
-- PERHATIAN, bagian A MENGHAPUS DATA: tabel customers (Pelanggan) dan kolom sales_leads.customer_id.
-- Isi pelanggan dibentuk otomatis dari nama customer di lead, jadi nama/kontak/lokasi tetap ada di lead.
-- Yang hilang hanya isian tambahan di halaman Pelanggan (tanda champion, catatan pelanggan, PIC pelanggan).
--
-- Isi:
--   A. Hapus Pelanggan (trigger, fungsi, kolom, tabel).
--   B. Tabel pengiriman: shipments (+ shipment_items, shipment_events), buku alamat delivery_book,
--      tabel tarif ongkir shipping_rates.
--   C. Alur tahap lewat RPC change_shipment_stage:
--      Diminta -> Ongkir disetujui (F&A) -> Booking -> Dalam perjalanan -> Diterima -> Selesai (nota lengkap); Batal.
--      Saat Diterima, alat yang tertaut ke aset Crustea ikut pindah lokasi & penerima (tercatat di riwayat aset).

-- ---------- A. Hapus Pelanggan ----------
drop trigger if exists trg_sales_lead_zcustomer on sales_leads;
drop function if exists link_lead_customer();
drop function if exists rename_customer(uuid, text);
drop function if exists merge_customers(uuid, uuid);
alter table sales_leads drop column if exists customer_id;
drop table if exists customers;
drop function if exists prepare_customer();

-- ---------- B. Tabel ----------
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('reminder', 'delegation', 'deadline', 'request', 'sla', 'sales', 'asset', 'aqua', 'feedback', 'comment',
                  'program', 'delivery'));

-- Siapa yang mengelola pengiriman: TechOps, F&A, admin, CEO.
create function can_manage_shipments() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_dept() in ('TO', 'FA') or my_role() in ('admin', 'ceo'), false)
$$;

create table shipments (
  id              uuid primary key default gen_random_uuid(),
  number          text unique,                                  -- K-023 (lanjutan nomor Excel)
  purpose         text not null check (length(btrim(purpose)) > 0),   -- keperluan
  stage           text not null default 'requested' check (stage in ('requested', 'approved', 'booked', 'in_transit',
                    'received', 'done', 'cancelled')),
  stage_since     timestamptz not null default now(),
  lead_id         uuid references sales_leads on delete set null,
  project_id      uuid references aqua_projects on delete set null,
  ship_date       date,                                         -- tanggal kirim (rencana, lalu aktual)
  received_on     date,
  received_time   time,
  weight          numeric(10, 2) check (weight is null or weight >= 0),
  weight_unit     text not null default 'kg' check (weight_unit in ('kg', 'koli')),
  sender_name     text,
  sender_phone    text,
  sender_location text,
  sender_address  text,
  receiver_name   text,
  receiver_phone  text,
  receiver_location text,
  receiver_address  text,
  options         jsonb not null default '[]'::jsonb,           -- [{courier, service, price, eta, note}]
  chosen_option   int,                                          -- indeks opsi yang disetujui F&A
  courier         text,                                         -- ekspedisi / cargo / travel yang dipakai
  tracking_no     text,                                         -- resi
  shipping_cost   bigint check (shipping_cost is null or shipping_cost >= 0),
  extra_cost      bigint check (extra_cost is null or extra_cost >= 0),
  total_cost      bigint generated always as (coalesce(shipping_cost, 0) + coalesce(extra_cost, 0)) stored,
  paid_by         text check (paid_by in ('finance', 'employee')),  -- dibayar Finance langsung / ditalangi
  payer_name      text,                                         -- yang menalangi (diajukan reimburse)
  nota_url        text,                                         -- nota / resi pembayaran
  handover_url    text,                                         -- bukti serah terima
  condition       text check (condition in ('good', 'minor_damage', 'major_damage', 'short')),
  notes           text,
  requested_by    uuid references employees default me(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on shipments (stage);
create index on shipments (lead_id) where lead_id is not null;

create table shipment_items (
  id          bigserial primary key,
  shipment_id uuid not null references shipments on delete cascade,
  name        text not null check (length(btrim(name)) > 0),    -- alat
  qty         numeric(10, 2) check (qty is null or qty > 0),
  unit        text,
  asset_id    uuid references assets on delete set null,        -- aset Crustea yang ikut dikirim
  sort        int not null default 0
);
create index on shipment_items (shipment_id);

create table shipment_events (
  id          bigserial primary key,
  shipment_id uuid not null references shipments on delete cascade,
  actor       uuid references employees,
  action      text not null check (action in ('create', 'edit', 'stage', 'note')),
  from_stage  text,
  to_stage    text,
  note        text,
  created_at  timestamptz not null default now()
);
create index on shipment_events (shipment_id, created_at);

-- Buku alamat: kontak (nama + no. HP) dan lokasi (nama + alamat lengkap). Terisi otomatis dari kiriman baru.
create table delivery_book (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('contact', 'location')),
  name       text not null check (length(btrim(name)) > 0),
  detail     text,                                              -- no. HP (kontak) / alamat lengkap (lokasi)
  note       text,
  created_at timestamptz not null default now()
);
create unique index delivery_book_name on delivery_book (kind, lower(btrim(name)));

-- Tarif ongkir hasil cek (Raja Ongkir, berdu.id, dll.) untuk tombol Cek ongkir.
create table shipping_rates (
  id          bigserial primary key,
  region      text not null check (region in ('jawa', 'luar_jawa')),
  origin      text not null,
  destination text not null,
  courier     text not null,
  service     text,
  eta_days    text,
  price       bigint not null check (price >= 0),
  discount    numeric(5, 4) check (discount is null or (discount >= 0 and discount < 1)),
  final_price bigint generated always as (round(price * (1 - coalesce(discount, 0)))::bigint) stored,
  notes       text,
  conclusion  text check (conclusion in ('recommended', 'cheapest')),
  source      text,
  checked_on  date
);
create index on shipping_rates (lower(origin), lower(destination));

-- ---------- Pengaman kolom & nomor ----------
create function prepare_shipment() returns trigger
language plpgsql set search_path = public as $$
declare
  v_api boolean := current_user in ('authenticated', 'anon');
begin
  new.purpose := btrim(new.purpose);
  if coalesce(jsonb_typeof(new.options), '') <> 'array' then raise exception 'Opsi ongkir tidak valid.'; end if;
  if jsonb_array_length(new.options) > 6 then raise exception 'Maksimal 6 opsi ongkir.'; end if;
  if tg_op = 'INSERT' then
    if v_api then
      new.stage := 'requested';
      new.stage_since := now();
      new.requested_by := me();
      new.chosen_option := null;
      new.received_on := null;
      new.received_time := null;
      new.condition := null;
    end if;
    if new.number is null then
      perform pg_advisory_xact_lock(hashtext('shipment-number'));
      select 'K-' || lpad((coalesce(max(nullif(regexp_replace(number, '\D', '', 'g'), '')::int), 0) + 1)::text, 3, '0')
        into new.number from shipments;
    end if;
  else
    new.id := old.id;
    new.number := old.number;
    new.created_at := old.created_at;
    if v_api then
      -- Tahap, ongkir yang disetujui, dan data penerimaan hanya lewat change_shipment_stage.
      new.stage := old.stage;
      new.stage_since := old.stage_since;
      new.requested_by := old.requested_by;
      new.chosen_option := old.chosen_option;
      new.received_on := old.received_on;
      new.received_time := old.received_time;
      new.condition := old.condition;
      if old.stage in ('done', 'cancelled') then
        raise exception 'Pengiriman yang sudah selesai atau batal tidak bisa diubah.';
      end if;
      -- Setelah ongkir disetujui, opsi ongkir dikunci.
      if old.stage <> 'requested' then
        new.options := old.options;
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger trg_shipment_prepare
before insert or update on shipments
for each row execute function prepare_shipment();

-- Kiriman baru: riwayat, notifikasi F&A, dan kontak/lokasi baru masuk buku alamat.
create function after_shipment_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into shipment_events (shipment_id, actor, action, to_stage) values (new.id, me(), 'create', new.stage);
  if new.stage = 'requested' then
    perform notify_people(dept_people('FA'), 'delivery',
      new.number || ' · Permintaan pengiriman perlu persetujuan ongkir: ' || new.purpose, '/pengiriman/' || new.id);
  end if;
  insert into delivery_book (kind, name, detail)
  select k, n, d from (values ('contact', new.sender_name, new.sender_phone), ('contact', new.receiver_name, new.receiver_phone),
                              ('location', new.sender_location, new.sender_address),
                              ('location', new.receiver_location, new.receiver_address)) v(k, n, d)
   where nullif(btrim(coalesce(n, '')), '') is not null
  on conflict (kind, lower(btrim(name))) do nothing;
  return new;
end $$;

create trigger trg_shipment_created
after insert on shipments
for each row execute function after_shipment_insert();

-- ---------- RLS ----------
alter table shipments       enable row level security;
alter table shipment_items  enable row level security;
alter table shipment_events enable row level security;
alter table delivery_book   enable row level security;
alter table shipping_rates  enable row level security;

create policy read_shipments on shipments for select using ((select me()) is not null);
-- Semua karyawan boleh meminta pengiriman; ubah = peminta atau TechOps/F&A/admin/CEO.
create policy insert_shipments on shipments for insert with check ((select me()) is not null);
create policy update_shipments on shipments for update
  using (requested_by = (select me()) or (select can_manage_shipments()))
  with check (requested_by = (select me()) or (select can_manage_shipments()));
create policy delete_shipments on shipments for delete
  using (stage = 'requested' and (requested_by = (select me()) or (select can_manage_shipments())));

create policy read_shipment_items on shipment_items for select using ((select me()) is not null);
create policy write_shipment_items on shipment_items for all
  using (exists (select 1 from shipments s where s.id = shipment_id and s.stage not in ('done', 'cancelled')
                 and (s.requested_by = (select me()) or (select can_manage_shipments()))))
  with check (exists (select 1 from shipments s where s.id = shipment_id and s.stage not in ('done', 'cancelled')
                      and (s.requested_by = (select me()) or (select can_manage_shipments()))));

create policy read_shipment_events on shipment_events for select using ((select me()) is not null);

create policy read_delivery_book on delivery_book for select using ((select me()) is not null);
create policy write_delivery_book on delivery_book for all
  using ((select can_manage_shipments())) with check ((select can_manage_shipments()));

create policy read_shipping_rates on shipping_rates for select using ((select me()) is not null);
create policy write_shipping_rates on shipping_rates for all
  using ((select can_manage_shipments())) with check ((select can_manage_shipments()));

-- ---------- C. Alur tahap ----------
create function shipment_stage_label(p text) returns text
language sql immutable as $$
  select case p when 'requested' then 'Diminta' when 'approved' then 'Ongkir disetujui' when 'booked' then 'Booking'
    when 'in_transit' then 'Dalam perjalanan' when 'received' then 'Diterima' when 'done' then 'Selesai'
    when 'cancelled' then 'Batal' else p end
$$;

-- p_data per tahap:
--   approved   : {"option": 0}                       (F&A memilih opsi ongkir)
--   booked     : {"courier", "tracking_no", "ship_date"}
--   in_transit : {"courier", "tracking_no", "ship_date"}  (resi & tanggal kirim wajib)
--   received   : {"received_on", "received_time", "condition", "handover_url"}
--   done       : {"nota_url", "paid_by", "payer_name", "shipping_cost", "extra_cost"}
create function change_shipment_stage(p_id uuid, p_to text, p_note text default null, p_data jsonb default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me     uuid := me();
  v_s      shipments;
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
  v_data   jsonb := coalesce(p_data, '{}');
  v_today  date := (now() at time zone 'Asia/Jakarta')::date;
  v_mgr    boolean := can_manage_shipments();
  v_fin    boolean := is_request_reviewer() or my_role() in ('ceo');
  v_own    boolean;
  v_ok     boolean := false;
  v_opt    jsonb;
  v_idx    int;
  v_date   date;
  v_extra  text;
  v_cond   text;
  v_courier text;
  v_track  text;
  v_link   text := '/pengiriman/' || p_id;
  v_item   record;
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  select * into v_s from shipments where id = p_id for update;
  if not found then raise exception 'Pengiriman tidak ditemukan.'; end if;
  v_own := v_s.requested_by = v_me or v_mgr;

  v_ok := case p_to
    when 'approved'   then v_fin and v_s.stage = 'requested'
    when 'booked'     then v_own and v_s.stage = 'approved'
    when 'in_transit' then v_own and v_s.stage in ('approved', 'booked')
    when 'received'   then v_own and v_s.stage = 'in_transit'
    when 'done'       then v_mgr and v_s.stage = 'received'
    when 'cancelled'  then v_own and v_s.stage in ('requested', 'approved', 'booked')
    when 'requested'  then v_fin and v_s.stage in ('approved', 'booked')       -- kembalikan untuk revisi ongkir
    else false end;
  if not coalesce(v_ok, false) then
    raise exception 'Tahap tidak bisa diubah dari "%" ke "%".', shipment_stage_label(v_s.stage), shipment_stage_label(p_to);
  end if;
  if p_to in ('cancelled', 'requested') and v_note is null then raise exception 'Tuliskan alasannya.'; end if;

  if p_to = 'approved' then
    begin
      v_idx := (v_data->>'option')::int;
    exception when others then v_idx := null;
    end;
    v_opt := v_s.options -> v_idx;
    if v_idx is null or v_opt is null then raise exception 'Pilih salah satu opsi ongkir.'; end if;
    update shipments
       set chosen_option = v_idx, courier = coalesce(nullif(btrim(concat_ws(' ', v_opt->>'courier', v_opt->>'service')), ''), courier),
           shipping_cost = nullif(v_opt->>'price', '')::bigint
     where id = p_id;
    v_extra := 'Ongkir disetujui: ' || concat_ws(' ', v_opt->>'courier', v_opt->>'service') || ' Rp' ||
               replace(to_char(coalesce(nullif(v_opt->>'price', '')::bigint, 0), 'FM999G999G999'), ',', '.');
  elsif p_to in ('booked', 'in_transit') then
    v_courier := nullif(btrim(coalesce(v_data->>'courier', '')), '');
    v_track := nullif(btrim(coalesce(v_data->>'tracking_no', '')), '');
    begin
      v_date := nullif(v_data->>'ship_date', '')::date;
    exception when others then v_date := null;
    end;
    if p_to = 'in_transit' and coalesce(v_date, v_s.ship_date) is null then raise exception 'Isi tanggal kirim.'; end if;
    if coalesce(v_date, v_s.ship_date) > v_today and p_to = 'in_transit' then
      raise exception 'Tanggal kirim tidak boleh di masa depan.';
    end if;
    update shipments
       set courier = coalesce(v_courier, courier), tracking_no = coalesce(v_track, tracking_no),
           ship_date = coalesce(v_date, ship_date)
     where id = p_id;
    v_extra := concat_ws(' · ', v_courier, case when v_track is not null then 'resi ' || v_track end,
                         case when v_date is not null then 'kirim ' || to_char(v_date, 'DD-MM-YYYY') end);
  elsif p_to = 'received' then
    begin
      v_date := (v_data->>'received_on')::date;
    exception when others then v_date := null;
    end;
    v_cond := coalesce(nullif(v_data->>'condition', ''), 'good');
    if v_date is null or v_date > v_today then raise exception 'Tanggal terima belum diisi atau di masa depan.'; end if;
    if v_cond not in ('good', 'minor_damage', 'major_damage', 'short') then raise exception 'Kondisi barang tidak dikenal.'; end if;
    if v_cond <> 'good' and v_note is null then raise exception 'Jelaskan kerusakan / kekurangan barang.'; end if;
    update shipments
       set received_on = v_date,
           received_time = nullif(v_data->>'received_time', '')::time,
           condition = v_cond,
           handover_url = coalesce(nullif(btrim(coalesce(v_data->>'handover_url', '')), ''), handover_url)
     where id = p_id;
    v_extra := 'Diterima ' || to_char(v_date, 'DD-MM-YYYY') || ' · kondisi ' ||
               case v_cond when 'good' then 'baik' when 'minor_damage' then 'rusak ringan'
                           when 'major_damage' then 'rusak berat' else 'kurang jumlah' end;
    -- Aset Crustea yang ikut dikirim: lokasi & penerima ikut pindah.
    for v_item in select i.asset_id, i.name from shipment_items i where i.shipment_id = p_id and i.asset_id is not null loop
      update assets
         set location = coalesce(nullif(btrim(coalesce(v_s.receiver_location, '')), ''), location),
             holder = coalesce(nullif(btrim(coalesce(v_s.receiver_name, '')), ''), holder)
       where id = v_item.asset_id;
      insert into asset_events (asset_id, actor, action, note)
      values (v_item.asset_id, v_me, 'note',
              'Dikirim lewat ' || v_s.number || ' · diterima ' || to_char(v_date, 'DD-MM-YYYY') ||
              coalesce(' di ' || nullif(v_s.receiver_location, ''), '') || coalesce(' oleh ' || nullif(v_s.receiver_name, ''), ''));
    end loop;
  elsif p_to = 'done' then
    update shipments
       set nota_url = coalesce(nullif(btrim(coalesce(v_data->>'nota_url', '')), ''), nota_url),
           paid_by = coalesce(nullif(v_data->>'paid_by', ''), paid_by),
           payer_name = coalesce(nullif(btrim(coalesce(v_data->>'payer_name', '')), ''), payer_name),
           shipping_cost = coalesce(nullif(v_data->>'shipping_cost', '')::bigint, shipping_cost),
           extra_cost = coalesce(nullif(v_data->>'extra_cost', '')::bigint, extra_cost)
     where id = p_id;
    select * into v_s from shipments where id = p_id;
    if v_s.nota_url is null then raise exception 'Isi link nota / resi pembayaran dulu.'; end if;
    if v_s.paid_by is null then raise exception 'Pilih siapa yang membayar ongkir.'; end if;
    if v_s.paid_by = 'employee' and v_s.payer_name is null then raise exception 'Isi nama yang menalangi ongkir.'; end if;
  end if;

  update shipments set stage = p_to, stage_since = now() where id = p_id;
  insert into shipment_events (shipment_id, actor, action, from_stage, to_stage, note)
  values (p_id, v_me, 'stage', v_s.stage, p_to, nullif(concat_ws(E'\n', nullif(v_extra, ''), v_note), ''));

  if p_to in ('approved', 'requested', 'received', 'cancelled') then
    perform notify_people(array[v_s.requested_by] || dept_people('TO'), 'delivery',
      v_s.number || ' · ' || shipment_stage_label(p_to) || ': ' || v_s.purpose, v_link);
  end if;
  if p_to = 'received' then
    perform notify_people(dept_people('FA'), 'delivery',
      v_s.number || ' · Barang diterima, lengkapi nota ongkir: ' || v_s.purpose, v_link);
  end if;
end $$;

create function add_shipment_note(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if me() is null then raise exception 'Akses ditolak.'; end if;
  if v_note is null then raise exception 'Catatan kosong.'; end if;
  if not exists (select 1 from shipments where id = p_id) then raise exception 'Pengiriman tidak ditemukan.'; end if;
  insert into shipment_events (shipment_id, actor, action, note) values (p_id, me(), 'note', v_note);
end $$;

revoke execute on function change_shipment_stage(uuid, text, text, jsonb) from public, anon;
revoke execute on function add_shipment_note(uuid, text) from public, anon;
grant execute on function change_shipment_stage(uuid, text, text, jsonb) to authenticated;
grant execute on function add_shipment_note(uuid, text) to authenticated;
