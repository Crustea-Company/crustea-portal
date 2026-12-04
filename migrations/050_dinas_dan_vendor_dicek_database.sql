-- 050: Biaya & penugas perjalanan dinas dihitung/dicek ulang di database; harga vendor pengadaan wajib > 0
--      (temuan audit P-5, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- Masalah:
--   1. Perjalanan dinas: golongan, tarif, hasil hitung (data.calc), total (amount), dan penugas hanya dicek di
--      aplikasi. Lewat API pemohon bisa menulis uang harian/total sendiri, memilih staf biasa sebagai penugas,
--      atau melewati batas representasi dan tenggat.
--   2. Pengadaan: harga vendor 0 atau kosong lolos di database. Harga terpilih 0 membuat nilai pengadaan jadi Rp0
--      dan tidak pernah ke CEO; harga kosong membuat batas Rp5 jt memakai estimasi pemohon.
--
-- Perbaikan:
--   1. Trigger prepare_travel_request: setiap kali draf dinas dibuat/diubah dari aplikasi/API (status Draf /
--      Perlu perbaikan), database menghitung ulang semuanya dengan rumus yang sama dengan src/lib/travel.ts
--      (FORM-HR-02): golongan & tarif pemohon dari tabel, parameter dinas, hari libur, tanggal form = hari ini.
--      Isian yang tidak sah ditolak dengan pesan yang sama dengan aplikasi. Penugas wajib aktif dan head/CEO/admin.
--      Aplikasi sudah menghitung dengan cara yang sama, jadi pengguna biasa tidak merasakan perbedaan.
--   2. Trigger check_procurement_vendor_price: "Vendor dibandingkan" ditolak bila ada harga vendor <= 0 / kosong;
--      persetujuan Head F&A ditolak bila harga vendor terpilih <= 0 / kosong (aplikasi sudah mencegahnya).

-- ---------- Pembantu hari kerja (Senin-Jumat, tanpa libur), sama dengan src/lib/travel.ts ----------
-- Jumlah hari kerja setelah p_from sampai dengan p_to.
create or replace function travel_workdays_between(p_from date, p_to date) returns int
language sql stable set search_path = public as $$
  select count(*)::int
    from generate_series(p_from + 1, p_to, interval '1 day') g(d)
   where extract(isodow from d) < 6
     and not exists (select 1 from holidays h where h.date = d::date)
$$;

-- n hari kerja setelah p_from (seperti WORKDAY() di Excel).
create or replace function travel_workday_add(p_from date, p_days int) returns date
language plpgsql stable set search_path = public as $$
declare
  v_date date := p_from;
  v_left int := p_days;
begin
  while v_left > 0 loop
    v_date := v_date + 1;
    if extract(isodow from v_date) < 6 and not exists (select 1 from holidays h where h.date = v_date) then
      v_left := v_left - 1;
    end if;
  end loop;
  return v_date;
end $$;

-- Angka bulat >= 0 dari isian form.
create or replace function travel_int(p_data jsonb, p_key text) returns bigint
language plpgsql immutable as $$
declare
  v numeric;
begin
  if jsonb_typeof(p_data -> p_key) is distinct from 'number' then
    raise exception 'Isian angka dinas tidak valid (%).', p_key;
  end if;
  v := (p_data ->> p_key)::numeric;
  if v < 0 then raise exception 'Angka tidak boleh negatif.'; end if;
  if v <> trunc(v) then raise exception 'Isian angka dinas tidak valid (%).', p_key; end if;
  return v::bigint;
end $$;

-- ---------- 1. Perjalanan dinas ----------
create or replace function prepare_travel_request() returns trigger
language plpgsql set search_path = public as $$
declare
  d          jsonb := coalesce(new.data, '{}'::jsonb);
  v_today    date := (now() at time zone 'Asia/Jakarta')::date;
  v_rate     travel_rates;
  v_assigner employees;
  v_req_role text;
  v_depart   date;
  v_return   date;
  v_days     int;
  v_notice   int;
  v_meets    boolean;
  v_zone     text;
  v_factor   numeric;
  v_nights   int;
  v_km       bigint;
  v_pf       bigint;
  v_ticket   bigint;
  v_pkm      bigint;
  v_rep      bigint;
  v_daily    bigint;
  v_hotel    bigint;
  v_lt       bigint;
  v_pv       bigint;
  v_total    bigint;
  v_advance  boolean;
  v_reason   text := trim(coalesce(d ->> 'emergency_reason', ''));
  p_min      numeric;
  p_report   numeric;
  p_local    numeric;
  p_prov     numeric;
  p_pkm_rate numeric;
begin
  -- Hanya isian pemohon dari aplikasi/API; fungsi alur (change_request_status) dan SQL Editor tidak dihitung ulang.
  if new.kind <> 'travel' or current_user not in ('authenticated', 'anon')
     or new.status not in ('draft', 'needs_revision') then
    return new;
  end if;

  if trim(coalesce(d ->> 'destination', '')) = '' then raise exception 'Tujuan/lokasi belum diisi.'; end if;
  if trim(coalesce(d ->> 'target', '')) = '' then raise exception 'Target tugas belum diisi.'; end if;
  begin
    v_depart := (d ->> 'depart_date')::date;
    v_return := (d ->> 'return_date')::date;
  exception when others then
    v_depart := null;
  end;
  if v_depart is null or v_return is null then raise exception 'Tanggal berangkat dan kembali wajib diisi.'; end if;
  v_days := v_return - v_depart + 1;
  if v_days < 1 then raise exception 'Tanggal kembali tidak boleh sebelum tanggal berangkat.'; end if;

  v_km     := travel_int(d, 'distance_km');
  v_pf     := travel_int(d, 'province_factor');
  v_ticket := travel_int(d, 'ticket');
  v_pkm    := travel_int(d, 'private_km');
  v_rep    := travel_int(d, 'representation');
  if v_pf < 70 or v_pf > 100 then raise exception 'Faktor uang harian dalam provinsi harus 70-100%%.'; end if;
  begin
    v_advance := coalesce((d ->> 'advance')::boolean, false);
  exception when others then
    raise exception 'Isian uang muka tidak valid.';
  end;

  -- Golongan & tarif pemohon (bukan dari isian form).
  select r.* into v_rate
    from employees e join travel_rates r on r.grade = e.grade
   where e.id = new.requester_id;
  if not found then raise exception 'Golongan jabatan Anda belum diatur. Hubungi admin.'; end if;
  if v_rep > v_rate.representation then
    raise exception '%', case when v_rate.representation > 0 then 'Representasi melebihi plafon golongan Anda.'
                              else 'Golongan Anda tidak mendapat biaya representasi.' end;
  end if;

  -- Penugas: kepala departemen atau pimpinan, aktif; bukan diri sendiri kecuali CEO.
  if new.assigner_id is not null then
    select * into v_assigner from employees where id = new.assigner_id;
    if not found or not v_assigner.is_active or v_assigner.app_role::text not in ('head', 'ceo', 'admin') then
      raise exception 'Penugas harus kepala departemen atau pimpinan.';
    end if;
    select app_role::text into v_req_role from employees where id = new.requester_id;
    if new.assigner_id = new.requester_id and v_req_role is distinct from 'ceo' then
      raise exception 'Penugas tidak boleh diri sendiri.';
    end if;
  end if;

  select coalesce(max(value) filter (where key = 'min_notice_days'), 0),
         coalesce(max(value) filter (where key = 'report_days'), 0),
         coalesce(max(value) filter (where key = 'local_km'), 0),
         coalesce(max(value) filter (where key = 'province_km'), 0),
         coalesce(max(value) filter (where key = 'private_km_rate'), 0)
    into p_min, p_report, p_local, p_prov, p_pkm_rate
    from travel_params;

  -- Rumus sama dengan calcTravel di src/lib/travel.ts.
  v_notice := travel_workdays_between(v_today, v_depart);
  v_meets  := v_notice >= p_min;
  v_zone   := case when v_km <= p_local then 'local' when v_km <= p_prov then 'province' else 'outside' end;
  v_factor := case v_zone when 'local' then 0 when 'province' then trim_scale(v_pf::numeric / 100) else 1 end;
  v_nights := greatest(v_days - 1, 0);
  v_daily  := round(v_rate.daily * v_factor * v_days)::bigint;
  v_hotel  := v_rate.hotel * v_nights;
  v_lt     := v_rate.local_transport * v_days;
  v_pv     := round(v_pkm * p_pkm_rate)::bigint;
  v_total  := v_daily + v_hotel + v_lt + v_ticket + v_pv + v_rep;

  if not v_meets and v_reason = '' then
    raise exception 'Tenggat penugasan tidak terpenuhi: tuliskan alasan darurat.';
  end if;

  new.data := d || jsonb_build_object(
    'destination', trim(d ->> 'destination'),
    'target', trim(d ->> 'target'),
    'distance_km', v_km, 'province_factor', v_pf, 'ticket', v_ticket, 'private_km', v_pkm, 'representation', v_rep,
    'advance', v_advance,
    'emergency_reason', case when v_meets then '' else v_reason end,
    'form_date', to_char(v_today, 'YYYY-MM-DD'),
    'grade', v_rate.grade,
    'grade_label', v_rate.label,
    'rate', jsonb_build_object('grade', v_rate.grade, 'label', v_rate.label, 'sort', v_rate.sort,
                               'daily', v_rate.daily, 'hotel', v_rate.hotel,
                               'local_transport', v_rate.local_transport, 'representation', v_rate.representation),
    'calc', jsonb_build_object('days', v_days, 'notice_days', v_notice, 'meets_notice', v_meets,
                               'zone', v_zone, 'factor', v_factor, 'daily_total', v_daily, 'nights', v_nights,
                               'hotel', v_hotel, 'local_transport', v_lt, 'private_vehicle', v_pv,
                               'ticket', v_ticket, 'representation', v_rep, 'total', v_total,
                               'report_due', to_char(travel_workday_add(v_return, p_report::int), 'YYYY-MM-DD')))
    || case when v_assigner.id is not null
            then jsonb_build_object('assigner_name', v_assigner.full_name,
                                    'assigner_title', coalesce(v_assigner.job_title, ''))
            else '{}'::jsonb end;
  new.amount := v_total;
  return new;
end $$;

drop trigger if exists trg_request_travel_calc on requests;
create trigger trg_request_travel_calc
before insert or update on requests
for each row execute function prepare_travel_request();

-- ---------- 2. Harga vendor pengadaan ----------
create or replace function check_procurement_vendor_price() returns trigger
language plpgsql set search_path = public as $$
declare
  v_price jsonb;
begin
  if new.kind <> 'procurement' or new.status is not distinct from old.status then return new; end if;

  if new.status = 'vendor_compared' then
    if exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'vendors', '[]'::jsonb)) v
                where jsonb_typeof(v -> 'price') is distinct from 'number' or (v ->> 'price')::numeric <= 0) then
      raise exception 'Harga setiap vendor harus diisi dan lebih dari 0.';
    end if;
  elsif new.status in ('fa_approved', 'ceo_review') and old.status = 'fa_verified' then
    v_price := new.data -> 'vendors' -> ((new.data ->> 'selected')::int) -> 'price';
    if jsonb_typeof(v_price) is distinct from 'number' or (v_price #>> '{}')::numeric <= 0 then
      raise exception 'Harga vendor terpilih harus diisi dan lebih dari 0. Kembalikan ke TechOps untuk perbaikan.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_request_vendor_price on requests;
create trigger trg_request_vendor_price
before update on requests
for each row execute function check_procurement_vendor_price();

revoke execute on function travel_workdays_between(date, date) from public, anon;
revoke execute on function travel_workday_add(date, int) from public, anon;
revoke execute on function travel_int(jsonb, text) from public, anon;
grant execute on function travel_workdays_between(date, date) to authenticated;
grant execute on function travel_workday_add(date, int) to authenticated;
grant execute on function travel_int(jsonb, text) to authenticated;
