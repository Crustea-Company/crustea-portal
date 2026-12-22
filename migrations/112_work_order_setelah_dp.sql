-- =====================================================================
-- 112 - Penjualan: Work Order & Instalasi Boleh Dimulai Sejak DP 50% (Tahap Closing)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 111. Tidak menghapus atau mengubah data lama.
-- =====================================================================
-- Penyelarasan dengan SOP Order hingga After Sales (Tahap 3, 5, 6, 7):
-- 1. Tahap `work_order` (Work order instalasi + potong stok otomatis) kini boleh
--    diterbitkan sejak tahap `won` (Closing / DP 50%), tidak lagi terkunci wajib `paid` (Lunas) dulu.
-- 2. Finance tetap bisa menandai Lunas (`p_to = 'paid'`) kapan saja selama `paid_on` masih kosong:
--    - Jika masih di tahap `won` -> tahap maju ke `paid`.
--    - Jika sudah di tahap `work_order`, `installed`, atau `feedback` -> `paid_on` & `paid_by`
--      terisi TANPA memundurkan tahap instalasi/BAST.
-- 3. Lead yang sudah masuk `work_order` atau sudah `paid_on` tidak bisa ditandai `lost` (Gagal).
-- 4. Jika alat sudah masuk tahap `installed` (BAST) namun `paid_on` masih kosong, sistem otomatis
--    memberi notifikasi ke Order Owner (Sales) & Finance untuk menindaklanjuti pelunasan.
-- 5. Klaim komisi tetap aman karena syarat lunas komisi mengacu pada `sales_leads.paid_on`.

create or replace function change_lead_stage(p_id uuid, p_to text, p_note text default null, p_data jsonb default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me         uuid := me();
  v_lead       sales_leads;
  v_note       text := nullif(trim(coalesce(p_note, '')), '');
  v_today      date := (now() at time zone 'Asia/Jakarta')::date;
  v_mgr        boolean := is_sales_manager();
  v_own        boolean;
  v_from       int;
  v_to         int;
  v_won        int := lead_stage_rank('won');
  v_ok         boolean := false;
  v_extra      text;
  v_item       stock_items;
  v_it         jsonb;
  v_date       date;
  v_text       text;
  v_next_stage text := p_to;
  v_link       text := '/penjualan/' || p_id;
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  select * into v_lead from sales_leads where id = p_id for update;
  if not found then raise exception 'Lead tidak ditemukan.'; end if;
  v_own := v_lead.sales_id = v_me or v_mgr;
  v_from := lead_stage_rank(v_lead.stage);
  v_to := lead_stage_rank(p_to);

  if p_to = 'lost' then
    -- [112] Tidak bisa ditandai Gagal jika sudah Lunas atau sudah terbit Work Order (stok sudah dipotong).
    v_ok := v_own and v_lead.paid_on is null and v_from < lead_stage_rank('work_order') and v_lead.stage <> 'paid';
  elsif v_lead.stage = 'lost' then
    v_ok := v_mgr and p_to = 'lead';
  elsif p_to = 'quotation_approved' then
    -- [093] Quotation dibuat Finance (F&A/admin); CMO/CEO tetap boleh menyetujui bila diskon/custom.
    v_ok := (is_request_reviewer() or v_mgr) and v_lead.stage = 'quotation';
  elsif v_to < v_won then
    v_ok := v_from < v_won and ((v_own and v_to > v_from) or (v_mgr and v_to <> v_from));
  elsif p_to = 'won' then
    v_ok := v_own and v_from < v_won;
  elsif p_to = 'paid' then
    -- [112] Finance boleh menandai Lunas dari tahap Closing maupun setelah Work Order / Terpasang / Feedback (bila belum lunas).
    v_ok := is_request_reviewer() and v_lead.paid_on is null and v_lead.stage in ('won', 'work_order', 'installed', 'feedback');
  elsif p_to = 'work_order' then
    -- [112] Work order instalasi boleh diterbitkan sejak Closing (DP 50%) atau setelah Lunas.
    v_ok := (v_own or is_techops()) and v_lead.stage in ('won', 'paid');
  elsif p_to = 'installed' then
    v_ok := (v_own or is_techops()) and v_lead.stage = 'work_order';
  elsif p_to = 'feedback' then
    v_ok := v_own and v_lead.stage = 'installed';
  end if;
  if not coalesce(v_ok, false) then
    raise exception 'Tahap tidak bisa diubah dari "%" ke "%".', lead_stage_label(v_lead.stage), lead_stage_label(p_to);
  end if;

  if p_to = 'lost' and v_note is null then raise exception 'Tuliskan alasan lead gagal.'; end if;
  if v_lead.stage = 'lost' and v_note is null then raise exception 'Tuliskan alasan lead dibuka lagi.'; end if;
  if p_to <> 'paid' and v_to < v_from and v_note is null then raise exception 'Tuliskan alasan tahap dimundurkan.'; end if;
  if p_to = 'feedback' and v_note is null then raise exception 'Tuliskan hasil follow-up kepuasan customer.'; end if;

  if p_to = 'won' then
    if exists (select 1 from jsonb_array_elements(lead_items(v_lead)) it
                where nullif(it->>'product_code', '') is null or coalesce((it->>'value')::bigint, 0) <= 0) then
      raise exception 'Lengkapi produk, jumlah unit, dan nilai setiap produk di data lead dulu (tombol Ubah data).';
    end if;
    begin
      v_date := (p_data->>'closed_on')::date;
    exception when others then v_date := null;
    end;
    v_text := nullif(trim(coalesce(p_data->>'so_number', '')), '');
    if v_date is null or v_date > v_today then raise exception 'Tanggal closing belum diisi atau di masa depan.'; end if;
    if v_text is null then raise exception 'No. Sales Order / invoice / kontrak wajib diisi.'; end if;
    update sales_leads set so_number = v_text, closed_on = v_date where id = p_id;
    v_extra := 'Sales Order ' || v_text || ' · closing ' || to_char(v_date, 'DD-MM-YYYY') || ' · Rp' ||
               replace(to_char(v_lead.value, 'FM999G999G999G999'), ',', '.');
  elsif p_to = 'paid' then
    begin
      v_date := (p_data->>'paid_on')::date;
    exception when others then v_date := null;
    end;
    if v_date is null or v_date > v_today then raise exception 'Tanggal pelunasan belum diisi atau di masa depan.'; end if;
    update sales_leads set paid_on = v_date, paid_by = v_me where id = p_id;
    v_extra := 'Lunas ' || to_char(v_date, 'DD-MM-YYYY');
    -- [112] Jika instalasi sudah berjalan / terpasang, pertahankan tahap instalasinya (jangan dimundurkan ke 'paid').
    if v_lead.stage in ('work_order', 'installed', 'feedback') then
      v_next_stage := v_lead.stage;
    end if;
  elsif p_to = 'work_order' then
    -- Stok keluar otomatis per produk.
    for v_it in select value from jsonb_array_elements(lead_items(v_lead)) loop
      select * into v_item from stock_items
       where product_code = v_it->>'product_code' and is_active order by created_at limit 1;
      if found then
        insert into stock_moves (item_id, kind, qty, moved_on, reference, lead_id, note, actor)
        values (v_item.id, 'out', -(v_it->>'units')::int, v_today, v_lead.number, p_id,
                'Work order instalasi ' || v_lead.customer, v_me);
        v_extra := concat_ws(E'\n', v_extra,
          'Stok keluar otomatis: ' || (v_it->>'units') || ' ' || v_item.unit || ' ' || v_item.name);
      else
        v_extra := concat_ws(E'\n', v_extra, 'Belum ada barang stok untuk ' ||
          coalesce((select name from products where code = v_it->>'product_code' order by valid_from desc limit 1), 'produk ini') ||
          '; stok tidak dikurangi otomatis.');
      end if;
    end loop;
    if v_lead.paid_on is null then
      v_extra := concat_ws(E'\n', v_extra, 'Diproses dengan status DP / belum lunas.');
    end if;
  elsif p_to = 'installed' then
    begin
      v_date := (p_data->>'installed_on')::date;
    exception when others then v_date := null;
    end;
    if v_date is null or v_date > v_today then raise exception 'Tanggal instalasi belum diisi atau di masa depan.'; end if;
    update sales_leads set installed_on = v_date where id = p_id;
    v_extra := 'Instalasi & BAST ' || to_char(v_date, 'DD-MM-YYYY') || ' · cek onboarding H+1/H+7/H+30';
  elsif p_to = 'lost' then
    update sales_leads set lost_reason = v_note where id = p_id;
  elsif v_lead.stage = 'lost' then
    update sales_leads set lost_reason = null where id = p_id;
  end if;

  if v_next_stage <> v_lead.stage then
    update sales_leads set stage = v_next_stage, stage_since = now() where id = p_id;
  end if;

  insert into sales_lead_events (lead_id, actor, action, from_stage, to_stage, note)
  values (p_id, v_me, 'stage', v_lead.stage, p_to, nullif(concat_ws(E'\n', v_extra, v_note), ''));

  if p_to = 'won' then
    perform notify_people(dept_people('FA') || dept_people('TO'), 'sales',
      v_lead.number || ' · Sales Order baru, perlu invoice (target SLA 3 jam): ' || v_lead.customer, v_link);
  elsif p_to = 'paid' then
    if v_lead.stage = 'won' then
      perform notify_people(array[v_lead.sales_id, v_lead.referral_id] || dept_people('TO'), 'sales',
        v_lead.number || ' · Lunas, siapkan work order instalasi: ' || v_lead.customer, v_link);
    else
      perform notify_people(array[v_lead.sales_id, v_lead.referral_id], 'sales',
        v_lead.number || ' · Pelunasan dikonfirmasi Finance: ' || v_lead.customer, v_link);
    end if;
  elsif p_to = 'work_order' then
    perform notify_people(dept_people('TO'), 'sales',
      v_lead.number || ' · Work order instalasi'
      || case when v_lead.paid_on is null then ' (DP / belum lunas)' else '' end
      || ': ' || v_lead.customer, v_link);
  elsif p_to = 'installed' then
    if v_lead.paid_on is null then
      perform notify_people(array[v_lead.sales_id] || dept_people('FA'), 'sales',
        v_lead.number || ' · Terpasang (BAST), status masih DP/belum lunas — tindak lanjuti pelunasan: ' || v_lead.customer, v_link);
    else
      perform notify_people(array[v_lead.sales_id], 'sales',
        v_lead.number || ' · Terpasang (BAST), lanjutkan onboarding H+1/H+7/H+30: ' || v_lead.customer, v_link);
    end if;
  elsif p_to = 'quotation' then
    perform notify_people(dept_people('FA'), 'sales',
      v_lead.number || ' · Minta quotation (target SLA 3 jam): ' || v_lead.customer, v_link);
    if coalesce((p_data->>'need_cmo')::boolean, false) then
      perform notify_people(dept_people('BDS', true), 'sales',
        v_lead.number || ' · Perlu approval CMO (diskon/custom/nilai besar): ' || v_lead.customer, v_link);
    end if;
  elsif p_to = 'quotation_approved' then
    perform notify_people(array[v_lead.sales_id], 'sales',
      v_lead.number || ' · Quotation siap, kirim ke customer: ' || v_lead.customer, v_link);
  else
    perform notify_people(array[v_lead.sales_id], 'sales',
      v_lead.number || ' · ' || lead_stage_label(p_to) || ': ' || v_lead.customer, v_link);
  end if;
end $$;

-- ---------- Verifikasi ringan ----------
-- Lead yang sudah masuk tahap instalasi/terpasang tetapi belum lunas (paid_on kosong):
select number, customer, stage, closed_on, paid_on
from sales_leads
where stage in ('work_order', 'installed', 'feedback') and paid_on is null;
