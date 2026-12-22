-- =====================================================================
-- 113 - Penjualan: Upload Dokumen per Tahap Pipeline (Google Drive & Link)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 106 (dan 112). Tidak menghapus atau mengubah data lama.
-- =====================================================================
-- Apa yang ditambahkan:
-- 1. Memperluas `drive_uploads` dan `module_attachments` agar mendukung modul `'sales_lead'`.
-- 2. Helper `can_upload_sales_doc(lead_id)`: hak unggah/tambah dokumen lead hanya untuk
--    Order Owner (`sales_leads.sales_id`), tim BDS/CMO, Finance (`FA`), TechOps (`TO`),
--    Corporate Affairs (`CA`), Admin, dan CEO.
-- 3. Kebijakan RLS:
--    - Lihat  : semua karyawan aktif.
--    - Tambah : sesuai `can_upload_sales_doc(record_id)` di atas.
--    - Hapus  : pengunggahnya sendiri, CMO (Head BDS), CEO, atau Admin (`is_sales_manager()`).

-- ---------- 1. Helper hak unggah dokumen pipeline penjualan ----------
create or replace function public.can_upload_sales_doc(p_lead_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select
    public.me() is not null
    and exists (
      select 1
        from public.sales_leads l
       where l.id = p_lead_id
         and (
           l.sales_id = public.me()
           or public.my_role() in ('admin', 'ceo')
           or public.my_dept() in ('BDS', 'FA', 'TO', 'CA')
         )
    )
$$;
revoke execute on function public.can_upload_sales_doc(uuid) from public, anon;
grant execute on function public.can_upload_sales_doc(uuid) to authenticated, service_role;

-- ---------- 2. Perluas `drive_uploads` untuk modul 'sales_lead' ----------
alter table public.drive_uploads drop constraint if exists drive_uploads_module_check;
alter table public.drive_uploads add constraint drive_uploads_module_check
  check (
    module in (
      'request', 'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead'
    )
  );

drop policy if exists read_drive_uploads on public.drive_uploads;
create policy read_drive_uploads on public.drive_uploads for select
  to authenticated
  using (
    (select public.me()) is not null
    and status <> 'trashed'
    and (
      (status = 'pending' and uploaded_by = (select public.me()))
      or (
        status = 'attached'
        and (
          (module = 'request' and (
            exists (select 1 from public.requests r where r.id = drive_uploads.record_id)
            or uploaded_by = (select public.me())
          ))
          or (module = 'leave' and (
            exists (select 1 from public.leave_requests lr where lr.id = drive_uploads.record_id)
            or uploaded_by = (select public.me())
          ))
          or (module = 'shipment' and (
            purpose <> 'nota' or (select public.can_manage_shipments())
          ))
          or module in ('project_journal', 'project_report', 'work_log', 'asset', 'kpi', 'sales_lead')
        )
      )
    )
  );

-- ---------- 3. Perluas `module_attachments` & RLS tambah/hapus untuk 'sales_lead' ----------
alter table public.module_attachments drop constraint if exists module_attachments_module_check;
alter table public.module_attachments add constraint module_attachments_module_check
  check (
    module in (
      'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead'
    )
  );

drop policy if exists insert_module_attachments on public.module_attachments;
create policy insert_module_attachments on public.module_attachments for insert
  to authenticated
  with check (
    uploaded_by = (select public.me())
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
    and (module <> 'sales_lead' or public.can_upload_sales_doc(record_id))
    and (
      kind = 'link'
      or exists (
        select 1 from public.drive_uploads u
         where u.id = drive_upload_id
           and u.uploaded_by = (select public.me())
           and u.status <> 'trashed'
      )
    )
  );

drop policy if exists delete_module_attachments on public.module_attachments;
create policy delete_module_attachments on public.module_attachments for delete
  to authenticated
  using (
    (
      uploaded_by = (select public.me())
      or (select public.my_role()) = 'admin'
      or (module = 'sales_lead' and (select public.is_sales_manager()))
    )
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
  );

-- ---------- Verifikasi ringan ----------
select
  conname as nama_aturan,
  pg_get_constraintdef(oid) as definisi
from pg_constraint
where conname in ('drive_uploads_module_check', 'module_attachments_module_check')
order by conname;
