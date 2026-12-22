-- =====================================================================
-- 115 - Modul Digital Marketing: Content Planning, Request Konten, & Direktori
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run
-- Jalankan SETELAH migrasi 114. Tidak menghapus atau mengubah data lama.
-- =====================================================================
-- Apa yang ditambahkan:
-- 1. Notifikasi jenis `'dm'` untuk Request Konten / Desain lintas departemen & update status.
-- 2. Helper `can_manage_dm()`: hak kelola penuh untuk tim Digital Marketing (`DM`),
--    CMO (`head` dept `BDS`), CEO, dan Admin.
-- 3. Tabel `dm_content_items`: papan Content Planning terpadu (Media Sosial multi-platform
--    & Artikel Website), lengkap dengan brief/caption/CTA, link desain, link tayang per
--    platform, serta penanda Request Konten dari departemen lain.
-- 4. RPC `submit_dm_content_request(...)`: memungkinkan semua karyawan aktif mengirim
--    Request Konten / Desain langsung ke tahap `idea` (Ide / Brief) dan otomatis
--    memberi notifikasi ke tim Digital Marketing (serta CMO).
-- 5. Tabel `dm_influencers` & `dm_communities`: direktori Influencer & Grup Komunitas
--    petambak (mis. Grup FB).
-- 6. Perluasan `drive_uploads` & `module_attachments` untuk modul `'dm_content'`
--    (folder otomatis `Crustea Portal / Digital Marketing / Tahun / Bulan`).

-- ---------- 1. Notifikasi: tambah jenis 'dm' ----------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'reminder', 'delegation', 'deadline', 'request', 'sla', 'sales', 'asset',
    'aqua', 'feedback', 'comment', 'program', 'delivery', 'event', 'leave',
    'mention', 'dm'
  ));

-- ---------- 2. Helper hak kelola Digital Marketing ----------
create or replace function public.can_manage_dm() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select
    public.me() is not null
    and (
      public.my_role() in ('admin', 'ceo')
      or public.my_dept() = 'DM'
      or (public.my_role() = 'head' and public.my_dept() = 'BDS')
    )
$$;
revoke execute on function public.can_manage_dm() from public, anon;
grant execute on function public.can_manage_dm() to authenticated, service_role;

-- ---------- 3. Tabel Content Planning (Sosmed & Artikel Website) ----------
create table if not exists public.dm_content_items (
  id                uuid primary key default gen_random_uuid(),
  title             text not null check (length(trim(title)) > 0 and length(title) <= 240),
  content_kind      text not null default 'social' check (content_kind in ('social', 'article')),
  pillar            text not null default 'lainnya' check (
    pillar in (
      'actual_activity',
      'edukasi_budidaya',
      'edukasi_alat',
      'edukasi_re',
      'project_crustea',
      'press_release',
      'promo',
      'testimoni',
      'artikel_website',
      'lainnya'
    )
  ),
  platforms         text[] not null default '{}',
  language          text check (language is null or language in ('ID', 'EN', 'ID & EN')),
  status            text not null default 'idea' check (
    status in ('idea', 'in_progress', 'review', 'scheduled', 'published', 'cancelled')
  ),
  publish_date      date,
  pic_content_id    uuid references public.employees(id) on delete set null,
  pic_content_label text check (pic_content_label is null or length(pic_content_label) <= 120),
  pic_design_id     uuid references public.employees(id) on delete set null,
  pic_design_label  text check (pic_design_label is null or length(pic_design_label) <= 120),
  hook              text check (hook is null or length(hook) <= 600),
  key_points        text check (key_points is null or length(key_points) <= 3000),
  caption           text check (caption is null or length(caption) <= 5000),
  cta               text check (cta is null or length(cta) <= 500),
  design_url        text check (design_url is null or design_url ~* '^https?://'),
  published_links   jsonb not null default '{}'::jsonb,
  notes             text check (notes is null or length(notes) <= 3000),
  is_request        boolean not null default false,
  requested_by      uuid references public.employees(id) on delete set null,
  requested_dept    text references public.departments(code) on delete set null,
  created_by        uuid references public.employees(id) on delete set null default public.me(),
  updated_by        uuid references public.employees(id) on delete set null default public.me(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_dm_content_status_date
  on public.dm_content_items (status, publish_date desc nulls last, created_at desc);
create index if not exists idx_dm_content_kind
  on public.dm_content_items (content_kind, status);
create index if not exists idx_dm_content_pic_content
  on public.dm_content_items (pic_content_id) where pic_content_id is not null;
create index if not exists idx_dm_content_pic_design
  on public.dm_content_items (pic_design_id) where pic_design_id is not null;
create index if not exists idx_dm_content_requested_by
  on public.dm_content_items (requested_by) where requested_by is not null;
create index if not exists idx_dm_content_requested_dept
  on public.dm_content_items (requested_dept) where requested_dept is not null;
create index if not exists idx_dm_content_created_by
  on public.dm_content_items (created_by) where created_by is not null;
create index if not exists idx_dm_content_updated_by
  on public.dm_content_items (updated_by) where updated_by is not null;

alter table public.dm_content_items enable row level security;

drop policy if exists dm_content_select on public.dm_content_items;
create policy dm_content_select on public.dm_content_items for select
  to authenticated
  using ((select public.me()) is not null);

drop policy if exists dm_content_insert on public.dm_content_items;
create policy dm_content_insert on public.dm_content_items for insert
  to authenticated
  with check ((select public.can_manage_dm()));

drop policy if exists dm_content_update on public.dm_content_items;
create policy dm_content_update on public.dm_content_items for update
  to authenticated
  using ((select public.can_manage_dm()))
  with check ((select public.can_manage_dm()));

drop policy if exists dm_content_delete on public.dm_content_items;
create policy dm_content_delete on public.dm_content_items for delete
  to authenticated
  using ((select public.can_manage_dm()));

-- ---------- 4. RPC: Kirim Request Konten / Desain dari Divisi Mana Pun ----------
create or replace function public.submit_dm_content_request(
  p_title        text,
  p_content_kind text default 'social',
  p_pillar       text default 'lainnya',
  p_platforms    text[] default '{}',
  p_publish_date date default null,
  p_key_points   text default null,
  p_design_url   text default null,
  p_notes        text default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me          uuid := public.me();
  v_emp         record;
  v_clean_title text := trim(coalesce(p_title, ''));
  v_clean_url   text := nullif(trim(coalesce(p_design_url, '')), '');
  v_id          uuid;
  v_dm_ids      uuid[];
begin
  if v_me is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;
  if length(v_clean_title) = 0 or length(v_clean_title) > 240 then
    raise exception 'Judul request konten wajib diisi (maks. 240 karakter).';
  end if;
  if p_content_kind not in ('social', 'article') then
    raise exception 'Jenis konten tidak valid.';
  end if;
  if v_clean_url is not null and v_clean_url !~* '^https?://' then
    raise exception 'Link referensi harus diawali http:// atau https://';
  end if;

  select id, full_name, dept_code, is_active into v_emp from public.employees where id = v_me;
  if not found or not v_emp.is_active then
    raise exception 'Akun karyawan tidak aktif.';
  end if;

  insert into public.dm_content_items (
    title, content_kind, pillar, platforms, status, publish_date,
    key_points, design_url, notes,
    is_request, requested_by, requested_dept, created_by, updated_by
  )
  values (
    v_clean_title,
    p_content_kind,
    coalesce(nullif(trim(p_pillar), ''), 'lainnya'),
    coalesce(p_platforms, '{}'),
    'idea',
    p_publish_date,
    nullif(trim(coalesce(p_key_points, '')), ''),
    v_clean_url,
    nullif(trim(coalesce(p_notes, '')), ''),
    true,
    v_me,
    v_emp.dept_code,
    v_me,
    v_me
  )
  returning id into v_id;

  -- Kabari tim Digital Marketing & CMO (Head BDS).
  select coalesce(array_agg(id), '{}') into v_dm_ids
    from public.employees
   where is_active
     and (
       dept_code = 'DM'
       or (app_role = 'head' and dept_code = 'BDS')
     );

  perform public.notify_people_as(
    v_dm_ids,
    'dm',
    'Request konten baru dari ' || v_emp.full_name ||
    coalesce(' (' || v_emp.dept_code || ')', '') || ': ' || v_clean_title,
    '/digital-marketing?item=' || v_id::text,
    v_me
  );

  return v_id;
end
$$;
revoke execute on function public.submit_dm_content_request(text, text, text, text[], date, text, text, text) from public, anon;
grant execute on function public.submit_dm_content_request(text, text, text, text[], date, text, text, text) to authenticated;

-- ---------- 5. Tabel Direktori Influencer ----------
create table if not exists public.dm_influencers (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(trim(name)) > 0 and length(name) <= 160),
  platform      text not null default 'Instagram' check (length(trim(platform)) > 0 and length(platform) <= 60),
  niche         text check (niche is null or length(niche) <= 500),
  followers     text check (followers is null or length(followers) <= 60),
  ratecard      text check (ratecard is null or length(ratecard) <= 1500),
  profile_url   text check (profile_url is null or profile_url ~* '^https?://'),
  insight       text check (insight is null or length(insight) <= 1500),
  status        text not null default 'prospect' check (status in ('prospect', 'contacted', 'partnered', 'archived')),
  notes         text check (notes is null or length(notes) <= 1500),
  created_by    uuid references public.employees(id) on delete set null default public.me(),
  updated_by    uuid references public.employees(id) on delete set null default public.me(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_dm_influencers_status on public.dm_influencers (status, name);
create index if not exists idx_dm_influencers_created_by on public.dm_influencers (created_by) where created_by is not null;
create index if not exists idx_dm_influencers_updated_by on public.dm_influencers (updated_by) where updated_by is not null;

alter table public.dm_influencers enable row level security;

drop policy if exists dm_influencers_select on public.dm_influencers;
create policy dm_influencers_select on public.dm_influencers for select
  to authenticated using ((select public.me()) is not null);

drop policy if exists dm_influencers_insert on public.dm_influencers;
create policy dm_influencers_insert on public.dm_influencers for insert
  to authenticated with check ((select public.can_manage_dm()));

drop policy if exists dm_influencers_update on public.dm_influencers;
create policy dm_influencers_update on public.dm_influencers for update
  to authenticated using ((select public.can_manage_dm())) with check ((select public.can_manage_dm()));

drop policy if exists dm_influencers_delete on public.dm_influencers;
create policy dm_influencers_delete on public.dm_influencers for delete
  to authenticated using ((select public.can_manage_dm()));

-- ---------- 6. Tabel Direktori Grup & Komunitas (FB / WA / dll.) ----------
create table if not exists public.dm_communities (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(trim(name)) > 0 and length(name) <= 200),
  platform      text not null default 'Facebook' check (length(trim(platform)) > 0 and length(platform) <= 60),
  focus         text check (focus is null or length(focus) <= 1000),
  status        text not null default 'joined' check (status in ('joined', 'target', 'inactive')),
  group_url     text check (group_url is null or group_url ~* '^https?://'),
  notes         text check (notes is null or length(notes) <= 1500),
  created_by    uuid references public.employees(id) on delete set null default public.me(),
  updated_by    uuid references public.employees(id) on delete set null default public.me(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_dm_communities_status on public.dm_communities (status, name);
create index if not exists idx_dm_communities_created_by on public.dm_communities (created_by) where created_by is not null;
create index if not exists idx_dm_communities_updated_by on public.dm_communities (updated_by) where updated_by is not null;

alter table public.dm_communities enable row level security;

drop policy if exists dm_communities_select on public.dm_communities;
create policy dm_communities_select on public.dm_communities for select
  to authenticated using ((select public.me()) is not null);

drop policy if exists dm_communities_insert on public.dm_communities;
create policy dm_communities_insert on public.dm_communities for insert
  to authenticated with check ((select public.can_manage_dm()));

drop policy if exists dm_communities_update on public.dm_communities;
create policy dm_communities_update on public.dm_communities for update
  to authenticated using ((select public.can_manage_dm())) with check ((select public.can_manage_dm()));

drop policy if exists dm_communities_delete on public.dm_communities;
create policy dm_communities_delete on public.dm_communities for delete
  to authenticated using ((select public.can_manage_dm()));

-- ---------- 7. Perluas `drive_uploads` & `module_attachments` untuk 'dm_content' ----------
alter table public.drive_uploads drop constraint if exists drive_uploads_module_check;
alter table public.drive_uploads add constraint drive_uploads_module_check
  check (
    module in (
      'request', 'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template', 'dm_content'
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
          or module in ('project_journal', 'project_report', 'work_log', 'asset', 'kpi', 'sales_lead', 'template', 'dm_content')
        )
      )
    )
  );

alter table public.module_attachments drop constraint if exists module_attachments_module_check;
alter table public.module_attachments add constraint module_attachments_module_check
  check (
    module in (
      'shipment', 'project_journal', 'project_report',
      'work_log', 'asset', 'kpi', 'leave', 'sales_lead', 'template', 'dm_content'
    )
  );

-- Karyawan aktif boleh melampirkan bahan referensi saat mengirim Request Konten,
-- sedangkan pengelolaan/hapus lampiran konten dilakukan pengunggah sendiri atau pengelola DM.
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
  and tablename in ('dm_content_items', 'dm_influencers', 'dm_communities')
order by tablename;
