-- 044: Penanda "email ringkasan pagi sudah dikirim hari ini" (Langkah 5 docs/fase-2-3/12-kalender-reminder.md).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run. Tidak menghapus atau mengubah data lama.
--
-- Satu baris per karyawan per tanggal (WIB). Route /api/cron/ringkasan-pagi mengisi baris ini SEBELUM mengirim;
-- bila baris untuk hari itu sudah ada, orang itu dilewati. Jadi menjalankan route dua kali di hari yang sama
-- (uji coba, jadwal terdaftar dua kali) tidak mengirim email dobel. Kiriman yang gagal dihapus lagi barisnya
-- supaya bisa dicoba ulang. Mode uji (?uji=1) tidak memakai tabel ini.
-- Hanya kunci server yang membaca/menulis (RLS aktif tanpa kebijakan = tertutup untuk pengguna aplikasi).

create table if not exists daily_email_log (
  employee_id uuid not null references employees on delete cascade,
  day         date not null,
  sent_at     timestamptz not null default now(),
  primary key (employee_id, day)
);

alter table daily_email_log enable row level security;
revoke all on daily_email_log from anon, authenticated;
