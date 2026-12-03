-- 043: Notifikasi browser/HP (web push) + pembuat notifikasi untuk semua karyawan.
-- Langkah 4 docs/fase-2-3/12-kalender-reminder.md.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- - push_subscriptions: perangkat (browser) yang mengizinkan notifikasi. Satu baris per perangkat; hanya
--   pemiliknya yang bisa melihat/menghapus. Disimpan lewat RPC save_push_subscription (perangkat yang sama
--   dipakai orang lain = pindah ke orang yang terakhir mengaktifkan).
-- - notifications.pushed_at: kapan notifikasi sudah dikirim ke perangkat (maks. sekali per notifikasi).
-- - employees.daily_email: dipakai Langkah 5 (email ringkasan pagi).
-- - sync_my_notifications() dipecah: isinya pindah ke sync_notifications_for(p_emp), yang membaca peran &
--   departemen dari tabel employees (bukan dari sesi login), sehingga bisa dijalankan penjadwal untuk semua
--   orang lewat sync_all_notifications() (hanya kunci server). Perilaku untuk pengguna yang membuka aplikasi
--   tetap sama, ditambah pengingat acara: H-1 dan 30 menit sebelum mulai (untuk pembuat + peserta acara).

-- ---------- A. Kolom baru ----------
alter table notifications add column if not exists pushed_at timestamptz;
create index if not exists notifications_unpushed_idx on notifications (created_at) where pushed_at is null;

alter table employees add column if not exists daily_email boolean not null default true;

-- ---------- B. Perangkat penerima ----------
create table push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null default me() references employees on delete cascade,
  endpoint    text not null unique check (endpoint ~* '^https://'),
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index push_subscriptions_emp_idx on push_subscriptions (employee_id);

alter table push_subscriptions enable row level security;
create policy read_own_push on push_subscriptions for select using (employee_id = (select me()));
create policy delete_own_push on push_subscriptions for delete using (employee_id = (select me()));
-- Tidak ada izin insert/update langsung: lewat save_push_subscription (di bawah) atau kunci server.

-- Simpan perangkat ini untuk karyawan yang login. Endpoint yang sama milik orang lain dipindahkan
-- (satu browser = satu penerima: yang terakhir mengaktifkan).
create function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := me();
begin
  if v_me is null then raise exception 'Akses ditolak.'; end if;
  if p_endpoint is null or p_endpoint !~* '^https://' or length(p_endpoint) > 1000 then
    raise exception 'Alamat perangkat tidak valid.';
  end if;
  if coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Kunci perangkat tidak valid.';
  end if;
  insert into push_subscriptions (employee_id, endpoint, p256dh, auth, user_agent, last_ok_at)
  values (v_me, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), now())
  on conflict (endpoint) do update
     set employee_id = excluded.employee_id,
         p256dh      = excluded.p256dh,
         auth        = excluded.auth,
         user_agent  = excluded.user_agent,
         created_at  = case when push_subscriptions.employee_id = excluded.employee_id
                            then push_subscriptions.created_at else now() end,
         last_ok_at  = now();
end $$;
revoke execute on function save_push_subscription(text, text, text, text) from public, anon;
grant execute on function save_push_subscription(text, text, text, text) to authenticated;

-- ---------- C. Pembuat notifikasi per karyawan ----------
-- Isi sama dengan sync_my_notifications versi migrasi 010, dengan:
--   me()                  -> p_emp
--   my_role() / my_dept() -> v_role / v_dept (dibaca dari employees)
--   is_request_reviewer() -> v_dept = 'FA' or v_role = 'admin'
--   is_travel_hr()        -> v_dept = 'CA' or v_role = 'admin'
-- ditambah pengingat acara (bagian 5).
create function sync_notifications_for(p_emp uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_role     app_role;
  v_dept     text;
  v_reviewer boolean;
  v_hr       boolean;
  v_today    date := (now() at time zone 'Asia/Jakarta')::date;
  v_total    int := 0;
  v_n        int;
begin
  select app_role, dept_code into v_role, v_dept from employees where id = p_emp and is_active;
  if not found then return 0; end if;
  v_reviewer := coalesce(v_dept = 'FA' or v_role = 'admin', false);
  v_hr       := coalesce(v_dept = 'CA' or v_role = 'admin', false);

  -- 1. Pengingat pribadi tugas.
  insert into notifications (employee_id, kind, task_id, title, dedupe_key)
  select p_emp, 'reminder', r.task_id, t.title,
         'reminder:' || r.id || ':' || extract(epoch from r.remind_at)::bigint
    from task_reminders r join tasks t on t.id = r.task_id
   where r.employee_id = p_emp and r.remind_at <= now()
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 2. Deadline tugas H-3..H-1 (PIC).
  insert into notifications (employee_id, kind, task_id, title, dedupe_key)
  select p_emp, 'deadline', t.id, t.title,
         'deadline:' || t.id || ':' || t.deadline || ':' || (t.deadline - v_today)
    from tasks t
    join task_people tp on tp.task_id = t.id and tp.employee_id = p_emp and tp.role = 'pic'
   where t.status <> 'done' and t.deadline - v_today between 1 and 3
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 3. Pengajuan yang lewat SLA, sekali per status, untuk pihak yang sedang memegang tahap itu.
  insert into notifications (employee_id, kind, request_id, title, dedupe_key)
  select p_emp, 'sla', r.id,
         r.number || ' · ' || request_status_label(r.status, r.kind) || ': ' || r.title,
         'sla:' || r.id || ':' || r.status || ':' || extract(epoch from r.status_since)::bigint
    from requests r
   where r.requester_id <> p_emp
     and sla_due(r) < now()
     and (
       (v_reviewer and ((r.kind in ('reimburse', 'payment', 'commission') and r.status in ('submitted', 'in_review', 'approved'))
                        or (r.kind = 'travel' and r.status in ('st_issued', 'approved'))
                        or (r.kind = 'procurement' and r.status in ('vendor_compared', 'fa_approved', 'ceo_approved',
                                                                    'payment_approved', 'paid'))))
       or (v_role = 'ceo' and r.status = 'ceo_review')
       or (r.kind = 'travel' and r.status = 'submitted' and r.assigner_id = p_emp)
       or (r.kind = 'travel' and r.status = 'assigner_approved' and v_hr)
       or (r.kind = 'procurement' and r.status = 'submitted' and v_role = 'head' and v_dept = r.dept_code)
       or (r.kind = 'procurement' and r.status = 'head_approved' and v_dept = 'TO')
       or (r.kind = 'procurement' and r.status in ('fa_verified', 'received') and v_dept = 'FA' and v_role = 'head')
     )
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 4. Pemohon dinas: batas FPTD & laporan misi sudah lewat.
  insert into notifications (employee_id, kind, request_id, title, dedupe_key)
  select p_emp, 'sla', r.id, r.number || ' · Batas FPTD & laporan misi lewat: ' || r.title, 'fptd:' || r.id
    from requests r
   where r.requester_id = p_emp and r.kind = 'travel' and r.status in ('approved', 'paid')
     and (r.data->>'report_due')::date < v_today
     and not exists (select 1 from request_files f where f.request_id = r.id and f.purpose = 'report')
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 5. Pengingat acara (pembuat + peserta): H-1 (tanggal mulai = besok, WIB) dan 30 menit sebelum mulai
  --    (hanya acara berjam). Kunci memuat waktu mulai, jadi acara yang dipindah jadwalnya diingatkan lagi.
  insert into notifications (employee_id, kind, title, link, dedupe_key)
  select p_emp, 'event',
         'Besok: ' || e.title || case when e.all_day then ' (sepanjang hari)'
                                      else ' · ' || to_char(e.starts_at at time zone 'Asia/Jakarta', 'HH24.MI') end,
         '/kalender?acara=' || e.id,
         'event-h1:' || e.id || ':' || extract(epoch from e.starts_at)::bigint
    from calendar_events e
   where (e.starts_at at time zone 'Asia/Jakarta')::date = v_today + 1
     and (e.created_by = p_emp
          or exists (select 1 from calendar_event_people p where p.event_id = e.id and p.employee_id = p_emp))
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  insert into notifications (employee_id, kind, title, link, dedupe_key)
  select p_emp, 'event',
         'Mulai ' || to_char(e.starts_at at time zone 'Asia/Jakarta', 'HH24.MI') || ': ' || e.title
           || coalesce(' · ' || nullif(btrim(e.location), ''), ''),
         '/kalender?acara=' || e.id,
         'event-soon:' || e.id || ':' || extract(epoch from e.starts_at)::bigint
    from calendar_events e
   where not e.all_day
     and e.starts_at > now() and e.starts_at <= now() + interval '30 minutes'
     and (e.created_by = p_emp
          or exists (select 1 from calendar_event_people p where p.event_id = e.id and p.employee_id = p_emp))
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  return v_total;
end $$;
-- Hanya dipanggil dari fungsi lain (bukan dari aplikasi/browser).
revoke execute on function sync_notifications_for(uuid) from public, anon, authenticated;

-- Dipanggil aplikasi setiap kali lonceng dimuat: sama seperti sebelumnya, untuk diri sendiri.
create or replace function sync_my_notifications() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := me();
begin
  if v_me is null then return 0; end if;
  return sync_notifications_for(v_me);
end $$;

-- Dipanggil penjadwal (route /api/cron/notifikasi dengan kunci server): semua karyawan aktif.
create function sync_all_notifications() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_id    uuid;
  v_total int := 0;
begin
  for v_id in select id from employees where is_active loop
    v_total := v_total + sync_notifications_for(v_id);
  end loop;
  return v_total;
end $$;
revoke execute on function sync_all_notifications() from public, anon, authenticated;
grant execute on function sync_all_notifications() to service_role;

-- Muat ulang daftar tabel & fungsi di API Supabase.
notify pgrst, 'reload schema';
