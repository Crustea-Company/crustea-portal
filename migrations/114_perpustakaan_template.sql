-- =====================================================================
-- 114 - Perpustakaan Template & Materi Perusahaan (/template)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 113. Tidak menghapus atau mengubah data lama.
-- =====================================================================
-- Apa yang ditambahkan:
-- 1. Helper `can_manage_templates()`: Admin, CEO, Kepala Departemen (Head),
--    tim Corporate Affairs (CA), dan tim Digital Marketing (DM) boleh menambah,
--    mengubah, mem-pin, mengganti status, atau menghapus template/materi.
-- 2. Tabel `company_templates`: katalog terpadu template & materi resmi perusahaan
--    (link Canva/Google Docs/Sheets/Slides, deskripsi, catatan revisi, 9 kategori,
--    4 status, pin Unggulan, dan departemen).
-- 3. Perluasan `drive_uploads` & `module_attachments` untuk modul `'template'`
--    sehingga 1 kartu bisa memuat link eksternal saja, file Google Drive (Word/Excel/PDF/PPT)
--    saja, atau gabungan keduanya sekaligus.

-- ---------- 1. Helper hak kelola Perpustakaan Template & Materi ----------
create or replace function public.can_manage_templates() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select
    public.me() is not null
    and (
      public.my_role() in ('admin', 'ceo', 'head')
      or public.my_dept() in ('CA', 'DM')
    )
$$;
revoke execute on function public.can_manage_templates() from public, anon;
grant execute on function public.can_manage_templates() to authenticated, service_role;

-- ---------- 2. Tabel `company_templates` ----------
create table if not exists public.company_templates (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (length(trim(title)) > 0 and length(title) <= 200),
  category         text not null check (
    category in (
      'template_form',
      'legal_contract',
      'pitch_compro',
      'presentation',
      'catalog_brochure',
      'branding_print',
      'social_poster',
      'report_strategy',
      'other_verify'
    )
  ),
  sub_label        text check (sub_label is null or length(sub_label) <= 100),
  dept_code        text references public.departments(code) on delete set null,
  status           text not null default 'final' check (
    status in ('final', 'in_progress', 'needs_review', 'archived')
  ),
  platform         text check (platform is null or length(platform) <= 60),
  external_url     text check (external_url is null or external_url ~* '^https?://'),
  description      text check (description is null or length(description) <= 2000),
  review_note      text check (review_note is null or length(review_note) <= 2000),
  is_pinned        boolean not null default false,
  last_updated_on  date default (now() at time zone 'Asia/Jakarta')::date,
  updated_by_label text check (updated_by_label is null or length(updated_by_label) <= 120),
  created_by       uuid references public.employees(id) on delete set null default public.me(),
  updated_by       uuid references public.employees(id) on delete set null default public.me(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists idx_company_templates_list
  on public.company_templates (status, is_pinned desc, last_updated_on desc nulls last, created_at desc);
create index if not exists idx_company_templates_category
  on public.company_templates (category);
create index if not exists idx_company_templates_dept
  on public.company_templates (dept_code) where dept_code is not null;
create index if not exists idx_company_templates_created_by
  on public.company_templates (created_by) where created_by is not null;
create index if not exists idx_company_templates_updated_by
  on public.company_templates (updated_by) where updated_by is not null;

alter table public.company_templates enable row level security;

drop policy if exists company_templates_select on public.company_templates;
create policy company_templates_select on public.company_templates for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists company_templates_insert on public.company_templates;
create policy company_templates_insert on public.company_templates for insert
  to authenticated
  with check ((select public.can_manage_templates()));

drop policy if exists company_templates_update on public.company_templates;
create policy company_templates_update on public.company_templates for update
  to authenticated
  using ((select public.can_manage_templates()))
  with check ((select public.can_manage_templates()));

drop policy if exists company_templates_delete on public.company_templates;
create policy company_templates_delete on public.company_templates for delete
  to authenticated
  using ((select public.can_manage_templates()));

-- ---------- 3. Perluas `drive_uploads` & `module_attachments` untuk modul 'template' ----------
alter table public.drive_uploads drop constraint if exists drive_uploads_module_check;
alter table public.drive_uploads add constraint drive_uploads_module_check
  check (
    module in (
      'request', 'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template'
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
          or module in ('project_journal', 'project_report', 'work_log', 'asset', 'kpi', 'sales_lead', 'template')
        )
      )
    )
  );

alter table public.module_attachments drop constraint if exists module_attachments_module_check;
alter table public.module_attachments add constraint module_attachments_module_check
  check (
    module in (
      'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template'
    )
  );

drop policy if exists insert_module_attachments on public.module_attachments;
create policy insert_module_attachments on public.module_attachments for insert
  to authenticated
  with check (
    uploaded_by = (select public.me())
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
    and (module <> 'sales_lead' or public.can_upload_sales_doc(record_id))
    and (module <> 'template' or (select public.can_manage_templates()))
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
      or (module = 'template' and (select public.can_manage_templates()))
    )
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
  );

-- ---------- Verifikasi ringan ----------
select
  to_regclass('public.company_templates') as tabel_template,
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'company_templates') as rls_aktif;
