-- =====================================================================
-- 096: Morning & Afternoon Brief Bot WhatsApp (08.00 & 16.00 WIB)
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Tidak mengubah atau menghapus data/alur modul yang sudah ada.
-- =====================================================================
--
-- Ringkasan:
--   A. Tambah kolom `wa_channels.brief_enabled` (bawaan true): sakelar per divisi
--      untuk menerima Morning Brief (08.00 WIB) & Afternoon Brief (16.00 WIB) hari kerja.
--   B. Buat tabel `wa_brief_log`: pencatat anti-dobel (1 baris per divisi per tanggal
--      per sesi 'morning'/'afternoon') agar penjadwal 5 menit hanya mengirim tepat 1 kali.

-- ---------- A. Sakelar Brief per divisi ----------
alter table wa_channels
  add column if not exists brief_enabled boolean not null default true;

-- ---------- B. Log anti-dobel pengiriman Brief ----------
create table if not exists wa_brief_log (
  dept_code  text not null references departments(code) on delete cascade,
  brief_date date not null,
  slot       text not null check (slot in ('morning', 'afternoon')),
  item_count int not null default 0,
  sent_at    timestamptz not null default now(),
  primary key (dept_code, brief_date, slot)
);

create index if not exists idx_wa_brief_log_recent
  on wa_brief_log (sent_at desc);

alter table wa_brief_log enable row level security;

drop policy if exists admin_read_wa_brief_log on wa_brief_log;
create policy admin_read_wa_brief_log on wa_brief_log
  for select using ((select my_role()) = 'admin');

-- ---------- C. Pemeriksaan ringan ----------
select dept_code, enabled, brief_enabled, show_amount
  from wa_channels
 order by dept_code;
