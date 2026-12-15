-- 094: Penyelarasan Pengiriman Barang <-> Stok & Aset (keputusan Athar 15 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang. Tidak menghapus atau mengubah data lama.
-- Jalankan SETELAH 093.
--
-- Ringkasan perubahan:
--   1. Stok penjualan dipotong otomatis saat kiriman masuk tahap Dalam perjalanan (in_transit):
--      - Mendukung pengiriman sejak DP 50% (tahap Closing / won) agar stok gudang langsung sesuai kondisi fisik.
--      - Mutasi stok dari kiriman penjualan mencatat sekaligus shipment_id dan lead_id.
--      - Batas otomatis mengikuti sisa unit produk di lead yang belum pernah dipotong (kiriman bertahap aman,
--        tidak pernah memotong dua kali bila Work order sudah berjalan lebih dulu).
--      - Saat lead masuk Work order, change_lead_stage otomatis menghitung sisa unit yang belum terpotong di
--        pengiriman, sehingga tidak pernah memotong stok dua kali.
--      - stock_overview() menghitung kebutuhan pipeline (demand) sebagai sisa unit lead yang belum keluar stok.
--      - guard_departed_shipment_items() mengunci centang potong stok baru setelah kiriman berangkat (baik
--        kiriman penjualan maupun non-penjualan).
--   2. Aset Crustea saat pengiriman masuk tahap Diterima (received):
--      - Lokasi, nama penerima, tautan karyawan (holder_id bila nama penerima cocok tepat 1 karyawan aktif),
--        dan tautan penjualan (lead_id bila kiriman ber-lead) ikut diperbarui.
--      - Bila status aset masih Terdaftar (registered) dan kondisi bukan Rusak berat, status otomatis berubah
--        menjadi Ditempatkan (placed).
--      - Bila kondisi penerimaan Rusak berat (major_damage) dan aset berstatus Terdaftar/Ditempatkan, status
--        otomatis berubah menjadi Rusak (damaged) + notifikasi ke TechOps.
--      - Bila kondisi penerimaan Rusak ringan (minor_damage), status tidak berubah menjadi Rusak, tetapi
--        dicatat di riwayat aset + notifikasi pengecekan ke TechOps.

-- ---------- 1. Kebutuhan stok di stock_overview(): kurangi unit lead yang sudah keluar stok ----------
create or replace function stock_overview() returns table (item_id uuid, on_hand bigint, demand bigint)
language sql stable set search_path = public as $$
  select i.id,
         coalesce((select sum(m.qty) from stock_moves m where m.item_id = i.id), 0)::bigint,
         coalesce((
           select sum(
             greatest(
               0,
               ld.units - coalesce(
                 (select sum(-m.qty) from stock_moves m
                   where m.lead_id = ld.lead_id and m.item_id = i.id and m.kind = 'out'),
                 0
               )
             )
           )
           from (
             select l.id as lead_id, sum((it->>'units')::int) as units
               from sales_leads l
               cross join lateral jsonb_array_elements(lead_items(l)) it
              where i.product_code is not null
                and it->>'product_code' = i.product_code
                and l.stage in ('quotation', 'quotation_approved', 'negotiation', 'contract', 'won', 'paid')
              group by l.id
           ) ld
         ), 0)::bigint
    from stock_items i
$$;

-- ---------- 2. Kiriman masuk Dalam perjalanan: potong stok (non-lead & lead tanpa dobel) ----------
create or replace function after_shipment_in_transit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_it          record;
  v_move        bigint;
  v_qty         int;
  v_lead        sales_leads;
  v_lead_units  int;
  v_already_out int;
  v_remaining   int;
  v_cut         int;
  v_moved_on    date := least(coalesce(new.ship_date, (now() at time zone 'Asia/Jakarta')::date),
                              (now() at time zone 'Asia/Jakarta')::date);
begin
  if new.lead_id is not null then
    -- Kunci per lead agar dua kiriman / work order bersamaan tidak memotong stok ganda.
    perform pg_advisory_xact_lock(hashtextextended('lead-stock:' || new.lead_id::text, 94));
    select * into v_lead from sales_leads where id = new.lead_id;

    for v_it in
      select i.id, i.stock_item_id, i.qty, i.name, i.deduct_stock, s.product_code
        from shipment_items i
        join stock_items s on s.id = i.stock_item_id
       where i.shipment_id = new.id
         and i.stock_item_id is not null
         and i.stock_move_id is null
       order by i.sort, i.id
    loop
      v_qty := round(coalesce(v_it.qty, 0))::int;
      if v_qty <= 0 then
        if v_it.deduct_stock then
          raise exception 'Alat "%": isi jumlah (angka bulat) agar stok bisa dikurangi.', v_it.name;
        end if;
        continue;
      end if;

      v_lead_units := 0;
      if v_lead.id is not null and v_it.product_code is not null then
        select coalesce(sum((it->>'units')::int), 0) into v_lead_units
          from jsonb_array_elements(lead_items(v_lead)) it
         where it->>'product_code' = v_it.product_code;
      end if;

      v_cut := 0;
      if v_lead_units > 0 then
        select coalesce(sum(-m.qty), 0)::int into v_already_out
          from stock_moves m
         where m.lead_id = new.lead_id and m.item_id = v_it.stock_item_id and m.kind = 'out';
        v_remaining := greatest(0, v_lead_units - v_already_out);
        if v_remaining > 0 then
          v_cut := least(v_qty, v_remaining);
        elsif v_it.deduct_stock then
          -- Tambahan di luar jatah produk lead yang sengaja dicentang pengelola (TO/F&A).
          v_cut := v_qty;
        end if;
      elsif v_it.deduct_stock then
        -- Barang stok non-produk-lead yang sengaja dicentang pengelola (mis. bonus/komponen tambahan).
        v_cut := v_qty;
      end if;

      if v_cut > 0 then
        insert into stock_moves (item_id, kind, qty, moved_on, reference, lead_id, note, actor, shipment_id)
        values (v_it.stock_item_id, 'out', -v_cut, v_moved_on,
                new.number,
                case when v_lead_units > 0 then new.lead_id else null end,
                'Dikirim (' || coalesce(v_lead.number || ' · ', '') || new.purpose || ')',
                me(), new.id)
        returning id into v_move;
        update shipment_items set stock_move_id = v_move, deduct_stock = true where id = v_it.id;
      end if;
    end loop;
    return new;
  end if;

  -- Kiriman tanpa lead penjualan: tetap mengikuti aturan 037 (hanya baris bertanda deduct_stock).
  for v_it in
    select i.id, i.stock_item_id, i.qty, i.name
      from shipment_items i
     where i.shipment_id = new.id and i.deduct_stock and i.stock_item_id is not null and i.stock_move_id is null
     order by i.sort, i.id
  loop
    v_qty := round(coalesce(v_it.qty, 0))::int;
    if v_qty <= 0 then
      raise exception 'Alat "%": isi jumlah (angka bulat) agar stok bisa dikurangi.', v_it.name;
    end if;
    insert into stock_moves (item_id, kind, qty, moved_on, reference, note, actor, shipment_id)
    values (v_it.stock_item_id, 'out', -v_qty, v_moved_on,
            new.number, 'Dikirim: ' || new.purpose, me(), new.id)
    returning id into v_move;
    update shipment_items set stock_move_id = v_move where id = v_it.id;
  end loop;
  return new;
end $$;

-- ---------- 3. Pengaman baris alat setelah berangkat (salinan 053 + [094]: berlaku juga untuk kiriman lead) ----------
-- Fungsi security invoker: pemeriksaan current_user in ('authenticated', 'anon') akurat.
create or replace function guard_departed_shipment_items() returns trigger
language plpgsql set search_path = public as $$
declare
  v_s     shipments;
  v_moved boolean;
begin
  if current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.stock_move_id is not null then
    select * into v_s from shipments where id = old.shipment_id;
    if tg_op = 'DELETE' then
      raise exception 'Alat "%" sudah memotong stok saat % berangkat, jadi tidak bisa dihapus. Bila barangnya ternyata tidak ikut dikirim, minta TechOps/F&A mencatat penyesuaian di menu Stok.',
        old.name, coalesce(v_s.number, 'kiriman');
    end if;
    if new.shipment_id is distinct from old.shipment_id or new.stock_item_id is distinct from old.stock_item_id
       or new.qty is distinct from old.qty or new.deduct_stock is distinct from old.deduct_stock then
      raise exception 'Alat "%" sudah memotong stok saat % berangkat, jadi jumlah dan barang stoknya tidak bisa diubah. Bila jumlah yang dikirim berbeda, minta TechOps/F&A mencatat penyesuaian di menu Stok.',
        old.name, coalesce(v_s.number, 'kiriman');
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') and new.deduct_stock then
    v_moved := tg_op = 'UPDATE' and old.stock_move_id is not null;
    if not v_moved and (tg_op = 'INSERT' or not old.deduct_stock or new.stock_item_id is distinct from old.stock_item_id
                        or new.qty is distinct from old.qty) then
      select * into v_s from shipments where id = new.shipment_id;
      -- [094] Berlaku untuk semua kiriman yang sudah berangkat (termasuk kiriman penjualan).
      if v_s.stage in ('in_transit', 'received', 'done') then
        raise exception 'Alat "%": % sudah berangkat, jadi stok tidak bisa dipotong otomatis lagi. Hapus centang "Kurangi stok" dan minta TechOps/F&A mencatat barang keluar di menu Stok.',
          new.name, coalesce(v_s.number, 'kiriman');
      end if;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------- 4. Work order lead: hanya potong sisa unit yang belum keluar lewat pengiriman ----------
-- Salinan 093 + pembaruan [094] di tahap work_order.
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
  v_sent  int;
  v_need  int;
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
    -- [094] Potong hanya sisa unit yang belum keluar lewat pengiriman sebelumnya (anti potong dobel).
    perform pg_advisory_xact_lock(hashtextextended('lead-stock:' || p_id::text, 94));
    for v_it in
      select jsonb_build_object('product_code', it->>'product_code', 'units', sum((it->>'units')::int))
        from jsonb_array_elements(lead_items(v_lead)) it
       group by it->>'product_code'
    loop
      select * into v_item from stock_items
       where product_code = v_it->>'product_code' and is_active order by created_at limit 1;
      if found then
        select coalesce(sum(-m.qty), 0)::int into v_sent
          from stock_moves m
         where m.lead_id = p_id and m.item_id = v_item.id and m.kind = 'out';
        v_need := greatest(0, (v_it->>'units')::int - v_sent);
        if v_need > 0 then
          insert into stock_moves (item_id, kind, qty, moved_on, reference, lead_id, note, actor)
          values (v_item.id, 'out', -v_need, v_today, v_lead.number, p_id,
                  'Work order instalasi ' || v_lead.customer, v_me);
          v_extra := concat_ws(E'\n', v_extra,
            'Stok keluar otomatis: ' || v_need || ' ' || v_item.unit || ' ' || v_item.name ||
            case when v_sent > 0 then ' (' || v_sent || ' sudah dipotong saat pengiriman)' else '' end);
        else
          v_extra := concat_ws(E'\n', v_extra,
            'Stok ' || v_item.name || ' (' || v_sent || ' ' || v_item.unit || ') sudah dipotong otomatis saat pengiriman.');
        end if;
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

-- ---------- 5. Aset saat kiriman Diterima: status Ditempatkan / Rusak berat, tautan karyawan & lead ----------
-- Salinan 093 + pembaruan [094] pada bagian tahap 'received' untuk aset Crustea.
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
  v_cond_label    text;
  v_courier       text;
  v_track         text;
  v_link          text := '/pengiriman/' || p_id;
  v_item          record;
  v_lead          record;
  v_asset         assets;
  v_recv_loc      text;
  v_recv_name     text;
  v_holder_id     uuid;
  v_next_status   text;
  v_asset_note    text;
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
    v_cond_label := case v_cond when 'good' then 'baik' when 'minor_damage' then 'rusak ringan'
                                when 'major_damage' then 'rusak berat' else 'kurang jumlah' end;
    v_extra := 'Diterima ' || to_char(v_date, 'DD-MM-YYYY') || ' · kondisi ' || v_cond_label;

    -- [094] Aset Crustea yang ikut dikirim: pindah lokasi, penerima (+ tautan karyawan & lead),
    -- status Terdaftar -> Ditempatkan, atau Rusak bila kondisi Rusak berat (+ notifikasi TechOps bila rusak).
    v_recv_loc := nullif(btrim(coalesce(v_s.receiver_location, '')), '');
    v_recv_name := nullif(btrim(coalesce(v_s.receiver_name, '')), '');
    v_holder_id := null;
    if v_recv_name is not null then
      select case when count(*) = 1 then (array_agg(e.id))[1] else null end
        into v_holder_id
        from employees e
       where e.is_active and lower(btrim(e.full_name)) = lower(v_recv_name);
    end if;

    for v_item in select distinct i.asset_id from shipment_items i where i.shipment_id = p_id and i.asset_id is not null loop
      select * into v_asset from assets where id = v_item.asset_id for update;
      if not found or v_asset.status = 'disposed' then
        continue;
      end if;

      v_next_status := v_asset.status;
      if v_cond = 'major_damage' and v_asset.status in ('registered', 'placed') then
        v_next_status := 'damaged';
      elsif v_cond <> 'major_damage' and v_asset.status = 'registered' then
        v_next_status := 'placed';
      end if;

      update assets
         set location = coalesce(v_recv_loc, location),
             holder = coalesce(v_recv_name, holder),
             holder_id = case when v_recv_name is not null then v_holder_id else holder_id end,
             lead_id = coalesce(v_s.lead_id, lead_id),
             status = v_next_status,
             status_since = case when v_next_status is distinct from v_asset.status then now() else status_since end
       where id = v_asset.id;

      v_asset_note := 'Dikirim lewat ' || v_s.number || ' · diterima ' || to_char(v_date, 'DD-MM-YYYY') ||
                      coalesce(' di ' || v_recv_loc, '') || coalesce(' oleh ' || v_recv_name, '') ||
                      ' · kondisi ' || v_cond_label ||
                      case when v_note is not null then E'\n' || v_note else '' end;

      if v_next_status is distinct from v_asset.status then
        insert into asset_events (asset_id, actor, action, from_status, to_status, note)
        values (v_asset.id, v_me, 'status', v_asset.status, v_next_status, v_asset_note);
      else
        insert into asset_events (asset_id, actor, action, note)
        values (v_asset.id, v_me, 'note', v_asset_note);
      end if;

      if v_cond = 'major_damage' then
        perform notify_people(dept_people('TO'), 'asset',
          coalesce(v_asset.code, 'Aset') || ' · Rusak berat saat pengiriman ' || v_s.number || ': ' || v_asset.name,
          '/aset/' || v_asset.id);
      elsif v_cond = 'minor_damage' then
        perform notify_people(dept_people('TO'), 'asset',
          coalesce(v_asset.code, 'Aset') || ' · Diterima rusak ringan (' || v_s.number || '), perlu dicek: ' || v_asset.name,
          '/aset/' || v_asset.id);
      end if;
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

-- ---------- Pemeriksaan ringan (hanya membaca) ----------
-- 1. Kiriman penjualan yang sudah berangkat/diterima namun lead masih Closing/Lunas dan stoknya belum terpotong:
select s.number as kiriman, s.stage as tahap_kiriman, l.number as lead, l.stage as tahap_lead,
       i.name as alat, i.qty as jumlah
  from shipments s
  join sales_leads l on l.id = s.lead_id
  join shipment_items i on i.shipment_id = s.id
 where s.stage in ('in_transit', 'received', 'done')
   and l.stage in ('won', 'paid')
   and i.stock_item_id is not null
   and i.stock_move_id is null
 order by s.number;

-- 2. Aset yang sudah pernah diterima lewat pengiriman tetapi statusnya masih Terdaftar:
select distinct a.code as kode_aset, a.name as nama_aset, a.location as lokasi, a.holder as penerima,
       s.number as kiriman_terakhir
  from assets a
  join shipment_items i on i.asset_id = a.id
  join shipments s on s.id = i.shipment_id
 where a.status = 'registered'
   and s.stage in ('received', 'done')
 order by a.code;
