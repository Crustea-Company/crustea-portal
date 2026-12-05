-- 086: Log Kerja bisa ditautkan ke tugas atau proyek (audit I-4).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 085.
--
-- Masalah: log kerja hanya teks bebas, jadi jam kerja tidak bisa dijumlah per tugas/proyek (dan program lewat tugasnya).
--
-- Perbaikan: dua kolom opsional di work_logs. Log lama dan log tanpa pilihan tetap sah (kosong).
--   task_id     tugas yang dikerjakan (program ikut dari tugas itu)
--   project_id  proyek (aqua_projects) yang dikerjakan
-- Bila tugas/proyek dihapus, log tetap ada dan tautannya kosong (on delete set null). Tidak ada aturan baru
-- pada jam atau periode; ketercapaian ATS tidak berubah.

alter table work_logs add column if not exists task_id uuid references tasks on delete set null;
alter table work_logs add column if not exists project_id uuid references aqua_projects on delete set null;

create index if not exists work_logs_task_idx on work_logs (task_id) where task_id is not null;
create index if not exists work_logs_project_idx on work_logs (project_id) where project_id is not null;

-- ---------- Pemeriksaan (hanya membaca): kolom terpasang, jumlah log bertaut (awalnya 0) ----------
select (select count(*) from information_schema.columns
         where table_name = 'work_logs' and column_name in ('task_id', 'project_id')) as kolom_terpasang_harus_2,
       (select count(*) from work_logs where task_id is not null or project_id is not null) as log_bertaut;
