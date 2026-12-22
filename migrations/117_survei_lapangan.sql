-- =====================================================================
-- 117 - Modul Survei & Lapangan (Riwayat Lokasi, Baseline Aqua/Tech, & Kalkulator)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 116. Tidak menghapus atau mengubah data lama.
-- =====================================================================
-- Apa yang ditambahkan:
-- 1. Tabel `field_survey_locations`: profil tiap lokasi/tambak yang pernah disurvei
--    (wilayah, koordinat/link Google Maps, status, komoditas utama, serta tautan
--    opsional ke Pelanggan & Proyek).
-- 2. Tabel `field_surveys`: riwayat kunjungan per lokasi, menyimpan Baseline Budidaya
--    (`aqua_baseline`), Baseline Listrik & Teknis (`tech_baseline`), hasil kalkulator
--    Budidaya/PLTS & rekomendasi produk (`calc_result`), serta tindak lanjut.
-- 3. Aturan akses (RLS): seluruh karyawan aktif boleh melihat, menambah, dan mengubah
--    data survei lapangan; penghapusan dibatasi ke pembuat data, Head, CEO, atau Admin.
-- 4. Perluasan `drive_uploads` & `module_attachments` untuk modul `'field_survey'`
--    (folder otomatis `Crustea Portal / Survei Lapangan / Tahun / Bulan`).

-- ---------- 1. Tabel Profil Lokasi / Tambak ----------
create table if not exists public.field_survey_locations (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) > 0 and length(name) <= 200),
  owner_name        text check (owner_name is null or length(owner_name) <= 160),
  owner_phone       text check (owner_phone is null or length(owner_phone) <= 40),
  province          text not null check (length(trim(province)) > 0 and length(province) <= 100),
  regency           text check (regency is null or length(regency) <= 120),
  district_village  text check (district_village is null or length(district_village) <= 160),
  address           text check (address is null or length(address) <= 500),
  latitude          numeric(9, 6) check (latitude is null or (latitude >= -11.5 and latitude <= 6.5)),
  longitude         numeric(9, 6) check (longitude is null or (longitude >= 94.5 and longitude <= 141.5)),
  maps_url          text check (maps_url is null or maps_url ~* '^https?://'),
  status            text not null default 'new_survey' check (
    status in ('new_survey', 'potential', 'follow_up', 'converted', 'inactive')
  ),
  primary_commodity text check (primary_commodity is null or length(primary_commodity) <= 80),
  customer_id       uuid references public.customers(id) on delete set null,
  project_id        uuid references public.aqua_projects(id) on delete set null,
  notes             text check (notes is null or length(notes) <= 3000),
  created_by        uuid references public.employees(id) on delete set null default public.me(),
  updated_by        uuid references public.employees(id) on delete set null default public.me(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_field_survey_locations_province_status
  on public.field_survey_locations (province, status, updated_at desc);
create index if not exists idx_field_survey_locations_customer
  on public.field_survey_locations (customer_id) where customer_id is not null;
create index if not exists idx_field_survey_locations_project
  on public.field_survey_locations (project_id) where project_id is not null;
create index if not exists idx_field_survey_locations_created_by
  on public.field_survey_locations (created_by) where created_by is not null;

alter table public.field_survey_locations enable row level security;

drop policy if exists field_survey_locations_select on public.field_survey_locations;
create policy field_survey_locations_select on public.field_survey_locations for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists field_survey_locations_insert on public.field_survey_locations;
create policy field_survey_locations_insert on public.field_survey_locations for insert
  to authenticated
  with check ((select public.me()) is not null);

drop policy if exists field_survey_locations_update on public.field_survey_locations;
create policy field_survey_locations_update on public.field_survey_locations for update
  to authenticated
  using ((select public.me()) is not null)
  with check ((select public.me()) is not null);

drop policy if exists field_survey_locations_delete on public.field_survey_locations;
create policy field_survey_locations_delete on public.field_survey_locations for delete
  to authenticated
  using (
    (select public.me()) is not null
    and (
      created_by = (select public.me())
      or (select public.my_role()) in ('admin', 'ceo', 'head')
    )
  );

-- ---------- 2. Tabel Riwayat Kunjungan & Baseline Survei ----------
create table if not exists public.field_surveys (
  id                uuid primary key default gen_random_uuid(),
  location_id       uuid not null references public.field_survey_locations(id) on delete cascade,
  survey_date       date not null default current_date,
  surveyor_id       uuid references public.employees(id) on delete set null default public.me(),
  surveyor_names    text check (surveyor_names is null or length(surveyor_names) <= 200),
  purpose           text not null default 'initial_survey' check (
    purpose in ('initial_survey', 'technical_audit', 'follow_up', 'installation_check', 'other')
  ),
  summary           text check (summary is null or length(summary) <= 2000),
  aqua_baseline     jsonb not null default '{}'::jsonb,
  tech_baseline     jsonb not null default '{}'::jsonb,
  calc_result       jsonb not null default '{}'::jsonb,
  follow_up_action  text check (follow_up_action is null or length(follow_up_action) <= 1000),
  created_by        uuid references public.employees(id) on delete set null default public.me(),
  updated_by        uuid references public.employees(id) on delete set null default public.me(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_field_surveys_location_date
  on public.field_surveys (location_id, survey_date desc, created_at desc);
create index if not exists idx_field_surveys_date
  on public.field_surveys (survey_date desc, created_at desc);
create index if not exists idx_field_surveys_surveyor
  on public.field_surveys (surveyor_id) where surveyor_id is not null;

alter table public.field_surveys enable row level security;

drop policy if exists field_surveys_select on public.field_surveys;
create policy field_surveys_select on public.field_surveys for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists field_surveys_insert on public.field_surveys;
create policy field_surveys_insert on public.field_surveys for insert
  to authenticated
  with check ((select public.me()) is not null);

drop policy if exists field_surveys_update on public.field_surveys;
create policy field_surveys_update on public.field_surveys for update
  to authenticated
  using ((select public.me()) is not null)
  with check ((select public.me()) is not null);

drop policy if exists field_surveys_delete on public.field_surveys;
create policy field_surveys_delete on public.field_surveys for delete
  to authenticated
  using (
    (select public.me()) is not null
    and (
      created_by = (select public.me())
      or (select public.my_role()) in ('admin', 'ceo', 'head')
    )
  );

-- ---------- 3. Perluas `drive_uploads` & `module_attachments` untuk 'field_survey' ----------
alter table public.drive_uploads drop constraint if exists drive_uploads_module_check;
alter table public.drive_uploads add constraint drive_uploads_module_check
  check (
    module in (
      'request', 'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template',
      'dm_content', 'field_survey'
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
          or module in (
            'project_journal', 'project_report', 'work_log', 'asset', 'kpi',
            'sales_lead', 'template', 'dm_content', 'field_survey'
          )
        )
      )
    )
  );

alter table public.module_attachments drop constraint if exists module_attachments_module_check;
alter table public.module_attachments add constraint module_attachments_module_check
  check (
    module in (
      'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template',
      'dm_content', 'field_survey'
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
      module <> 'dm_content'
      or (select public.can_manage_dm())
      or exists (
        select 1 from public.dm_content_items c
         where c.id = record_id
           and c.requested_by = (select public.me())
      )
    )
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
      or (module = 'dm_content' and (select public.can_manage_dm()))
    )
    and (module <> 'shipment' or purpose <> 'nota' or (select public.can_manage_shipments()))
  );

-- ---------- Verifikasi ringan ----------
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('field_survey_locations', 'field_surveys')
order by tablename;
