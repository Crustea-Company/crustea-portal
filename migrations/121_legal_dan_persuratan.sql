-- =====================================================================
-- 121 - Modul Legal & Persuratan (Penomoran Surat & Tracker Dokumen Legal)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 120. Tidak menghapus atau mengubah data lama.
-- =====================================================================
-- Apa yang ditambahkan:
-- 1. Helper `can_manage_legal_docs()`: Admin, CEO, Kepala Departemen (Head),
--    dan tim Corporate Affairs (CA) boleh mengelola seluruh data Penomoran Surat,
--    Tracker Dokumen Legal, serta sinkronisasi dua arah ke Google Sheets.
-- 2. Tabel `letter_numbers`: katalog penomoran surat keluar (sinkron 2 arah
--    dengan Google Sheets "Database Nomor Surat" tab "Database Nomor Surat").
-- 3. Tabel `legal_documents`: tracker dokumen legal & ketenagakerjaan (PKWT,
--    PKWTT, NDA, PKS, MOU, BAST, SPK, dll.) yang sinkron 2 arah dengan
--    Google Sheets "Crustea Legal Document Tracker | 2026" tab "Updated Tracker".

-- ---------- 1. Helper hak kelola Legal & Persuratan ----------
create or replace function public.can_manage_legal_docs() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select
    public.me() is not null
    and (
      public.my_role() in ('admin', 'ceo', 'head')
      or public.my_dept() = 'CA'
    )
$$;
revoke execute on function public.can_manage_legal_docs() from public, anon;
grant execute on function public.can_manage_legal_docs() to authenticated, service_role;

-- ---------- 2. Tabel `letter_numbers` (Penomoran Surat) ----------
create table if not exists public.letter_numbers (
  id                    uuid primary key default gen_random_uuid(),
  seq_year              integer not null check (seq_year between 2020 and 2100),
  seq_no                integer not null check (seq_no > 0),
  letter_number         text not null check (length(trim(letter_number)) > 0 and length(letter_number) <= 100),
  letter_type           text not null check (length(trim(letter_type)) > 0 and length(letter_type) <= 120),
  type_code             text not null check (length(trim(type_code)) > 0 and length(type_code) <= 20),
  letter_date           date not null,
  requester_name        text not null check (length(trim(requester_name)) > 0 and length(requester_name) <= 120),
  requester_employee_id uuid references public.employees(id) on delete set null,
  subject               text check (subject is null or length(subject) <= 500),
  attachment_label      text check (attachment_label is null or length(attachment_label) <= 300),
  attachment_url        text check (attachment_url is null or attachment_url ~* '^https?://'),
  drive_file_id         text check (drive_file_id is null or length(drive_file_id) <= 128),
  notes                 text check (notes is null or length(notes) <= 2000),
  sheet_row             integer check (sheet_row is null or sheet_row >= 2),
  synced_at             timestamptz,
  created_by            uuid references public.employees(id) on delete set null default public.me(),
  updated_by            uuid references public.employees(id) on delete set null default public.me(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint uq_letter_numbers_year_seq unique (seq_year, seq_no)
);

create index if not exists idx_letter_numbers_year_seq
  on public.letter_numbers (seq_year desc, seq_no desc);
create index if not exists idx_letter_numbers_date
  on public.letter_numbers (letter_date desc);
create index if not exists idx_letter_numbers_type
  on public.letter_numbers (letter_type);
create index if not exists idx_letter_numbers_sheet_row
  on public.letter_numbers (sheet_row) where sheet_row is not null;

alter table public.letter_numbers enable row level security;

drop policy if exists letter_numbers_select on public.letter_numbers;
create policy letter_numbers_select on public.letter_numbers for select
  to authenticated
  using ((select public.me()) is not null);

-- Semua karyawan aktif boleh meminta nomor surat baru.
drop policy if exists letter_numbers_insert on public.letter_numbers;
create policy letter_numbers_insert on public.letter_numbers for insert
  to authenticated
  with check ((select public.me()) is not null);

-- Pengelola Legal/CA boleh ubah semua; pembuat surat boleh melengkapi suratnya sendiri.
drop policy if exists letter_numbers_update on public.letter_numbers;
create policy letter_numbers_update on public.letter_numbers for update
  to authenticated
  using (
    (select public.can_manage_legal_docs())
    or created_by = (select public.me())
  )
  with check (
    (select public.can_manage_legal_docs())
    or created_by = (select public.me())
  );

drop policy if exists letter_numbers_delete on public.letter_numbers;
create policy letter_numbers_delete on public.letter_numbers for delete
  to authenticated
  using ((select public.can_manage_legal_docs()));

-- ---------- 3. Tabel `legal_documents` (Tracker Dokumen Legal) ----------
create table if not exists public.legal_documents (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (length(trim(title)) > 0 and length(title) <= 300),
  category         text not null check (length(trim(category)) > 0 and length(category) <= 80),
  doc_scope        text not null default 'legal' check (doc_scope in ('hr', 'legal')),
  parties          text not null check (length(trim(parties)) > 0 and length(parties) <= 300),
  employee_id      uuid references public.employees(id) on delete set null,
  letter_number_id uuid references public.letter_numbers(id) on delete set null,
  start_date       date,
  start_date_note  text check (start_date_note is null or length(start_date_note) <= 120),
  end_date         date,
  duration_months  integer check (duration_months is null or (duration_months > 0 and duration_months <= 600)),
  stage            text not null default 'Draf' check (stage in ('Draf', 'Review', 'Efektif', 'Dibatalkan')),
  signature_status text not null default 'Belum' check (signature_status in ('Belum', 'Crustea', 'Mitra', 'Kedua Pihak')),
  document_url     text check (document_url is null or document_url ~* '^https?://'),
  drive_file_id    text check (drive_file_id is null or length(drive_file_id) <= 128),
  notes            text check (notes is null or length(notes) <= 2000),
  sheet_row        integer check (sheet_row is null or sheet_row >= 2),
  synced_at        timestamptz,
  created_by       uuid references public.employees(id) on delete set null default public.me(),
  updated_by       uuid references public.employees(id) on delete set null default public.me(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists idx_legal_documents_end_date
  on public.legal_documents (end_date asc nulls last, created_at desc);
create index if not exists idx_legal_documents_category
  on public.legal_documents (category);
create index if not exists idx_legal_documents_scope
  on public.legal_documents (doc_scope);
create index if not exists idx_legal_documents_stage
  on public.legal_documents (stage);
create index if not exists idx_legal_documents_sheet_row
  on public.legal_documents (sheet_row) where sheet_row is not null;
create index if not exists idx_legal_documents_letter_number
  on public.legal_documents (letter_number_id) where letter_number_id is not null;

alter table public.legal_documents enable row level security;

drop policy if exists legal_documents_select on public.legal_documents;
create policy legal_documents_select on public.legal_documents for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists legal_documents_insert on public.legal_documents;
create policy legal_documents_insert on public.legal_documents for insert
  to authenticated
  with check ((select public.can_manage_legal_docs()));

drop policy if exists legal_documents_update on public.legal_documents;
create policy legal_documents_update on public.legal_documents for update
  to authenticated
  using ((select public.can_manage_legal_docs()))
  with check ((select public.can_manage_legal_docs()));

drop policy if exists legal_documents_delete on public.legal_documents;
create policy legal_documents_delete on public.legal_documents for delete
  to authenticated
  using ((select public.can_manage_legal_docs()));

-- ---------- Verifikasi ringan setelah migrasi ----------
select
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'letter_numbers') as tabel_letter_numbers,
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'legal_documents') as tabel_legal_documents;
