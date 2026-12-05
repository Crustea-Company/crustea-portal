-- 088: Pemegang aset bisa karyawan (audit D-8).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak menghapus data lama.
-- Jalankan SETELAH 087.
--
-- Masalah: "penerima / penanggung jawab" aset hanya teks bebas, dan ditimpa dengan nama penerima kiriman. Jadi tidak
-- bisa melihat "aset apa saja yang dipegang si A".
--
-- Perbaikan: kolom assets.holder_id (karyawan, opsional). Teks `holder` tetap ada untuk pemegang di luar perusahaan
-- (pelanggan/mitra). Aturan di database (trigger guard_asset_holder), supaya semua jalur ikut (form, Excel, penempatan,
-- penerimaan kiriman):
--   - holder_id berubah/diisi -> teks `holder` mengikuti nama karyawan itu.
--   - teks `holder` diubah tanpa mengganti holder_id dan namanya tidak sama dengan karyawan itu (mis. kiriman diterima
--     orang luar, atau diubah lewat Excel) -> holder_id dikosongkan, supaya aset tidak tercatat di orang yang salah.
-- change_asset_status (tahap Ditempatkan) menerima p_data.holder_id (satu baris diganti, bertanda [088], cara 073).
-- Data lama: aset yang teks pemegangnya sama persis dengan SATU karyawan aktif otomatis diberi holder_id.

alter table assets add column if not exists holder_id uuid references employees on delete set null;
create index if not exists assets_holder_idx on assets (holder_id) where holder_id is not null;

create or replace function guard_asset_holder() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if new.holder_id is null then return new; end if;
  select full_name into v_name from employees where id = new.holder_id;
  if v_name is null then new.holder_id := null; return new; end if;
  if tg_op = 'INSERT' or new.holder_id is distinct from old.holder_id then
    new.holder := v_name;
  elsif new.holder is distinct from old.holder and lower(btrim(coalesce(new.holder, ''))) <> lower(btrim(v_name)) then
    new.holder_id := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_asset_holder on assets;
create trigger trg_asset_holder before insert or update of holder, holder_id on assets
  for each row execute function guard_asset_holder();

-- Penempatan: p_data.holder_id (opsional) ikut disimpan.
do $$
declare
  def text;
  old_line text := 'set holder = v_holder, location = v_loc, lead_id = coalesce(v_lead, lead_id),';
  new_line text := 'set holder = v_holder, location = v_loc, lead_id = coalesce(v_lead, lead_id),'
                   || E'\n           holder_id = (select e.id from employees e where e.is_active'
                   || ' and e.id::text = nullif(trim(coalesce(p_data->>''holder_id'', '''')), '''')),  -- [088]';
begin
  select pg_get_functiondef(p.oid) into def
    from pg_proc p where p.proname = 'change_asset_status' and p.pronamespace = 'public'::regnamespace;
  if def is null then raise exception 'Fungsi change_asset_status tidak ditemukan.'; end if;
  if position('[088]' in def) > 0 then
    raise notice 'Bagian change_asset_status 088 sudah pernah dijalankan; tidak ada perubahan.';
    return;
  end if;
  if (length(def) - length(replace(def, old_line, ''))) / length(old_line) <> 1 then
    raise exception 'Baris penempatan aset tidak ditemukan tepat satu kali; tidak ada yang diubah.';
  end if;
  execute replace(def, old_line, new_line);
end $$;

-- Data lama: teks pemegang sama persis dengan tepat satu karyawan aktif -> tautkan.
update assets a
   set holder_id = m.id
  from (
    select a2.id as asset_id, (array_agg(e.id))[1] as id
      from assets a2
      join employees e on e.is_active and lower(btrim(e.full_name)) = lower(btrim(a2.holder))
     where a2.holder_id is null and a2.holder is not null
     group by a2.id
    having count(*) = 1
  ) m
 where a.id = m.asset_id;

-- ---------- Pemeriksaan (hanya membaca) ----------
select (select count(*) from assets where holder_id is not null) as aset_dengan_pemegang_karyawan,
       (select count(*) from assets where holder_id is null and holder is not null) as aset_pemegang_teks_saja,
       (select position('[088]' in pg_get_functiondef(p.oid)) > 0
          from pg_proc p where p.proname = 'change_asset_status' and p.pronamespace = 'public'::regnamespace) as penempatan_siap;
