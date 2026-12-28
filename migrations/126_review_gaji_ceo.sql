-- 126: Review remunerasi HR & CEO (catatan per karyawan, catatan umum periode,
-- persetujuan CEO non-mengunci, dan kode akses khusus CEO tanpa login).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak mengubah data lain.
--
-- Hak akses:
-- - Catatan HR & CEO bersifat internal HR <-> CEO saja (tidak terlihat karyawan & tidak masuk slip gaji).
-- - Admin (HR) membaca/mengubah Catatan HR, catatan umum HR, serta membuat/mencabut kode akses CEO.
-- - CEO dapat mengakses halaman /review-gaji lewat akun login CEO maupun lewat kode akses khusus tanpa login.
--   Database hanya menyimpan hash SHA-256 kode; kode asli hanya tampil sekali saat dibuat.

create extension if not exists pgcrypto with schema extensions;

-- ---------- A. Catatan HR & CEO per karyawan per periode ----------
create table payroll_review_notes (
  period_month   date not null references periods,
  employee_id    uuid not null references employees on delete cascade,
  hr_note        text check (length(hr_note) <= 2000),
  hr_updated_by  uuid references employees,
  hr_updated_at  timestamptz,
  ceo_note       text check (length(ceo_note) <= 2000),
  ceo_updated_by uuid references employees,
  ceo_updated_at timestamptz,
  primary key (period_month, employee_id)
);
create index payroll_review_notes_emp on payroll_review_notes (employee_id, period_month);

alter table payroll_review_notes enable row level security;
create policy read_payroll_review_notes on payroll_review_notes for select
  using ((select my_role()) in ('admin', 'ceo'));
create policy insert_payroll_review_notes on payroll_review_notes for insert
  with check ((select my_role()) = 'admin');
create policy update_payroll_review_notes on payroll_review_notes for update
  using ((select my_role()) = 'admin')
  with check ((select my_role()) = 'admin');
create policy delete_payroll_review_notes on payroll_review_notes for delete
  using ((select my_role()) = 'admin');

-- ---------- B. Catatan umum & status persetujuan CEO per periode ----------
-- Persetujuan CEO bersifat status review (tidak mengunci rekap gaji).
create table payroll_period_reviews (
  period_month       date primary key references periods,
  hr_summary         text check (length(hr_summary) <= 3000),
  hr_updated_by      uuid references employees,
  hr_updated_at      timestamptz,
  ceo_summary        text check (length(ceo_summary) <= 3000),
  ceo_updated_by     uuid references employees,
  ceo_updated_at     timestamptz,
  ceo_approved_at    timestamptz,
  ceo_approved_by    uuid references employees,
  ceo_approved_label text check (length(ceo_approved_label) <= 120),
  last_adjusted_at   timestamptz
);

alter table payroll_period_reviews enable row level security;
create policy read_payroll_period_reviews on payroll_period_reviews for select
  using ((select my_role()) in ('admin', 'ceo'));
create policy insert_payroll_period_reviews on payroll_period_reviews for insert
  with check ((select my_role()) = 'admin');
create policy update_payroll_period_reviews on payroll_period_reviews for update
  using ((select my_role()) = 'admin')
  with check ((select my_role()) = 'admin');
create policy delete_payroll_period_reviews on payroll_period_reviews for delete
  using ((select my_role()) = 'admin');

-- Catat waktu terakhir ada perubahan tambahan/potongan pada periode yang sudah punya baris review.
create or replace function touch_payroll_period_adjusted() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_period date := coalesce(new.period_month, old.period_month);
begin
  update payroll_period_reviews
     set last_adjusted_at = now()
   where period_month = v_period;
  return null;
end $$;

drop trigger if exists trg_payroll_adjustments_touch_review on payroll_adjustments;
create trigger trg_payroll_adjustments_touch_review
after insert or update or delete on payroll_adjustments
for each row execute function touch_payroll_period_adjusted();

-- ---------- C. Kode akses khusus CEO (tanpa login) ----------
create table payroll_access_codes (
  id           uuid primary key default gen_random_uuid(),
  label        text not null check (length(trim(label)) between 1 and 80),
  code_hash    text not null unique,
  code_hint    text not null,
  expires_on   date,
  revoked_at   timestamptz,
  revoked_by   uuid references employees,
  created_by   uuid references employees default me(),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  use_count    int not null default 0
);

alter table payroll_access_codes enable row level security;
create policy read_payroll_access_codes on payroll_access_codes for select
  using ((select my_role()) = 'admin');

-- Pembatas percobaan kode (maks. 10 gagal per 15 menit per IP). Tidak bisa dibaca lewat API.
create table payroll_code_attempts (
  id         bigserial primary key,
  client     text not null,
  ok         boolean not null,
  created_at timestamptz not null default now()
);
create index payroll_code_attempts_client on payroll_code_attempts (client, created_at);

alter table payroll_code_attempts enable row level security;

-- Buat kode baru (15 karakter tanpa huruf/angka yang mirip: I, L, O, 0, 1). Kode asli hanya tampil sekali.
create or replace function create_payroll_access_code(p_label text, p_expires date default null)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code  text := '';
  v_bytes bytea;
  v_b     int;
  v_i     int;
  v_label text := nullif(trim(coalesce(p_label, '')), '');
begin
  if my_role() <> 'admin' then
    raise exception 'Hanya admin yang boleh membuat kode akses review gaji.';
  end if;
  if v_label is null or length(v_label) > 80 then
    raise exception 'Isi label kode akses (maks. 80 huruf).';
  end if;
  if p_expires is not null and p_expires < (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal kedaluwarsa sudah lewat.';
  end if;

  while length(v_code) < 15 loop
    v_bytes := extensions.gen_random_bytes(32);
    for v_i in 0 .. 31 loop
      v_b := get_byte(v_bytes, v_i);
      if v_b < 248 and length(v_code) < 15 then
        v_code := v_code || substr(v_alpha, (v_b % 31) + 1, 1);
      end if;
    end loop;
  end loop;

  insert into payroll_access_codes (label, code_hash, code_hint, expires_on, created_by)
  values (v_label, hash_access_code(v_code), right(v_code, 4), p_expires, me());

  return substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5) || '-' || substr(v_code, 11, 5);
end $$;

create or replace function revoke_payroll_access_code(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_c payroll_access_codes;
begin
  if my_role() <> 'admin' then
    raise exception 'Hanya admin yang boleh mencabut kode akses review gaji.';
  end if;
  select * into v_c from payroll_access_codes where id = p_id;
  if not found then raise exception 'Kode akses tidak ditemukan.'; end if;
  if v_c.revoked_at is not null then return; end if;

  update payroll_access_codes
     set revoked_at = now(),
         revoked_by = me()
   where id = p_id;
end $$;

-- Verifikasi kode akses review gaji: hanya dipanggil server aplikasi (service_role).
-- p_record_use = true saat masuk pertama kali / memuat halaman (mencatat penggunaan & gagal).
create or replace function verify_payroll_access_code(
  p_code       text,
  p_client     text,
  p_record_use boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_client text := left(coalesce(nullif(trim(p_client), ''), 'tanpa-ip'), 100);
  v_c      payroll_access_codes;
begin
  if (select count(*) from payroll_code_attempts
       where client = v_client and not ok and created_at > now() - interval '15 minutes') >= 10 then
    raise exception 'Terlalu banyak percobaan kode. Coba lagi 15 menit lagi.';
  end if;
  delete from payroll_code_attempts where created_at < now() - interval '1 day';

  select * into v_c from payroll_access_codes
   where code_hash = hash_access_code(p_code)
     and revoked_at is null
     and (expires_on is null or expires_on >= (now() at time zone 'Asia/Jakarta')::date);

  if not found or length(normalize_access_code(p_code)) <> 15 then
    insert into payroll_code_attempts (client, ok) values (v_client, false);
    return null;
  end if;

  if p_record_use then
    insert into payroll_code_attempts (client, ok) values (v_client, true);
    update payroll_access_codes
       set last_used_at = now(),
           use_count = use_count + 1
     where id = v_c.id;
  end if;

  return jsonb_build_object(
    'id', v_c.id,
    'label', v_c.label,
    'code_hint', v_c.code_hint
  );
end $$;

revoke execute on function create_payroll_access_code(text, date) from public, anon;
revoke execute on function revoke_payroll_access_code(uuid) from public, anon;
revoke execute on function verify_payroll_access_code(text, text, boolean) from public, anon, authenticated;
grant execute on function verify_payroll_access_code(text, text, boolean) to service_role;

-- Verifikasi ringan (opsional): pastikan 4 tabel baru terbentuk.
select table_name
  from information_schema.tables
 where table_schema = 'public'
   and table_name in (
     'payroll_review_notes',
     'payroll_period_reviews',
     'payroll_access_codes',
     'payroll_code_attempts'
   )
 order by table_name;
