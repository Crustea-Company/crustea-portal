-- 083: Komisi dibayar lewat slip gaji (audit I-12; keputusan Athar 4 Des 2026).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 082.
--
-- Masalah: klaim komisi yang sudah Diterima F&A ditransfer terpisah ("Ditransfer"), padahal komisi dibayar lewat
-- slip gaji. Admin mengetik ulang komisi sebagai "Tambahan" di Rekap gaji (bisa lupa atau dobel).
--
-- Perbaikan:
-- 1. requests.payroll_period: periode gaji (tanggal 1 bulan periode) yang slipnya memuat komisi ini.
--    Rekap gaji menampilkan klaim komisi Diterima yang belum masuk slip sebagai baris "Komisi <nomor>" otomatis
--    (periode diterima <= periode rekap). Saat admin menerbitkan slip, klaim yang ikut slip diberi payroll_period
--    lewat RPC settle_payroll_commissions dan statusnya menjadi Ditransfer (tanggal = hari terbit).
--    "Tarik semua slip" mengembalikan klaim periode itu ke Diterima (release_payroll_commissions).
-- 2. Trigger trg_request_commission_payroll: klaim komisi tidak bisa ditandai Ditransfer selain lewat slip gaji,
--    dan payroll_period hanya diisi kedua RPC di atas (SQL Editor tidak terpengaruh).
-- 3. Pengingat lewat SLA dan "Perlu tindakan admin": klaim komisi Diterima tidak lagi menunggu F&A (baris [083]
--    diganti di sync_notifications_for dan request_needs_admin dengan cara migrasi 073).

-- ---------- 1. Kolom ----------
alter table requests add column if not exists payroll_period date;
create index if not exists requests_payroll_period_idx on requests (payroll_period) where payroll_period is not null;

-- ---------- 2. Penjaga ----------
-- Dari aplikasi/API (ada request.jwt.claims): Ditransfer untuk komisi & payroll_period hanya lewat RPC slip gaji
-- (yang menyalakan set_config('crustea.commission_payroll', 'on', true)).
create or replace function guard_commission_payroll() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  v_api boolean := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '';
  v_via boolean := coalesce(current_setting('crustea.commission_payroll', true), '') = 'on';
begin
  if not v_api or v_via then return new; end if;
  if tg_op = 'INSERT' then
    new.payroll_period := null;
    return new;
  end if;
  new.payroll_period := old.payroll_period;
  if new.kind = 'commission' and new.status = 'paid' and old.status is distinct from 'paid' then
    raise exception 'Komisi dibayar lewat slip gaji: klaim yang Diterima otomatis masuk Rekap gaji dan berstatus Ditransfer saat admin menerbitkan slip.';
  end if;
  return new;
end $$;

drop trigger if exists trg_request_commission_payroll on requests;
create trigger trg_request_commission_payroll
  before insert or update on requests
  for each row execute function guard_commission_payroll();

-- ---------- 3. Terbit / tarik slip ----------
-- Klaim komisi yang ikut slip periode p_period: Ditransfer + payroll_period. Hanya admin; hanya klaim Diterima
-- (atau yang sudah tercatat di periode yang sama). Mengembalikan jumlah klaim yang baru dibayar.
create or replace function settle_payroll_commissions(p_period date, p_ids uuid[])
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_label text := to_char(p_period, 'MM/YYYY');
  r       requests;
  v_n     int := 0;
begin
  if v_me is null or my_role() <> 'admin' then raise exception 'Hanya admin yang boleh melakukan ini.'; end if;
  if p_period is null or extract(day from p_period) <> 1 then raise exception 'Periode tidak valid.'; end if;
  perform set_config('crustea.commission_payroll', 'on', true);
  for r in
    select * from requests
     where id = any(coalesce(p_ids, '{}')) and kind = 'commission' and status = 'approved' and payroll_period is null
     for update
  loop
    update requests set status = 'paid', status_since = now(), paid_on = v_today, payroll_period = p_period where id = r.id;
    insert into request_events (request_id, actor, action, from_status, to_status, note)
    values (r.id, v_me, 'status', 'approved', 'paid', 'Dibayar lewat slip gaji periode ' || v_label || '.');
    perform notify_people(array[r.requester_id], 'request',
      coalesce(r.number, 'Klaim komisi') || ' · Komisi masuk slip gaji periode ' || v_label, '/pengajuan/' || r.id);
    v_n := v_n + 1;
  end loop;
  perform set_config('crustea.commission_payroll', 'off', true);
  return v_n;
end $$;

-- Slip periode ditarik: klaim komisi periode itu kembali Diterima (masuk lagi saat slip diterbitkan ulang).
create or replace function release_payroll_commissions(p_period date)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me  uuid := me();
  r     requests;
  v_n   int := 0;
begin
  if v_me is null or my_role() <> 'admin' then raise exception 'Hanya admin yang boleh melakukan ini.'; end if;
  perform set_config('crustea.commission_payroll', 'on', true);
  for r in
    select * from requests where kind = 'commission' and payroll_period = p_period and status = 'paid' for update
  loop
    update requests set status = 'approved', status_since = now(), paid_on = null, payroll_period = null where id = r.id;
    insert into request_events (request_id, actor, action, from_status, to_status, note)
    values (r.id, v_me, 'status', 'paid', 'approved',
            'Slip gaji periode ' || to_char(p_period, 'MM/YYYY') || ' ditarik; komisi menunggu slip berikutnya.');
    v_n := v_n + 1;
  end loop;
  perform set_config('crustea.commission_payroll', 'off', true);
  return v_n;
end $$;

revoke execute on function settle_payroll_commissions(date, uuid[]) from public, anon;
revoke execute on function release_payroll_commissions(date) from public, anon;
grant execute on function settle_payroll_commissions(date, uuid[]) to authenticated;
grant execute on function release_payroll_commissions(date) to authenticated;

-- ---------- 4. Klaim komisi Diterima tidak menunggu F&A ----------
do $$
declare
  def text;
  old_line text;
  new_line text;
begin
  -- 4a. Pengingat lewat SLA (sync_notifications_for, versi 069).
  select pg_get_functiondef('sync_notifications_for(uuid)'::regprocedure) into def;
  if position('[083]' in def) = 0 then
    old_line := '(r.kind in (''reimburse'', ''payment'', ''commission'') and r.status in (''submitted'', ''in_review'', ''approved''))';
    new_line := '(r.kind in (''reimburse'', ''payment'', ''commission'') and r.status in (''submitted'', ''in_review''))'
             || ' or (r.kind in (''reimburse'', ''payment'') and r.status = ''approved'')  -- [083] komisi: slip gaji';
    if (length(def) - length(replace(def, old_line, ''))) / length(old_line) <> 1 then
      raise exception 'Baris pengingat F&A di sync_notifications_for tidak ditemukan tepat satu kali; tidak ada yang diubah.';
    end if;
    execute replace(def, old_line, new_line);
  end if;

  -- 4b. Siapa yang ditunggu (request_needs_admin, versi 051).
  select pg_get_functiondef('request_needs_admin(requests)'::regprocedure) into def;
  if position('[083]' in def) = 0 then
    old_line := 'when r.status = ''approved'' and r.kind <> ''aqua_plan'' then ''fa''';
    new_line := 'when r.status = ''approved'' and r.kind not in (''aqua_plan'', ''commission'') then ''fa''  -- [083]';
    if (length(def) - length(replace(def, old_line, ''))) / length(old_line) <> 1 then
      raise exception 'Baris approved di request_needs_admin tidak ditemukan tepat satu kali; tidak ada yang diubah.';
    end if;
    execute replace(def, old_line, new_line);
  end if;
end $$;

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Klaim komisi yang saat ini Diterima (akan masuk Rekap gaji) dan yang sudah Ditransfer di luar slip.
select r.number, e.full_name as pemohon, r.status, r.amount, r.paid_on, r.payroll_period
  from requests r join employees e on e.id = r.requester_id
 where r.kind = 'commission' and r.status in ('approved', 'paid')
 order by r.status, r.number;
