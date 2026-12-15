-- 093: Penyelarasan SOP Pengiriman Produk kepada Customer & Quotation oleh Finance.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang. Tidak menghapus atau mengubah data lama.
-- Jalankan SETELAH 092.
--
-- Ringkasan perubahan:
--   1. Quotation dibuat Finance (target SLA 3 jam):
--      - Saat lead masuk tahap Quotation, tim F&A otomatis mendapat notifikasi (target SLA 3 jam);
--        jika dicentang perlu approval CMO (diskon/custom/nilai besar), CMO juga diberi notifikasi.
--      - F&A (selain CMO/CEO/admin) boleh menandai "Quotation siap" (quotation_approved), dan PIC Sales
--        otomatis mendapat notifikasi untuk mengirim quotation ke customer.
--   2. Pengiriman boleh diproses sejak DP 50% (tahap Closing):
--      - Saat kiriman ber-lead diterima customer padahal lead masih Closing (belum Lunas), PIC Sales
--        otomatis mendapat notifikasi untuk menindaklanjuti pelunasan.
--   3. Penanggung ongkir memiliki 3 opsi: F&A langsung ('finance'), Ditalangi karyawan ('employee'),
--      dan Ditanggung customer ('customer').
--      - Peminta boleh memilih penanggung ongkir sejak permintaan dibuat (tahap requested).
--      - Bila ongkir ditanggung customer: tidak wajib menunggu persetujuan ongkir F&A (bisa langsung
--        Booking / Dalam perjalanan), notifikasi awal ke TechOps (target booking 1×24 jam), link nota
--        saat Selesai bersifat opsional, dan tidak dicatat sebagai biaya perusahaan di jurnal proyek.

-- ---------- 1. Penjualan: label & alur Quotation oleh Finance ----------
create or replace function lead_stage_label(s text) returns text
language sql immutable as $$
  select case s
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
    else s end
$$;

-- Salinan 023 + pembaruan [093]: F&A boleh menyelesaikan quotation (quotation_approved) & notifikasi SLA 3 jam.
create or replace function change_lead_stage(p_id uuid, p_to text, p_note text default null, p_data jsonb default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_lead  sales_leads;
  v_note  text := nullif(trim(coalesce(p_note, '')), '');
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_mgr   boolean := is_sales_manager();
  v_own   boolean;
  v_from  int;
  v_to    int;
  v_won   int := lead_stage_rank('won');
  v_ok    boolean := false;
  v_extra text;
  v_item  stock_items;
  v_it    jsonb;
  v_date  date;
  v_text  text;
  v_link  text := '/penjualan/' || p_id;
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  select * into v_lead from sales_leads where id = p_id for update;
  if not found then raise exception 'Lead tidak ditemukan.'; end if;
  v_own := v_lead.sales_id = v_me or v_mgr;
  v_from := lead_stage_rank(v_lead.stage);
  v_to := lead_stage_rank(p_to);

  if p_to = 'lost' then
    v_ok := v_own and v_from < lead_stage_rank('paid');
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
    v_ok := is_request_reviewer() and v_lead.stage = 'won';
  elsif p_to = 'work_order' then
    v_ok := (v_own or is_techops()) and v_lead.stage = 'paid';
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
  if v_to < v_from and v_note is null then raise exception 'Tuliskan alasan tahap dimundurkan.'; end if;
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
  elsif p_to = 'installed' then
    begin
      v_date := (p_data->>'installed_on')::date;
    exception when others then v_date := null;
    end;
    if v_date is null or v_date > v_today then raise exception 'Tanggal instalasi belum diisi atau di masa depan.'; end if;
    update sales_leads set installed_on = v_date where id = p_id;
    v_extra := 'Instalasi & BAST ' || to_char(v_date, 'DD-MM-YYYY') || ' · follow-up kepuasan paling lambat ' ||
               to_char(v_date + 7, 'DD-MM-YYYY');
  elsif p_to = 'lost' then
    update sales_leads set lost_reason = v_note where id = p_id;
  elsif v_lead.stage = 'lost' then
    update sales_leads set lost_reason = null where id = p_id;
  end if;

  update sales_leads set stage = p_to, stage_since = now() where id = p_id;
  insert into sales_lead_events (lead_id, actor, action, from_stage, to_stage, note)
  values (p_id, v_me, 'stage', v_lead.stage, p_to, nullif(concat_ws(E'\n', v_extra, v_note), ''));

  if p_to = 'won' then
    perform notify_people(dept_people('FA') || dept_people('TO'), 'sales',
      v_lead.number || ' · Sales Order baru, perlu invoice (target SLA 3 jam): ' || v_lead.customer, v_link);
  elsif p_to = 'paid' then
    perform notify_people(array[v_lead.sales_id, v_lead.referral_id] || dept_people('TO'), 'sales',
      v_lead.number || ' · Lunas, siapkan work order instalasi: ' || v_lead.customer, v_link);
  elsif p_to = 'work_order' then
    perform notify_people(dept_people('TO'), 'sales', v_lead.number || ' · Work order instalasi: ' || v_lead.customer, v_link);
  elsif p_to = 'installed' then
    perform notify_people(array[v_lead.sales_id], 'sales',
      v_lead.number || ' · Terpasang, follow-up kepuasan H+7: ' || v_lead.customer, v_link);
  elsif p_to = 'quotation' then
    -- [093] Finance membuat quotation (target SLA 3 jam).
    perform notify_people(dept_people('FA'), 'sales',
      v_lead.number || ' · Minta quotation (target SLA 3 jam): ' || v_lead.customer, v_link);
    if coalesce((p_data->>'need_cmo')::boolean, false) then
      perform notify_people(dept_people('BDS', true), 'sales',
        v_lead.number || ' · Perlu approval CMO (diskon/custom/nilai besar): ' || v_lead.customer, v_link);
    end if;
  elsif p_to = 'quotation_approved' then
    -- [093] Quotation siap dari Finance / disetujui CMO: kabari Sales untuk dikirim ke customer.
    perform notify_people(array[v_lead.sales_id], 'sales',
      v_lead.number || ' · Quotation siap, kirim ke customer: ' || v_lead.customer, v_link);
  else
    perform notify_people(array[v_lead.sales_id], 'sales',
      v_lead.number || ' · ' || lead_stage_label(p_to) || ': ' || v_lead.customer, v_link);
  end if;
end $$;

-- ---------- 2. Pengiriman: tambah opsi ongkir ditanggung customer ----------
alter table shipments drop constraint if exists shipments_paid_by_check;
alter table shipments add constraint shipments_paid_by_check
  check (paid_by in ('finance', 'employee', 'customer'));

-- Salinan 054 + [093]: peminta boleh memilih penanggung ongkir (paid_by) saat permintaan dibuat / masih requested;
-- nominal ongkir, nama penanggung talangan, dan link nota tetap khusus pengelola pengiriman.
-- Fungsi ini security invoker, jadi pemeriksaan current_user in ('authenticated', 'anon') akurat.
create or replace function guard_shipment_money() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not coalesce(can_manage_shipments(), false) then
    if tg_op = 'INSERT' then
      new.shipping_cost := null;
      new.extra_cost := null;
      new.payer_name := null;
      new.nota_url := null;
    else
      new.shipping_cost := old.shipping_cost;
      new.extra_cost := old.extra_cost;
      if old.stage <> 'requested' then
        new.paid_by := old.paid_by;
      end if;
      new.payer_name := old.payer_name;
      new.nota_url := old.nota_url;
    end if;
  end if;
  return new;
end $$;

-- Salinan 036 + [093]: bila ongkir ditanggung customer, notifikasi ke TechOps (bukan antrean approval ongkir F&A).
create or replace function after_shipment_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into shipment_events (shipment_id, actor, action, to_stage) values (new.id, me(), 'create', new.stage);
  if new.stage = 'requested' then
    if new.paid_by = 'customer' then
      perform notify_people(dept_people('TO'), 'delivery',
        new.number || ' · Permintaan pengiriman (ongkir ditanggung customer, target booking 1×24 jam): ' || new.purpose,
        '/pengiriman/' || new.id);
    else
      perform notify_people(dept_people('FA'), 'delivery',
        new.number || ' · Permintaan pengiriman perlu persetujuan ongkir: ' || new.purpose, '/pengiriman/' || new.id);
    end if;
  end if;
  insert into delivery_book (kind, name, detail)
  select k, n, d from (values ('contact', new.sender_name, new.sender_phone), ('contact', new.receiver_name, new.receiver_phone),
                              ('location', new.sender_location, new.sender_address),
                              ('location', new.receiver_location, new.receiver_address)) v(k, n, d)
   where nullif(btrim(coalesce(n, '')), '') is not null
  on conflict (kind, lower(btrim(name))) do nothing;
  return new;
end $$;

-- Salinan 036 + [093]:
--   - Ongkir ditanggung customer boleh langsung dari requested -> booked / in_transit (tidak wajib approval F&A).
--   - Tahap Selesai: link nota opsional bila paid_by = 'customer'.
--   - Tahap Diterima: bila terkait lead Closing (belum Lunas / DP), kabari PIC Sales untuk tindak lanjut pelunasan.
create or replace function change_shipment_stage(p_id uuid, p_to text, p_note text default null, p_data jsonb default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me            uuid := me();
  v_s             shipments;
  v_note          text := nullif(btrim(coalesce(p_note, '')), '');
  v_data          jsonb := coalesce(p_data, '{}');
  v_today         date := (now() at time zone 'Asia/Jakarta')::date;
  v_mgr           boolean := can_manage_shipments();
  v_fin           boolean := is_request_reviewer() or my_role() in ('ceo');
  v_own           boolean;
  v_customer_pays boolean;
  v_ok            boolean := false;
  v_opt           jsonb;
  v_idx           int;
  v_date          date;
  v_extra         text;
  v_cond          text;
  v_courier       text;
  v_track         text;
  v_link          text := '/pengiriman/' || p_id;
  v_item          record;
  v_lead          record;
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  select * into v_s from shipments where id = p_id for update;
  if not found then raise exception 'Pengiriman tidak ditemukan.'; end if;
  v_own := v_s.requested_by = v_me or v_mgr;
  v_customer_pays := v_s.paid_by = 'customer';

  v_ok := case p_to
    when 'approved'   then v_fin and v_s.stage = 'requested'
    when 'booked'     then v_own and (v_s.stage = 'approved' or (v_s.stage = 'requested' and v_customer_pays))
    when 'in_transit' then v_own and (v_s.stage in ('approved', 'booked') or (v_s.stage = 'requested' and v_customer_pays))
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
    if v_s.paid_by is null then raise exception 'Pilih siapa yang membayar ongkir.'; end if;
    if v_s.paid_by <> 'customer' and v_s.nota_url is null then raise exception 'Isi link nota / resi pembayaran dulu.'; end if;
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
    if v_s.paid_by is distinct from 'customer' then
      perform notify_people(dept_people('FA'), 'delivery',
        v_s.number || ' · Barang diterima, lengkapi nota ongkir: ' || v_s.purpose, v_link);
    end if;
    -- [093] Bila kiriman terkait lead yang masih Closing (DP, belum Lunas): kabari Sales untuk tagih pelunasan.
    if v_s.lead_id is not null then
      select id, number, customer, stage, sales_id into v_lead from sales_leads where id = v_s.lead_id;
      if found and v_lead.stage = 'won' then
        perform notify_people(array[v_lead.sales_id], 'sales',
          v_s.number || ' · Barang diterima customer, tindak lanjuti pelunasan ' || v_lead.number || ' (' || v_lead.customer || ')',
          '/penjualan/' || v_lead.id);
      end if;
    end if;
  end if;
end $$;

-- Salinan 082 + [093]: ongkir ditanggung customer bukan biaya perusahaan, jadi tidak masuk jurnal proyek.
create or replace function record_shipment_project_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p      aqua_projects;
  v_status text;
begin
  if new.stage <> 'done' or new.project_id is null or coalesce(new.total_cost, 0) <= 0
     or new.paid_by = 'customer' then
    return null;
  end if;
  v_status := case when new.paid_by = 'finance'
                     or exists (select 1 from requests r where r.shipment_id = new.id and r.status in ('paid', 'completed'))
                   then 'paid' else 'unpaid' end;

  if old.stage is distinct from 'done' then
    select * into v_p from aqua_projects where id = new.project_id;
    if not found then return null; end if;
    insert into project_transactions (project_id, tx_date, kind, category, description, amount, status, note,
                                      shipment_id, revenue_sync)
    values (new.project_id, coalesce(new.received_on, new.ship_date, (now() at time zone 'Asia/Jakarta')::date),
            'expense', 'Ongkir pengiriman', left(coalesce(new.number || ' · ', '') || 'Ongkir: ' || new.purpose, 300),
            new.total_cost, v_status,
            'Otomatis dari kiriman ' || coalesce(new.number, '') ||
            case when new.paid_by = 'employee'
                 then ' (ditalangi ' || coalesce(new.payer_name, 'karyawan') || '; Lunas setelah reimburse ongkir ditransfer).'
                 else ' (dibayar F&A).' end,
            new.id, false)
    on conflict (shipment_id) where shipment_id is not null do nothing;
    if found then
      perform notify_people(array[v_p.pic_id], 'aqua',
        v_p.number || ' · Ongkir ' || coalesce(new.number, 'kiriman') || ' masuk jurnal: ' || v_p.name,
        '/projects/dashboard?proyek=' || v_p.id || '&bagian=jurnal');
    end if;
  elsif (new.total_cost, new.paid_by) is distinct from (old.total_cost, old.paid_by) then
    update project_transactions
       set amount = new.total_cost, status = v_status
     where shipment_id = new.id and project_id = new.project_id
       and (amount, status) is distinct from (new.total_cost, v_status);
  end if;
  return null;
end $$;

-- ---------- Pemeriksaan ringan (hanya membaca) ----------
-- Lead yang sedang menunggu Quotation (target SLA 3 jam):
select number, customer, stage_since,
       round(extract(epoch from (now() - stage_since)) / 3600.0, 1) as jam_menunggu
  from sales_leads
 where stage = 'quotation'
 order by stage_since;
