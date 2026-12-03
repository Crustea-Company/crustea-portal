-- 041: Kalender — acara sendiri + peserta (Langkah 2 docs/fase-2-3/12-kalender-reminder.md).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- Siapa melihat acara:
--   company  = semua karyawan
--   dept     = anggota departemen acara + admin/CEO + peserta + pembuat
--   private  = pembuat + peserta
-- Ubah/hapus acara (dan daftar pesertanya): pembuat, admin, CEO.
-- Peserta yang ditambahkan mendapat notifikasi lonceng jenis 'event' ke /kalender?acara=<id>.

-- ---------- A. Notifikasi: jenis baru ----------
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('reminder', 'delegation', 'deadline', 'request', 'sla', 'sales', 'asset', 'aqua', 'feedback', 'comment',
                  'program', 'delivery', 'event'));

-- ---------- B. Tabel ----------
create table calendar_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(btrim(title)) between 1 and 200),
  starts_at   timestamptz not null,               -- sepanjang hari: 00.00 WIB tanggal mulai
  ends_at     timestamptz,                        -- sepanjang hari: 00.00 WIB tanggal terakhir (termasuk)
  all_day     boolean not null default false,
  location    text,
  meet_url    text check (meet_url is null or meet_url ~* '^https?://'),
  note        text,
  visibility  text not null default 'company' check (visibility in ('company', 'dept', 'private')),
  dept_code   text references departments(code),
  created_by  uuid not null default me() references employees,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  check ((visibility = 'dept') = (dept_code is not null))
);
create index calendar_events_starts_idx on calendar_events (starts_at);

create table calendar_event_people (
  event_id    uuid not null references calendar_events on delete cascade,
  employee_id uuid not null references employees,
  primary key (event_id, employee_id)
);
create index calendar_event_people_emp_idx on calendar_event_people (employee_id);

-- ---------- C. Pembantu hak (security definer: membaca tanpa RLS, jadi tidak saling memanggil kebijakan) ----------
create function is_calendar_event_person(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from calendar_event_people where event_id = p_event and employee_id = me())
$$;

create function can_see_calendar_event(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select me() is not null and (
             e.visibility = 'company'
          or e.created_by = me()
          or (e.visibility = 'dept' and (e.dept_code = my_dept() or my_role() in ('admin', 'ceo')))
          or exists (select 1 from calendar_event_people p where p.event_id = e.id and p.employee_id = me()))
      from calendar_events e where e.id = p_event), false)
$$;

create function can_edit_calendar_event(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select me() is not null and (e.created_by = me() or my_role() in ('admin', 'ceo'))
      from calendar_events e where e.id = p_event), false)
$$;

-- Pembuat diisi otomatis dan tidak bisa diganti; acara departemen hanya untuk departemen sendiri
-- (admin/CEO boleh departemen mana pun).
create function prepare_calendar_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(me(), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.title := btrim(new.title);
  if new.visibility <> 'dept' then
    new.dept_code := null;
  elsif new.dept_code is null then
    new.dept_code := my_dept();
  end if;
  if new.visibility = 'dept' and me() is not null and my_role() not in ('admin', 'ceo')
     and new.dept_code is distinct from my_dept()
     and (tg_op = 'INSERT' or new.dept_code is distinct from old.dept_code) then
    raise exception 'Acara departemen hanya bisa untuk departemen Anda sendiri.';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger trg_calendar_event_prepare
before insert or update on calendar_events
for each row execute function prepare_calendar_event();

-- Peserta baru: notifikasi lonceng (kecuali dirinya sendiri, lihat notify_people).
create function after_calendar_event_person() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ev calendar_events;
  t  timestamp;
  months text[] := array['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  w  text;
begin
  select * into ev from calendar_events where id = new.event_id;
  t := ev.starts_at at time zone 'Asia/Jakarta';
  w := extract(day from t)::int || ' ' || months[extract(month from t)::int] || ' ' || extract(year from t)::int;
  if not ev.all_day then
    w := w || ' ' || to_char(t, 'HH24.MI');
  end if;
  perform notify_people(array[new.employee_id], 'event',
    'Undangan acara: ' || ev.title || ' · ' || w, '/kalender?acara=' || ev.id);
  return new;
end $$;

create trigger trg_calendar_event_person_added
after insert on calendar_event_people
for each row execute function after_calendar_event_person();

-- ---------- D. RLS ----------
alter table calendar_events       enable row level security;
alter table calendar_event_people enable row level security;

create policy read_calendar_events on calendar_events for select using (
  (select me()) is not null and (
       visibility = 'company'
    or created_by = (select me())
    or (visibility = 'dept' and (dept_code = (select my_dept()) or (select my_role()) in ('admin', 'ceo')))
    or is_calendar_event_person(id)));
create policy insert_calendar_events on calendar_events for insert with check ((select me()) is not null);
create policy update_calendar_events on calendar_events for update
  using (created_by = (select me()) or (select my_role()) in ('admin', 'ceo'))
  with check (created_by = (select me()) or (select my_role()) in ('admin', 'ceo'));
create policy delete_calendar_events on calendar_events for delete
  using (created_by = (select me()) or (select my_role()) in ('admin', 'ceo'));

create policy read_calendar_event_people on calendar_event_people for select
  using (can_see_calendar_event(event_id));
create policy insert_calendar_event_people on calendar_event_people for insert
  with check (can_edit_calendar_event(event_id));
create policy delete_calendar_event_people on calendar_event_people for delete
  using (can_edit_calendar_event(event_id));
