-- 052: Klaim komisi manual tidak bisa ganda dan hanya dengan kode referral sendiri (temuan audit P-8, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- Masalah: baris klaim yang diisi manual (bukan dipilih dari modul Penjualan) tidak dicek:
--   - no. invoice + produk yang sama bisa diklaim berkali-kali (di klaim yang sama, di klaim lain, atau sekali
--     lewat Penjualan dan sekali lagi manual) -> komisi dibayar dua kali;
--   - kode referral boleh milik orang lain -> komisi atas penjualan yang direferensikan orang lain bisa diklaim
--     pemohon. Untuk baris dari Penjualan aturannya sudah ketat: hanya pemilik kode referral (atau PIC sales bila
--     tanpa referral) dan hanya sekali.
--
-- Perbaikan (prepare_commission_claim = versi 023 + bagian bertanda [052]):
--   1. Baris manual: kode referral harus milik pemohon atau kosong.
--   2. Baris manual: no. invoice yang tercatat di modul Penjualan (no. SO) ditolak; klaim lewat penjualannya.
--   3. No. invoice + produk yang sama tidak boleh dua kali di satu klaim, dan tidak boleh sudah ada sebagai baris
--      manual di klaim lain yang belum ditolak (berlaku juga untuk baris dari Penjualan dengan no. SO yang sama).
--      No. invoice dibandingkan tanpa beda huruf besar/kecil dan spasi ganda.
--   4. Pemeriksaan di akhir: klaim lama yang sudah terlanjur ganda.

-- No. invoice dinormalkan: huruf besar, spasi di tepi dibuang, spasi ganda jadi satu. Kosong = null.
create or replace function commission_invoice_key(p text) returns text
language sql immutable as $$
  select nullif(upper(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g')), '')
$$;

-- Nomor lead di modul Penjualan yang no. SO-nya sama (dibaca tanpa batas hak baca).
create or replace function commission_invoice_in_sales(p_key text) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(number, ', ' order by number) from sales_leads
   where p_key is not null and commission_invoice_key(so_number) = p_key
$$;

-- Nomor klaim lain (selain yang ditolak) yang memuat no. invoice + produk ini sebagai baris manual.
create or replace function commission_line_claimed(p_key text, p_product text, p_exclude uuid) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(distinct r.number, ', ')
    from requests r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.data->'lines') = 'array' then r.data->'lines' else '[]' end) l
   where r.kind = 'commission' and r.status <> 'rejected' and r.id is distinct from p_exclude
     and nullif(l->>'lead_id', '') is null
     and commission_invoice_key(l->>'invoice') = p_key
     and l->>'product_code' = p_product
$$;

revoke execute on function commission_invoice_in_sales(text) from public, anon;
revoke execute on function commission_line_claimed(text, text, uuid) from public, anon;
grant execute on function commission_invoice_in_sales(text) to authenticated;
grant execute on function commission_line_claimed(text, text, uuid) to authenticated;

-- Sama dengan versi 023, ditambah bagian bertanda [052].
create or replace function prepare_commission_claim() returns trigger
language plpgsql set search_path = public as $$
declare
  v_in    jsonb := '[]';
  v_seen  uuid[] := '{}';
  v_out   jsonb := '[]';
  v_line  jsonb;
  v_it    jsonb;
  v_i     int := 0;
  v_p     products;
  v_ref   employees;
  v_lead  sales_leads;
  v_owner uuid;
  v_is_lead boolean;
  v_date  date;
  v_units int;
  v_sales bigint;
  v_hpp   bigint;
  v_prof  bigint;
  v_comm  bigint;
  v_code  text;
  v_total bigint := 0;
  v_key   text;               -- [052] no. invoice dinormalkan
  v_keys  text[] := '{}';     -- [052] invoice|produk baris manual di klaim ini
  v_dup   text;               -- [052]
begin
  if new.kind <> 'commission' then return new; end if;
  -- Tanda "penjualan lunas" hanya diisi F&A lewat change_request_status.
  if current_user in ('authenticated', 'anon') then
    new.data := new.data - 'sales_paid' - 'sales_paid_by' - 'sales_paid_at';
  end if;
  if tg_op = 'UPDATE' and new.data->'lines' is not distinct from old.data->'lines' then return new; end if;

  if coalesce(jsonb_typeof(new.data->'lines'), '') <> 'array' or jsonb_array_length(new.data->'lines') = 0 then
    raise exception 'Isi minimal satu baris penjualan.';
  end if;

  -- Uraikan baris dari penjualan menjadi satu baris per produk lead.
  for v_line in select value from jsonb_array_elements(new.data->'lines') loop
    v_i := v_i + 1;
    if nullif(v_line->>'lead_id', '') is null then
      v_in := v_in || jsonb_build_array(v_line);
      continue;
    end if;
    select * into v_lead from sales_leads where id::text = v_line->>'lead_id';
    if v_lead.id is null then raise exception 'Baris %: penjualan tidak ditemukan.', v_i; end if;
    if v_lead.id = any(v_seen) then continue; end if;
    v_seen := v_seen || v_lead.id;
    if coalesce(lead_stage_rank(v_lead.stage), 0) < lead_stage_rank('won') then
      raise exception 'Baris %: penjualan % belum closing.', v_i, v_lead.number;
    end if;
    v_owner := coalesce(v_lead.referral_id, v_lead.sales_id);
    if new.requester_id is distinct from v_owner then
      raise exception 'Baris %: penjualan % hanya bisa diklaim oleh %.', v_i, v_lead.number,
        (select full_name from employees where id = v_owner);
    end if;
    if exists (select 1 from lead_commission_claims(array[v_lead.id]) c where c.request_id <> new.id) then
      raise exception 'Baris %: penjualan % sudah pernah diklaim.', v_i, v_lead.number;
    end if;
    for v_it in select value from jsonb_array_elements(lead_items(v_lead)) loop
      v_in := v_in || jsonb_build_array(jsonb_build_object(
        'lead_id', v_lead.id,
        'customer', v_lead.customer,
        'invoice', v_lead.so_number,
        'closing_date', v_lead.closed_on,
        'product_code', v_it->>'product_code',
        'units', v_it->'units',
        'sales_total', v_it->'value',
        'justification', coalesce(v_line->>'justification', ''),
        'referral_code', v_lead.referral_code));
    end loop;
  end loop;

  if jsonb_array_length(v_in) > 30 then
    raise exception 'Maksimal 30 baris penjualan per klaim.';
  end if;

  v_i := 0;
  for v_line in select value from jsonb_array_elements(v_in) loop
    v_i := v_i + 1;
    v_is_lead := nullif(v_line->>'lead_id', '') is not null;
    v_lead := null;
    if v_is_lead then
      select * into v_lead from sales_leads where id::text = v_line->>'lead_id';
    end if;

    if nullif(trim(coalesce(v_line->>'customer', '')), '') is null then
      raise exception 'Baris %: nama customer belum diisi.', v_i;
    end if;
    if nullif(trim(coalesce(v_line->>'invoice', '')), '') is null then
      raise exception 'Baris %: no. invoice/PO/kontrak belum diisi.', v_i;
    end if;
    begin
      v_date := (v_line->>'closing_date')::date;
      v_units := (v_line->>'units')::int;
      v_sales := (v_line->>'sales_total')::bigint;
    exception when others then
      raise exception 'Baris %: tanggal closing, jumlah unit, atau total penjualan tidak valid.', v_i;
    end;
    if v_date is null or v_date > (now() at time zone 'Asia/Jakarta')::date then
      raise exception 'Baris %: tanggal closing belum diisi atau di masa depan.', v_i;
    end if;
    if coalesce(v_units, 0) < 1 then raise exception 'Baris %: jumlah unit minimal 1.', v_i; end if;
    if coalesce(v_sales, 0) <= 0 then raise exception 'Baris %: total penjualan belum diisi.', v_i; end if;
    if not v_is_lead and coalesce(v_line->>'justification', '') !~* '^https?://' then
      raise exception 'Baris %: justifikasi harus berupa link (diawali http:// atau https://).', v_i;
    end if;

    select * into v_p from products
     where code = v_line->>'product_code' and valid_from <= v_date and (valid_to is null or valid_to >= v_date)
     order by valid_from desc limit 1;
    if not found then
      raise exception 'Baris %: produk belum dipilih atau tidak berlaku pada tanggal closing.', v_i;
    end if;

    v_code := nullif(upper(trim(coalesce(v_line->>'referral_code', ''))), '');
    v_ref := null;
    if v_code is not null then
      select * into v_ref from employees where referral_code = v_code and (is_active or v_is_lead);
      if not found then raise exception 'Baris %: kode referral "%" tidak dikenal.', v_i, v_code; end if;
    end if;

    -- [052] Klaim ganda & pemilik kode referral.
    v_key := commission_invoice_key(v_line->>'invoice');
    if not v_is_lead then
      -- Sama dengan aturan baris dari Penjualan: penjualan berkode referral hanya diklaim pemilik kodenya.
      if v_ref.id is not null and v_ref.id is distinct from new.requester_id then
        raise exception 'Baris %: kode referral % milik %. Klaim komisi hanya dengan kode referral sendiri (atau kosongkan).',
          v_i, v_code, v_ref.full_name;
      end if;
      v_dup := commission_invoice_in_sales(v_key);
      if v_dup is not null then
        raise exception 'Baris %: no. % tercatat di modul Penjualan (%). Pilih penjualan itu di bagian atas form.',
          v_i, trim(v_line->>'invoice'), v_dup;
      end if;
      if (v_key || '|' || v_p.code) = any(v_keys) then
        raise exception 'Baris %: no. % produk % tercantum lebih dari sekali di klaim ini.', v_i, trim(v_line->>'invoice'), v_p.code;
      end if;
      v_keys := v_keys || (v_key || '|' || v_p.code);
    end if;
    if v_key is not null then
      -- Klaim lain (selain yang ditolak) yang sudah memuat no. invoice + produk ini sebagai baris manual.
      perform pg_advisory_xact_lock(hashtext('commission-line:' || v_key || '|' || v_p.code));
      v_dup := commission_line_claimed(v_key, v_p.code, new.id);
      if v_dup is not null then
        raise exception 'Baris %: no. % produk % sudah diklaim di %.', v_i, trim(v_line->>'invoice'), v_p.code, v_dup;
      end if;
    end if;

    v_hpp := v_units * v_p.hpp;
    v_prof := v_sales - v_hpp;
    v_comm := case when v_prof <= 0 then 0 else round(v_prof * v_p.commission_pct) end;
    v_total := v_total + v_comm;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'lead_id', v_lead.id,
      'lead_number', v_lead.number,
      'customer', trim(v_line->>'customer'),
      'invoice', trim(v_line->>'invoice'),
      'closing_date', v_date,
      'product_code', v_p.code,
      'units', v_units,
      'sales_total', v_sales,
      'justification', trim(coalesce(v_line->>'justification', '')),
      'referral_code', v_code,
      'referral_id', v_ref.id,
      'referral_name', v_ref.full_name,
      'product_id', v_p.id,
      'product_name', v_p.name,
      'commission_pct', v_p.commission_pct,
      'hpp_unit', v_p.hpp,
      'hpp_total', v_hpp,
      'profit', v_prof,
      'commission', v_comm,
      'no_profit', v_prof <= 0,
      'below_min', v_sales < v_units * round(v_p.price * (1 - v_p.max_discount))
    ));
  end loop;

  new.data := jsonb_set(new.data, '{lines}', v_out);
  new.amount := v_total;
  return new;
end $$;

-- ---------- Pemeriksaan klaim lama (hanya membaca) ----------
-- No. invoice + produk yang muncul di lebih dari satu baris klaim (selain yang ditolak). Bukan berarti pasti
-- salah (mis. klaim sudah diperbaiki), tetapi perlu dicek F&A. "No rows returned" = tidak ada yang ganda.
select commission_invoice_key(l->>'invoice') as no_invoice, l->>'product_code' as produk,
       string_agg(r.number || ' (' || r.status || ')', ', ' order by r.number) as klaim
  from requests r
  cross join lateral jsonb_array_elements(case when jsonb_typeof(r.data->'lines') = 'array' then r.data->'lines' else '[]' end) l
 where r.kind = 'commission' and r.status <> 'rejected' and commission_invoice_key(l->>'invoice') is not null
 group by 1, 2
having count(*) > 1
 order by 1, 2;
