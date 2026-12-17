-- Perapihan Teks Rincian Strategi Target Kuartal Q4 2026 & Q3 2026 agar selaras dengan 48 KPI Baru.
-- Jalankan SEKALI di Supabase SQL Editor.
--
-- Jaminan keamanan angka:
--   * TIDAK mengubah target kuartal (quarter_targets.total), bobot (weight), target_amount,
--     proyeksi (projection), maupun realisasi (realization / revenues).
--   * Hanya merapikan teks `strategy` dan `note` agar tidak ada lagi "... kg" / "TBD"
--     serta menambahkan referensi kode KPI (BDS-1..9, AQ-1..3, TO-2).
--   * Satu-satunya baris yang dihapus adalah baris placeholder "TBD" bernilai Rp0 (id = 50).

begin;

-- =====================================================================
-- 1. Q4 2026 (Total Target Rp4.000.000.000 — seluruh proyeksi Rp tetap)
-- =====================================================================

-- Penjualan Teknologi (proyeksi unit Q4 tetap, ditambah referensi KPI BDS-1..5)
update target_strategies set note = 'Terkait KPI BDS-1 (penyesuaian proyeksi Q4)' where id = 34;
update target_strategies set note = 'Terkait KPI BDS-2 (penyesuaian proyeksi Q4)' where id = 35;
update target_strategies set note = 'Terkait KPI BDS-3 (penyesuaian proyeksi Q4)' where id = 36;
update target_strategies set note = 'Terkait KPI BDS-4 (penyesuaian proyeksi Q4)' where id = 37;
update target_strategies set note = 'Terkait KPI BDS-5 (penyesuaian proyeksi Q4)' where id = 38;

-- Aquagrowth Project (penyeragaman nama + referensi KPI AQ-3)
update target_strategies
   set strategy = 'Aquagrowth Tuban',
       note = 'Terkait KPI AQ-3 · Indikator: minimal 3 lokasi/proyek'
 where id = 41;
update target_strategies
   set strategy = 'Aquagrowth Kendal',
       note = 'Terkait KPI AQ-3'
 where id = 42;
update target_strategies
   set strategy = 'Aquagrowth add-on (investor baru)',
       note = 'Terkait KPI AQ-3'
 where id = 43;
update target_strategies
   set strategy = 'Aquagrowth Pak Azwin (MSTP UNDIP)',
       note = 'Terkait KPI AQ-3'
 where id = 44;
update target_strategies
   set strategy = 'Aquagrowth Hidayatullah',
       note = 'Terkait KPI AQ-3'
 where id = 45;

-- Trading Ikan & Udang (ganti "... kg" sesuai KPI AQ-1 & AQ-2)
update target_strategies
   set strategy = '1 pengiriman ekspor udang (bersama PT FIR / mitra ekspor)',
       note = 'Terkait KPI AQ-2'
 where id = 46;
update target_strategies
   set strategy = 'Trading ikan & udang 5.000 kg (termasuk hasil panen Aquagrowth)',
       note = 'Terkait KPI AQ-1'
 where id = 47;

-- Open Project (perjelas CSR & Vendor sesuai KPI BDS-9 & TO-2; hapus TBD Rp0)
update target_strategies
   set strategy = 'Program CSR disetujui (min. 1 program: Pertamina / PLN / PT BUMA)',
       note = 'Terkait KPI BDS-9'
 where id = 48;
update target_strategies
   set strategy = 'Proyek instalasi & PLTS mitra (PT Royal Korindah / proyek vendor)',
       note = 'Terkait KPI TO-2'
 where id = 49;
delete from target_strategies
 where id = 50
   and projection = 0
   and strategy = 'TBD';

-- Grant / Sumber Lain (sesuai KPI BDS-8)
update target_strategies
   set strategy = 'Pengajuan 6 proposal grant baru (FID, BRIN RISE, Wilkes, IKI, dll.)',
       note = 'Terkait KPI BDS-8 (target kumulatif US$2 juta)'
 where id = 40;
update target_strategies
   set strategy = 'Grant P4G (disbursement berjalan)',
       note = 'Terkait KPI BDS-8 · Target Grant P4G: US$350.000'
 where id = 51;

-- Krasty Food (sesuai KPI BDS-7)
update target_strategies
   set strategy = 'Penjualan 300 toples Krasty Food (Shopee, konsinyasi KULA & direct)',
       note = 'Terkait KPI BDS-7'
 where id = 39;


-- =====================================================================
-- 2. Q3 2026 (Historis — seluruh proyeksi Rp tetap, hanya rapikan teks)
-- =====================================================================

update target_strategies set note = 'Terkait KPI BDS-1' where id = 22;
update target_strategies set note = 'Terkait KPI BDS-2' where id = 23;
update target_strategies set note = 'Terkait KPI BDS-3' where id = 24;
update target_strategies set note = 'Terkait KPI BDS-2' where id = 25;
update target_strategies set note = 'Terkait KPI BDS-4' where id = 26;
update target_strategies set note = 'Terkait KPI BDS-5' where id = 27;

update target_strategies
   set strategy = 'Penjualan Teknologi Q3 (PLTS, Brush, Mini, EBII, Smart Energy)',
       note = 'Terkait KPI BDS-1 s.d. BDS-5'
 where id = 28;
update target_strategies
   set strategy = 'Aquagrowth minimal 3 lokasi/proyek',
       note = 'Terkait KPI AQ-3 (lokasi dalam penjajakan pada Q3)'
 where id = 29;
update target_strategies
   set strategy = 'Trading ikan & udang (5.000 kg) serta penjajakan ekspor udang',
       note = 'Terkait KPI AQ-1 & AQ-2 (catatan awal Q3: target 1 ton ikan & 2 konsumen ekspor)'
 where id = 30;
update target_strategies
   set strategy = 'Penjualan Krasty Food (persiapan & PO Batch 1)',
       note = 'Terkait KPI BDS-7'
 where id = 31;
update target_strategies
   set strategy = 'Program CSR & proyek instalasi teknologi mitra/vendor',
       note = 'Terkait KPI BDS-9 & TO-2'
 where id = 32;
update target_strategies
   set strategy = 'Pengajuan proposal grant baru (7 proposal diajukan di Q3)',
       note = 'Terkait KPI BDS-8'
 where id = 33;

commit;

-- ---------- Pemeriksaan: pastikan total proyeksi Q4 & Q3 tidak berubah ----------
select
  qt.year,
  qt.quarter,
  ts.name as sumber,
  st.strategy,
  st.projection,
  st.note
from quarter_targets qt
join target_sources ts on ts.target_id = qt.id
join target_strategies st on st.source_id = ts.id
where qt.year = 2026 and qt.quarter in (3, 4)
order by qt.quarter desc, ts.sort, st.sort, st.id;
