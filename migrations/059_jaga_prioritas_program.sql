-- 059: Prioritas & urutan program benar-benar hanya bisa diubah pengatur prioritas
-- (admin, CEO, CTO = head TO, CMO = head BDS; fungsi can_prioritize() dari migrasi 029).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah data.
--
-- Masalah: penjaga di prepare_program() (migrasi 029) memeriksa current_user in ('authenticated', 'anon'),
-- padahal fungsi itu security definer, jadi di dalamnya current_user selalu pemilik database.
-- Penjaga tidak pernah aktif: ketua program (boleh mengubah baris lewat aturan akses) bisa mengubah
-- prioritas/urutan langsung lewat API. Pola sama dengan prepare_aqua_project (diperbaiki di 058).
--
-- Perbaikan: trigger BEFORE UPDATE terpisah dengan fungsi security invoker, sehingga current_user =
-- peran pemanggil sebenarnya. prepare_program() dibiarkan apa adanya.
-- - Trigger BEFORE berjalan menurut abjad: trg_program_guard_priority < trg_program_prepare.
-- - Fungsi database lain (security definer, mis. after_program_update yang hanya mengubah health)
--   berjalan sebagai pemilik, jadi tidak terkena. SQL Editor (postgres) dan kunci server juga tidak.
-- - Tambah program tidak perlu dijaga: aturan insert_programs sudah hanya untuk can_prioritize().

create or replace function guard_program_priority() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.priority, new.sort) is distinct from (old.priority, old.sort)
     and not coalesce(can_prioritize(), false) then
    raise exception 'Prioritas hanya bisa diubah admin, CEO, CTO, dan CMO.';
  end if;
  return new;
end $$;

drop trigger if exists trg_program_guard_priority on programs;
create trigger trg_program_guard_priority before update on programs
  for each row execute function guard_program_priority();
