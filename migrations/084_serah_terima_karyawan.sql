-- 084: Serah terima pekerjaan karyawan yang keluar (audit I-10).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak menghapus data lama.
-- Jalankan SETELAH 083.
--
-- Masalah: menonaktifkan karyawan tidak memindahkan apa pun. Tugas, lead, proyek, KPI, milestone, program, acara,
-- dan penugasan dinas yang menunggu persetujuannya tetap atas nama orang yang sudah keluar.
--
-- Perbaikan: RPC handover_work(dari, ke, bagian[]) (hanya admin, satu transaksi: berhasil semua atau batal semua).
-- Hanya pekerjaan yang masih terbuka yang dipindah; riwayat (tugas selesai, lead Gagal/Follow-up, proyek
-- Selesai/Batal, KPI tercentang, milestone selesai, program Selesai/Batal, acara lewat) tetap atas nama lama.
--   tasks      tugas belum Selesai: peran PIC/support orang lama diganti orang baru (riwayat tugas mencatat) +
--              notifikasi delegasi untuk tugas yang ia jadi PIC
--   leads      lead aktif (bukan Gagal/Follow-up): PIC sales; catatan di riwayat lead. Kode referral tidak dipindah
--              (komisi referral tetap hak pemiliknya)
--   projects   proyek belum Selesai/Batal: PIC proyek (riwayat proyek mencatat "diubah")
--   kpi        item KPI ber-PIC orang yang belum tercentang
--   milestones milestone program belum selesai
--   programs   keanggotaan program yang belum Selesai/Batal (peran & status ketua ikut)
--   events     peserta acara yang belum lewat (pembuat acara tidak berubah; admin/CEO tetap bisa mengubahnya)
--   travel     penugasan dinas Draf/Diajukan/Perlu perbaikan yang menunggu orang lama sebagai penugas
-- Satu baris audit_log (employee_handover) berisi jumlah per bagian; orang baru menerima satu notifikasi ringkasan.

create or replace function handover_work(p_from uuid, p_to uuid, p_parts text[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_from  employees;
  v_to    employees;
  v_parts text[] := coalesce(p_parts, '{}');
  v_res   jsonb := '{}';
  v_n     int;
  v_total int := 0;
begin
  if v_me is null or my_role() <> 'admin' then raise exception 'Hanya admin yang boleh melakukan ini.'; end if;
  select * into v_from from employees where id = p_from;
  select * into v_to from employees where id = p_to;
  if v_from.id is null or v_to.id is null then raise exception 'Karyawan tidak ditemukan.'; end if;
  if p_from = p_to then raise exception 'Pilih penerima yang berbeda.'; end if;
  if not v_to.is_active then raise exception '% sudah nonaktif; pilih penerima yang aktif.', v_to.full_name; end if;
  if exists (select 1 from unnest(v_parts) x
              where x not in ('tasks', 'leads', 'projects', 'kpi', 'milestones', 'programs', 'events', 'travel')) then
    raise exception 'Bagian serah terima tidak dikenal.';
  end if;

  if 'tasks' = any(v_parts) then
    create temp table if not exists _ho_tasks (task_id uuid, role text) on commit drop;
    truncate _ho_tasks;
    insert into _ho_tasks
      select tp.task_id, tp.role from task_people tp join tasks t on t.id = tp.task_id
       where tp.employee_id = p_from and t.status <> 'done';
    insert into task_people (task_id, employee_id, role) select task_id, p_to, role from _ho_tasks on conflict do nothing;
    delete from task_people tp using _ho_tasks h
     where tp.task_id = h.task_id and tp.employee_id = p_from and tp.role = h.role;
    insert into notifications (employee_id, kind, task_id, title, actor_id)
      select distinct p_to, 'delegation', t.id, t.title, v_me
        from _ho_tasks h join tasks t on t.id = h.task_id where h.role = 'pic' and p_to <> v_me;
    select count(distinct task_id) into v_n from _ho_tasks;
    v_res := v_res || jsonb_build_object('tasks', v_n); v_total := v_total + v_n;
  end if;

  if 'leads' = any(v_parts) then
    with moved as (
      update sales_leads set sales_id = p_to
       where sales_id = p_from and stage not in ('lost', 'feedback')
      returning id
    ), logged as (
      insert into sales_lead_events (lead_id, actor, action, note)
      select id, v_me, 'note', 'Serah terima: PIC sales dipindah dari ' || v_from.full_name || ' ke ' || v_to.full_name || '.'
        from moved
      returning 1
    )
    select count(*) into v_n from logged;
    v_res := v_res || jsonb_build_object('leads', v_n); v_total := v_total + v_n;
  end if;

  if 'projects' = any(v_parts) then
    update aqua_projects set pic_id = p_to where pic_id = p_from and stage not in ('completed', 'cancelled');
    get diagnostics v_n = row_count;
    v_res := v_res || jsonb_build_object('projects', v_n); v_total := v_total + v_n;
  end if;

  if 'kpi' = any(v_parts) then
    update kpi_items set pic_id = p_to where pic_type = 'person' and pic_id = p_from and not is_done;
    get diagnostics v_n = row_count;
    v_res := v_res || jsonb_build_object('kpi', v_n); v_total := v_total + v_n;
  end if;

  if 'milestones' = any(v_parts) then
    update program_milestones set pic_id = p_to where pic_id = p_from and done_at is null;
    get diagnostics v_n = row_count;
    v_res := v_res || jsonb_build_object('milestones', v_n); v_total := v_total + v_n;
  end if;

  if 'programs' = any(v_parts) then
    create temp table if not exists _ho_prog (program_id uuid, role text, is_lead boolean) on commit drop;
    truncate _ho_prog;
    insert into _ho_prog
      select pp.program_id, pp.role, pp.is_lead from program_people pp join programs p on p.id = pp.program_id
       where pp.employee_id = p_from and p.status not in ('done', 'cancelled');
    insert into program_people (program_id, employee_id, role, is_lead)
      select program_id, p_to, role, is_lead from _ho_prog
    on conflict (program_id, employee_id) do update
      set is_lead = program_people.is_lead or excluded.is_lead,
          role = coalesce(program_people.role, excluded.role);
    delete from program_people pp using _ho_prog h where pp.program_id = h.program_id and pp.employee_id = p_from;
    select count(*) into v_n from _ho_prog;
    v_res := v_res || jsonb_build_object('programs', v_n); v_total := v_total + v_n;
  end if;

  if 'events' = any(v_parts) then
    create temp table if not exists _ho_events (event_id uuid) on commit drop;
    truncate _ho_events;
    insert into _ho_events
      select ep.event_id from calendar_event_people ep join calendar_events e on e.id = ep.event_id
       where ep.employee_id = p_from and coalesce(e.ends_at, e.starts_at) >= now() - interval '1 day';
    insert into calendar_event_people (event_id, employee_id) select event_id, p_to from _ho_events on conflict do nothing;
    delete from calendar_event_people ep using _ho_events h where ep.event_id = h.event_id and ep.employee_id = p_from;
    select count(*) into v_n from _ho_events;
    v_res := v_res || jsonb_build_object('events', v_n); v_total := v_total + v_n;
  end if;

  if 'travel' = any(v_parts) then
    with moved as (
      update requests set assigner_id = p_to
       where kind = 'travel' and assigner_id = p_from and status in ('draft', 'submitted', 'needs_revision')
      returning id, number, title, status
    ), logged as (
      insert into request_events (request_id, actor, action, note)
      select id, v_me, 'note', 'Serah terima: penugas diganti dari ' || v_from.full_name || ' ke ' || v_to.full_name || '.'
        from moved
      returning 1
    ), notified as (
      insert into notifications (employee_id, kind, request_id, title, actor_id)
      select p_to, 'request', id, coalesce(number || ' · ', '') || 'Menunggu persetujuan Anda sebagai penugas: ' || title, v_me
        from moved where status = 'submitted' and p_to <> v_me
      returning 1
    )
    select count(*) into v_n from moved;
    v_res := v_res || jsonb_build_object('travel', v_n); v_total := v_total + v_n;
  end if;

  insert into audit_log (table_name, row_id, action, old_data, new_data, actor)
  values ('employees', p_from::text, 'employee_handover',
          jsonb_build_object('from', p_from, 'from_name', v_from.full_name),
          jsonb_build_object('to', p_to, 'to_name', v_to.full_name, 'moved', v_res), v_me);

  if v_total > 0 and p_to <> v_me then
    perform notify_people(array[p_to], 'delegation',
      'Serah terima dari ' || v_from.full_name || ': ' || v_total || ' pekerjaan kini atas nama Anda',
      '/tanggung-jawab?orang=' || p_to);
  end if;
  return v_res;
end $$;

revoke execute on function handover_work(uuid, uuid, text[]) from public, anon;
grant execute on function handover_work(uuid, uuid, text[]) to authenticated;

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Karyawan NONAKTIF yang masih memegang pekerjaan terbuka (kandidat serah terima di Admin > Karyawan).
select e.full_name as karyawan, e.left_at as keluar,
  (select count(distinct tp.task_id) from task_people tp join tasks t on t.id = tp.task_id
    where tp.employee_id = e.id and t.status <> 'done') as tugas,
  (select count(*) from sales_leads l where l.sales_id = e.id and l.stage not in ('lost', 'feedback')) as lead,
  (select count(*) from aqua_projects p where p.pic_id = e.id and p.stage not in ('completed', 'cancelled')) as proyek,
  (select count(*) from kpi_items k where k.pic_type = 'person' and k.pic_id = e.id and not k.is_done) as kpi,
  (select count(*) from program_milestones m where m.pic_id = e.id and m.done_at is null) as milestone,
  (select count(*) from program_people pp join programs g on g.id = pp.program_id
    where pp.employee_id = e.id and g.status not in ('done', 'cancelled')) as program,
  (select count(*) from requests r where r.kind = 'travel' and r.assigner_id = e.id
    and r.status in ('draft', 'submitted', 'needs_revision')) as dinas
from employees e
where not e.is_active
order by e.full_name;
