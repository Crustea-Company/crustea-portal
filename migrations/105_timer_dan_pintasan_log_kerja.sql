-- Migrasi 105: Timer Kerja (ATS) lintas perangkat & Pintasan Aktivitas Rutin
-- Jalankan file ini di Supabase -> SQL Editor setelah ditinjau oleh Athar.
--
-- Tujuan:
-- 1. Tabel `work_log_timers`: menyimpan maksimal 1 timer kerja aktif per karyawan
--    agar bisa dimulai di laptop dan dijeda/diselesaikan di HP (sinkron lintas perangkat).
-- 2. Tabel `work_log_shortcuts`: menyimpan aktivitas rutin yang di-Pin/Favoritkan
--    karyawan untuk pengisian 1 klik di form Log Kerja.
--
-- Keamanan:
-- - Kedua tabel bersifat privat per karyawan (RLS memakai `(select me())`, terpisah
--   per operasi SELECT/INSERT/UPDATE/DELETE agar tidak memicu multiple permissive policies).
-- - Seluruh foreign key diberi indeks agar query cepat dan bebas peringatan linter.

-- 1. Tabel Timer Kerja aktif (maksimal 1 baris per karyawan)
create table if not exists public.work_log_timers (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  activity text not null default '' check (length(activity) <= 500),
  task_id uuid references public.tasks(id) on delete set null,
  project_id uuid references public.aqua_projects(id) on delete set null,
  kpi_item_id bigint references public.kpi_items(id) on delete set null,
  started_at timestamptz not null default now(),
  -- NULL saat timer dijeda; terisi timestamp saat sedang berjalan.
  running_since timestamptz,
  -- Total detik yang sudah terkumpul sebelum jeda terakhir (maks. 10 hari sebagai batas aman).
  accumulated_seconds integer not null default 0 check (accumulated_seconds >= 0 and accumulated_seconds <= 864000),
  updated_at timestamptz not null default now()
);

create index if not exists work_log_timers_task_id_idx
  on public.work_log_timers (task_id) where task_id is not null;
create index if not exists work_log_timers_project_id_idx
  on public.work_log_timers (project_id) where project_id is not null;
create index if not exists work_log_timers_kpi_item_id_idx
  on public.work_log_timers (kpi_item_id) where kpi_item_id is not null;

alter table public.work_log_timers enable row level security;

drop policy if exists "work_log_timers_select_own" on public.work_log_timers;
create policy "work_log_timers_select_own"
  on public.work_log_timers for select
  to authenticated
  using (employee_id = (select public.me()));

drop policy if exists "work_log_timers_insert_own" on public.work_log_timers;
create policy "work_log_timers_insert_own"
  on public.work_log_timers for insert
  to authenticated
  with check (employee_id = (select public.me()));

drop policy if exists "work_log_timers_update_own" on public.work_log_timers;
create policy "work_log_timers_update_own"
  on public.work_log_timers for update
  to authenticated
  using (employee_id = (select public.me()))
  with check (employee_id = (select public.me()));

drop policy if exists "work_log_timers_delete_own" on public.work_log_timers;
create policy "work_log_timers_delete_own"
  on public.work_log_timers for delete
  to authenticated
  using (employee_id = (select public.me()));

-- 2. Tabel Pintasan Aktivitas Rutin (Pin / Favorit milik masing-masing karyawan)
create table if not exists public.work_log_shortcuts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  activity text not null check (length(trim(activity)) > 0 and length(activity) <= 500),
  default_minutes integer check (default_minutes is null or (default_minutes > 0 and default_minutes <= 1440)),
  task_id uuid references public.tasks(id) on delete set null,
  project_id uuid references public.aqua_projects(id) on delete set null,
  kpi_item_id bigint references public.kpi_items(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists work_log_shortcuts_employee_created_idx
  on public.work_log_shortcuts (employee_id, created_at desc);
create index if not exists work_log_shortcuts_task_id_idx
  on public.work_log_shortcuts (task_id) where task_id is not null;
create index if not exists work_log_shortcuts_project_id_idx
  on public.work_log_shortcuts (project_id) where project_id is not null;
create index if not exists work_log_shortcuts_kpi_item_id_idx
  on public.work_log_shortcuts (kpi_item_id) where kpi_item_id is not null;

alter table public.work_log_shortcuts enable row level security;

drop policy if exists "work_log_shortcuts_select_own" on public.work_log_shortcuts;
create policy "work_log_shortcuts_select_own"
  on public.work_log_shortcuts for select
  to authenticated
  using (employee_id = (select public.me()));

drop policy if exists "work_log_shortcuts_insert_own" on public.work_log_shortcuts;
create policy "work_log_shortcuts_insert_own"
  on public.work_log_shortcuts for insert
  to authenticated
  with check (employee_id = (select public.me()));

drop policy if exists "work_log_shortcuts_update_own" on public.work_log_shortcuts;
create policy "work_log_shortcuts_update_own"
  on public.work_log_shortcuts for update
  to authenticated
  using (employee_id = (select public.me()))
  with check (employee_id = (select public.me()));

drop policy if exists "work_log_shortcuts_delete_own" on public.work_log_shortcuts;
create policy "work_log_shortcuts_delete_own"
  on public.work_log_shortcuts for delete
  to authenticated
  using (employee_id = (select public.me()));

-- Pemeriksaan ringan setelah migrasi dijalankan (harus mengembalikan 2 baris: work_log_shortcuts & work_log_timers)
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('work_log_timers', 'work_log_shortcuts')
order by tablename;
