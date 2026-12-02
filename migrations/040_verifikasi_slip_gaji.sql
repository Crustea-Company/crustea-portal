-- 040: Kode verifikasi slip gaji (pengganti tanda tangan basah).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak mengubah angka slip.
--
-- - Setiap slip TERBIT mendapat kode unik 12 karakter (mis. K7QM-4TZP-9WRA), dibuat database saat terbit
--   pertama kali dan tetap sama saat diterbitkan ulang. Kode + QR dicetak di PDF.
-- - Siapa pun (mis. bank, pemberi kredit) bisa membuka /verifikasi-slip dan memasukkan kode: aplikasi
--   menampilkan nama, jabatan, departemen, periode, take home pay, dan tanggal terbit DARI DATABASE.
--   Bila angka di kertas berbeda dengan yang tampil, slip itu palsu/diubah.
-- - verify_payslip() hanya bisa dipanggil server aplikasi (kunci server), maks. 10 kode salah per 15 menit per IP.
-- - Slip yang ditarik admin otomatis tidak bisa diverifikasi lagi (barisnya terhapus).

create table payslip_verify_attempts (
  id         bigserial primary key,
  client     text not null,
  ok         boolean not null,
  created_at timestamptz not null default now()
);
create index on payslip_verify_attempts (client, created_at);
alter table payslip_verify_attempts enable row level security;   -- tanpa policy: tidak bisa dibaca lewat API

-- 12 karakter tanpa huruf/angka yang mirip (I, L, O, 0, 1).
create function new_payslip_code() returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  v_alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- 31 karakter
  v_code  text := '';
  v_bytes bytea;
  v_b     int;
  v_i     int;
begin
  while length(v_code) < 12 loop
    v_bytes := extensions.gen_random_bytes(32);
    for v_i in 0 .. 31 loop
      v_b := get_byte(v_bytes, v_i);
      if v_b < 248 and length(v_code) < 12 then             -- 248 = 31 x 8: tanpa bias
        v_code := v_code || substr(v_alpha, (v_b % 31) + 1, 1);
      end if;
    end loop;
  end loop;
  return v_code;
end $$;

alter table payroll_slips add column verify_code text unique;
update payroll_slips set verify_code = new_payslip_code() where verify_code is null;

create function prepare_payroll_slip() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.verify_code := new_payslip_code();
  else
    new.verify_code := old.verify_code;   -- terbit ulang: kode tetap
  end if;
  return new;
end $$;

create trigger prepare_payroll_slip before insert or update on payroll_slips
  for each row execute function prepare_payroll_slip();

-- Dipanggil server aplikasi dengan kunci server. Mengembalikan null bila kode tidak dikenal / slip ditarik.
create function verify_payslip(p_code text, p_client text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_client text := left(coalesce(nullif(trim(p_client), ''), 'tanpa-ip'), 100);
  v_code   text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_s      payroll_slips;
begin
  if (select count(*) from payslip_verify_attempts
       where client = v_client and not ok and created_at > now() - interval '15 minutes') >= 10 then
    raise exception 'Terlalu banyak percobaan kode. Coba lagi 15 menit lagi.';
  end if;
  delete from payslip_verify_attempts where created_at < now() - interval '1 day';

  select * into v_s from payroll_slips where verify_code = v_code;
  if not found or length(v_code) <> 12 then
    insert into payslip_verify_attempts (client, ok) values (v_client, false);
    return null;
  end if;
  insert into payslip_verify_attempts (client, ok) values (v_client, true);

  return jsonb_build_object(
    'name', v_s.data->>'name',
    'job_title', v_s.data->>'job_title',
    'dept_name', coalesce(v_s.data->>'dept_name', v_s.data->>'dept'),
    'period_month', v_s.period_month,
    'net', v_s.net,
    'published_at', v_s.published_at
  );
end $$;

revoke execute on function verify_payslip(text, text) from public, anon, authenticated;
grant execute on function verify_payslip(text, text) to service_role;
revoke execute on function new_payslip_code() from public, anon;
