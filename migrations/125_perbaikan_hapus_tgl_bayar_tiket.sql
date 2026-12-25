-- =====================================================================
-- 125 - Perbaikan kecil Tiket After Sales:
--       Izinkan mengosongkan tanggal bayar servis (service_paid_at) &
--       tanggal target SLA (sla_due_on) jika sebelumnya salah isi.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 124. Aman dijalankan ulang; tidak mengubah data lama.
-- =====================================================================

drop function if exists public.update_after_sales_ticket(
  uuid, text, text, uuid, text, text, text, text, text, text, text, text, text, bigint, jsonb, date, date, text, boolean
);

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
  p_recalc_sla                boolean default false,
  p_clear_service_paid        boolean default false,
  p_clear_sla_due             boolean default false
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

  v_next_paid := case
    when p_clear_service_paid then null
    else coalesce(p_service_paid_at, v_t.service_paid_at)
  end;

  if p_clear_sla_due then
    v_next_due := null;
  elsif p_sla_due_on is not null then
    v_next_due := p_sla_due_on;
  elsif p_recalc_sla
     or v_next_cat <> v_t.sla_category
     or v_next_war <> v_t.warranty_decision
     or (v_next_paid is distinct from v_t.service_paid_at) then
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
  uuid, text, text, uuid, text, text, text, text, text, text, text, text, text, bigint, jsonb, date, date, text, boolean, boolean, boolean
) from public, anon;
grant execute on function public.update_after_sales_ticket(
  uuid, text, text, uuid, text, text, text, text, text, text, text, text, text, bigint, jsonb, date, date, text, boolean, boolean, boolean
) to authenticated;

notify pgrst, 'reload schema';

select 'Migrasi 125 selesai' as status;
