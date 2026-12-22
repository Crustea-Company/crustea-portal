-- =====================================================================
-- 116 - Workstream Resmi per Departemen (Pengelompokan Tugas ala Trello)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 115. Aman dijalankan ulang, tidak menghapus
-- atau mengubah data tugas lama.
-- =====================================================================
-- Apa yang ditambahkan:
-- 1. Tabel `public.task_workstreams`: daftar workstream/kategori berwarna
--    per departemen (mengikuti kategori warna Trello TechOps untuk TO,
--    serta daftar awal yang rapi untuk CA, FA, BDS, DM, AQ, MGT).
-- 2. Hak akses RLS: semua karyawan aktif dapat membaca; Admin, CEO, dan
--    Head departemen (untuk departemennya sendiri) dapat mengelola.
-- 3. Fungsi `save_task_workstream(...)` (security invoker): menambah atau
--    mengubah workstream, serta otomatis menyelaraskan `tasks.workstream`
--    di departemen tersebut bila nama workstream diganti.
-- 4. Pembaruan `bulk_update_tasks(...)` (salinan 098 + dukungan `workstream`)
--    agar ubah massal ("Pilih banyak") dapat memindahkan banyak tugas ke
--    suatu workstream sekaligus.

-- ---------- 1. Tabel task_workstreams ----------
create table if not exists public.task_workstreams (
  id          uuid primary key default gen_random_uuid(),
  dept_code   text not null references public.departments(code) on delete cascade,
  name        text not null check (length(trim(name)) > 0 and length(name) <= 100),
  color       text not null default 'slate' check (
    color in ('green', 'blue', 'red', 'purple', 'yellow', 'pink', 'orange', 'teal', 'slate')
  ),
  description text check (description is null or length(description) <= 300),
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_by  uuid references public.employees(id) on delete set null default public.me(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists task_workstreams_dept_name_uidx
  on public.task_workstreams (dept_code, lower(trim(name)));

create index if not exists task_workstreams_dept_sort_idx
  on public.task_workstreams (dept_code, is_active, sort_order, name);

create index if not exists tasks_dept_workstream_idx
  on public.tasks (dept_code, workstream) where workstream is not null;

-- ---------- 2. Row Level Security (RLS) ----------
alter table public.task_workstreams enable row level security;

drop policy if exists read_task_workstreams on public.task_workstreams;
create policy read_task_workstreams on public.task_workstreams for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists insert_task_workstreams on public.task_workstreams;
create policy insert_task_workstreams on public.task_workstreams for insert
  to authenticated
  with check (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
  );

drop policy if exists update_task_workstreams on public.task_workstreams;
create policy update_task_workstreams on public.task_workstreams for update
  to authenticated
  using (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
  )
  with check (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
  );

drop policy if exists delete_task_workstreams on public.task_workstreams;
create policy delete_task_workstreams on public.task_workstreams for delete
  to authenticated
  using (
    (select public.my_role()) in ('admin', 'ceo')
    or ((select public.my_role()) = 'head' and dept_code = (select public.my_dept()))
  );

-- ---------- 3. RPC save_task_workstream (security invoker) ----------
create or replace function public.save_task_workstream(
  p_id          uuid,
  p_dept_code   text,
  p_name        text,
  p_color       text default 'slate',
  p_description text default null,
  p_sort_order  int default 0,
  p_is_active   boolean default true,
  p_sync_tasks  boolean default true
) returns public.task_workstreams
language plpgsql security invoker set search_path = public as $$
declare
  v_name   text := trim(coalesce(p_name, ''));
  v_desc   text := nullif(trim(coalesce(p_description, '')), '');
  v_color  text := coalesce(nullif(trim(p_color), ''), 'slate');
  v_old    public.task_workstreams;
  v_saved  public.task_workstreams;
begin
  if me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if v_name = '' then raise exception 'Nama workstream wajib diisi.'; end if;

  if p_id is null then
    insert into public.task_workstreams (dept_code, name, color, description, sort_order, is_active)
    values (p_dept_code, v_name, v_color, v_desc, coalesce(p_sort_order, 0), coalesce(p_is_active, true))
    returning * into v_saved;
  else
    select * into v_old from public.task_workstreams where id = p_id;
    if not found then raise exception 'Workstream tidak ditemukan.'; end if;

    update public.task_workstreams set
      name        = v_name,
      color       = v_color,
      description = v_desc,
      sort_order  = coalesce(p_sort_order, sort_order),
      is_active   = coalesce(p_is_active, is_active),
      updated_at  = now()
    where id = p_id
    returning * into v_saved;

    if not found then
      raise exception 'Anda tidak berhak mengubah workstream ini.' using errcode = '42501';
    end if;

    -- Bila nama berubah dan p_sync_tasks = true, selaraskan teks workstream pada tugas departemen ini.
    if p_sync_tasks and lower(trim(v_old.name)) is distinct from lower(v_name) then
      update public.tasks
         set workstream = v_name
       where dept_code = v_old.dept_code
         and workstream is not null
         and lower(trim(workstream)) = lower(trim(v_old.name));
    elsif p_sync_tasks and v_old.name is distinct from v_name then
      update public.tasks
         set workstream = v_name
       where dept_code = v_old.dept_code
         and workstream is not null
         and lower(trim(workstream)) = lower(trim(v_old.name));
    end if;
  end if;

  return v_saved;
end $$;

revoke execute on function public.save_task_workstream(uuid, text, text, text, text, int, boolean, boolean) from public, anon;
grant execute on function public.save_task_workstream(uuid, text, text, text, text, int, boolean, boolean) to authenticated;

-- ---------- 4. Perbarui bulk_update_tasks (salinan 098 + dukungan workstream) ----------
create or replace function public.bulk_update_tasks(p_ids uuid[], p_fields jsonb, p_add_pic uuid) returns setof uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_changed uuid[] := '{}';
  v_fields  jsonb := coalesce(p_fields, '{}');
begin
  if me() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) > 500 then
    raise exception 'Terlalu banyak tugas sekaligus (maks. 500).';
  end if;

  if v_fields <> '{}'::jsonb then
    with u as (
      update tasks set
        status      = case when v_fields ? 'status' then (v_fields->>'status')::task_status else status end,
        sprint_id   = case when v_fields ? 'sprint_id' then (v_fields->>'sprint_id')::int else sprint_id end,
        deadline    = case when v_fields ? 'deadline' then (v_fields->>'deadline')::date else deadline end,
        is_priority = case when v_fields ? 'is_priority' then (v_fields->>'is_priority')::boolean else is_priority end,
        kpi_item_id = case when v_fields ? 'kpi_item_id' then nullif(v_fields->>'kpi_item_id', '')::int else kpi_item_id end,
        workstream  = case when v_fields ? 'workstream' then nullif(trim(coalesce(v_fields->>'workstream', '')), '') else workstream end
      where id = any(p_ids)
      returning id
    )
    select coalesce(array_agg(id), '{}') into v_changed from u;
  end if;

  if p_add_pic is not null then
    v_changed := v_changed || array(select delegate_tasks(p_ids, p_add_pic));
  end if;

  return query select distinct x from unnest(v_changed) x;
end $$;

revoke execute on function public.bulk_update_tasks(uuid[], jsonb, uuid) from public, anon;
grant execute on function public.bulk_update_tasks(uuid[], jsonb, uuid) to authenticated;

-- ---------- 5. Data awal workstream per departemen (idempoten) ----------
insert into public.task_workstreams (dept_code, name, color, description, sort_order)
select v.dept_code, v.name, v.color, v.description, v.sort_order
from (
  values
    -- TO (TechOps) — mengikuti warna kategori Trello "Crustea Technology"
    ('TO',  'Deployment & Teknologi',   'green',  'Deployment perangkat, instalasi, maintenance, perbaikan, stok & SOP teknis', 10),
    ('TO',  'Survey Lapangan',          'yellow', 'Survei tambak, pengecekan lokasi, dan asesmen PLTS/perangkat eksisting',    20),
    ('TO',  'Pengadaan & TOR',          'red',    'Penyusunan/revisi TOR, spesifikasi vendor, dan pelacakan pengadaan tech',   30),
    ('TO',  'Knowledge & Data',         'purple', 'Sharing knowledge, kalkulasi teknis, dan pengumpulan data budidaya',        40),
    ('TO',  'Digital & Sistem Crustea', 'blue',   'Website, aplikasi mobile, IoT/PUSR/Shelly, Grafana, Crustea Tracer & SCM',  50),
    ('TO',  'Logistik',                 'pink',   'Penyiapan, pengepakan, pengiriman unit/VFD, dan serah terima alat',         60),
    ('TO',  'Orderan Teknologi',        'orange', 'Pelacakan orderan teknologi lunas/DP dari pelanggan & program',             70),
    ('TO',  'Request & Evaluasi',       'slate',  'Permintaan lintas divisi yang menunggu evaluasi atau persetujuan teknis',   80),

    -- CA (Corporate Affairs — Legal & HR)
    ('CA',  'Kontrak & Legal',          'blue',   'MoU, PKS, NDA, akta perusahaan, dan koordinasi notaris',                    10),
    ('CA',  'Perizinan & Kepatuhan',    'red',    'OSS-RBA, LKPM, pendaftaran HKI/DJKI, dan pelaporan BO',                     20),
    ('CA',  'HR & Rekrutmen',           'green',  'PKWT/PKWTT, rekrutmen, onboarding, magang, dan evaluasi kinerja',           30),
    ('CA',  'Tata Kelola & SOP',        'purple', 'Penyusunan/revisi SOP, Peraturan Perusahaan, dan kebijakan internal',       40),
    ('CA',  'Data Room & Korporasi',    'yellow', 'Data room investor, RUPST, laporan tahunan, dan arsip korporasi',           50),

    -- FA (Finance & Accounting)
    ('FA',  'Pembayaran & Reimburse',   'green',  'Review pengajuan keuangan, reimburse, dan pencairan dana',                  10),
    ('FA',  'Pembukuan & Pajak',        'blue',   'Jurnal transaksi, rekonsiliasi kas/bank, pajak, dan laporan keuangan',      20),
    ('FA',  'Penagihan & Piutang',      'yellow', 'Invoice penjualan, pemantauan DP/pelunasan, dan pencatatan pendapatan',     30),
    ('FA',  'Anggaran & Proyeksi',      'purple', 'Review RAB proyek, proyeksi keuangan, dan pengendalian anggaran',           40),
    ('FA',  'Pengadaan & Aset',         'orange', 'Verifikasi vendor, pencatatan aset/stok, dan verifikasi klaim komisi',      50),

    -- BDS (Business Development & Sales)
    ('BDS', 'Penjualan & Pipeline',     'green',  'Prospek, penawaran harga (quotation), negosiasi, dan closing penjualan',    10),
    ('BDS', 'Kemitraan & B2B',          'blue',   'Kerja sama mitra, koperasi, universitas, pemerintah, dan korporasi',        20),
    ('BDS', 'Proposal & Hibah',         'purple', 'Penyusunan proposal grant, CSR, dan program pendanaan mitra',               30),
    ('BDS', 'Event & Presentasi',       'yellow', 'Workshop, pameran, pitch deck, dan materi presentasi bisnis',               40),
    ('BDS', 'After-Sales & Pelanggan',  'pink',   'Follow-up pelanggan, kepuasan pengguna, dan retensi',                       50),

    -- DM (Digital Marketing)
    ('DM',  'Konten & Media Sosial',    'green',  'Produksi konten IG, TikTok, LinkedIn, dan kalender publikasi',              10),
    ('DM',  'Desain & Branding',        'blue',   'Desain visual, company profile, brosur, katalog, dan identitas merek',      20),
    ('DM',  'Kampanye & Iklan',         'yellow', 'Kampanye promosi, iklan berbayar, dan perolehan leads digital',             30),
    ('DM',  'Website & SEO',            'purple', 'Artikel website, pembaruan halaman, SEO, dan analitik trafik',              40),
    ('DM',  'Krasty Food & E-Commerce', 'pink',   'Pengelolaan Shopee, promosi, dan ulasan produk Krasty Food',                50),

    -- AQ (Aquaculture)
    ('AQ',  'Budidaya & Pendampingan',  'green',  'Operasional kolam, Aquagrowth, pendampingan petambak, dan CBIB',            10),
    ('AQ',  'Survey & Kelayakan',       'yellow', 'Survei lokasi tambak, studi kelayakan teknis, dan penyusunan RAB',          20),
    ('AQ',  'Pelaporan & Data Panen',   'blue',   'Laporan bulanan proyek, data kualitas air, FCR/SR, dan hasil panen',        30),
    ('AQ',  'Riset & Pelatihan',        'purple', 'Uji coba budidaya, Mini RAS, workshop, dan capacity building',              40),
    ('AQ',  'Koordinasi Mitra & Investor', 'orange', 'Komunikasi pemilik kolam, mitra lapangan, dan laporan ke investor',      50),

    -- MGT (Management)
    ('MGT', 'Strategi & Prioritas',     'purple', 'Arah strategis perusahaan, target kuartal, dan prioritas program',          10),
    ('MGT', 'Investor & Fundraising',   'blue',   'Komunikasi investor, fundraising, cap table, dan review data room',         20),
    ('MGT', 'Operasional & Review Tim', 'green',  'Koordinasi lintas departemen, review kinerja, dan persetujuan pimpinan',    30),
    ('MGT', 'Kemitraan Strategis',      'yellow', 'Kolaborasi strategis tingkat pimpinan dengan lembaga/mitra utama',          40)
) as v(dept_code, name, color, description, sort_order)
where exists (select 1 from public.departments d where d.code = v.dept_code)
on conflict (dept_code, lower(trim(name))) do nothing;

-- ---------- Pemeriksaan (hanya membaca): jumlah workstream awal per departemen ----------
select dept_code, count(*) as jumlah_workstream
  from public.task_workstreams
 where is_active = true
 group by dept_code
 order by dept_code;
