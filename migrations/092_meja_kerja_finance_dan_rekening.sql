-- 092: Progres Transfer per Poin (pembayaran sebagian/bertahap), Catatan Progres F&A,
--      Aksi 1-klik & Transfer Massal, serta Rekening Bank Karyawan Privat.
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run.
-- Aman dijalankan ulang. Tidak menghapus atau mengubah data lama.
--
-- Ringkasan perubahan:
-- 1. Tabel `employee_bank_accounts` (terpisah dari `employees` demi privasi, sama seperti `employee_salaries`):
--    - Baca: hanya pemilik rekening, tim F&A (`dept_code = 'FA'`), dan Admin.
--    - Tulis/ubah/hapus: hanya pemilik rekening (di halaman Profil) dan Admin.
-- 2. Kolom baru di `requests` untuk pelacakan progres pembayaran per poin:
--    - `payment_items` (jsonb): daftar poin pembayaran [{id, label, amount, paid, paid_on, note}].
--      Pemohon boleh mengisi poin awal (label & nominal) saat membuat/mengubah draf/perbaikan,
--      tetapi tanda `paid` & `paid_on` selalu dikunci false dari form pemohon.
--      Tim F&A mencentang poin yang sudah ditransfer lewat RPC `save_request_payment_progress`.
--    - `fa_note` (text): catatan progres singkat dari F&A (maks. 500 karakter).
-- 3. RPC baru khusus F&A (`is_request_reviewer()`):
--    - `save_request_payment_progress`: simpan checklist poin pembayaran (sebagian/penuh) + catatan progres,
--      opsional sekaligus menandai pengajuan Lunas (`paid`).
--    - `approve_and_pay_request`: 1 klik "Setujui & Langsung TF" untuk reimburse (dan pembayaran < Rp5 juta).
--    - `batch_mark_requests_paid`: tandai banyak pengajuan sekaligus sebagai Ditransfer dalam 1 transaksi.
--    - `set_request_fa_note`: simpan/hapus catatan progres singkat F&A.

-- ---------- 1. Rekening bank karyawan (privat) ----------
create table if not exists employee_bank_accounts (
  employee_id    uuid primary key references employees on delete cascade,
  bank_name      text not null check (length(trim(bank_name)) > 0 and length(bank_name) <= 60),
  account_number text not null check (length(trim(account_number)) > 0 and length(account_number) <= 40),
  account_holder text not null check (length(trim(account_holder)) > 0 and length(account_holder) <= 120),
  updated_by     uuid references employees default me(),
  updated_at     timestamptz not null default now()
);

create or replace function prepare_employee_bank_account() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  new.bank_name := trim(new.bank_name);
  new.account_number := regexp_replace(trim(new.account_number), '\s+', ' ', 'g');
  new.account_holder := trim(new.account_holder);
  new.updated_by := coalesce(me(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_employee_bank_account_prepare on employee_bank_accounts;
create trigger trg_employee_bank_account_prepare
  before insert or update on employee_bank_accounts
  for each row execute function prepare_employee_bank_account();

alter table employee_bank_accounts enable row level security;

drop policy if exists read_employee_bank_accounts on employee_bank_accounts;
create policy read_employee_bank_accounts on employee_bank_accounts for select
  using (
    employee_id = (select me())
    or (select my_dept()) = 'FA'
    or (select my_role()) = 'admin'
  );

drop policy if exists write_employee_bank_accounts on employee_bank_accounts;
create policy write_employee_bank_accounts on employee_bank_accounts for all
  using (
    employee_id = (select me())
    or (select my_role()) = 'admin'
  )
  with check (
    employee_id = (select me())
    or (select my_role()) = 'admin'
  );

-- ---------- 2. Kolom progres per poin & catatan progres F&A di requests ----------
alter table requests add column if not exists payment_items jsonb not null default '[]'::jsonb;
alter table requests add column if not exists fa_note       text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'requests_payment_items_arr') then
    alter table requests add constraint requests_payment_items_arr
      check (jsonb_typeof(payment_items) = 'array' and jsonb_array_length(payment_items) <= 50);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'requests_fa_note_len') then
    alter table requests add constraint requests_fa_note_len
      check (fa_note is null or length(fa_note) <= 500);
  end if;
end $$;

-- Membersihkan poin pembayaran yang dikirim pemohon (hanya label & nominal; tanda paid selalu false).
create or replace function sanitize_unpaid_payment_items(p_items jsonb) returns jsonb
language sql immutable as $$
  select coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', coalesce(nullif(trim(elem->>'id'), ''), 'p-' || ord::text),
          'label', left(trim(coalesce(elem->>'label', '')), 300),
          'amount', greatest(0, coalesce((elem->>'amount')::bigint, 0)),
          'paid', false,
          'paid_on', null,
          'note', ''
        )
        order by ord
      )
      from jsonb_array_elements(
        case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end
      ) with ordinality as t(elem, ord)
      where ord <= 50 and length(trim(coalesce(elem->>'label', ''))) > 0
    ),
    '[]'::jsonb
  )
$$;

-- Penjaga (security invoker): dari aplikasi/API langsung:
-- - fa_note tidak boleh ditulis langsung (hanya lewat RPC F&A).
-- - payment_items saat draf/perbaikan selalu dibersihkan agar pemohon tidak bisa memalsukan status paid.
-- - payment_items di luar status draf/perbaikan dikembalikan ke nilai lama (hanya diubah lewat RPC F&A).
create or replace function guard_request_fa_meta() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.fa_note := null;
      new.payment_items := sanitize_unpaid_payment_items(new.payment_items);
    else
      new.fa_note := old.fa_note;
      if old.status in ('draft', 'needs_revision') then
        -- Bila pemohon mengubah draf/revisi, hanya poin baru belum dibayar yang diterima;
        -- jika sudah ada poin yang pernah ditandai paid oleh F&A, pertahankan yang lama agar jejak TF tidak hilang.
        if exists (
          select 1 from jsonb_array_elements(coalesce(old.payment_items, '[]'::jsonb)) e
          where coalesce((e->>'paid')::boolean, false)
        ) then
          new.payment_items := old.payment_items;
        else
          new.payment_items := sanitize_unpaid_payment_items(new.payment_items);
        end if;
      else
        new.payment_items := old.payment_items;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_request_fa_meta_guard on requests;
create trigger trg_request_fa_meta_guard
  before insert or update on requests
  for each row execute function guard_request_fa_meta();

-- Bila pengajuan ditandai Lunas (status -> 'paid') lewat alur apa pun, semua poin di payment_items
-- yang belum tercentang otomatis ikut ditandai paid dengan tanggal transfer pengajuan.
create or replace function sync_payment_items_on_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_paid_on text;
begin
  if new.status = 'paid' and old.status is distinct from 'paid'
     and jsonb_typeof(coalesce(new.payment_items, '[]'::jsonb)) = 'array'
     and jsonb_array_length(coalesce(new.payment_items, '[]'::jsonb)) > 0 then
    v_paid_on := coalesce(new.paid_on::text, ((now() at time zone 'Asia/Jakarta')::date)::text);
    new.payment_items := coalesce(
      (
        select jsonb_agg(
          case
            when coalesce((elem->>'paid')::boolean, false) then elem
            else elem || jsonb_build_object('paid', true, 'paid_on', v_paid_on)
          end
          order by ord
        )
        from jsonb_array_elements(new.payment_items) with ordinality as t(elem, ord)
      ),
      new.payment_items
    );
  end if;
  return new;
end $$;

drop trigger if exists trg_request_zz_sync_paid_items on requests;
create trigger trg_request_zz_sync_paid_items
  before update on requests
  for each row execute function sync_payment_items_on_paid();

-- ---------- 3. RPC: Simpan Progres Pembayaran per Poin & Catatan F&A ----------
create or replace function save_request_payment_progress(
  p_id uuid,
  p_items jsonb,
  p_fa_note text default null,
  p_mark_paid_on date default null
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me       uuid := me();
  v_today    date := (now() at time zone 'Asia/Jakarta')::date;
  v_req      requests;
  v_clean    jsonb := '[]'::jsonb;
  v_item     jsonb;
  v_ord      int := 0;
  v_label    text;
  v_amount   bigint;
  v_paid     boolean;
  v_paid_on  date;
  v_item_note text;
  v_fa_note  text := nullif(trim(coalesce(p_fa_note, '')), '');
  v_any_paid boolean := false;
begin
  if v_me is null or not is_request_reviewer() then
    raise exception 'Hanya tim F&A atau admin yang boleh memperbarui progres pembayaran.';
  end if;
  if v_fa_note is not null and length(v_fa_note) > 500 then
    raise exception 'Catatan progres maksimal 500 karakter.';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception 'Daftar poin pembayaran tidak valid.';
  end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 50 then
    raise exception 'Maksimal 50 poin pembayaran per pengajuan.';
  end if;

  select * into v_req from requests where id = p_id for update;
  if not found or v_req.status = 'draft' then
    raise exception 'Pengajuan tidak ditemukan.';
  end if;

  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_ord := v_ord + 1;
    v_label := trim(coalesce(v_item->>'label', ''));
    if v_label = '' then
      raise exception 'Keterangan poin #% tidak boleh kosong.', v_ord;
    end if;
    if length(v_label) > 300 then
      raise exception 'Keterangan poin #% maksimal 300 karakter.', v_ord;
    end if;
    v_amount := coalesce((v_item->>'amount')::bigint, 0);
    if v_amount < 0 then
      raise exception 'Nominal poin #% tidak boleh negatif.', v_ord;
    end if;
    v_paid := coalesce((v_item->>'paid')::boolean, false);
    v_paid_on := null;
    if v_paid then
      v_any_paid := true;
      if nullif(trim(coalesce(v_item->>'paid_on', '')), '') is not null then
        v_paid_on := (trim(v_item->>'paid_on'))::date;
      else
        v_paid_on := v_today;
      end if;
      if v_paid_on > v_today then
        raise exception 'Tanggal transfer poin #% tidak boleh di masa depan.', v_ord;
      end if;
    end if;
    v_item_note := left(trim(coalesce(v_item->>'note', '')), 200);

    v_clean := v_clean || jsonb_build_array(
      jsonb_build_object(
        'id', coalesce(nullif(trim(v_item->>'id'), ''), 'p-' || v_ord::text),
        'label', v_label,
        'amount', v_amount,
        'paid', v_paid,
        'paid_on', case when v_paid then v_paid_on::text else null end,
        'note', v_item_note
      )
    );
  end loop;

  update requests
     set payment_items = v_clean,
         fa_note = v_fa_note
   where id = p_id;

  -- Jika diminta sekaligus menandai Lunas (Ditransfer):
  if p_mark_paid_on is not null and v_req.status <> 'paid' then
    if p_mark_paid_on > v_today then
      raise exception 'Tanggal transfer tidak boleh di masa depan.';
    end if;
    if v_req.status in ('submitted', 'in_review')
       and (v_req.kind = 'reimburse' or (v_req.kind = 'payment' and v_req.amount < 5000000)) then
      perform approve_and_pay_request(p_id, p_mark_paid_on, null);
    else
      perform change_request_status(p_id, 'paid', null, p_mark_paid_on);
    end if;
  -- Jika baru sebagian poin dibayar dan status pengajuan reimburse/payment masih "Belum di-review",
  -- otomatis naikkan ke "Sedang di-review" (kecuali milik sendiri non-admin) agar terlihat sedang diproses.
  elsif v_any_paid and v_req.status = 'submitted'
        and v_req.kind in ('reimburse', 'payment')
        and (v_req.requester_id <> v_me or my_role() = 'admin') then
    perform change_request_status(p_id, 'in_review', 'Sebagian poin mulai ditransfer oleh F&A.');
  end if;
end $$;

-- ---------- 4. RPC: Setujui & Langsung Ditransfer (1 klik) ----------
create or replace function approve_and_pay_request(p_id uuid, p_paid_on date, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_note  text := nullif(trim(coalesce(p_note, '')), '');
  v_req   requests;
begin
  if v_me is null or not is_request_reviewer() then
    raise exception 'Hanya tim F&A atau admin yang boleh melakukan ini.';
  end if;
  if p_paid_on is null then
    raise exception 'Tanggal transfer wajib diisi.';
  end if;
  if p_paid_on > v_today then
    raise exception 'Tanggal transfer tidak boleh di masa depan.';
  end if;

  select * into v_req from requests where id = p_id for update;
  if not found then
    raise exception 'Pengajuan tidak ditemukan.';
  end if;

  if v_req.requester_id = v_me and my_role() <> 'admin' then
    raise exception 'Anda tidak boleh menyetujui pengajuan Anda sendiri.';
  end if;

  if v_req.status not in ('submitted', 'in_review') then
    raise exception 'Pengajuan % berstatus "%" sehingga tidak bisa memakai aksi Setujui & Langsung TF.',
      coalesce(v_req.number, v_req.id::text), request_status_label(v_req.status, v_req.kind);
  end if;

  if not (v_req.kind = 'reimburse' or (v_req.kind = 'payment' and v_req.amount < 5000000)) then
    raise exception 'Aksi Setujui & Langsung TF hanya untuk reimburse atau permintaan pembayaran di bawah Rp5 juta.';
  end if;

  update requests
     set status = 'paid',
         status_since = now(),
         paid_on = p_paid_on
   where id = p_id;

  insert into request_events (request_id, actor, action, from_status, to_status, note)
  values (
    p_id,
    v_me,
    'status',
    v_req.status,
    'paid',
    concat_ws(E'\n', 'Disetujui & langsung ditransfer.', v_note)
  );

  if v_req.requester_id <> v_me then
    insert into notifications (employee_id, kind, request_id, title, actor_id)
    values (
      v_req.requester_id,
      'request',
      p_id,
      coalesce(v_req.number, 'Pengajuan') || ' · Disetujui & Ditransfer: ' || v_req.title,
      v_me
    );
  end if;
end $$;

-- ---------- 5. RPC: Tandai Ditransfer Massal (Batch) ----------
create or replace function batch_mark_requests_paid(p_ids uuid[], p_paid_on date, p_note text default null)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_ids   uuid[];
  r       requests;
  v_n     int := 0;
begin
  if v_me is null or not is_request_reviewer() then
    raise exception 'Hanya tim F&A atau admin yang boleh menandai transfer.';
  end if;
  if p_paid_on is null then
    raise exception 'Tanggal transfer wajib diisi.';
  end if;
  if p_paid_on > v_today then
    raise exception 'Tanggal transfer tidak boleh di masa depan.';
  end if;

  select array_agg(distinct x) into v_ids from unnest(coalesce(p_ids, '{}')) as x where x is not null;
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception 'Pilih minimal satu pengajuan.';
  end if;
  if array_length(v_ids, 1) > 100 then
    raise exception 'Maksimal 100 pengajuan per sekali proses transfer massal.';
  end if;

  for r in
    select * from requests
     where id = any(v_ids)
     order by number nulls last, id
     for update
  loop
    if r.requester_id = v_me and my_role() <> 'admin' then
      raise exception 'Pengajuan % adalah milik Anda sendiri dan tidak bisa ditandai ditransfer oleh Anda.',
        coalesce(r.number, r.id::text);
    end if;
    if not (
      (r.kind in ('reimburse', 'payment') and r.status = 'approved')
      or (r.kind = 'procurement' and r.status = 'payment_approved')
      or (r.kind = 'travel' and r.status = 'approved' and coalesce((r.data->>'advance')::boolean, false))
    ) then
      raise exception 'Pengajuan % berstatus "%" dan belum siap ditandai ditransfer.',
        coalesce(r.number, r.id::text), request_status_label(r.status, r.kind);
    end if;

    perform change_request_status(r.id, 'paid', p_note, p_paid_on);
    v_n := v_n + 1;
  end loop;

  if v_n <> array_length(v_ids, 1) then
    raise exception 'Sebagian pengajuan yang dipilih tidak ditemukan.';
  end if;

  return v_n;
end $$;

-- ---------- 6. RPC: Catatan Progres Singkat F&A ----------
create or replace function set_request_fa_note(p_id uuid, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me   uuid := me();
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_me is null or not is_request_reviewer() then
    raise exception 'Hanya tim F&A atau admin yang boleh menulis catatan progres Finance.';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'Catatan progres maksimal 500 karakter.';
  end if;

  update requests
     set fa_note = v_note
   where id = p_id
     and status <> 'draft';
  if not found then
    raise exception 'Pengajuan tidak ditemukan.';
  end if;
end $$;

revoke execute on function save_request_payment_progress(uuid, jsonb, text, date) from public, anon;
revoke execute on function approve_and_pay_request(uuid, date, text) from public, anon;
revoke execute on function batch_mark_requests_paid(uuid[], date, text) from public, anon;
revoke execute on function set_request_fa_note(uuid, text) from public, anon;

grant execute on function save_request_payment_progress(uuid, jsonb, text, date) to authenticated;
grant execute on function approve_and_pay_request(uuid, date, text) to authenticated;
grant execute on function batch_mark_requests_paid(uuid[], date, text) to authenticated;
grant execute on function set_request_fa_note(uuid, text) to authenticated;

-- Muat ulang skema API Supabase.
notify pgrst, 'reload schema';

-- ---------- Pemeriksaan ringan (hanya membaca) ----------
-- Menampilkan jumlah pengajuan aktif yang siap ditransfer / sedang dalam proses review.
select kind, status, count(*) as jumlah, coalesce(sum(amount), 0) as total_rp
  from requests
 where status in ('submitted', 'in_review', 'approved', 'payment_approved')
 group by kind, status
 order by kind, status;
