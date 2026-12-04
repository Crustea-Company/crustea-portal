-- 058: Jenis proyek hanya bisa diganti di tahap Identifikasi peluang; kolom alur proyek benar-benar terkunci
-- (temuan audit P-16, 4 Des 2026).
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Tidak menghapus atau mengubah data. Boleh dijalankan ulang. Baris terakhir = pemeriksaan (hanya membaca).
--
-- Masalah: lewat API, proyek Grant / CSR / Proyek lain yang sudah di tahap Eksekusi (atau Selesai) bisa diganti
-- jenisnya menjadi Aquagrowth / Mini RAS / Workshop / Training. Tahap Eksekusi juga ada di alur jenis itu, jadi
-- proyek langsung berada di Eksekusi tanpa kelayakan & RAB, review F&A, persetujuan CEO, dan kontrak; nomor proyek
-- ikut berganti (GR-… menjadi AQ-…). Form di aplikasi sudah mengunci pilihan jenis, tetapi database tidak.
--
-- Ditemukan saat menguji: pengaman di prepare_aqua_project (migrasi 015/025: "Kolom ini hanya bisa diubah lewat alur
-- proyek" untuk nomor, tahap, paket RAB, investor, kontrak) TIDAK PERNAH aktif. Fungsi itu "security definer",
-- sehingga di dalamnya current_user selalu pemilik database, bukan 'authenticated'. Artinya tim AQ/PIC bisa
-- mengubah tahap, investor, dan data kontrak langsung lewat API, melewati change_aqua_stage.
--
-- Perbaikan: trigger baru guard_aqua_project_api, "security invoker" (current_user = pemanggil sebenarnya), berjalan
-- sebelum prepare_aqua_project. Untuk perubahan langsung dari aplikasi/API:
--   - jenis hanya bisa diganti selama tahap Identifikasi peluang dan belum ada paket RAB (sama dengan form);
--   - nomor, tahap, paket RAB, investor, kontrak, alasan batal, pembuat: hanya lewat alur proyek (aturan 025).
-- Fungsi alur (change_aqua_stage, sync_aqua_plan; security definer) dan SQL Editor tidak terpengaruh.
-- prepare_aqua_project tidak diubah (penomoran tetap di sana).

create or replace function guard_aqua_project_api() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.type is distinct from old.type and (old.stage <> 'opportunity' or old.plan_id is not null) then
    raise exception 'Jenis proyek hanya bisa diganti di tahap Identifikasi peluang (sebelum ada paket RAB). Untuk jenis lain, buat proyek baru.'
      using errcode = '42501';
  end if;
  if (new.number, new.stage, new.stage_since, new.plan_id, new.investors, new.contract_number,
      new.contract_signed_on, new.contract_value, new.cancel_reason, new.created_by, new.created_at)
     is distinct from
     (old.number, old.stage, old.stage_since, old.plan_id, old.investors, old.contract_number,
      old.contract_signed_on, old.contract_value, old.cancel_reason, old.created_by, old.created_at) then
    raise exception 'Kolom ini hanya bisa diubah lewat alur proyek.' using errcode = '42501';
  end if;
  return new;
end $$;

-- Nama berawalan "trg_aqua_project_api" supaya berjalan SEBELUM trg_aqua_project_prepare (urutan abjad),
-- yaitu sebelum nomor baru dibuat saat jenis diganti di tahap peluang.
drop trigger if exists trg_aqua_project_api_guard on aqua_projects;
create trigger trg_aqua_project_api_guard
before update on aqua_projects
for each row execute function guard_aqua_project_api();

-- Pemeriksaan: proyek jenis RAB (Aquagrowth / Mini RAS / Workshop / Training) yang sudah di tahap Kontrak
-- ditandatangani atau sesudahnya tetapi tidak punya paket RAB atau tanggal kontrak (kemungkinan hasil ganti jenis /
-- ubah tahap langsung). Hasil kosong ("No rows returned") = aman.
select number as proyek, type as jenis, aqua_stage_label(stage) as tahap,
       case when plan_id is null then 'tanpa paket RAB' else '' end as rab,
       case when contract_signed_on is null then 'tanpa tanggal kontrak' else '' end as kontrak
  from aqua_projects
 where simple_stages(type) is null
   and stage in ('signed', 'execution', 'harvest', 'completed')
   and (plan_id is null or contract_signed_on is null)
 order by number;
