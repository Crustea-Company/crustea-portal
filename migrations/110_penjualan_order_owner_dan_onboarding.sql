-- =====================================================================
-- 110 - Penjualan: Jalur Order, Tautan Proyek, Data Teknis/Baseline, UU PDP, & Onboarding
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Tidak menghapus atau mengubah data penjualan lama. Aman dijalankan ulang.
-- =====================================================================
-- Penyelarasan dengan SOP Order hingga After Sales (Paket A):
-- 1. Jalur order (order_channel) + tautan ke proyek CSR/Grant/P4G (project_id)
--    untuk memperjelas peran Order Owner (Sales vs Koordinator Program).
-- 2. Data teknis & baseline tambak (pond_specs jsonb) untuk cek teknis & pemastian manfaat.
-- 3. Status persetujuan data & konten sesuai UU PDP (data_consent_status/at/note).
-- 4. Checklist progres onboarding H+1, H+7, H+30, & Akhir Siklus (onboarding_checks jsonb)
--    lewat RPC update_lead_onboarding agar Tim Teknologi, AQ, & Order Owner bisa mencatatnya.

-- ---------- 1. Kolom baru di sales_leads ----------
alter table sales_leads
  add column if not exists order_channel text not null default 'direct',
  add column if not exists project_id uuid references aqua_projects(id) on delete set null,
  add column if not exists pond_specs jsonb not null default '{}'::jsonb,
  add column if not exists data_consent_status text not null default 'pending',
  add column if not exists data_consent_at date,
  add column if not exists data_consent_note text,
  add column if not exists onboarding_checks jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sales_leads_order_channel_check'
  ) then
    alter table sales_leads
      add constraint sales_leads_order_channel_check
      check (order_channel in ('direct', 'csr_grant', 'p4g', 'lease_other'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'sales_leads_data_consent_status_check'
  ) then
    alter table sales_leads
      add constraint sales_leads_data_consent_status_check
      check (data_consent_status in ('pending', 'granted', 'revoked'));
  end if;
end $$;

create index if not exists idx_sales_leads_project_id on sales_leads (project_id)
  where project_id is not null;

create index if not exists idx_sales_leads_order_channel on sales_leads (order_channel);

-- ---------- 2. RPC pencatatan progres Onboarding (H+1 / H+7 / H+30 / Akhir Siklus) ----------
-- Boleh diisi oleh Order Owner (sales_id), pengelola penjualan (CMO/CEO/Admin),
-- Tim Teknologi (TO), atau tim Aquaculture (AQ).
create or replace function update_lead_onboarding(
  p_id uuid,
  p_key text,
  p_done boolean,
  p_note text default null,
  p_benefit_status text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me      uuid := me();
  v_name    text;
  v_lead    sales_leads;
  v_allowed boolean;
  v_checks  jsonb;
  v_entry   jsonb;
  v_note    text := nullif(trim(coalesce(p_note, '')), '');
  v_benefit text := nullif(trim(coalesce(p_benefit_status, '')), '');
  v_label   text;
begin
  if v_me is null then
    raise exception 'Akses ditolak.' using errcode = '42501';
  end if;

  if p_key not in ('h1', 'h7', 'h30', 'cycle_end') then
    raise exception 'Tahap onboarding tidak dikenal.';
  end if;

  if v_benefit is not null and v_benefit not in ('terbukti', 'belum_terbukti') then
    raise exception 'Status manfaat harus "terbukti" atau "belum_terbukti".';
  end if;

  select * into v_lead from sales_leads where id = p_id for update;
  if not found then
    raise exception 'Lead tidak ditemukan.';
  end if;

  v_allowed := (
    v_lead.sales_id = v_me
    or v_lead.created_by = v_me
    or is_sales_manager()
    or is_techops()
    or my_dept() = 'AQ'
  );
  if not coalesce(v_allowed, false) then
    raise exception 'Hanya Order Owner, pengelola penjualan, Tim Teknologi, atau Aquaculture yang boleh memperbarui onboarding.'
      using errcode = '42501';
  end if;

  select full_name into v_name from employees where id = v_me;
  v_checks := coalesce(v_lead.onboarding_checks, '{}'::jsonb);

  if p_done then
    v_entry := jsonb_build_object(
      'done_at', to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS"+07:00"'),
      'done_by', v_me::text,
      'done_by_name', coalesce(v_name, 'Karyawan'),
      'note', coalesce(v_note, ''),
      'benefit_status', v_benefit
    );
    v_checks := jsonb_set(v_checks, array[p_key], v_entry, true);
  else
    v_checks := v_checks - p_key;
  end if;

  update sales_leads
  set onboarding_checks = v_checks
  where id = p_id;

  v_label := case p_key
    when 'h1' then 'Onboarding H+1 (Cek data masuk)'
    when 'h7' then 'Onboarding H+7 (Alarm & dashboard dipahami)'
    when 'h30' then 'Onboarding H+30 (Laporan manfaat awal)'
    when 'cycle_end' then 'Akhir Siklus (Laporan manfaat siklus)'
    else p_key
  end;

  insert into sales_lead_events (lead_id, action, actor, note)
  values (
    p_id,
    'note',
    v_me,
    case
      when p_done then
        '✓ ' || v_label
        || case when v_benefit = 'terbukti' then ' · Manfaat: Terbukti'
                when v_benefit = 'belum_terbukti' then ' · Manfaat: Belum terbukti'
                else '' end
        || case when v_note is not null then ' — ' || v_note else '' end
      else
        'Membatalkan tanda selesai ' || v_label
    end
  );

  return v_checks;
end $$;

grant execute on function update_lead_onboarding(uuid, text, boolean, text, text) to authenticated;

-- ---------- Verifikasi ringan ----------
select
  count(*) as total_lead,
  count(*) filter (where order_channel = 'direct') as lead_langsung,
  count(*) filter (where project_id is not null) as lead_bertaut_proyek
from sales_leads;
