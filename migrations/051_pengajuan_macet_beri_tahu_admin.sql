-- 051: Pengajuan yang hanya bisa dilanjutkan admin kini memberi tahu admin (temuan audit P-7, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data.
--
-- Masalah: pemohon tidak boleh meninjau pengajuannya sendiri (kecuali admin). Bila penyetuju satu-satunya di
-- suatu tahap adalah pemohon sendiri, hanya admin yang bisa melanjutkan, tetapi admin tidak pernah diberi tahu:
--   - pengajuan CEO di tahap "Menunggu CEO" (permintaan pembayaran >= Rp5 jt, pengadaan >= Rp5 jt, paket RAB);
--   - pengadaan milik Head F&A di tahap persetujuan Head F&A atau triple matching;
--   - PR milik CEO (tidak ada head di departemennya; cadangan ke CEO = dirinya sendiri).
-- Pengajuan itu diam tanpa notifikasi dan tanpa pengingat SLA.
--
-- Perbaikan:
--   1. request_needs_admin(pengajuan): benar bila tahap saat ini menunggu tindakan dan tidak ada karyawan aktif
--      selain admin dan selain pemohon yang berhak melanjutkannya (aturan sama dengan change_request_status).
--   2. Setiap kali status berubah dan hasilnya benar: semua admin aktif menerima notifikasi
--      "Perlu tindakan admin" (sekali per tahap; pelaku perubahan tidak dikirimi).
--   3. Pengingat lewat SLA (sync_notifications_for, versi 045) juga dikirim ke admin untuk pengajuan seperti ini.
--      Selain satu baris itu, isi fungsi sama persis dengan 045.

-- ---------- 1. Siapa yang ditunggu ----------
create or replace function request_needs_admin(r requests) returns boolean
language sql stable security definer set search_path = public as $$
  with w as (
    select case
      when r.status = 'ceo_review' then 'ceo'
      when r.kind = 'procurement' then case r.status
        when 'submitted'        then 'proc_head'
        when 'head_approved'    then 'to'
        when 'vendor_compared'  then 'fa'
        when 'fa_verified'      then 'fa_head'
        when 'fa_approved'      then 'fa'
        when 'ceo_approved'     then 'fa'
        when 'received'         then 'fa_head'
        when 'payment_approved' then 'fa'
        when 'paid'             then 'fa_or_to'
        end                     -- po_issued/returned: pemohon sendiri boleh mencatat penerimaan
      when r.kind = 'travel' then case r.status
        when 'assigner_approved' then 'ca'
        when 'st_issued'         then 'fa'
        end                     -- submitted: penugas dipilih pemohon (CEO boleh diri sendiri); approved/paid: FPTD pemohon
      when r.status in ('submitted', 'in_review') then 'fa'
      when r.status = 'approved' and r.kind <> 'aqua_plan' then 'fa'
      end as who
  )
  select w.who is not null and not exists (
    select 1 from employees e
     where e.is_active and e.app_role <> 'admin' and e.id <> r.requester_id
       and case w.who
             when 'ceo'       then e.app_role = 'ceo'
             when 'fa'        then e.dept_code = 'FA'
             when 'fa_head'   then e.dept_code = 'FA' and e.app_role = 'head'
             when 'to'        then e.dept_code = 'TO'
             when 'fa_or_to'  then e.dept_code in ('FA', 'TO')
             when 'ca'        then e.dept_code = 'CA'
             when 'proc_head' then (e.app_role = 'head' and e.dept_code = r.dept_code) or e.app_role = 'ceo'
           end)
  from w
$$;
revoke execute on function request_needs_admin(requests) from public, anon, authenticated;

-- ---------- 2. Notifikasi ke admin saat status berubah ----------
create or replace function notify_admin_if_stuck() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and request_needs_admin(new) then
    insert into notifications (employee_id, kind, request_id, title, actor_id, dedupe_key)
    select e.id, 'request', new.id,
           new.number || ' · Perlu tindakan admin (' || request_status_label(new.status, new.kind) || '): ' || new.title,
           me(), 'admin-stuck:' || new.id || ':' || new.status || ':' || extract(epoch from new.status_since)::bigint
      from employees e
     where e.is_active and e.app_role = 'admin' and e.id is distinct from me()
    on conflict (employee_id, dedupe_key) do nothing;
  end if;
  return null;
end $$;
revoke execute on function notify_admin_if_stuck() from public, anon, authenticated;

drop trigger if exists trg_request_notify_admin on requests;
create trigger trg_request_notify_admin
after update on requests
for each row execute function notify_admin_if_stuck();

-- ---------- 3. Pengingat SLA (sama dengan 045 + satu baris untuk admin) ----------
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
       or (v_role = 'admin' and request_needs_admin(r))   -- [051] hanya admin yang bisa melanjutkan
     )
  on conflict (employee_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;

  -- 4. Pemohon dinas: batas FPTD & laporan misi sudah lewat.
  --    Batas tersimpan di data.calc.report_due (hasil kalkulator form dinas). [045]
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

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Pengajuan yang SAAT INI hanya bisa dilanjutkan admin (sudah macet sebelum migrasi ini). Admin bisa langsung
-- membukanya di Pengajuan. "No rows returned" = tidak ada yang macet.
select number as pengajuan, request_status_label(status, kind) as tahap, title as judul,
       (now() - status_since)::interval(0) as sudah_menunggu
  from requests r
 where request_needs_admin(r)
 order by status_since;
