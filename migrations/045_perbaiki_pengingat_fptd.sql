-- 045: Perbaikan pengingat "Batas FPTD & laporan misi lewat" (temuan audit K-1, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data.
--
-- Masalah: sejak migrasi 009, pengingat ini mencari tanggal batas di requests.data->>'report_due',
-- padahal form perjalanan dinas menyimpannya di requests.data->'calc'->>'report_due' (lihat
-- src/lib/travel.ts, TravelCalc.report_due). Nilainya selalu kosong, jadi pengingat tidak pernah terkirim.
--
-- Perbaikan: fungsi sync_notifications_for (migrasi 043) ditulis ulang. Isinya sama persis, hanya
-- bagian 4 yang kini membaca data->'calc'->>'report_due' (dengan cadangan ke data->>'report_due').
-- Setelah dijalankan, pemohon dinas yang batasnya sudah lewat dan belum melampirkan FPTD akan
-- menerima satu notifikasi (sekali per pengajuan) saat lonceng dimuat atau saat jadwal 5 menit berjalan.

create or replace function sync_notifications_for(p_emp uuid) returns int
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
  --    Batas tersimpan di data.calc.report_due (hasil kalkulator form dinas). [Diperbaiki di 045]
  insert into notifications (employee_id, kind, request_id, title, dedupe_key)
  select p_emp, 'sla', r.id, r.number || ' · Batas FPTD & laporan misi lewat: ' || r.title, 'fptd:' || r.id
    from requests r
   where r.requester_id = p_emp and r.kind = 'travel' and r.status in ('approved', 'paid')
     and coalesce(r.data->'calc'->>'report_due', r.data->>'report_due')::date < v_today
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

-- Cek setelah dijalankan (opsional, hanya membaca): daftar perjalanan dinas yang akan diingatkan.
-- select number, title, data->'calc'->>'report_due' as batas
--   from requests
--  where kind = 'travel' and status in ('approved', 'paid')
--    and (data->'calc'->>'report_due')::date < (now() at time zone 'Asia/Jakarta')::date
--    and not exists (select 1 from request_files f where f.request_id = requests.id and f.purpose = 'report');
