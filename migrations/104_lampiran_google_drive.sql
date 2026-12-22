-- 104: Penyimpanan lampiran ke Google Drive perusahaan (Tahap 1 — Pondasi).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Tidak menghapus atau mengubah data lama. Aman dijalankan ulang.
--
-- Apa yang ditambahkan:
-- 1. drive_connection   : 1 baris koneksi akun Gmail pusat perusahaan (refresh token terenkripsi).
--                         RLS aktif tanpa policy klien = HANYA server aplikasi (SUPABASE_SECRET_KEY) yang bisa membaca/menulis.
-- 2. drive_uploads      : katalog semua file yang diunggah ke Google Drive oleh 6 modul
--                         (Pengajuan, Pengiriman, Project Management, Log Kerja, Aset, KPI).
--                         Menjaga privasi file (dibuka lewat portal dengan cek RLS) dan pembersihan file batal simpan.
-- 3. request_files      : tambah kolom opsional drive_upload_id agar Pengajuan tetap 100% kompatibel dengan data lama.
-- 4. module_attachments : tabel lampiran multi-file + link untuk 5 modul selain Pengajuan.

-- ---------- 1. Koneksi akun Google Drive perusahaan (khusus server) ----------
create table if not exists drive_connection (
  id                      boolean primary key default true check (id = true),
  account_email           text not null,
  account_name            text,
  encrypted_refresh_token text not null,
  root_folder_id          text,
  folder_cache            jsonb not null default '{}'::jsonb,
  quota_limit_bytes       bigint,
  quota_usage_bytes       bigint,
  quota_checked_at        timestamptz,
  connected_by            uuid references employees(id) on delete set null,
  connected_at            timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

alter table drive_connection enable row level security;
-- Sengaja tidak membuat policy apa pun di drive_connection:
-- browser/authenticated/anon tidak pernah bisa membaca atau mengubah token Google Drive.

-- ---------- 2. Katalog file Google Drive (lintas 6 modul) ----------
create table if not exists drive_uploads (
  id            uuid primary key default gen_random_uuid(),
  drive_file_id text not null unique,
  folder_path   text not null,
  name          text not null,
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes > 0),
  module        text not null check (
    module in ('request', 'shipment', 'project_journal', 'project_report', 'work_log', 'asset', 'kpi')
  ),
  purpose       text not null default 'proof',
  record_id     uuid,
  uploaded_by   uuid not null references employees(id) default me(),
  status        text not null default 'pending' check (status in ('pending', 'attached', 'trashed')),
  created_at    timestamptz not null default now(),
  trashed_at    timestamptz
);

create index if not exists idx_drive_uploads_module_record on drive_uploads (module, record_id)
  where record_id is not null;
create index if not exists idx_drive_uploads_pending on drive_uploads (created_at)
  where status = 'pending';
create index if not exists idx_drive_uploads_uploaded_by on drive_uploads (uploaded_by);

alter table drive_uploads enable row level security;

-- Aturan baca file Google Drive (dipakai oleh endpoint /api/drive/file/[id]):
-- - status = 'trashed' tidak pernah bisa dibuka lagi.
-- - status = 'pending' hanya bisa dilihat oleh pengunggahnya sendiri (preview di form sebelum simpan).
-- - status = 'attached':
--     * request  : hanya jika pengguna boleh melihat baris pengajuan di request_files (otomatis ikut RLS requests).
--     * shipment : semua karyawan aktif boleh lihat serah terima; khusus purpose = 'nota' HANYA pengelola ongkir.
--     * modul lain (project_journal, project_report, work_log, asset, kpi): karyawan aktif saja
--       (halaman publik /investor tidak punya sesi login sehingga 100% tertutup).
drop policy if exists read_drive_uploads on drive_uploads;
create policy read_drive_uploads on drive_uploads for select using (
  (select me()) is not null
  and status <> 'trashed'
  and (
    (status = 'pending' and uploaded_by = (select me()))
    or (
      status = 'attached'
      and (
        (module = 'request' and (
          exists (select 1 from requests r where r.id = drive_uploads.record_id)
          or uploaded_by = (select me())
        ))
        or (module = 'shipment' and (
          purpose <> 'nota' or (select can_manage_shipments())
        ))
        or module in ('project_journal', 'project_report', 'work_log', 'asset', 'kpi')
      )
    )
  )
);

-- Insert/update/delete pada drive_uploads dilakukan oleh server aplikasi setelah validasi
-- dan upload/trash ke Google Drive (memakai kunci server agar sinkron dengan file fisik di Drive).

-- ---------- 3. Tautkan request_files (Pengajuan) ke drive_uploads ----------
alter table request_files
  add column if not exists drive_upload_id uuid references drive_uploads(id) on delete set null;

create index if not exists idx_request_files_drive_upload on request_files (drive_upload_id)
  where drive_upload_id is not null;

-- ---------- 4. Tabel lampiran multi-file + link untuk 5 modul lainnya ----------
create table if not exists module_attachments (
  id              uuid primary key default gen_random_uuid(),
  module          text not null check (
    module in ('shipment', 'project_journal', 'project_report', 'work_log', 'asset', 'kpi')
  ),
  record_id       uuid not null,
  purpose         text not null default 'proof',
  kind            text not null check (kind in ('gdrive', 'link')),
  drive_upload_id uuid references drive_uploads(id) on delete set null,
  url             text,
  name            text not null,
  mime_type       text,
  size_bytes      bigint,
  uploaded_by     uuid not null references employees(id) default me(),
  created_at      timestamptz not null default now(),
  check ((kind = 'gdrive' and drive_upload_id is not null) or (kind = 'link' and url ~* '^https?://'))
);

create index if not exists idx_module_attachments_lookup on module_attachments (module, record_id, purpose);
create index if not exists idx_module_attachments_drive on module_attachments (drive_upload_id)
  where drive_upload_id is not null;

-- Maksimal 10 lampiran per jenis per entri.
create or replace function check_module_attachment_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from module_attachments
       where module = new.module and record_id = new.record_id and purpose = new.purpose) >= 10 then
    raise exception 'Maksimal 10 lampiran per bagian.';
  end if;
  return new;
end $$;

drop trigger if exists trg_module_attachment_limit on module_attachments;
create trigger trg_module_attachment_limit
before insert on module_attachments
for each row execute function check_module_attachment_limit();

alter table module_attachments enable row level security;

drop policy if exists read_module_attachments on module_attachments;
create policy read_module_attachments on module_attachments for select using (
  (select me()) is not null
  and (module <> 'shipment' or purpose <> 'nota' or (select can_manage_shipments()))
);

drop policy if exists insert_module_attachments on module_attachments;
create policy insert_module_attachments on module_attachments for insert with check (
  uploaded_by = (select me())
  and (module <> 'shipment' or purpose <> 'nota' or (select can_manage_shipments()))
  and (
    kind = 'link'
    or exists (
      select 1 from drive_uploads u
       where u.id = drive_upload_id
         and u.uploaded_by = (select me())
         and u.status <> 'trashed'
    )
  )
);

drop policy if exists delete_module_attachments on module_attachments;
create policy delete_module_attachments on module_attachments for delete using (
  (uploaded_by = (select me()) or (select my_role()) = 'admin')
  and (module <> 'shipment' or purpose <> 'nota' or (select can_manage_shipments()))
);

-- ---------- Verifikasi ringan ----------
select
  to_regclass('public.drive_connection')   as tabel_drive_connection,
  to_regclass('public.drive_uploads')      as tabel_drive_uploads,
  to_regclass('public.module_attachments') as tabel_module_attachments;
