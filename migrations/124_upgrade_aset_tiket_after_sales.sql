-- =====================================================================
-- 124 - Upgrade Aset (Garansi, IMEI, Vendor, Komponen, Akses BDS)
--       & Tiket After Sales (Tanpa Wajib Lead, SLA PLTS/Non-PLTS,
--       Garansi/WO/HSP, Lampiran Drive, & Link Form Vendor HSP)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 123. Aman dijalankan ulang; tidak menghapus data lama.
-- =====================================================================

-- =====================================================================
-- BAGIAN A: ASET — Garansi, IMEI, Vendor Pemasang, Kolom Bebas, & Tukar Komponen
-- =====================================================================
alter table public.assets
  add column if not exists imei text,
  add column if not exists warranty_expires_on date,
  add column if not exists vendor_name text,
  add column if not exists custom_fields jsonb not null default '[]'::jsonb;

create index if not exists idx_assets_warranty_expires
  on public.assets (warranty_expires_on)
  where warranty_expires_on is not null and status <> 'disposed';

-- Helper hak kelola aset (diperluas mencakup BDS sesuai permintaan):
-- TechOps (TO), Finance/Reviewer (FA/Admin/CEO), dan tim Sales / BDS.
create or replace function public.can_manage_assets() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select
    public.me() is not null
    and coalesce(
      public.is_techops()
      or public.is_request_reviewer()
      or public.my_dept() = 'BDS',
      false
    )
$$;
revoke execute on function public.can_manage_assets() from public, anon;
grant execute on function public.can_manage_assets() to authenticated, service_role;

-- Perbarui RLS tabel assets agar tim BDS bisa tambah & ubah data aset.
drop policy if exists insert_assets on public.assets;
create policy insert_assets on public.assets for insert
  to authenticated
  with check ((select public.can_manage_assets()));

drop policy if exists update_assets on public.assets;
create policy update_assets on public.assets for update
  to authenticated
  using ((select public.can_manage_assets()))
  with check ((select public.can_manage_assets()));

-- Tabel kecil riwayat tukar komponen & nomor seri part pada aset.
create table if not exists public.asset_component_swaps (
  id             bigserial primary key,
  asset_id       uuid not null references public.assets(id) on delete cascade,
  swapped_on     date not null default (now() at time zone 'Asia/Jakarta')::date,
  component_name text not null check (length(trim(component_name)) > 0),
  old_serial     text,
  new_serial     text,
  vendor_name    text,
  ticket_id      uuid references public.after_sales_tickets(id) on delete set null,
  note           text,
  created_by     uuid references public.employees(id) on delete set null default public.me(),
  created_at     timestamptz not null default now()
);

create index if not exists idx_asset_component_swaps_asset
  on public.asset_component_swaps (asset_id, swapped_on desc, id desc);
create index if not exists idx_asset_component_swaps_ticket
  on public.asset_component_swaps (ticket_id) where ticket_id is not null;

alter table public.asset_component_swaps enable row level security;

drop policy if exists read_asset_component_swaps on public.asset_component_swaps;
create policy read_asset_component_swaps on public.asset_component_swaps for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists insert_asset_component_swaps on public.asset_component_swaps;
create policy insert_asset_component_swaps on public.asset_component_swaps for insert
  to authenticated
  with check ((select public.can_manage_assets()));

drop policy if exists delete_asset_component_swaps on public.asset_component_swaps;
create policy delete_asset_component_swaps on public.asset_component_swaps for delete
  to authenticated
  using ((select public.can_manage_assets()));

-- Perbarui add_asset_log agar BDS (via can_manage_assets) bisa mencatat pemeliharaan & opname.
create or replace function public.add_asset_log(
  p_id uuid,
  p_action text,
  p_note text,
  p_done_on date default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_date date := coalesce(p_done_on, (now() at time zone 'Asia/Jakarta')::date);
begin
  if public.me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_action not in ('maintenance', 'opname', 'note') then raise exception 'Jenis catatan tidak dikenal.'; end if;
  if p_action <> 'note' and not public.can_manage_assets() then
    raise exception 'Hanya TechOps, Finance, BDS, atau Admin yang mencatat pemeliharaan dan stock opname.' using errcode = '42501';
  end if;
  if v_note is null then raise exception 'Keterangan wajib diisi.'; end if;
  if v_date > (now() at time zone 'Asia/Jakarta')::date then raise exception 'Tanggal tidak boleh di masa depan.'; end if;
  if not exists (select 1 from public.assets where id = p_id) then raise exception 'Aset tidak ditemukan.'; end if;
  insert into public.asset_events (asset_id, actor, action, note, done_on)
  values (p_id, public.me(), p_action, v_note, case when p_action = 'note' then null else v_date end);
end $$;
revoke execute on function public.add_asset_log(uuid, text, text, date) from public, anon;
grant execute on function public.add_asset_log(uuid, text, text, date) to authenticated;

-- Perbarui change_asset_status:
-- BDS boleh melakukan semua aksi operasional aset termasuk registrasi kode & nilai buku serta penempatan/tarik gudang;
-- Persetujuan / penolakan penghapusan aset (disposed / disposal_rejected) tetap khusus CEO + Head F&A (dan Admin).
create or replace function public.change_asset_status(
  p_id uuid,
  p_to text,
  p_note text default null,
  p_data jsonb default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me        uuid := public.me();
  v_a         public.assets;
  v_note      text := nullif(trim(coalesce(p_note, '')), '');
  v_to        boolean := public.is_techops();
  v_fin       boolean := public.is_request_reviewer();
  v_bds       boolean := public.my_dept() = 'BDS';
  v_ceo       boolean := public.my_role() in ('ceo', 'admin');
  v_fa        boolean := public.is_fa_head();
  v_ok        boolean := false;
  v_new       text := p_to;
  v_year      text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY');
  v_code      text;
  v_extra     text;
  v_value     bigint;
  v_life      int;
  v_loc       text;
  v_holder    text;
  v_holder_id uuid;
  v_lead      uuid;
  v_link      text := '/aset/' || p_id;
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  select * into v_a from public.assets where id = p_id for update;
  if not found then raise exception 'Aset tidak ditemukan.'; end if;

  v_ok := case p_to
    when 'registered'        then ((v_fin or v_bds) and v_a.status = 'received') or ((v_to or v_bds) and v_a.status in ('placed', 'damaged', 'lost'))
    when 'placed'            then (v_to or v_bds) and v_a.status in ('registered', 'damaged')
    when 'damaged'           then v_a.status in ('registered', 'placed')
    when 'lost'              then v_a.status in ('registered', 'placed', 'damaged')
    when 'disposal_proposed' then v_a.status in ('registered', 'placed', 'damaged', 'lost')
    when 'disposed'          then (v_ceo or v_fa) and v_a.status = 'disposal_proposed'
    when 'disposal_rejected' then (v_ceo or v_fa) and v_a.status = 'disposal_proposed'
    else false end;
  if not coalesce(v_ok, false) then
    raise exception 'Status aset tidak bisa diubah ke "%".', p_to;
  end if;
  if (p_to in ('damaged', 'lost', 'disposal_proposed', 'disposal_rejected')
      or (p_to = 'registered' and v_a.status <> 'received')) and v_note is null then
    raise exception 'Keterangan/alasan wajib diisi.';
  end if;

  if p_to = 'registered' and v_a.status = 'received' then
    begin
      v_value := (p_data->>'value')::bigint;
      v_life := nullif(p_data->>'useful_life_months', '')::int;
    exception when others then
      raise exception 'Nilai aset atau umur manfaat tidak valid.';
    end;
    v_loc := nullif(trim(coalesce(p_data->>'location', '')), '');
    if v_value is null or v_value < 0 then raise exception 'Nilai perolehan aset wajib diisi.'; end if;
    if v_loc is null then raise exception 'Lokasi aset wajib diisi.'; end if;
    if v_life is not null and v_life <= 0 then raise exception 'Umur manfaat harus lebih dari 0 bulan.'; end if;
    perform pg_advisory_xact_lock(hashtext('asset-code:' || v_year));
    select 'AST-' || v_year || '-' || lpad((coalesce(max(split_part(code, '-', 3)::int), 0) + 1)::text, 3, '0')
      into v_code
      from public.assets where code like 'AST-' || v_year || '-%';
    update public.assets
       set code = v_code, value = v_value, useful_life_months = v_life, location = v_loc,
           registered_on = (now() at time zone 'Asia/Jakarta')::date
     where id = p_id;
    v_extra := 'Kode aset ' || v_code || ' · lokasi ' || v_loc || ' · Rp' ||
               replace(to_char(v_value, 'FM999G999G999G999'), ',', '.');
  elsif p_to = 'placed' then
    v_holder := nullif(trim(coalesce(p_data->>'holder', '')), '');
    v_loc := nullif(trim(coalesce(p_data->>'location', '')), '');
    if v_holder is null or v_loc is null then raise exception 'Isi penerima dan lokasi penempatan.'; end if;
    begin
      v_lead := nullif(p_data->>'lead_id', '')::uuid;
    exception when others then v_lead := null;
    end;
    select e.id into v_holder_id
      from public.employees e
     where e.is_active
       and e.id::text = nullif(trim(coalesce(p_data->>'holder_id', '')), '');
    update public.assets
       set holder = v_holder,
           location = v_loc,
           lead_id = coalesce(v_lead, lead_id),
           holder_id = v_holder_id, -- [088]
           reference = coalesce(nullif(trim(coalesce(p_data->>'reference', '')), ''), reference)
     where id = p_id;
    v_extra := 'Ditempatkan di ' || v_loc || ' · penerima ' || v_holder;
  elsif p_to = 'disposal_proposed' then
    update public.assets
       set prev_status = v_a.status, disposal_ceo_by = null, disposal_ceo_at = null,
           disposal_fa_by = null, disposal_fa_at = null
     where id = p_id;
  elsif p_to = 'disposal_rejected' then
    v_new := coalesce(v_a.prev_status, 'registered');
    v_extra := 'Usulan penghapusan ditolak.';
    update public.assets
       set disposal_ceo_by = null, disposal_ceo_at = null, disposal_fa_by = null, disposal_fa_at = null
     where id = p_id;
  elsif p_to = 'disposed' then
    if public.my_role() = 'ceo' or (public.my_role() = 'admin' and v_a.disposal_ceo_by is null) then
      if v_a.disposal_ceo_by is not null then raise exception 'CEO sudah menyetujui penghapusan ini.'; end if;
      update public.assets set disposal_ceo_by = v_me, disposal_ceo_at = now() where id = p_id;
      v_extra := 'Penghapusan disetujui CEO.';
    else
      if v_a.disposal_fa_by is not null then raise exception 'Head F&A sudah menyetujui penghapusan ini.'; end if;
      update public.assets set disposal_fa_by = v_me, disposal_fa_at = now() where id = p_id;
      v_extra := 'Penghapusan disetujui Head F&A.';
    end if;
    select * into v_a from public.assets where id = p_id;
    if v_a.disposal_ceo_by is null or v_a.disposal_fa_by is null then
      v_new := 'disposal_proposed';
    else
      v_extra := v_extra || ' Aset dikeluarkan dari pembukuan.';
    end if;
  end if;

  if v_new <> v_a.status then
    update public.assets set status = v_new, status_since = now() where id = p_id;
  end if;
  insert into public.asset_events (asset_id, actor, action, from_status, to_status, note)
  values (p_id, v_me, 'status', v_a.status, v_new, nullif(concat_ws(E'\n', v_extra, v_note), ''));

  if p_to in ('damaged', 'lost') then
    perform public.notify_people(public.dept_people('TO'), 'asset',
      coalesce(v_a.code, 'Aset') || ' · Dilaporkan ' || case p_to when 'damaged' then 'rusak' else 'hilang' end ||
      ': ' || v_a.name, v_link);
  elsif p_to = 'disposal_proposed' then
    perform public.notify_people(public.dept_people('FA', true) ||
                          array(select id from public.employees where is_active and app_role = 'ceo'), 'asset',
      coalesce(v_a.code, 'Aset') || ' · Usulan penghapusan perlu persetujuan: ' || v_a.name, v_link);
  elsif v_new = 'disposed' then
    perform public.notify_people(public.dept_people('FA') || array[v_a.created_by], 'asset',
      coalesce(v_a.code, 'Aset') || ' · Aset dihapus dari pembukuan: ' || v_a.name, v_link);
  end if;
end $$;
revoke execute on function public.change_asset_status(uuid, text, text, jsonb) from public, anon;
grant execute on function public.change_asset_status(uuid, text, text, jsonb) to authenticated;

-- =====================================================================
-- BAGIAN B: TIKET AFTER SALES — Tanpa Wajib Lead, Pelanggan, Garansi/WO/SLA/HSP, & Token Vendor
-- =====================================================================
alter table public.after_sales_tickets
  alter column lead_id drop not null;

alter table public.after_sales_tickets
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists customer_name text,
  add column if not exists sla_category text not null default 'non_plts',
  add column if not exists warranty_decision text not null default 'pending',
  add column if not exists warranty_reason text,
  add column if not exists vendor_name text,
  add column if not exists wo_number text,
  add column if not exists service_quote_status text not null default 'none',
  add column if not exists service_quote_amount bigint,
  add column if not exists service_quote_items jsonb not null default '[]'::jsonb,
  add column if not exists service_paid_at date,
  add column if not exists sla_due_on date,
  add column if not exists manufacturer_claim_status text not null default 'none',
  add column if not exists vendor_share_token text,
  add column if not exists vendor_token_expires_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'after_sales_tickets_sla_category_check') then
    alter table public.after_sales_tickets add constraint after_sales_tickets_sla_category_check
      check (sla_category in ('plts', 'non_plts'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'after_sales_tickets_warranty_decision_check') then
    alter table public.after_sales_tickets add constraint after_sales_tickets_warranty_decision_check
      check (warranty_decision in ('pending', 'in_warranty', 'out_of_warranty'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'after_sales_tickets_service_quote_status_check') then
    alter table public.after_sales_tickets add constraint after_sales_tickets_service_quote_status_check
      check (service_quote_status in ('none', 'draft', 'sent', 'approved', 'rejected', 'paid'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'after_sales_tickets_service_quote_amount_check') then
    alter table public.after_sales_tickets add constraint after_sales_tickets_service_quote_amount_check
      check (service_quote_amount is null or service_quote_amount >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'after_sales_tickets_mfr_claim_status_check') then
    alter table public.after_sales_tickets add constraint after_sales_tickets_mfr_claim_status_check
      check (manufacturer_claim_status in ('none', 'submitted', 'in_review', 'approved', 'replaced', 'rejected'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'after_sales_tickets_context_check') then
    alter table public.after_sales_tickets add constraint after_sales_tickets_context_check
      check (
        lead_id is not null
        or asset_id is not null
        or customer_id is not null
        or length(trim(coalesce(customer_name, ''))) > 0
      );
  end if;
end $$;

create unique index if not exists idx_after_sales_tickets_vendor_token
  on public.after_sales_tickets (vendor_share_token)
  where vendor_share_token is not null;

create index if not exists idx_after_sales_tickets_customer
  on public.after_sales_tickets (customer_id, opened_at desc)
  where customer_id is not null;

create index if not exists idx_after_sales_tickets_asset
  on public.after_sales_tickets (asset_id, opened_at desc)
  where asset_id is not null;

create index if not exists idx_after_sales_tickets_sla_due
  on public.after_sales_tickets (sla_due_on)
  where status <> 'closed' and sla_due_on is not null;

-- Izinkan aksi 'vendor_update' pada riwayat tiket (untuk input diagnosa/BA dari link form vendor HSP).
alter table public.after_sales_ticket_events
  drop constraint if exists after_sales_ticket_events_action_check;
alter table public.after_sales_ticket_events
  add constraint after_sales_ticket_events_action_check
  check (action in ('open', 'status', 'escalate', 'note', 'survey', 'vendor_update'));

-- Trigger penaut customer_id otomatis di after_sales_tickets (lead -> aset -> nama pelanggan).
create or replace function public.link_ticket_customer() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cid  uuid := new.customer_id;
  v_name text := nullif(btrim(coalesce(new.customer_name, '')), '');
begin
  if v_cid is null and new.lead_id is not null then
    select customer_id, coalesce(v_name, customer) into v_cid, v_name
      from public.sales_leads where id = new.lead_id;
  end if;
  if v_cid is null and new.asset_id is not null then
    select customer_id, coalesce(v_name, holder) into v_cid, v_name
      from public.assets where id = new.asset_id;
  end if;
  if v_cid is null and v_name is not null then
    v_cid := public.customer_for(v_name, true);
  end if;
  new.customer_id := v_cid;
  new.customer_name := v_name;
  return new;
end $$;
revoke execute on function public.link_ticket_customer() from public, anon, authenticated;

drop trigger if exists trg_after_sales_ticket_zz_customer on public.after_sales_tickets;
create trigger trg_after_sales_ticket_zz_customer
before insert or update on public.after_sales_tickets
for each row execute function public.link_ticket_customer();

-- Backfill customer_id & sla_due_on untuk tiket lama yang sudah ada.
update public.after_sales_tickets t
   set customer_id = coalesce(
         t.customer_id,
         (select l.customer_id from public.sales_leads l where l.id = t.lead_id),
         (select a.customer_id from public.assets a where a.id = t.asset_id)
       ),
       customer_name = coalesce(
         t.customer_name,
         (select l.customer from public.sales_leads l where l.id = t.lead_id),
         (select a.holder from public.assets a where a.id = t.asset_id)
       ),
       sla_due_on = coalesce(
         t.sla_due_on,
         (t.opened_at at time zone 'Asia/Jakarta')::date + (case when t.sla_category = 'plts' then 14 else 7 end)
       )
 where t.customer_id is null or t.sla_due_on is null;

-- Saat 2 pelanggan digabung di /pelanggan, tiket ikut pindah ke pelanggan tujuan.
create or replace function public.merge_customers(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_from text;
  v_into text;
begin
  if not public.can_manage_customers() then
    raise exception 'Hanya CMO, CEO, admin, TechOps, atau F&A yang bisa menggabungkan pelanggan.' using errcode = '42501';
  end if;
  if p_from = p_into then raise exception 'Pilih dua pelanggan yang berbeda.'; end if;
  select name into v_from from public.customers where id = p_from;
  select name into v_into from public.customers where id = p_into;
  if v_from is null or v_into is null then raise exception 'Pelanggan tidak ditemukan.'; end if;
  update public.customer_names      set customer_id = p_into where customer_id = p_from;
  update public.sales_leads         set customer_id = p_into where customer_id = p_from;
  update public.aqua_projects       set customer_id = p_into where customer_id = p_from;
  update public.shipments           set customer_id = p_into where customer_id = p_from;
  update public.assets              set customer_id = p_into where customer_id = p_from;
  update public.after_sales_tickets set customer_id = p_into where customer_id = p_from;
  update public.customers c set note = concat_ws(E'\n', c.note, f.note), updated_at = now()
    from public.customers f where c.id = p_into and f.id = p_from and f.note is not null;
  delete from public.customers where id = p_from;
  insert into public.audit_log (table_name, row_id, action, old_data, new_data, actor)
  values ('customers', p_into::text, 'customer_merge',
          jsonb_build_object('id', p_from, 'name', v_from), jsonb_build_object('id', p_into, 'name', v_into), public.me());
end $$;
revoke execute on function public.merge_customers(uuid, uuid) from public, anon;
grant execute on function public.merge_customers(uuid, uuid) to authenticated;

-- Helper hak kelola tiket & unggah lampiran tiket (Sales/BDS, TechOps, AQ, Order Owner, pembuat tiket, Admin, CEO).
create or replace function public.can_manage_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select
    public.me() is not null
    and exists (
      select 1
        from public.after_sales_tickets t
        left join public.sales_leads l on l.id = t.lead_id
       where t.id = p_ticket_id
         and (
           t.opened_by = public.me()
           or l.sales_id = public.me()
           or public.is_sales_manager()
           or public.is_techops()
           or public.my_dept() in ('BDS', 'TO', 'AQ')
           or public.my_role() in ('admin', 'ceo')
         )
    )
$$;
revoke execute on function public.can_manage_ticket(uuid) from public, anon;
grant execute on function public.can_manage_ticket(uuid) to authenticated, service_role;

-- Helper hitung tanggal jatuh tempo SLA (+14 hari PLTS / +7 hari Non-PLTS).
-- Untuk tiket di luar garansi, SLA mulai dihitung sejak service_paid_at (jika belum dibayar, null).
create or replace function public.compute_ticket_sla_due(
  p_sla_category text,
  p_warranty_decision text,
  p_service_paid_at date,
  p_base_date date
) returns date
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_warranty_decision = 'out_of_warranty' and p_service_paid_at is null then null
    else coalesce(
      case when p_warranty_decision = 'out_of_warranty' then p_service_paid_at else null end,
      p_base_date
    ) + case when p_sla_category = 'plts' then 14 else 7 end
  end
$$;
revoke execute on function public.compute_ticket_sla_due(text, text, date, date) from public, anon;
grant execute on function public.compute_ticket_sla_due(text, text, date, date) to authenticated, service_role;

-- Ganti versi lama create_after_sales_ticket agar tidak menimbulkan overload ambigu.
drop function if exists public.create_after_sales_ticket(uuid, text, text, text, jsonb, uuid, text);

create or replace function public.create_after_sales_ticket(
  p_lead_id                   uuid default null,
  p_priority                  text default 'p2',
  p_title                     text default '',
  p_symptoms                  text default '',
  p_precheck                  jsonb default '{}'::jsonb,
  p_asset_id                  uuid default null,
  p_program_label             text default null,
  p_customer_id               uuid default null,
  p_customer_name             text default null,
  p_sla_category              text default null,
  p_warranty_decision         text default 'pending',
  p_warranty_reason           text default null,
  p_vendor_name               text default null,
  p_wo_number                 text default null,
  p_service_quote_status      text default 'none',
  p_service_paid_at           date default null,
  p_sla_due_on                date default null,
  p_manufacturer_claim_status text default 'none'
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me          uuid := public.me();
  v_lead        record;
  v_asset       record;
  v_lead_id     uuid := p_lead_id;
  v_cust_id     uuid := p_customer_id;
  v_cust_name   text := nullif(trim(coalesce(p_customer_name, '')), '');
  v_num         text;
  v_id          uuid;
  v_prio        text := lower(trim(coalesce(p_priority, 'p2')));
  v_title       text := trim(coalesce(p_title, ''));
  v_symptoms    text := trim(coalesce(p_symptoms, ''));
  v_prog        text := nullif(trim(coalesce(p_program_label, '')), '');
  v_level       text := case when v_prio in ('p1', 'p2') then 'l2' else 'l1' end;
  v_sla_cat     text := lower(trim(coalesce(p_sla_category, '')));
  v_warranty    text := lower(trim(coalesce(p_warranty_decision, 'pending')));
  v_w_reason    text := nullif(trim(coalesce(p_warranty_reason, '')), '');
  v_vendor      text := nullif(trim(coalesce(p_vendor_name, '')), '');
  v_wo          text := nullif(trim(coalesce(p_wo_number, '')), '');
  v_quote_st    text := lower(trim(coalesce(p_service_quote_status, 'none')));
  v_mfr_st      text := lower(trim(coalesce(p_manufacturer_claim_status, 'none')));
  v_today       date := (now() at time zone 'Asia/Jakarta')::date;
  v_sla_due     date := p_sla_due_on;
  v_prefix      text;
  v_label_cust  text;
  v_targets     uuid[];
  v_link        text;
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if v_prio not in ('p1', 'p2', 'p3') then raise exception 'Prioritas harus P1, P2, atau P3.'; end if;
  if length(v_title) = 0 then raise exception 'Ringkasan keluhan wajib diisi.'; end if;
  if v_warranty not in ('pending', 'in_warranty', 'out_of_warranty') then
    raise exception 'Status garansi tidak valid.';
  end if;
  if v_quote_st not in ('none', 'draft', 'sent', 'approved', 'rejected', 'paid') then
    raise exception 'Status penawaran servis tidak valid.';
  end if;
  if v_mfr_st not in ('none', 'submitted', 'in_review', 'approved', 'replaced', 'rejected') then
    raise exception 'Status klaim pabrikan tidak valid.';
  end if;

  if p_asset_id is not null then
    select id, code, name, category, lead_id, customer_id, holder, vendor_name, warranty_expires_on
      into v_asset
      from public.assets
     where id = p_asset_id;
    if not found then raise exception 'Aset tidak ditemukan.'; end if;
    if v_lead_id is null then v_lead_id := v_asset.lead_id; end if;
    if v_cust_id is null then v_cust_id := v_asset.customer_id; end if;
    if v_cust_name is null and v_asset.holder is not null then v_cust_name := v_asset.holder; end if;
    if v_vendor is null and v_asset.vendor_name is not null then v_vendor := v_asset.vendor_name; end if;
    if v_sla_cat = '' then
      v_sla_cat := case when v_asset.category in ('solar', 'smart_energy') then 'plts' else 'non_plts' end;
    end if;
  end if;

  if v_lead_id is not null then
    select id, number, customer, sales_id, order_channel, customer_id
      into v_lead
      from public.sales_leads
     where id = v_lead_id;
    if not found then raise exception 'Lead penjualan tidak ditemukan.'; end if;
    if v_cust_id is null then v_cust_id := v_lead.customer_id; end if;
    if v_cust_name is null then v_cust_name := v_lead.customer; end if;
    if v_prog is null then
      v_prog := case v_lead.order_channel
        when 'p4g' then 'Program P4G'
        when 'csr_grant' then 'Program CSR / Proyek'
        else null
      end;
    end if;
  end if;

  if v_cust_id is not null and v_cust_name is null then
    select name into v_cust_name from public.customers where id = v_cust_id;
  end if;

  if v_lead_id is null and p_asset_id is null and v_cust_id is null and v_cust_name is null then
    raise exception 'Pilih minimal salah satu: Penjualan/Lead, Aset, atau Pelanggan.';
  end if;

  if v_sla_cat not in ('plts', 'non_plts') then
    v_sla_cat := 'non_plts';
  end if;

  if v_sla_due is null then
    v_sla_due := public.compute_ticket_sla_due(v_sla_cat, v_warranty, p_service_paid_at, v_today);
  end if;

  v_num := public.next_ticket_number();
  insert into public.after_sales_tickets (
    number, lead_id, asset_id, customer_id, customer_name,
    priority, level, status, program_label,
    title, symptoms, precheck, opened_by,
    sla_category, warranty_decision, warranty_reason,
    vendor_name, wo_number, service_quote_status,
    service_paid_at, sla_due_on, manufacturer_claim_status
  ) values (
    v_num, v_lead_id, p_asset_id, v_cust_id, v_cust_name,
    v_prio, v_level, 'new', v_prog,
    v_title, v_symptoms, coalesce(p_precheck, '{}'::jsonb), v_me,
    v_sla_cat, v_warranty, v_w_reason,
    v_vendor, v_wo, v_quote_st,
    p_service_paid_at, v_sla_due, v_mfr_st
  ) returning id into v_id;

  insert into public.after_sales_ticket_events (ticket_id, actor, action, note)
  values (
    v_id, v_me, 'open',
    'Tiket ' || upper(v_prio) || ' (' || case when v_sla_cat = 'plts' then 'PLTS ≤ 14 hari' else 'Non-PLTS ≤ 7 hari' end || ') dibuka: ' || v_title
      || case when v_symptoms <> '' then E'\n' || v_symptoms else '' end
  );

  if v_lead_id is not null then
    insert into public.sales_lead_events (lead_id, action, actor, note)
    values (v_lead_id, 'complaint', v_me, '[' || v_num || ' · ' || upper(v_prio) || '] ' || v_title);
  end if;

  v_prefix := case v_prio
    when 'p1' then '[P1 KRITIS] '
    when 'p2' then '[P2 Penting] '
    else '[P3 Umum] '
  end;
  v_label_cust := coalesce(v_cust_name, 'Pelanggan');
  v_link := '/penjualan/tiket/' || v_id;

  v_targets := public.dept_people('TO');
  if v_lead_id is not null and v_lead.sales_id is not null then
    v_targets := array[v_lead.sales_id] || v_targets;
  else
    v_targets := v_targets || public.dept_people('BDS');
  end if;
  if v_prio = 'p1' then
    v_targets := v_targets || public.techops_heads();
  end if;

  perform public.notify_people(
    v_targets,
    'sales',
    v_prefix || v_num || ' · ' || v_label_cust || ': ' || left(v_title, 100),
    v_link
  );

  return v_id;
end $$;
revoke execute on function public.create_after_sales_ticket(
  uuid, text, text, text, jsonb, uuid, text, uuid, text, text, text, text, text, text, text, date, date, text
) from public, anon;
grant execute on function public.create_after_sales_ticket(
  uuid, text, text, text, jsonb, uuid, text, uuid, text, text, text, text, text, text, text, date, date, text
) to authenticated;

-- Ganti versi lama update_after_sales_ticket agar tidak menimbulkan overload ambigu.
drop function if exists public.update_after_sales_ticket(uuid, text, text, uuid, text, text, text);

create or replace function public.update_after_sales_ticket(
  p_ticket_id                 uuid,
  p_status                    text default null,
  p_level                     text default null,
  p_assigned_to               uuid default null,
  p_root_cause                text default null,
  p_resolution                text default null,
  p_note                      text default null,
  p_sla_category              text default null,
  p_warranty_decision         text default null,
  p_warranty_reason           text default null,
  p_vendor_name               text default null,
  p_wo_number                 text default null,
  p_service_quote_status      text default null,
  p_service_quote_amount      bigint default null,
  p_service_quote_items       jsonb default null,
  p_service_paid_at           date default null,
  p_sla_due_on                date default null,
  p_manufacturer_claim_status text default null,
  p_recalc_sla                boolean default false
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me          uuid := public.me();
  v_t           public.after_sales_tickets;
  v_lead        record;
  v_next_st     text;
  v_next_lvl    text;
  v_next_cat    text;
  v_next_war    text;
  v_next_qst    text;
  v_next_mfr    text;
  v_next_paid   date;
  v_next_due    date;
  v_root        text;
  v_res         text;
  v_note        text := nullif(trim(coalesce(p_note, '')), '');
  v_action      text := 'note';
  v_summary     text;
  v_link        text;
  v_cust_label  text;
  v_notify_ids  uuid[];
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;

  select * into v_t from public.after_sales_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Tiket tidak ditemukan.'; end if;

  if not public.can_manage_ticket(p_ticket_id) then
    raise exception 'Hanya Order Owner, tim BDS, Tim Teknologi, Aquaculture, Admin, atau CEO yang boleh memperbarui tiket.'
      using errcode = '42501';
  end if;

  if v_t.lead_id is not null then
    select id, number, customer, sales_id into v_lead from public.sales_leads where id = v_t.lead_id;
  end if;
  v_link := '/penjualan/tiket/' || v_t.id;
  v_cust_label := coalesce(v_lead.customer, v_t.customer_name, 'Pelanggan');

  v_next_st  := coalesce(nullif(trim(coalesce(p_status, '')), ''), v_t.status);
  v_next_lvl := coalesce(nullif(trim(coalesce(p_level, '')), ''), v_t.level);
  v_next_cat := coalesce(nullif(lower(trim(coalesce(p_sla_category, ''))), ''), v_t.sla_category);
  v_next_war := coalesce(nullif(lower(trim(coalesce(p_warranty_decision, ''))), ''), v_t.warranty_decision);
  v_next_qst := coalesce(nullif(lower(trim(coalesce(p_service_quote_status, ''))), ''), v_t.service_quote_status);
  v_next_mfr := coalesce(nullif(lower(trim(coalesce(p_manufacturer_claim_status, ''))), ''), v_t.manufacturer_claim_status);

  if v_next_st not in ('new', 'in_progress', 'waiting_customer', 'resolved', 'closed') then
    raise exception 'Status tiket tidak dikenal.';
  end if;
  if v_next_lvl not in ('l1', 'l2', 'l3') then
    raise exception 'Level eskalasi harus L1, L2, atau L3.';
  end if;
  if v_next_cat not in ('plts', 'non_plts') then
    raise exception 'Kategori SLA harus PLTS atau Non-PLTS.';
  end if;
  if v_next_war not in ('pending', 'in_warranty', 'out_of_warranty') then
    raise exception 'Status garansi tidak valid.';
  end if;
  if v_next_qst not in ('none', 'draft', 'sent', 'approved', 'rejected', 'paid') then
    raise exception 'Status penawaran servis tidak valid.';
  end if;
  if v_next_mfr not in ('none', 'submitted', 'in_review', 'approved', 'replaced', 'rejected') then
    raise exception 'Status klaim pabrikan tidak valid.';
  end if;

  v_root := case when p_root_cause is null then v_t.root_cause else nullif(trim(p_root_cause), '') end;
  v_res  := case when p_resolution is null then v_t.resolution else nullif(trim(p_resolution), '') end;

  if v_next_st in ('resolved', 'closed') and (v_root is null or v_res is null) then
    raise exception 'Wajib mengisi Penyebab dan Solusi sebelum menandai tiket Selesai atau Ditutup.';
  end if;

  v_next_paid := coalesce(p_service_paid_at, v_t.service_paid_at);

  if p_sla_due_on is not null then
    v_next_due := p_sla_due_on;
  elsif p_recalc_sla
     or v_next_cat <> v_t.sla_category
     or v_next_war <> v_t.warranty_decision
     or (p_service_paid_at is not null and p_service_paid_at is distinct from v_t.service_paid_at) then
    v_next_due := public.compute_ticket_sla_due(
      v_next_cat,
      v_next_war,
      v_next_paid,
      (v_t.opened_at at time zone 'Asia/Jakarta')::date
    );
  else
    v_next_due := v_t.sla_due_on;
  end if;

  update public.after_sales_tickets
  set
    status                    = v_next_st,
    level                     = v_next_lvl,
    assigned_to               = coalesce(p_assigned_to, assigned_to),
    root_cause                = v_root,
    resolution                = v_res,
    sla_category              = v_next_cat,
    warranty_decision         = v_next_war,
    warranty_reason           = case when p_warranty_reason is null then warranty_reason else nullif(trim(p_warranty_reason), '') end,
    vendor_name               = case when p_vendor_name is null then vendor_name else nullif(trim(p_vendor_name), '') end,
    wo_number                 = case when p_wo_number is null then wo_number else nullif(trim(p_wo_number), '') end,
    service_quote_status      = v_next_qst,
    service_quote_amount      = coalesce(p_service_quote_amount, service_quote_amount),
    service_quote_items       = coalesce(p_service_quote_items, service_quote_items),
    service_paid_at           = v_next_paid,
    sla_due_on                = v_next_due,
    manufacturer_claim_status = v_next_mfr,
    updated_at                = now(),
    closed_at                 = case when v_next_st = 'closed' then coalesce(closed_at, now()) else null end
  where id = p_ticket_id;

  if v_next_lvl <> v_t.level then
    v_action := 'escalate';
    v_summary := 'Level diubah ke ' || upper(v_next_lvl);
  elsif v_next_st <> v_t.status then
    v_action := 'status';
    v_summary := 'Status diubah menjadi ' || case v_next_st
      when 'new' then 'Baru'
      when 'in_progress' then 'Dalam penanganan'
      when 'waiting_customer' then 'Menunggu customer / suku cadang'
      when 'resolved' then 'Selesai'
      when 'closed' then 'Ditutup'
      else v_next_st
    end;
  end if;

  if v_summary is not null or v_note is not null then
    insert into public.after_sales_ticket_events (ticket_id, actor, action, note)
    values (p_ticket_id, v_me, v_action, nullif(concat_ws(' — ', v_summary, v_note), ''));
  end if;

  if v_next_lvl = 'l3' and v_t.level <> 'l3' then
    v_notify_ids := public.techops_heads();
    if v_lead.sales_id is not null then
      v_notify_ids := v_notify_ids || array[v_lead.sales_id];
    end if;
    perform public.notify_people(
      v_notify_ids,
      'sales',
      '[ESKALASI L3] ' || v_t.number || ' (' || upper(v_t.priority) || ') · ' || v_cust_label || ': ' || left(v_t.title, 90),
      v_link
    );
  elsif v_next_st = 'resolved' and v_t.status <> 'resolved' then
    v_notify_ids := case when v_lead.sales_id is not null then array[v_lead.sales_id] else array[v_t.opened_by] end;
    perform public.notify_people(
      v_notify_ids,
      'sales',
      v_t.number || ' selesai ditangani · Konfirmasi ke ' || v_cust_label || ' & tutup tiket',
      v_link
    );
  end if;
end $$;
revoke execute on function public.update_after_sales_ticket(
  uuid, text, text, uuid, text, text, text, text, text, text, text, text, text, bigint, jsonb, date, date, text, boolean
) from public, anon;
grant execute on function public.update_after_sales_ticket(
  uuid, text, text, uuid, text, text, text, text, text, text, text, text, text, bigint, jsonb, date, date, text, boolean
) to authenticated;

-- Perbarui save_ticket_survey agar bekerja juga untuk tiket tanpa lead_id.
create or replace function public.save_ticket_survey(
  p_ticket_id uuid,
  p_score     int,
  p_benefit   text default null,
  p_improve   text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.me();
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_score is null or p_score < 1 or p_score > 5 then
    raise exception 'Skor kepuasan harus antara 1 sampai 5.';
  end if;
  if not public.can_manage_ticket(p_ticket_id) then
    raise exception 'Anda tidak berhak mencatat survei kepuasan untuk tiket ini.' using errcode = '42501';
  end if;

  update public.after_sales_tickets
  set
    survey_score   = p_score,
    survey_benefit = nullif(trim(coalesce(p_benefit, '')), ''),
    survey_improve = nullif(trim(coalesce(p_improve, '')), ''),
    survey_at      = now(),
    updated_at     = now()
  where id = p_ticket_id;

  insert into public.after_sales_ticket_events (ticket_id, actor, action, note)
  values (
    p_ticket_id, v_me, 'survey',
    'Survei kepuasan: skor ' || p_score || '/5'
      || case when p_score <= 3 then ' (perlu tindak lanjut tiket P2 kepuasan ≤ 2 HK)' else ' (layak diminta testimoni)' end
  );
end $$;
revoke execute on function public.save_ticket_survey(uuid, int, text, text) from public, anon;
grant execute on function public.save_ticket_survey(uuid, int, text, text) to authenticated;

-- Kelola token publik link form Vendor (HSP) per tiket.
create or replace function public.manage_ticket_vendor_token(
  p_ticket_id uuid,
  p_action    text default 'generate',
  p_days      int default 30
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me      uuid := public.me();
  v_token   text;
  v_expires timestamptz;
  v_days    int := greatest(1, least(coalesce(p_days, 30), 90));
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if not public.can_manage_ticket(p_ticket_id) then
    raise exception 'Anda tidak berhak mengelola link form vendor untuk tiket ini.' using errcode = '42501';
  end if;

  if p_action = 'revoke' then
    update public.after_sales_tickets
       set vendor_share_token = null,
           vendor_token_expires_at = null,
           updated_at = now()
     where id = p_ticket_id;
    return jsonb_build_object('token', null, 'expires_at', null);
  end if;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => v_days);

  update public.after_sales_tickets
     set vendor_share_token = v_token,
         vendor_token_expires_at = v_expires,
         updated_at = now()
   where id = p_ticket_id;

  return jsonb_build_object('token', v_token, 'expires_at', v_expires);
end $$;
revoke execute on function public.manage_ticket_vendor_token(uuid, text, int) from public, anon;
grant execute on function public.manage_ticket_vendor_token(uuid, text, int) to authenticated;

-- =====================================================================
-- BAGIAN C: PERLUAS `drive_uploads` & `module_attachments` UNTUK 'after_sales_ticket'
-- =====================================================================
alter table public.drive_uploads drop constraint if exists drive_uploads_module_check;
alter table public.drive_uploads add constraint drive_uploads_module_check
  check (
    module in (
      'request', 'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template',
      'dm_content', 'field_survey', 'after_sales_ticket'
    )
  );

drop policy if exists read_drive_uploads on public.drive_uploads;
create policy read_drive_uploads on public.drive_uploads for select
  to authenticated
  using (
    (select public.me()) is not null
    and status <> 'trashed'
    and (
      (status = 'pending' and uploaded_by = (select public.me()))
      or (
        status = 'attached'
        and (
          (module = 'request' and (
            exists (select 1 from public.requests r where r.id = drive_uploads.record_id)
            or uploaded_by = (select public.me())
          ))
          or (module = 'leave' and (
            exists (select 1 from public.leave_requests lr where lr.id = drive_uploads.record_id)
            or uploaded_by = (select public.me())
          ))
          or (module = 'shipment' and (
            purpose <> 'nota' or (select public.can_manage_shipments())
          ))
          or module in (
            'project_journal', 'project_report', 'work_log', 'asset', 'kpi',
            'sales_lead', 'template', 'dm_content', 'field_survey', 'after_sales_ticket'
          )
        )
      )
    )
  );

alter table public.module_attachments drop constraint if exists module_attachments_module_check;
alter table public.module_attachments add constraint module_attachments_module_check
  check (
    module in (
      'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template',
      'dm_content', 'field_survey', 'after_sales_ticket'
    )
  );

drop policy if exists insert_module_attachments on public.module_attachments;
create policy insert_module_attachments on public.module_attachments for insert
  to authenticated
  with check (
    uploaded_by = (select public.me())
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
    and (module <> 'sales_lead' or public.can_upload_sales_doc(record_id))
    and (module <> 'template' or (select public.can_manage_templates()))
    and (
      module <> 'dm_content'
      or (select public.can_manage_dm())
      or exists (
        select 1 from public.dm_content_items c
         where c.id = record_id
           and c.requested_by = (select public.me())
      )
    )
    and (module <> 'after_sales_ticket' or public.can_manage_ticket(record_id))
    and (
      kind = 'link'
      or exists (
        select 1 from public.drive_uploads u
         where u.id = drive_upload_id
           and u.uploaded_by = (select public.me())
           and u.status <> 'trashed'
      )
    )
  );

drop policy if exists delete_module_attachments on public.module_attachments;
create policy delete_module_attachments on public.module_attachments for delete
  to authenticated
  using (
    (
      uploaded_by = (select public.me())
      or (select public.my_role()) = 'admin'
      or (module = 'sales_lead' and (select public.is_sales_manager()))
      or (module = 'template' and (select public.can_manage_templates()))
      or (module = 'dm_content' and (select public.can_manage_dm()))
      or (module = 'after_sales_ticket' and public.can_manage_ticket(record_id))
    )
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
  );

notify pgrst, 'reload schema';

-- ---------- Verifikasi ringan ----------
select
  to_regclass('public.asset_component_swaps') as tabel_tukar_komponen,
  (select is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'after_sales_tickets' and column_name = 'lead_id') as lead_id_boleh_kosong,
  (select count(*) from public.after_sales_tickets) as total_tiket;
