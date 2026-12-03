-- 042: Kalender — langganan Google Calendar (.ics), Langkah 3 docs/fase-2-3/12-kalender-reminder.md.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- - Setiap karyawan bisa membuat SATU alamat langganan pribadi: /kalender/feed/<kode>.ics.
--   Kode acak 32 karakter, hanya ditampilkan sekali; database hanya menyimpan sha256-nya.
-- - "Cabut & buat baru" = kode lama berhenti bekerja (baris lama tetap disimpan bertanda dicabut, supaya
--   Google yang masih mengambil alamat lama tidak dihitung sebagai orang yang menebak-nebak kode).
-- - Isi langganan diambil server aplikasi lewat calendar_feed_items(kode, ip) dengan kunci server (sama dengan
--   kode investor, migrasi 031). Isinya hanya milik pemilik kode: tugas saya (PIC/support), milestone saya,
--   acara (untuk semua karyawan / departemen saya / yang saya buat / saya diundang), hari libur.
--   Tanpa rupiah, tanpa catatan tugas/acara, tanpa nama orang lain.
-- - Karyawan nonaktif: langganan otomatis berhenti.
-- - Maks. 10 kode tak dikenal per 15 menit per alamat IP.

-- ---------- A. Tabel ----------
create table calendar_feeds (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references employees on delete cascade,
  code_hash    text not null unique,                 -- sha256 kode (kode asli tidak disimpan)
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
-- Satu alamat aktif per karyawan.
create unique index calendar_feeds_active_idx on calendar_feeds (employee_id) where revoked_at is null;

-- Percobaan kode tak dikenal (untuk membatasi tebak-tebakan). Tidak bisa dibaca lewat API.
create table calendar_feed_attempts (
  id         bigserial primary key,
  client     text not null,
  ok         boolean not null,
  created_at timestamptz not null default now()
);
create index on calendar_feed_attempts (client, created_at);

-- ---------- B. Buat / cabut (dipanggil karyawan yang login, untuk dirinya sendiri) ----------
-- Membuat alamat baru (alamat lama otomatis dicabut). Kode asli hanya dikembalikan sekali.
create function create_calendar_feed() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_alpha text := 'abcdefghjkmnpqrstuvwxyz23456789';   -- 31 karakter, tanpa i, l, o, 0, 1
  v_code  text := '';
  v_bytes bytea;
  v_b     int;
  v_i     int;
  v_me    uuid := me();
begin
  if v_me is null then raise exception 'Silakan login dulu.'; end if;
  while length(v_code) < 32 loop
    v_bytes := extensions.gen_random_bytes(48);
    for v_i in 0 .. 47 loop
      v_b := get_byte(v_bytes, v_i);
      if v_b < 248 and length(v_code) < 32 then             -- 248 = 31 x 8: tanpa bias
        v_code := v_code || substr(v_alpha, (v_b % 31) + 1, 1);
      end if;
    end loop;
  end loop;
  update calendar_feeds set revoked_at = now() where employee_id = v_me and revoked_at is null;
  insert into calendar_feeds (employee_id, code_hash)
  values (v_me, encode(extensions.digest(v_code, 'sha256'), 'hex'));
  return v_code;
end $$;

create function revoke_calendar_feed() returns void
language plpgsql security definer set search_path = public as $$
begin
  if me() is null then raise exception 'Silakan login dulu.'; end if;
  update calendar_feeds set revoked_at = now() where employee_id = me() and revoked_at is null;
end $$;

-- ---------- C. Isi langganan (HANYA server aplikasi, kunci server) ----------
-- p_client = alamat IP pengambil. Mengembalikan null bila kode tidak dikenal, dicabut, atau pemiliknya nonaktif.
-- Rentang: 60 hari ke belakang sampai 1 tahun ke depan (tanggal WIB).
create function calendar_feed_items(p_code text, p_client text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_client text := left(coalesce(nullif(trim(p_client), ''), 'tanpa-ip'), 100);
  v_code   text := lower(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_f      calendar_feeds;
  v_e      employees;
  v_today  date := (now() at time zone 'Asia/Jakarta')::date;
  v_from   date;
  v_to     date;
begin
  if (select count(*) from calendar_feed_attempts
       where client = v_client and not ok and created_at > now() - interval '15 minutes') >= 10 then
    raise exception 'Terlalu banyak percobaan kode. Coba lagi 15 menit lagi.';
  end if;
  delete from calendar_feed_attempts where created_at < now() - interval '1 day';

  if length(v_code) = 32 then
    select * into v_f from calendar_feeds where code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex');
  end if;
  if v_f.id is null then
    insert into calendar_feed_attempts (client, ok) values (v_client, false);   -- kode tak dikenal: dihitung
    return null;
  end if;
  if v_f.revoked_at is not null then
    return null;                                                                -- kode lama yang dicabut: tidak dihitung
  end if;
  select * into v_e from employees where id = v_f.employee_id;
  if not found or not v_e.is_active then
    return null;
  end if;

  update calendar_feeds set last_used_at = now() where id = v_f.id;
  v_from := v_today - 60;
  v_to   := v_today + 366;

  return jsonb_build_object(
    'owner', v_e.full_name,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'title', t.title, 'deadline', t.deadline, 'status', t.status, 'dept_code', t.dept_code)
             order by t.deadline)
        from tasks t
       where t.deadline between v_from and v_to
         and exists (select 1 from task_people p where p.task_id = t.id and p.employee_id = v_e.id)), '[]'::jsonb),
    'milestones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'program_id', m.program_id, 'title', m.title, 'program', g.name,
               'due_date', m.due_date, 'done', m.done_at is not null)
             order by m.due_date)
        from program_milestones m join programs g on g.id = m.program_id
       where m.pic_id = v_e.id and m.due_date between v_from and v_to
         and g.status in ('planned', 'active', 'on_hold')), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', ev.id, 'title', ev.title, 'starts_at', ev.starts_at, 'ends_at', ev.ends_at,
               'all_day', ev.all_day, 'location', ev.location, 'meet_url', ev.meet_url,
               'updated_at', ev.updated_at)
             order by ev.starts_at)
        from calendar_events ev
       where ev.starts_at < (v_to + 1)::timestamp at time zone 'Asia/Jakarta'
         and coalesce(ev.ends_at, ev.starts_at) >= v_from::timestamp at time zone 'Asia/Jakarta'
         and (   ev.visibility = 'company'
              or ev.created_by = v_e.id
              or (ev.visibility = 'dept' and ev.dept_code = v_e.dept_code)
              or exists (select 1 from calendar_event_people cp where cp.event_id = ev.id and cp.employee_id = v_e.id))),
      '[]'::jsonb),
    'holidays', coalesce((
      select jsonb_agg(jsonb_build_object('date', h.date, 'name', h.name) order by h.date)
        from holidays h where h.date between v_from and v_to), '[]'::jsonb)
  );
end $$;

revoke execute on function calendar_feed_items(text, text) from public, anon, authenticated;
grant execute on function calendar_feed_items(text, text) to service_role;
revoke execute on function create_calendar_feed() from public, anon;
revoke execute on function revoke_calendar_feed() from public, anon;
grant execute on function create_calendar_feed() to authenticated;
grant execute on function revoke_calendar_feed() to authenticated;

-- ---------- D. RLS ----------
alter table calendar_feeds         enable row level security;
alter table calendar_feed_attempts enable row level security;   -- tanpa policy: tidak bisa dibaca lewat API

-- Karyawan hanya melihat status alamatnya sendiri (tanpa kode asli). Tulis hanya lewat fungsi di atas.
create policy read_calendar_feeds on calendar_feeds for select using (employee_id = (select me()));
