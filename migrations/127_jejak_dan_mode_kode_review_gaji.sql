-- 127: Jejak pembuat (label + kode akses) pada catatan/penyesuaian review gaji
-- serta mode kode akses ('read_only' hanya baca vs 'review' bisa review & setujui).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus data lama.

-- ---------- A. Mode kode akses ----------
alter table payroll_access_codes
  add column if not exists access_mode text not null default 'review'
  check (access_mode in ('read_only', 'review'));

-- ---------- B. Jejak pembuat pada catatan & penyesuaian ----------
alter table payroll_review_notes
  add column if not exists ceo_updated_label text check (length(ceo_updated_label) <= 120);

alter table payroll_period_reviews
  add column if not exists ceo_updated_label text check (length(ceo_updated_label) <= 120);

alter table payroll_adjustments
  add column if not exists created_by_label text check (length(created_by_label) <= 120);

-- ---------- C. Perbarui fungsi pembuat & verifikasi kode akses ----------
drop function if exists create_payroll_access_code(text, date);

create or replace function create_payroll_access_code(
  p_label   text,
  p_expires date default null,
  p_mode    text default 'review'
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code  text := '';
  v_bytes bytea;
  v_b     int;
  v_i     int;
  v_label text := nullif(trim(coalesce(p_label, '')), '');
  v_mode  text := coalesce(nullif(trim(p_mode), ''), 'review');
begin
  if my_role() <> 'admin' then
    raise exception 'Hanya admin yang boleh membuat kode akses review gaji.';
  end if;
  if v_label is null or length(v_label) > 80 then
    raise exception 'Isi label kode akses (maks. 80 huruf).';
  end if;
  if v_mode not in ('read_only', 'review') then
    raise exception 'Mode kode akses tidak valid.';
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

  insert into payroll_access_codes (label, code_hash, code_hint, expires_on, access_mode, created_by)
  values (v_label, hash_access_code(v_code), right(v_code, 4), p_expires, v_mode, me());

  return substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5) || '-' || substr(v_code, 11, 5);
end $$;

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
    'code_hint', v_c.code_hint,
    'access_mode', v_c.access_mode
  );
end $$;

revoke execute on function create_payroll_access_code(text, date, text) from public, anon;
revoke execute on function verify_payroll_access_code(text, text, boolean) from public, anon, authenticated;
grant execute on function verify_payroll_access_code(text, text, boolean) to service_role;

-- Verifikasi ringan: pastikan kolom baru terbentuk.
select table_name, column_name
  from information_schema.columns
 where table_schema = 'public'
   and (
     (table_name = 'payroll_access_codes' and column_name = 'access_mode')
     or (table_name = 'payroll_review_notes' and column_name = 'ceo_updated_label')
     or (table_name = 'payroll_period_reviews' and column_name = 'ceo_updated_label')
     or (table_name = 'payroll_adjustments' and column_name = 'created_by_label')
   )
 order by table_name, column_name;
