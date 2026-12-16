-- =====================================================================
-- 095: Bot WhatsApp Log Aktivitas Harian per Modul (Grup WA 7 Divisi)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Tidak mengubah atau menghapus data/alur modul yang sudah ada.
-- =====================================================================
--
-- Ringkasan:
--   A. Tabel `wa_channels`: pengaturan grup WA per divisi (FA, TO, CA, BDS, DM, AQ, MGT),
--      sakelar aktif/mati, dan izin tampil nominal rupiah (bawaan hanya FA & MGT).
--   B. Tabel `wa_outbox`: antrean ("kotak keluar") aktivitas yang siap dikirim ke WAHA
--      tiap 5 menit (digabung jadi 1 pesan rapi per divisi).
--   C. Fungsi bantu `wa_enqueue(...)`: hanya memasukkan antrean untuk divisi yang
--      sudah aktif & punya ID grup WA (mencegah penumpukan sebelum bot dinyalakan),
--      dan otomatis menghapus nominal rupiah untuk divisi di luar FA/MGT.
--   D. Trigger otomatis (AFTER INSERT / UPDATE) pada seluruh modul:
--      Pengajuan, Pengiriman, Stok, Aset, Penjualan/Lead, Proyek & Jurnal,
--      Tugas & Komentar, Program & Milestone, Realisasi KPI, dan Masukan CA.
--      Catatan privasi: Log kerja ATS harian, gaji, slip gaji, nomor rekening,
--      serta isi & identitas pengirim masukan anonim TIDAK PERNAH dikirim ke WA.

-- ---------- A. Pengaturan kanal Grup WA per divisi ----------
create table if not exists wa_channels (
  dept_code   text primary key references departments(code) on delete cascade,
  group_id    text,                                 -- ID grup WAHA, mis. 120363xxxx@g.us
  group_name  text,                                 -- nama grup WA (hanya tampilan di Admin)
  enabled     boolean not null default false,       -- bawaan mati sampai grup dipilih Admin
  show_amount boolean not null default false,       -- true hanya untuk FA & MGT
  updated_by  uuid references employees(id),
  updated_at  timestamptz not null default now()
);

alter table wa_channels enable row level security;

drop policy if exists admin_read_wa_channels on wa_channels;
create policy admin_read_wa_channels on wa_channels
  for select using ((select my_role()) = 'admin');

drop policy if exists admin_write_wa_channels on wa_channels;
create policy admin_write_wa_channels on wa_channels
  for all
  using ((select my_role()) = 'admin')
  with check ((select my_role()) = 'admin');

create or replace function touch_wa_channel() returns trigger
language plpgsql set search_path = public as $$
begin
  new.group_id := nullif(btrim(coalesce(new.group_id, '')), '');
  new.group_name := nullif(btrim(coalesce(new.group_name, '')), '');
  new.updated_at := now();
  new.updated_by := coalesce(me(), new.updated_by);
  return new;
end $$;

drop trigger if exists trg_wa_channel_touch on wa_channels;
create trigger trg_wa_channel_touch
before update on wa_channels
for each row execute function touch_wa_channel();

-- Isi awal seluruh departemen yang ada (FA & MGT boleh tampil nominal rupiah).
insert into wa_channels (dept_code, show_amount)
select d.code, d.code in ('FA', 'MGT')
  from departments d
on conflict (dept_code) do nothing;

-- ---------- B. Antrean pengiriman WhatsApp (Kotak Keluar) ----------
create table if not exists wa_outbox (
  id          bigserial primary key,
  dept_code   text not null references departments(code) on delete cascade,
  module      text not null,                        -- pengajuan, pengiriman, stok, aset, penjualan, proyek, tugas, program, kpi, masukan
  event_type  text not null default 'status',       -- status, note, create, alert, update
  title       text not null,                        -- ringkasan aktivitas (tanpa rupiah)
  actor_name  text,                                 -- kosong bila anonim / sistem
  amount      bigint,                               -- hanya terisi bila wa_channels.show_amount = true
  note        text,                                 -- potongan catatan/komentar singkat (maks. ~220 huruf)
  link        text not null,                        -- alamat halaman di portal (diawali "/")
  status      text not null default 'pending'
              check (status in ('pending', 'processing', 'sent', 'failed', 'skipped')),
  attempts    int not null default 0,
  error       text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

create index if not exists idx_wa_outbox_pending
  on wa_outbox (dept_code, created_at)
  where status = 'pending';

create index if not exists idx_wa_outbox_recent
  on wa_outbox (created_at desc);

alter table wa_outbox enable row level security;

drop policy if exists admin_read_wa_outbox on wa_outbox;
create policy admin_read_wa_outbox on wa_outbox
  for select using ((select my_role()) = 'admin');

-- Admin boleh mengembalikan baris gagal menjadi 'pending' (tombol Coba lagi di Admin).
drop policy if exists admin_retry_wa_outbox on wa_outbox;
create policy admin_retry_wa_outbox on wa_outbox
  for update
  using ((select my_role()) = 'admin')
  with check ((select my_role()) = 'admin');

-- ---------- C. Pembantu label & antrean ----------
create or replace function wa_clip(p_text text, p_max int default 220) returns text
language plpgsql immutable as $$
declare
  v text;
begin
  v := regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g');
  if v = '' then return null; end if;
  if length(v) <= p_max then return v; end if;
  return left(v, p_max - 1) || '…';
end $$;

create or replace function wa_request_kind_label(p_kind text) returns text
language sql immutable as $$
  select case p_kind
    when 'reimburse'   then 'Reimburse'
    when 'payment'     then 'Permintaan pembayaran'
    when 'procurement' then 'Pengadaan'
    when 'travel'      then 'Perjalanan dinas'
    when 'commission'  then 'Klaim komisi'
    when 'aqua_plan'   then 'RAB Aquaculture'
    else coalesce(p_kind, 'Pengajuan')
  end
$$;

create or replace function wa_request_status_label(p_status text, p_kind text) returns text
language sql immutable as $$
  select case
    when p_kind = 'travel' and p_status = 'submitted' then 'Diajukan'
    when p_kind = 'travel' and p_status = 'approved'  then 'Diverifikasi Finance'
    when p_kind = 'travel' and p_status = 'paid'      then 'Uang muka dicairkan'
    when p_kind = 'procurement' and p_status = 'submitted' then 'Menunggu head'
    when p_kind = 'procurement' and p_status = 'paid'      then 'Dibayar ke vendor'
    when p_kind = 'aqua_plan' and p_status = 'approved'    then 'Disetujui CEO'
    else case p_status
      when 'draft'             then 'Draf'
      when 'submitted'         then 'Belum di-review'
      when 'in_review'         then 'Sedang di-review'
      when 'ceo_review'        then 'Menunggu CEO'
      when 'assigner_approved' then 'Disetujui penugas'
      when 'st_issued'         then 'Surat tugas terbit'
      when 'head_approved'     then 'Disetujui head'
      when 'vendor_compared'   then 'Vendor dibandingkan'
      when 'fa_verified'       then 'Diverifikasi Finance'
      when 'fa_approved'       then 'Disetujui Head F&A'
      when 'ceo_approved'      then 'Disetujui CEO'
      when 'po_issued'         then 'PO terbit'
      when 'received'          then 'Barang/jasa diterima'
      when 'returned'          then 'Diretur'
      when 'payment_approved'  then 'Pembayaran disetujui'
      when 'approved'          then 'Diterima'
      when 'paid'              then 'Ditransfer'
      when 'completed'         then 'Selesai'
      when 'needs_revision'    then 'Perlu perbaikan'
      when 'rejected'          then 'Ditolak'
      else coalesce(p_status, '-')
    end
  end
$$;

create or replace function wa_shipment_stage_label(p_stage text) returns text
language sql immutable as $$
  select case p_stage
    when 'requested'  then 'Menunggu ongkir'
    when 'approved'   then 'Ongkir disetujui'
    when 'booked'     then 'Booking'
    when 'in_transit' then 'Dalam perjalanan'
    when 'received'   then 'Diterima'
    when 'done'       then 'Selesai'
    when 'cancelled'  then 'Batal'
    else coalesce(p_stage, '-')
  end
$$;

create or replace function wa_asset_status_label(p_status text) returns text
language sql immutable as $$
  select case p_status
    when 'received'          then 'Diterima'
    when 'registered'        then 'Terdaftar'
    when 'placed'            then 'Ditempatkan'
    when 'damaged'           then 'Rusak'
    when 'lost'              then 'Hilang'
    when 'disposal_proposed' then 'Usul dihapus'
    when 'disposed'          then 'Dihapus'
    when 'disposal_rejected' then 'Usul hapus ditolak'
    else coalesce(p_status, '-')
  end
$$;

create or replace function wa_lead_stage_label(p_stage text) returns text
language sql immutable as $$
  select case p_stage
    when 'lead'               then 'Lead masuk'
    when 'contacted'          then 'Kontak awal'
    when 'site_visit'         then 'Site visit'
    when 'stock_checked'      then 'Stok dicek'
    when 'quotation'          then 'Quotation (F&A)'
    when 'quotation_approved' then 'Quotation siap'
    when 'negotiation'        then 'Negosiasi'
    when 'contract'           then 'Kontrak'
    when 'won'                then 'Closing (Sales Order)'
    when 'paid'               then 'Lunas'
    when 'work_order'         then 'Work order'
    when 'installed'          then 'Terpasang (BAST)'
    when 'feedback'           then 'Feedback customer'
    when 'lost'               then 'Gagal'
    else coalesce(p_stage, '-')
  end
$$;

create or replace function wa_task_status_label(p_status text) returns text
language sql immutable as $$
  select case p_status
    when 'not_started' then 'Belum Mulai'
    when 'on_going'    then 'Berjalan'
    when 'pending'     then 'Pending'
    when 'done'        then 'Selesai'
    else coalesce(p_status, '-')
  end
$$;

-- Fungsi pusat pemasukan antrean: hanya dipanggil trigger database.
-- Otomatis melewati divisi yang kanalnya masih mati / belum punya ID grup WA,
-- dan menyaring kolom nominal sesuai `wa_channels.show_amount`.
create or replace function wa_enqueue(
  p_depts      text[],
  p_module     text,
  p_event_type text,
  p_title      text,
  p_actor_id   uuid,
  p_amount     bigint,
  p_note       text,
  p_link       text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_actor text;
  v_note  text;
  v_title text;
begin
  if current_setting('crustea.skip_wa_log', true) = 'on' then
    return;
  end if;

  v_title := wa_clip(p_title, 260);
  if v_title is null or p_depts is null or array_length(p_depts, 1) is null then
    return;
  end if;

  if p_actor_id is not null then
    select full_name into v_actor from employees where id = p_actor_id;
  end if;
  v_note := wa_clip(p_note, 220);

  insert into wa_outbox (dept_code, module, event_type, title, actor_name, amount, note, link)
  select distinct c.dept_code,
         p_module,
         p_event_type,
         v_title,
         v_actor,
         case when c.show_amount then p_amount else null end,
         v_note,
         coalesce(nullif(btrim(p_link), ''), '/')
    from unnest(p_depts) as d(code)
    join wa_channels c on c.dept_code = d.code
   where c.enabled = true
     and nullif(btrim(coalesce(c.group_id, '')), '') is not null;
end $$;

revoke execute on function wa_enqueue(text[], text, text, text, uuid, bigint, text, text) from public, anon, authenticated;

-- ---------- D1. Pengajuan (`request_events`) ----------
create or replace function wa_on_request_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_req    requests;
  v_status text;
  v_depts  text[] := '{}';
  v_title  text;
  v_type   text := 'status';
begin
  if new.action = 'edit' then
    return null;
  end if;

  select * into v_req from requests where id = new.request_id;
  if not found or v_req.status = 'draft' then
    return null;
  end if;

  v_status := coalesce(new.to_status, v_req.status);

  -- Divisi pemohon selalu mendapat update.
  if v_req.dept_code is not null then
    v_depts := array_append(v_depts, v_req.dept_code);
  end if;

  -- Finance (FA)
  if v_req.kind in ('reimburse', 'payment', 'commission', 'aqua_plan')
     or (v_req.kind = 'travel' and v_status in ('st_issued', 'approved', 'paid', 'completed', 'needs_revision', 'rejected'))
     or (v_req.kind = 'procurement' and v_status in ('vendor_compared', 'fa_verified', 'fa_approved', 'ceo_approved', 'po_issued', 'received', 'returned', 'payment_approved', 'paid', 'completed', 'needs_revision', 'rejected'))
  then
    v_depts := array_append(v_depts, 'FA');
  end if;

  -- TechOps (TO): pengadaan sejak disetujui head dst.
  if v_req.kind = 'procurement'
     and v_status in ('head_approved', 'vendor_compared', 'fa_approved', 'ceo_approved', 'po_issued', 'received', 'returned', 'completed', 'needs_revision', 'rejected')
  then
    v_depts := array_append(v_depts, 'TO');
  end if;

  -- Corporate Affairs (CA): surat tugas & kelengkapan dinas.
  if v_req.kind = 'travel'
     and v_status in ('assigner_approved', 'st_issued', 'completed')
  then
    v_depts := array_append(v_depts, 'CA');
  end if;

  -- Pimpinan (MGT): nilai >= Rp 5 jt, tahap CEO, atau RAB proyek.
  if v_req.kind = 'aqua_plan'
     or v_status in ('ceo_review', 'ceo_approved')
     or coalesce(v_req.amount, 0) >= 5000000
  then
    v_depts := array_append(v_depts, 'MGT');
  end if;

  if new.action = 'note' then
    v_type := 'note';
    v_title := 'Catatan di ' || coalesce(v_req.number, wa_request_kind_label(v_req.kind)) || ' · ' || v_req.title;
  else
    v_title := coalesce(v_req.number, wa_request_kind_label(v_req.kind)) || ' · ' || v_req.title
               || ' — ' || wa_request_status_label(v_status, v_req.kind);
  end if;

  perform wa_enqueue(
    v_depts,
    'pengajuan',
    v_type,
    v_title,
    new.actor,
    nullif(v_req.amount, 0),
    new.note,
    '/pengajuan/' || v_req.id
  );
  return null;
exception when others then
  raise warning 'wa_on_request_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_request_event() from public, anon, authenticated;
drop trigger if exists trg_wa_request_event on request_events;
create trigger trg_wa_request_event
after insert on request_events
for each row execute function wa_on_request_event();

-- ---------- D2. Pengiriman Alat (`shipment_events`) ----------
create or replace function wa_on_shipment_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_s        shipments;
  v_stage    text;
  v_req_dept text;
  v_depts    text[] := array['TO'];
  v_title    text;
  v_type     text := 'status';
begin
  if new.action = 'edit' then
    return null;
  end if;

  select * into v_s from shipments where id = new.shipment_id;
  if not found then
    return null;
  end if;

  v_stage := coalesce(new.to_stage, v_s.stage);

  if v_s.requested_by is not null then
    select dept_code into v_req_dept from employees where id = v_s.requested_by;
    if v_req_dept is not null then
      v_depts := array_append(v_depts, v_req_dept);
    end if;
  end if;

  if v_s.lead_id is not null then
    v_depts := array_append(v_depts, 'BDS');
  end if;

  if coalesce(v_s.paid_by, 'finance') <> 'customer'
     and (new.action = 'note' or v_stage in ('requested', 'approved', 'done', 'cancelled'))
  then
    v_depts := array_append(v_depts, 'FA');
  end if;

  if new.action = 'note' then
    v_type := 'note';
    v_title := 'Catatan kiriman ' || coalesce(v_s.number, '') || ' · ' || v_s.purpose;
  elsif new.action = 'create' then
    v_type := 'create';
    v_title := 'Permintaan kiriman ' || coalesce(v_s.number, '') || ' · ' || v_s.purpose
               || ' — ' || wa_shipment_stage_label(v_stage);
  else
    v_title := coalesce(v_s.number, 'Kiriman') || ' · ' || v_s.purpose
               || ' — ' || wa_shipment_stage_label(v_stage);
  end if;

  perform wa_enqueue(
    v_depts,
    'pengiriman',
    v_type,
    v_title,
    new.actor,
    nullif(v_s.total_cost, 0),
    new.note,
    '/pengiriman/' || v_s.id
  );
  return null;
exception when others then
  raise warning 'wa_on_shipment_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_shipment_event() from public, anon, authenticated;
drop trigger if exists trg_wa_shipment_event on shipment_events;
create trigger trg_wa_shipment_event
after insert on shipment_events
for each row execute function wa_on_shipment_event();

-- ---------- D3. Stok (`stock_moves`) ----------
create or replace function wa_on_stock_move() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_item    stock_items;
  v_on_hand bigint;
  v_depts   text[] := array['TO'];
  v_kind    text;
  v_qty_txt text;
  v_title   text;
  v_type    text := 'update';
begin
  select * into v_item from stock_items where id = new.item_id;
  if not found then
    return null;
  end if;

  select coalesce(sum(qty), 0)::bigint into v_on_hand
    from stock_moves
   where item_id = new.item_id;

  v_kind := case new.kind
    when 'in'     then 'Masuk'
    when 'out'    then 'Keluar'
    when 'adjust' then 'Opname'
    else new.kind
  end;
  v_qty_txt := case when new.qty > 0 then '+' || new.qty::text else new.qty::text end;

  if v_on_hand < 0 then
    v_type := 'alert';
    v_depts := array_append(v_depts, 'FA');
    v_title := 'Peringatan stok minus: ' || v_item.name || ' (' || v_qty_txt || ' ' || v_item.unit
               || ', sisa ' || v_on_hand || ' ' || v_item.unit || ')';
  else
    if new.kind = 'adjust' then
      v_depts := array_append(v_depts, 'FA');
    end if;
    v_title := 'Stok ' || v_kind || ': ' || v_item.name || ' (' || v_qty_txt || ' ' || v_item.unit
               || ', sisa ' || v_on_hand || ' ' || v_item.unit || ')';
  end if;

  perform wa_enqueue(
    v_depts,
    'stok',
    v_type,
    v_title,
    new.actor,
    null,
    coalesce(nullif(btrim(coalesce(new.note, '')), ''), nullif(btrim(coalesce(new.reference, '')), '')),
    '/stok'
  );
  return null;
exception when others then
  raise warning 'wa_on_stock_move gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_stock_move() from public, anon, authenticated;
drop trigger if exists trg_wa_stock_move on stock_moves;
create trigger trg_wa_stock_move
after insert on stock_moves
for each row execute function wa_on_stock_move();

-- ---------- D4. Aset (`asset_events`) ----------
create or replace function wa_on_asset_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_a      assets;
  v_status text;
  v_depts  text[] := array['TO'];
  v_label  text;
  v_title  text;
  v_type   text := 'status';
begin
  select * into v_a from assets where id = new.asset_id;
  if not found then
    return null;
  end if;

  v_status := coalesce(new.to_status, v_a.status);
  v_label := coalesce(v_a.code || ' · ', '') || v_a.name;

  if new.action = 'create' or v_status in ('registered', 'disposal_proposed', 'disposed', 'lost') then
    v_depts := array_append(v_depts, 'FA');
  end if;

  if v_status in ('disposal_proposed', 'disposed') then
    v_depts := array_append(v_depts, 'MGT');
  end if;

  if new.action = 'note' then
    v_type := 'note';
    v_title := 'Catatan aset ' || v_label;
  elsif new.action = 'maintenance' then
    v_type := 'update';
    v_title := 'Perawatan aset ' || v_label;
  elsif new.action = 'opname' then
    v_type := 'update';
    v_title := 'Opname aset ' || v_label;
  elsif new.action = 'create' then
    v_type := 'create';
    v_title := 'Aset baru: ' || v_label || ' — perlu registrasi F&A';
  else
    if v_status in ('damaged', 'lost', 'disposal_proposed') then
      v_type := 'alert';
    end if;
    v_title := 'Aset ' || v_label || ' — ' || wa_asset_status_label(v_status);
  end if;

  perform wa_enqueue(
    v_depts,
    'aset',
    v_type,
    v_title,
    new.actor,
    nullif(v_a.value, 0),
    new.note,
    '/aset/' || v_a.id
  );
  return null;
exception when others then
  raise warning 'wa_on_asset_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_asset_event() from public, anon, authenticated;
drop trigger if exists trg_wa_asset_event on asset_events;
create trigger trg_wa_asset_event
after insert on asset_events
for each row execute function wa_on_asset_event();

-- ---------- D5. Penjualan / Lead (`sales_lead_events`) ----------
create or replace function wa_on_sales_lead_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_l     sales_leads;
  v_stage text;
  v_depts text[] := array['BDS'];
  v_title text;
  v_type  text := 'status';
begin
  select * into v_l from sales_leads where id = new.lead_id;
  if not found then
    return null;
  end if;

  v_stage := coalesce(new.to_stage, v_l.stage);

  if v_stage in ('quotation', 'quotation_approved', 'won', 'paid') then
    v_depts := array_append(v_depts, 'FA');
  end if;

  if new.action = 'complaint' or v_stage in ('stock_checked', 'won', 'paid', 'work_order', 'installed') then
    v_depts := array_append(v_depts, 'TO');
  end if;

  if v_stage in ('won', 'paid', 'lost') then
    v_depts := array_append(v_depts, 'MGT');
  end if;

  if new.action = 'complaint' then
    v_type := 'alert';
    v_title := 'Keluhan customer ' || coalesce(v_l.number, '') || ' · ' || v_l.customer;
  elsif new.action = 'note' then
    v_type := 'note';
    v_title := 'Catatan lead ' || coalesce(v_l.number, '') || ' · ' || v_l.customer;
  elsif new.action = 'create' then
    v_type := 'create';
    v_title := 'Lead baru ' || coalesce(v_l.number, '') || ' · ' || v_l.customer;
  else
    v_title := coalesce(v_l.number, 'Lead') || ' · ' || v_l.customer
               || ' — ' || wa_lead_stage_label(v_stage);
  end if;

  perform wa_enqueue(
    v_depts,
    'penjualan',
    v_type,
    v_title,
    new.actor,
    nullif(v_l.value, 0),
    new.note,
    '/penjualan/' || v_l.id
  );
  return null;
exception when others then
  raise warning 'wa_on_sales_lead_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_sales_lead_event() from public, anon, authenticated;
drop trigger if exists trg_wa_sales_lead_event on sales_lead_events;
create trigger trg_wa_sales_lead_event
after insert on sales_lead_events
for each row execute function wa_on_sales_lead_event();

-- ---------- D6. Project Management & Jurnal Proyek (`aqua_project_events`) ----------
create or replace function wa_on_aqua_project_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p      aqua_projects;
  v_stage  text;
  v_depts  text[] := array['AQ'];
  v_amount bigint;
  v_title  text;
  v_type   text := 'status';
begin
  if new.action = 'edit' then
    return null;
  end if;

  select * into v_p from aqua_projects where id = new.project_id;
  if not found then
    return null;
  end if;

  v_stage := coalesce(new.to_stage, v_p.stage);

  if new.action in ('income', 'ledger', 'plan')
     or v_stage in ('fa_review', 'execution', 'harvest', 'completed')
  then
    v_depts := array_append(v_depts, 'FA');
  end if;

  if v_stage in ('contract', 'signed') then
    v_depts := array_append(v_depts, 'CA');
  end if;

  if new.action in ('stage', 'plan', 'report', 'income') then
    v_depts := array_append(v_depts, 'MGT');
  end if;

  v_amount := coalesce(
    case when new.amount is not null and new.amount <> 0 then abs(new.amount) else null end,
    nullif(v_p.contract_value, 0),
    nullif(v_p.estimated_value, 0)
  );

  if new.action = 'note' then
    v_type := 'note';
    v_title := 'Catatan proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'report' then
    v_type := 'update';
    v_title := 'Laporan bulanan ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'income' then
    v_type := 'update';
    v_title := 'Dana masuk proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'ledger' then
    v_type := 'update';
    v_title := 'Jurnal/anggaran proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'plan' then
    v_type := 'update';
    v_title := 'Paket RAB proyek ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  elsif new.action = 'create' then
    v_type := 'create';
    v_title := 'Proyek baru ' || coalesce(v_p.number, '') || ' · ' || v_p.name;
  else
    v_title := coalesce(v_p.number, 'Proyek') || ' · ' || v_p.name
               || ' — ' || aqua_stage_label(v_stage);
  end if;

  perform wa_enqueue(
    v_depts,
    'proyek',
    v_type,
    v_title,
    new.actor,
    v_amount,
    new.note,
    '/projects/' || v_p.id
  );
  return null;
exception when others then
  raise warning 'wa_on_aqua_project_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_aqua_project_event() from public, anon, authenticated;
drop trigger if exists trg_wa_aqua_project_event on aqua_project_events;
create trigger trg_wa_aqua_project_event
after insert on aqua_project_events
for each row execute function wa_on_aqua_project_event();

-- ---------- D7. Tugas & Komentar (`task_history`, `task_notes`) ----------
create or replace function wa_on_task_history() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_label  text;
  v_title  text;
  v_type   text := 'update';
  v_status text;
  v_person text;
  v_link   text;
begin
  if new.dept_code is null then
    return null;
  end if;

  v_label := coalesce(nullif(btrim(coalesce(new.task_code, '')), '') || ' ', '') || coalesce(new.task_title, 'Tugas');
  v_link := case
    when new.action = 'delete' or new.task_id is null then '/tugas?dept=' || new.dept_code
    else '/tugas?dept=' || new.dept_code || '&sprint=semua#task-' || new.task_id
  end;

  if new.action = 'create' then
    v_type := 'create';
    v_title := 'Tugas baru: ' || v_label;
  elsif new.action = 'delete' then
    v_type := 'update';
    v_title := 'Tugas dihapus: ' || v_label;
  elsif new.action = 'update' and (new.changes ? 'status') then
    v_type := 'status';
    v_status := new.changes->'status'->>1;
    v_title := v_label || ' — ' || wa_task_status_label(v_status);
  elsif new.action = 'add_person' then
    select full_name into v_person
      from employees
     where id = nullif(new.changes->>'employee_id', '')::uuid;
    v_title := v_label || ' — tambah '
               || case when new.changes->>'role' = 'pic' then 'PIC' else 'support' end
               || coalesce(' ' || v_person, '');
  else
    -- Edit kecil (judul/urutan/catatan form tanpa ganti status) dilewati agar grup tidak bising.
    return null;
  end if;

  perform wa_enqueue(
    array[new.dept_code],
    'tugas',
    v_type,
    v_title,
    new.actor,
    null,
    null,
    v_link
  );
  return null;
exception when others then
  raise warning 'wa_on_task_history gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_task_history() from public, anon, authenticated;
drop trigger if exists trg_wa_task_history on task_history;
create trigger trg_wa_task_history
after insert on task_history
for each row execute function wa_on_task_history();

create or replace function wa_on_task_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_t     tasks;
  v_label text;
begin
  select * into v_t from tasks where id = new.task_id;
  if not found or v_t.dept_code is null then
    return null;
  end if;

  v_label := coalesce(nullif(btrim(coalesce(v_t.code, '')), '') || ' ', '') || v_t.title;

  perform wa_enqueue(
    array[v_t.dept_code],
    'tugas',
    'note',
    'Komentar tugas: ' || v_label,
    new.author_id,
    null,
    new.body,
    '/tugas?dept=' || v_t.dept_code || '&sprint=semua#task-' || v_t.id
  );
  return null;
exception when others then
  raise warning 'wa_on_task_note gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_task_note() from public, anon, authenticated;
drop trigger if exists trg_wa_task_note on task_notes;
create trigger trg_wa_task_note
after insert on task_notes
for each row execute function wa_on_task_note();

-- ---------- D8. Program & Milestone (`program_updates`, `program_milestones`) ----------
create or replace function wa_on_program_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pr     programs;
  v_depts  text[];
  v_health text;
begin
  select * into v_pr from programs where id = new.program_id;
  if not found then
    return null;
  end if;

  select array_agg(distinct e.dept_code)
    into v_depts
    from program_people pp
    join employees e on e.id = pp.employee_id
   where pp.program_id = new.program_id
     and e.is_active
     and e.dept_code is not null;

  v_depts := array_append(coalesce(v_depts, '{}'), 'MGT');
  v_health := case new.health
    when 'on_track'  then 'Sesuai jadwal'
    when 'at_risk'   then 'Berisiko'
    when 'off_track' then 'Terlambat'
    else new.health
  end;

  perform wa_enqueue(
    v_depts,
    'program',
    'note',
    'Laporan program ' || v_pr.name || ' (' || v_health || ')',
    new.author_id,
    null,
    new.body,
    '/program/' || v_pr.id
  );
  return null;
exception when others then
  raise warning 'wa_on_program_update gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_program_update() from public, anon, authenticated;
drop trigger if exists trg_wa_program_update on program_updates;
create trigger trg_wa_program_update
after insert on program_updates
for each row execute function wa_on_program_update();

create or replace function wa_on_milestone_done() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pr       programs;
  v_depts    text[];
  v_pic_dept text;
begin
  if old.done_at is not null or new.done_at is null then
    return null;
  end if;

  select * into v_pr from programs where id = new.program_id;
  if not found then
    return null;
  end if;

  if new.pic_id is not null then
    select dept_code into v_pic_dept from employees where id = new.pic_id;
  end if;

  if v_pic_dept is not null then
    v_depts := array[v_pic_dept, 'MGT'];
  else
    select array_agg(distinct e.dept_code)
      into v_depts
      from program_people pp
      join employees e on e.id = pp.employee_id
     where pp.program_id = new.program_id
       and e.is_active
       and e.dept_code is not null;
    v_depts := array_append(coalesce(v_depts, '{}'), 'MGT');
  end if;

  perform wa_enqueue(
    v_depts,
    'program',
    'status',
    'Milestone selesai: ' || new.title || ' (' || v_pr.name || ')',
    me(),
    null,
    null,
    '/program/' || v_pr.id
  );
  return null;
exception when others then
  raise warning 'wa_on_milestone_done gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_milestone_done() from public, anon, authenticated;
drop trigger if exists trg_wa_milestone_done on program_milestones;
create trigger trg_wa_milestone_done
after update of done_at on program_milestones
for each row execute function wa_on_milestone_done();

-- ---------- D9. Realisasi KPI (`kpi_realizations`) ----------
create or replace function wa_on_kpi_realization() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_k    kpi_items;
  v_unit text;
begin
  select * into v_k from kpi_items where id = new.kpi_id;
  if not found or v_k.dept_code is null then
    return null;
  end if;

  v_unit := coalesce(' ' || nullif(btrim(coalesce(v_k.target_unit, '')), ''), '');

  perform wa_enqueue(
    array[v_k.dept_code],
    'kpi',
    'update',
    'Realisasi KPI ' || v_k.objective_code || ' Q' || new.quarter || ' ' || new.year
      || ': ' || v_k.item || ' (' || trim(to_char(new.value, 'FM999999999990.##')) || v_unit || ')',
    new.updated_by,
    null,
    new.note,
    '/kpi?kuartal=' || new.year || '-Q' || new.quarter
  );
  return null;
exception when others then
  raise warning 'wa_on_kpi_realization gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_kpi_realization() from public, anon, authenticated;
drop trigger if exists trg_wa_kpi_realization on kpi_realizations;
create trigger trg_wa_kpi_realization
after insert or update on kpi_realizations
for each row execute function wa_on_kpi_realization();

-- ---------- D10. Masukan & Komunitas (`feedback_events`) — TANPA isi & TANPA identitas pengirim ----------
create or replace function wa_on_feedback_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_f     feedback_items;
  v_actor uuid;
  v_title text;
  v_type  text := 'status';
begin
  if new.action = 'post_edit' then
    return null;
  end if;

  select * into v_f from feedback_items where id = new.feedback_id;
  if not found then
    return null;
  end if;

  -- Privasi mutlak: pengirim anonim atau catatan dari pengirim tidak pernah disebut namanya.
  v_actor := case when new.by_sender or v_f.is_anonymous then null else new.actor end;

  if new.action = 'create' then
    v_type := 'create';
    v_title := 'Masukan baru masuk (' || coalesce(v_f.number, '-') || ') — silakan tinjau di portal';
  elsif new.action = 'status' then
    v_title := 'Masukan ' || coalesce(v_f.number, '') || ' — ' || feedback_status_label(new.to_status);
  else
    v_type := 'note';
    v_title := 'Catatan baru pada masukan ' || coalesce(v_f.number, '');
  end if;

  -- p_note SELALU null agar isi masukan & catatan privat tidak pernah keluar ke grup WA.
  perform wa_enqueue(
    array['CA'],
    'masukan',
    v_type,
    v_title,
    v_actor,
    null,
    null,
    '/komunitas/tinjau'
  );
  return null;
exception when others then
  raise warning 'wa_on_feedback_event gagal: %', sqlerrm;
  return null;
end $$;

revoke execute on function wa_on_feedback_event() from public, anon, authenticated;
drop trigger if exists trg_wa_feedback_event on feedback_events;
create trigger trg_wa_feedback_event
after insert on feedback_events
for each row execute function wa_on_feedback_event();

-- ---------- E. Pemeriksaan ringan setelah migrasi ----------
-- Pastikan 7 kanal divisi sudah terbentuk (FA & MGT punya show_amount = true, semua enabled = false):
select dept_code, group_id, enabled, show_amount
  from wa_channels
 order by dept_code;
