-- 087: Item KPI bisa ditautkan ke program dan mengambil realisasi dari target kuartal (audit I-5)
--      + perbaikan kecil notifikasi PIC milestone dari migrasi 085.
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 086.
--
-- A. Perbaikan 085: fungsi notify_milestone_pic mencari nama program di kolom `title`, padahal kolomnya `name`.
--    Akibatnya menambah/mengganti PIC milestone program bisa GAGAL dengan pesan "column title does not exist".
--    Fungsi ditulis ulang dengan kolom yang benar (isi lain sama).
-- B. Masalah I-5: item KPI tidak tersambung ke program atau target kuartal, jadi realisasi KPI pendapatan diketik ulang.
--    Dua kolom opsional di kpi_items:
--      program_id   program yang terkait (tugas program itu ikut terlihat lewat halaman program)
--      alloc_label  label alokasi sumber target kuartal (mis. "Aquagrowth"): bila diisi dan angka realisasi kuartal
--                   belum diketik manual, halaman KPI menampilkan realisasi sumber target itu secara otomatis.
--    Angka manual tetap menang; item lama tidak berubah (kolom kosong).

-- ---------- A ----------
create or replace function notify_milestone_pic() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := me();
  v_prog  text;
begin
  if new.pic_id is null or v_me is null or new.pic_id = v_me then return null; end if;
  if tg_op = 'UPDATE' and new.pic_id is not distinct from old.pic_id then return null; end if;
  if new.done_at is not null then return null; end if;
  if coalesce(current_setting('crustea.no_pic_notify', true), '') = 'on' then return null; end if;
  select name into v_prog from programs where id = new.program_id;
  insert into notifications (employee_id, kind, title, link, actor_id)
  values (new.pic_id, 'program',
          'Anda ditunjuk sebagai PIC milestone "' || new.title || '"' || coalesce(' (' || v_prog || ')', ''),
          '/program/' || new.program_id, v_me);
  return null;
end $$;

-- ---------- B ----------
alter table kpi_items add column if not exists program_id uuid references programs on delete set null;
alter table kpi_items add column if not exists alloc_label text;
create index if not exists kpi_items_program_idx on kpi_items (program_id) where program_id is not null;

-- ---------- Pemeriksaan (hanya membaca): harus 2 kolom, fungsi memakai "name" ----------
select (select count(*) from information_schema.columns
         where table_name = 'kpi_items' and column_name in ('program_id', 'alloc_label')) as kolom_terpasang_harus_2,
       (select position('select name into v_prog' in pg_get_functiondef(p.oid)) > 0
          from pg_proc p where p.proname = 'notify_milestone_pic' and p.pronamespace = 'public'::regnamespace) as fungsi_milestone_benar;
