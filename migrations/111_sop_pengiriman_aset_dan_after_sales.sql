-- =====================================================================
-- 111 - Penyelarasan SOP Order hingga After Sales (Paket B, C, & D)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 110. Tidak menghapus atau mengubah data lama.
-- =====================================================================
-- Ringkasan:
--   B. Pengiriman  : Trigger otomatis mengirim notifikasi ke Order Owner (Sales)
--                    begitu nomor resi diinput pada kiriman penjualan (SLA ≤ 4 jam kerja).
--   C. Aset        : Kolom opsional perangkat IoT, kartu SIM/ICCID, masa aktif paket data,
--                    penanggung biaya kuota, & status kepemilikan perangkat (pengingat H-7 / H-2).
--   D. After Sales : Tabel after_sales_tickets + after_sales_ticket_events + 3 RPC aman
--                    untuk tiket P1/P2/P3, eskalasi L1->L2->L3, checklist 4 cek awal,
--                    wajib penyebab & solusi saat ditutup, serta survei kepuasan 1-5.

-- =====================================================================
-- PAKET B: Notifikasi Otomatis Resi Pengiriman ke Order Owner (Sales)
-- =====================================================================
create or replace function notify_sales_on_tracking_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_new_track text := nullif(btrim(coalesce(new.tracking_no, '')), '');
  v_old_track text := case when tg_op = 'UPDATE' then nullif(btrim(coalesce(old.tracking_no, '')), '') else null end;
  v_lead      record;
  v_courier   text := nullif(btrim(coalesce(new.courier, '')), '');
begin
  if new.lead_id is null or v_new_track is null or v_new_track = v_old_track then
    return null;
  end if;

  select id, number, customer, sales_id into v_lead
  from sales_leads
  where id = new.lead_id;

  if not found or v_lead.sales_id is null then
    return null;
  end if;

  perform notify_people(
    array[v_lead.sales_id],
    'sales',
    coalesce(new.number, 'Pengiriman')
      || ' · Resi tersedia ('
      || coalesce(v_courier || ': ', '') || v_new_track
      || ') untuk ' || v_lead.number || ' (' || v_lead.customer
      || ') — teruskan ke customer (SLA ≤ 4 jam kerja)',
    '/penjualan/' || v_lead.id
  );
  return null;
end $$;

drop trigger if exists trg_shipment_notify_tracking on shipments;
create trigger trg_shipment_notify_tracking
after insert or update of tracking_no on shipments
for each row execute function notify_sales_on_tracking_no();

-- =====================================================================
-- PAKET C: Pelacakan Perangkat IoT, Kartu SIM/Kuota, & Kepemilikan Aset
-- =====================================================================
alter table assets
  add column if not exists device_uid text,
  add column if not exists connection_type text,
  add column if not exists sim_number text,
  add column if not exists sim_operator text,
  add column if not exists data_plan_expires_on date,
  add column if not exists data_plan_payer text,
  add column if not exists ownership_type text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assets_connection_type_check') then
    alter table assets add constraint assets_connection_type_check
      check (connection_type is null or connection_type in ('sim', 'wifi', 'none', 'other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assets_data_plan_payer_check') then
    alter table assets add constraint assets_data_plan_payer_check
      check (data_plan_payer is null or data_plan_payer in ('crustea', 'customer', 'program'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assets_ownership_type_check') then
    alter table assets add constraint assets_ownership_type_check
      check (ownership_type is null or ownership_type in ('crustea', 'customer', 'grant_program', 'lease'));
  end if;
end $$;

create index if not exists idx_assets_data_plan_expires on assets (data_plan_expires_on)
  where data_plan_expires_on is not null and status <> 'disposed';

-- =====================================================================
-- PAKET D: Tiket After Sales (P1/P2/P3, L1/L2/L3, Cek Awal, & Survei 1-5)
-- =====================================================================
create table if not exists after_sales_tickets (
  id             uuid primary key default gen_random_uuid(),
  number         text unique,
  lead_id        uuid not null references sales_leads(id) on delete cascade,
  asset_id       uuid references assets(id) on delete set null,
  priority       text not null check (priority in ('p1', 'p2', 'p3')),
  level          text not null default 'l1' check (level in ('l1', 'l2', 'l3')),
  status         text not null default 'new' check (status in ('new', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
  program_label  text,
  title          text not null check (length(trim(title)) > 0),
  symptoms       text not null default '',
  precheck       jsonb not null default '{}'::jsonb,
  opened_by      uuid not null references employees(id) default me(),
  assigned_to    uuid references employees(id) on delete set null,
  root_cause     text,
  resolution     text,
  survey_score   int check (survey_score is null or survey_score between 1 and 5),
  survey_benefit text,
  survey_improve text,
  survey_at      timestamptz,
  opened_at      timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  closed_at      timestamptz
);

create index if not exists idx_after_sales_tickets_lead on after_sales_tickets (lead_id, opened_at desc);
create index if not exists idx_after_sales_tickets_open on after_sales_tickets (status, priority, opened_at)
  where status <> 'closed';

create table if not exists after_sales_ticket_events (
  id         bigserial primary key,
  ticket_id  uuid not null references after_sales_tickets(id) on delete cascade,
  actor      uuid references employees(id) on delete set null,
  action     text not null check (action in ('open', 'status', 'escalate', 'note', 'survey')),
  note       text,
  created_at timestamptz not null default now()
);

create index if not exists idx_after_sales_ticket_events_ticket on after_sales_ticket_events (ticket_id, created_at);

alter table after_sales_tickets enable row level security;
alter table after_sales_ticket_events enable row level security;

drop policy if exists read_after_sales_tickets on after_sales_tickets;
create policy read_after_sales_tickets on after_sales_tickets for select
  using ((select me()) is not null);

drop policy if exists read_after_sales_ticket_events on after_sales_ticket_events;
create policy read_after_sales_ticket_events on after_sales_ticket_events for select
  using ((select me()) is not null);
-- Perubahan tiket dilakukan hanya lewat RPC di bawah agar alur status, wajib penyebab/solusi, & notifikasi terjaga.

create or replace function next_ticket_number() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_year text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY');
  v_max  int;
begin
  perform pg_advisory_xact_lock(hashtext('after_sales_ticket_' || v_year));
  select coalesce(max(substring(number from 'TK-' || v_year || '-([0-9]+)$')::int), 0)
    into v_max
  from after_sales_tickets
  where number like 'TK-' || v_year || '-%';
  return 'TK-' || v_year || '-' || lpad((v_max + 1)::text, 4, '0');
end $$;
revoke execute on function next_ticket_number() from public, anon, authenticated;

-- Helper penerima Head of TechOps (L3).
create or replace function techops_heads() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}'::uuid[])
  from employees
  where is_active and (
    (dept_code = 'TO' and app_role = 'head')
    or app_role in ('admin', 'ceo')
  )
$$;
revoke execute on function techops_heads() from public, anon, authenticated;

-- 1. Buka tiket After Sales baru (semua karyawan aktif, umumnya Order Owner atau Tim Teknologi).
create or replace function create_after_sales_ticket(
  p_lead_id       uuid,
  p_priority      text,
  p_title         text,
  p_symptoms      text default '',
  p_precheck      jsonb default '{}'::jsonb,
  p_asset_id      uuid default null,
  p_program_label text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me       uuid := me();
  v_lead     record;
  v_num      text;
  v_id       uuid;
  v_prio     text := lower(trim(coalesce(p_priority, 'p2')));
  v_title    text := trim(coalesce(p_title, ''));
  v_symptoms text := trim(coalesce(p_symptoms, ''));
  v_prog     text := nullif(trim(coalesce(p_program_label, '')), '');
  v_level    text := case when v_prio in ('p1', 'p2') then 'l2' else 'l1' end;
  v_prefix   text;
  v_targets  uuid[];
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if v_prio not in ('p1', 'p2', 'p3') then raise exception 'Prioritas harus P1, P2, atau P3.'; end if;
  if length(v_title) = 0 then raise exception 'Ringkasan keluhan wajib diisi.'; end if;

  select id, number, customer, sales_id, order_channel into v_lead
  from sales_leads where id = p_lead_id;
  if not found then raise exception 'Lead tidak ditemukan.'; end if;

  if v_prog is null then
    v_prog := case v_lead.order_channel
      when 'p4g' then 'Program P4G'
      when 'csr_grant' then 'Program CSR / Proyek'
      else null
    end;
  end if;

  v_num := next_ticket_number();
  insert into after_sales_tickets (
    number, lead_id, asset_id, priority, level, status, program_label,
    title, symptoms, precheck, opened_by
  ) values (
    v_num, p_lead_id, p_asset_id, v_prio, v_level, 'new', v_prog,
    v_title, v_symptoms, coalesce(p_precheck, '{}'::jsonb), v_me
  ) returning id into v_id;

  insert into after_sales_ticket_events (ticket_id, actor, action, note)
  values (
    v_id, v_me, 'open',
    'Tiket ' || upper(v_prio) || ' dibuka: ' || v_title
      || case when v_symptoms <> '' then E'\n' || v_symptoms else '' end
  );

  -- Catat ringkasan di riwayat lead agar 1 pintu terlihat juga di timeline penjualan.
  insert into sales_lead_events (lead_id, action, actor, note)
  values (p_lead_id, 'complaint', v_me, '[' || v_num || ' · ' || upper(v_prio) || '] ' || v_title);

  v_prefix := case v_prio
    when 'p1' then '[P1 KRITIS ≤ 1 JAM] '
    when 'p2' then '[P2 Penting ≤ 4 jam] '
    else '[P3 Umum] '
  end;

  v_targets := array[v_lead.sales_id] || dept_people('TO');
  if v_prio = 'p1' then
    v_targets := v_targets || techops_heads();
  end if;

  perform notify_people(
    v_targets,
    'sales',
    v_prefix || v_num || ' · ' || v_lead.customer || ': ' || left(v_title, 100),
    '/penjualan/' || v_lead.id || '#after-sales'
  );

  return v_id;
end $$;
grant execute on function create_after_sales_ticket(uuid, text, text, text, jsonb, uuid, text) to authenticated;

-- 2. Perbarui status, eskalasi L1/L2/L3, PIC, penyebab/solusi, atau catatan serah-terima tiket.
create or replace function update_after_sales_ticket(
  p_ticket_id   uuid,
  p_status      text default null,
  p_level       text default null,
  p_assigned_to uuid default null,
  p_root_cause  text default null,
  p_resolution  text default null,
  p_note        text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me         uuid := me();
  v_t          after_sales_tickets;
  v_lead       record;
  v_allowed    boolean;
  v_next_st    text;
  v_next_lvl   text;
  v_root       text;
  v_res        text;
  v_note       text := nullif(trim(coalesce(p_note, '')), '');
  v_action     text := 'note';
  v_summary    text;
  v_link       text;
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;

  select * into v_t from after_sales_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Tiket tidak ditemukan.'; end if;

  select id, number, customer, sales_id into v_lead from sales_leads where id = v_t.lead_id;
  v_link := '/penjualan/' || v_t.lead_id || '#after-sales';

  v_allowed := (
    v_t.opened_by = v_me
    or v_lead.sales_id = v_me
    or is_sales_manager()
    or is_techops()
    or my_dept() = 'AQ'
  );
  if not coalesce(v_allowed, false) then
    raise exception 'Hanya Order Owner, pengelola penjualan, Tim Teknologi, atau Aquaculture yang boleh memperbarui tiket.'
      using errcode = '42501';
  end if;

  v_next_st := coalesce(nullif(trim(coalesce(p_status, '')), ''), v_t.status);
  v_next_lvl := coalesce(nullif(trim(coalesce(p_level, '')), ''), v_t.level);

  if v_next_st not in ('new', 'in_progress', 'waiting_customer', 'resolved', 'closed') then
    raise exception 'Status tiket tidak dikenal.';
  end if;
  if v_next_lvl not in ('l1', 'l2', 'l3') then
    raise exception 'Level eskalasi harus L1, L2, atau L3.';
  end if;

  v_root := coalesce(nullif(trim(coalesce(p_root_cause, '')), ''), v_t.root_cause);
  v_res  := coalesce(nullif(trim(coalesce(p_resolution, '')), ''), v_t.resolution);

  if v_next_st in ('resolved', 'closed') and (v_root is null or v_res is null) then
    raise exception 'Wajib mengisi Penyebab dan Solusi sebelum menandai tiket Selesai atau Ditutup.';
  end if;

  update after_sales_tickets
  set
    status      = v_next_st,
    level       = v_next_lvl,
    assigned_to = coalesce(p_assigned_to, assigned_to),
    root_cause  = v_root,
    resolution  = v_res,
    updated_at  = now(),
    closed_at   = case when v_next_st = 'closed' then coalesce(closed_at, now()) else null end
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
    insert into after_sales_ticket_events (ticket_id, actor, action, note)
    values (p_ticket_id, v_me, v_action, nullif(concat_ws(' — ', v_summary, v_note), ''));
  end if;

  -- Notifikasi eskalasi ke L3 (Head of Tech & Ops).
  if v_next_lvl = 'l3' and v_t.level <> 'l3' then
    perform notify_people(
      techops_heads() || array[v_lead.sales_id],
      'sales',
      '[ESKALASI L3] ' || v_t.number || ' (' || upper(v_t.priority) || ') · ' || v_lead.customer || ': ' || left(v_t.title, 90),
      v_link
    );
  elsif v_next_st = 'resolved' and v_t.status <> 'resolved' then
    -- Kabari Order Owner agar mengonfirmasi ke customer lalu menutup tiket.
    perform notify_people(
      array[v_lead.sales_id],
      'sales',
      v_t.number || ' selesai ditangani · Konfirmasi ke ' || v_lead.customer || ' & tutup tiket',
      v_link
    );
  end if;
end $$;
grant execute on function update_after_sales_ticket(uuid, text, text, uuid, text, text, text) to authenticated;

-- 3. Simpan hasil Survei Kepuasan 3 Pertanyaan (Skor 1-5) pasca penutupan tiket.
create or replace function save_ticket_survey(
  p_ticket_id uuid,
  p_score     int,
  p_benefit   text default null,
  p_improve   text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me      uuid := me();
  v_t       after_sales_tickets;
  v_lead    record;
  v_allowed boolean;
begin
  if v_me is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_score is null or p_score < 1 or p_score > 5 then
    raise exception 'Skor kepuasan harus antara 1 sampai 5.';
  end if;

  select * into v_t from after_sales_tickets where id = p_ticket_id for update;
  if not found then raise exception 'Tiket tidak ditemukan.'; end if;
  select id, customer, sales_id into v_lead from sales_leads where id = v_t.lead_id;

  v_allowed := (v_t.opened_by = v_me or v_lead.sales_id = v_me or is_sales_manager() or is_techops());
  if not coalesce(v_allowed, false) then
    raise exception 'Anda tidak berhak mencatat survei kepuasan untuk tiket ini.' using errcode = '42501';
  end if;

  update after_sales_tickets
  set
    survey_score   = p_score,
    survey_benefit = nullif(trim(coalesce(p_benefit, '')), ''),
    survey_improve = nullif(trim(coalesce(p_improve, '')), ''),
    survey_at      = now(),
    updated_at     = now()
  where id = p_ticket_id;

  insert into after_sales_ticket_events (ticket_id, actor, action, note)
  values (
    p_ticket_id, v_me, 'survey',
    'Survei kepuasan: skor ' || p_score || '/5'
      || case when p_score <= 3 then ' (perlu tindak lanjut tiket P2 kepuasan ≤ 2 HK)' else ' (layak diminta testimoni)' end
  );
end $$;
grant execute on function save_ticket_survey(uuid, int, text, text) to authenticated;

-- ---------- Verifikasi ringan ----------
select
  (select count(*) from assets where data_plan_expires_on is not null) as aset_punya_paket_data,
  (select count(*) from after_sales_tickets) as total_tiket_after_sales;
