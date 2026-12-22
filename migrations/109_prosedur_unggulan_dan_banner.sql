-- =====================================================================
-- 109 - Overhaul Prosedur (Ringkasan, Unggulan, Wajib Baca) & Banner Beranda
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Tidak menghapus atau mengubah data SOP lama. Aman dijalankan ulang.
-- =====================================================================
-- Apa yang berubah:
-- 1. Helper can_manage_procedures(): Admin, CEO, dan tim Corporate Affairs (CA)
--    boleh mengelola Prosedur/SOP, melihat pantauan baca, dan mengatur Banner Beranda.
-- 2. Tabel procedures ditambah kolom opsional:
--    - summary      : kotak "Ringkasan 30 Detik (TL;DR)" di atas artikel
--    - is_pinned    : SOP Unggulan (disematkan di atas daftar)
--    - is_mandatory : SOP Wajib Dibaca karyawan (muncul di pengingat & pantauan)
--    - revision     : nomor versi baca (naik jika pengelola meminta baca ulang)
-- 3. Tabel procedure_reads + RPC mark_procedure_read(): mencatat konfirmasi
--    "Saya sudah baca & paham" per karyawan & versi SOP.
-- 4. Tabel home_banner (1 baris pengaturan): isi & tampilan banner ajakan di Beranda.

-- ---------- 1. Hak kelola Prosedur & Banner (Admin, CEO, Corporate Affairs) ----------
create or replace function can_manage_procedures() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_admin_or_ceo() or my_dept() = 'CA', false)
$$;

-- Perbarui policy tulis procedures agar CEO dan CA juga bisa mengelola SOP.
drop policy if exists read_procedures on procedures;
create policy read_procedures on procedures for select
  using ((select me()) is not null);

drop policy if exists admin_procedures on procedures;
drop policy if exists manage_procedures on procedures;
create policy manage_procedures on procedures for all
  using ((select can_manage_procedures()))
  with check ((select can_manage_procedures()));

-- ---------- 2. Kolom baru di procedures ----------
alter table procedures
  add column if not exists summary text not null default '',
  add column if not exists is_pinned boolean not null default false,
  add column if not exists is_mandatory boolean not null default false,
  add column if not exists revision int not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'procedures_revision_positive'
  ) then
    alter table procedures
      add constraint procedures_revision_positive check (revision >= 1);
  end if;
end $$;

-- ---------- 3. Catatan "Saya sudah baca & paham" ----------
create table if not exists procedure_reads (
  procedure_id uuid not null references procedures(id) on delete cascade,
  employee_id  uuid not null references employees(id) on delete cascade default me(),
  revision     int  not null default 1 check (revision >= 1),
  read_at      timestamptz not null default now(),
  primary key (procedure_id, employee_id)
);

create index if not exists idx_procedure_reads_employee on procedure_reads (employee_id);
create index if not exists idx_procedure_reads_procedure on procedure_reads (procedure_id);

alter table procedure_reads enable row level security;

drop policy if exists read_procedure_reads on procedure_reads;
create policy read_procedure_reads on procedure_reads for select using (
  employee_id = (select me()) or (select can_manage_procedures())
);

drop policy if exists write_procedure_reads on procedure_reads;
create policy write_procedure_reads on procedure_reads for all
  using (employee_id = (select me()))
  with check (employee_id = (select me()));

-- RPC konfirmasi baca agar nomor revision selalu diambil dari versi terbaru prosedur di database.
create or replace function mark_procedure_read(p_procedure_id uuid) returns procedure_reads
language plpgsql security invoker set search_path = public as $$
declare
  v_me uuid := me();
  v_rev int;
  v_row procedure_reads;
begin
  if v_me is null then
    raise exception 'Anda belum masuk sebagai karyawan aktif.' using errcode = '42501';
  end if;

  select revision into v_rev from procedures where id = p_procedure_id;
  if v_rev is null then
    raise exception 'Prosedur tidak ditemukan.' using errcode = 'P0002';
  end if;

  insert into procedure_reads (procedure_id, employee_id, revision, read_at)
  values (p_procedure_id, v_me, v_rev, now())
  on conflict (procedure_id, employee_id)
  do update set revision = excluded.revision, read_at = excluded.read_at
  returning * into v_row;

  return v_row;
end $$;

grant execute on function mark_procedure_read(uuid) to authenticated;

-- ---------- 4. Pengaturan Banner Beranda (1 baris) ----------
create table if not exists home_banner (
  id         boolean primary key default true check (id = true),
  is_active  boolean not null default true,
  badge      text    not null default 'Panduan Kerja',
  title      text    not null default 'SOP & Panduan Kerja Crustea Kini Lebih Ringkas!',
  message    text    not null default 'Tampilan Prosedur sudah diperbarui agar lebih mudah dibaca di HP maupun laptop. Yuk cek SOP penting departemenmu sekarang.',
  cta_label  text    not null default 'Buka Prosedur',
  cta_href   text    not null default '/prosedur',
  theme      text    not null default 'brand' check (theme in ('brand', 'lime', 'amber')),
  updated_at timestamptz not null default now(),
  updated_by uuid references employees(id) on delete set null
);

alter table home_banner enable row level security;

drop policy if exists read_home_banner on home_banner;
create policy read_home_banner on home_banner for select
  using ((select me()) is not null);

drop policy if exists manage_home_banner on home_banner;
create policy manage_home_banner on home_banner for all
  using ((select can_manage_procedures()))
  with check ((select can_manage_procedures()));

create or replace function touch_home_banner() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(me(), new.updated_by);
  return new;
end $$;

drop trigger if exists trg_home_banner_touch on home_banner;
create trigger trg_home_banner_touch
before insert or update on home_banner
for each row execute function touch_home_banner();

create or replace function audit_home_banner_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (table_name, row_id, action, old_data, new_data, actor)
  values (
    'home_banner',
    'default',
    'home_banner_' || lower(tg_op),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end,
    me()
  );
  return null;
end $$;

drop trigger if exists trg_home_banner_audit on home_banner;
create trigger trg_home_banner_audit
after insert or update or delete on home_banner
for each row execute function audit_home_banner_change();

-- Isi awal banner agar langsung siap dipakai setelah migrasi dijalankan.
insert into home_banner (id) values (true) on conflict (id) do nothing;

-- ---------- Verifikasi ringan ----------
select
  (select count(*) from procedures) as total_prosedur,
  (select count(*) from procedures where is_pinned) as jumlah_unggulan,
  (select count(*) from procedures where is_mandatory) as jumlah_wajib,
  (select is_active from home_banner where id = true) as banner_aktif;
