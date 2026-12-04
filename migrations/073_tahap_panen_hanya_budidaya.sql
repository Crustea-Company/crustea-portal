-- 073: Proyek Workshop/Training tidak bisa dimundurkan ke tahap Panen (audit S-21).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data.
--
-- Masalah: change_aqua_stage_flow (015, link diganti di 024) mengizinkan manajer memundurkan tahap ke mana pun
-- antara Presentasi & negosiasi s.d. Selesai, tanpa melihat jenis proyek. Proyek Workshop/Training yang
-- Selesai bisa dimundurkan ke "Panen & penjualan hasil", padahal tahap itu hanya untuk Aquagrowth/Mini RAS
-- (maju ke Panen sudah dibatasi). Tampilan aplikasi tidak menawarkan pilihan itu (stagesOf), tetapi lewat API bisa.
--
-- Perbaikan: satu syarat ditambahkan pada aturan mundur tahap (bertanda [073]), dengan cara yang sama seperti
-- migrasi 024: definisi fungsi yang berlaku dibaca, satu baris diganti, lalu dijalankan ulang. Isi lain tidak berubah.
-- Bila baris yang dicari tidak ditemukan, migrasi berhenti dengan pesan (tidak ada yang berubah).

do $$
declare
  def text;
  old_line text := 'v_ok := v_mgr and v_to >= aqua_stage_rank(''negotiation'');';
  new_line text := 'v_ok := v_mgr and v_to >= aqua_stage_rank(''negotiation'')'
                   || ' and (p_to <> ''harvest'' or v_p.type in (''aquagrowth'', ''mini_ras''));  -- [073]';
begin
  select pg_get_functiondef(p.oid) into def
    from pg_proc p where p.proname = 'change_aqua_stage_flow' and p.pronamespace = 'public'::regnamespace;
  if def is null then raise exception 'Fungsi change_aqua_stage_flow tidak ditemukan.'; end if;
  if position('[073]' in def) > 0 then
    raise notice 'Migrasi 073 sudah pernah dijalankan; tidak ada perubahan.';
    return;
  end if;
  if (length(def) - length(replace(def, old_line, ''))) / length(old_line) <> 1 then
    raise exception 'Baris aturan mundur tahap tidak ditemukan tepat satu kali; tidak ada yang diubah.';
  end if;
  execute replace(def, old_line, new_line);
end $$;

-- Pemeriksaan (hanya membaca): proyek non-budidaya yang saat ini berada di tahap Panen.
select number as nomor, name as proyek, type as jenis, stage as tahap
  from aqua_projects
 where stage = 'harvest' and type not in ('aquagrowth', 'mini_ras');
