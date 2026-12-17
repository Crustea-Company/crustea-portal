-- Rekonsiliasi Realisasi & Catatan KPI Lama -> 48 KPI Padu (17 Des 2026).
-- Jalankan SEKALI di Supabase SQL Editor SETELAH 2026-12-17-rapikan-kpi-48.sql.
--
-- Aman dijalankan ulang (idempoten): memakai ON CONFLICT untuk kpi_realizations.

begin;

-- =====================================================================
-- 1. Pembaruan status & catatan realisasi pada kpi_items
-- =====================================================================

-- -------------------- CA: Corporate Affairs --------------------
update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): 4 paten produk (Mini Aerator 2.0, Brush Aerator, Smart Energy, EBII System) tercatat selesai di KPI lama; drafting/pendaftaran paten & merek masih berjalan/pending (CA-33, CA-42).'
 where objective_code = 'CA-1';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): 10 dokumen pendukung perubahan akta sudah lengkap; finalisasi akta di notaris (CA-41) & penambahan 10 KBLI di OSS (CA-47) masih berjalan.'
 where objective_code = 'CA-2';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Database legal perusahaan sudah terbentuk (CA-11). RUPS Tahunan 2025 (CA-86) berjalan; pendaftaran Peraturan Perusahaan ke Disnaker (CA-32) pending.'
 where objective_code = 'CA-3';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Manpower Plan Q3 selesai; rekrutmen posisi prioritas Q4 (CA-126) sedang berjalan.'
 where objective_code = 'CA-4';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Training Departemen Corporate Affairs terlaksana; pemetaan kebutuhan training departemen lain (CA-39) belum dimulai.'
 where objective_code = 'CA-5';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Standarisasi ATS selesai.'
 where objective_code = 'CA-9';

-- -------------------- FA: Finance & Accounting --------------------
update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026): Laporan bulanan Jan–Jul, laporan kuartalan Q1–Q2, serta Accumulate Q1–Q2 selesai.\nCatatan Agustus: Sudah journaling tiap bulan, tinggal dicek Accumulate-nya dan cara memisahkan per bulannya.'
 where objective_code = 'FA-1';

update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026):\nMemperdalam:\n- Pajak Lebih Bayar\n- PPh 21 (case gaji karyawan)\n- PPN (case Komdigi)'
 where objective_code = 'FA-2';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Internal Audit Q1 & Q2 2026 selesai.'
 where objective_code = 'FA-3';

update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026): Budget Plan Q4 2026 selesai.\nCatatan Budget vs Actual: Sejauh ini masih menggunakan contingency budget (mis. Banjarnegara ada tambahan manpower & error/purchasing sparepart); biaya perjalanan & akomodasi sudah efisien.\nCatatan Budget Plan 2027: Awalnya harus ada per tahun, di tengah perjalanan ada adjustment per kuartal, dan budget plan internal terpisah dari budget plan project.'
 where objective_code = 'FA-4';

update kpi_items
   set is_done = true,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): BOM seluruh 5 lini produk (EBII System, Smart Energy, PLTS, Brush Aerator, Mini Aerator) selesai & diperbarui 9 Des 2026 (FA-61).'
 where objective_code = 'FA-6';

update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026): Strategi Closing, Financial Feasibility & Valuasi Company, serta Rencana Investasi Capex & Opex (Aquagrowth & proyek lain) selesai.\nCatatan Strategi Profit Margin: Dealing Rp1 miliar untuk procurement teknologi & operasional (on-going); PLTS, WE, CB (CSR), dan Aquagrowth bisa diprioritaskan.\nCatatan Evaluasi Biaya: Raw material brush naik signifikan (proyeksi Rp4,7 jt -> Rp6,9 jt); autofeeder perlu HPP dengan memperhitungkan biaya riset.'
 where objective_code = 'FA-7';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): SOP Perjalanan Dinas & SOP Reimbursement selesai.'
 where objective_code = 'FA-8';

-- -------------------- DM: Digital Marketing --------------------
update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026): Target followers baru tercapai penuh di Q1 (1.150), sebagian di Q2 (1.050: IG+LI+TikTok) & Q3 (850: IG+TikTok). Posisi Q4: IG 2.621 followers, TikTok 1.476 followers.\nKendala: Kenaikan organik sulit bila ads tidak rutin; SDM terbatas (rangkap editor & sosmed).\nSaran & To-do: Konten komparasi produk, talent video lapangan, konsolidasi database 1.000 petambak, pengajuan budget iklan FB (Rp226 rb/minggu) & TikTok (Rp200 rb/3 hari), serta konten planning masuk ke website.'
 where objective_code = 'DM-1';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Reels edukasi 3x/minggu, Story harian CTA, konten problem-solution, distribusi 6 konten/minggu & 10+ grup FB petambak, serta TikTok FYP (>4.000 views) tercatat tercapai di KPI lama.'
 where objective_code = 'DM-2';

update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026): Klik FB ke WA/marketplace terkendala kelengkapan data sistem PO (durasi PO, lokasi kirim, ukuran setelah packing, jasa pengiriman).\nTo-do: Kirim data ke Ade untuk posting di Marketplace Facebook & TikTok.'
 where objective_code = 'DM-4';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Webinar Maret terlaksana. Webinar Desember sudah didiskusikan dengan Mba Silvi (pemateri & judul menyusul).'
 where objective_code = 'DM-5';

-- -------------------- AQ: Aquaculture --------------------
update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026):\nProgress: Sudah meeting beberapa supplier bersama Bunyamin (fokus udang windu siap-kirim sebagai middleman; supplier Semarang & Jatim).\nKendala: Belum ada manpower dan gudang processing sendiri.\nEvaluasi & To-do: Pastikan alur pembayaran amanah langsung ke supplier (lanjut SP Semarang); minta quotation processing, buat RAB (Bunyamin & Sultan), nego buyer & supplier.'
 where objective_code = 'AQ-1';

update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026):\nProgress: RAB sudah fixed, masih mencari investor untuk mendanai processing/budidaya dekat Tuban.\nPembagian peran usulan: Pak Feri pengelola budidaya, PT FIR processing, Crustea handle SOP, pelaporan (termasuk keuangan), & dokumentasi.'
 where objective_code = 'AQ-2';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Konsolidasi RAB dengan Finance & pengadaan Capex/Opex Aquagrowth Serang 100% sesuai RAB selesai; RAB tambak udang Kendal & Tuban sudah dikonsolidasi dengan Finance.'
 where objective_code = 'AQ-3';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Uji coba RAS rumahan belum ada update di Jepara; unit RAS perlu dipindahkan dulu dari kantor Semarang ke Jepara.'
 where objective_code = 'AQ-4';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Konsep workshop dan harga paketan sudah ada, RAB belum final/disetujui Finance.'
 where objective_code = 'AQ-5';

-- -------------------- BDS: Business Development & Sales --------------------
update kpi_items
   set is_done = false,
       realization_note = E'Rekonsiliasi KPI lama (17 Des 2026):\nProgress: Belum ada mitra aktif (fokus dialihkan ke Trading & Food).\nKendala & Evaluasi: Stok teknologi belum mencukupi dan harga produk fluktuatif.\nCatatan tim BDS: Sempat disarankan ditunda sementara sampai stok internal minimal Brush 20 unit & Mini 20 unit (dipertahankan dulu untuk evaluasi).'
 where objective_code = 'BDS-6';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Penjualan tercatat 18 pcs (Mba Nafi 6 pcs, Athar 6 pcs, Temen Yamin 5 pcs, Tester 1 pcs).'
 where objective_code = 'BDS-7';

update kpi_items
   set is_done = false,
       realization_note = 'Rekonsiliasi KPI lama (17 Des 2026): Q3 sudah mengajukan 7 proposal grant (DBS Bank: tidak lolos, IFC: tidak lolos, IFSocial: tidak lolos, Google: program akselerasi/layanan Google gratis, sisanya menunggu hasil).'
 where objective_code = 'BDS-8';


-- =====================================================================
-- 2. Pemasukan angka realisasi kuartalan (kpi_realizations)
-- =====================================================================
with data(objective_code, year, quarter, value, note) as (
  values
    ('CA-1',  2026, 4,    4, '4 paten produk selesai di KPI lama (Mini Aerator 2.0, Brush Aerator, Smart Energy, EBII System)'),
    ('CA-5',  2026, 4,    1, 'Training Departemen Corporate Affairs terlaksana'),
    ('FA-1',  2026, 1,  100, 'Laporan bulanan Jan–Mar, Q1, & Accumulate Q1 selesai'),
    ('FA-1',  2026, 2,  100, 'Laporan bulanan Apr–Jun, Q2, & Accumulate Q2 selesai'),
    ('FA-1',  2026, 3,   33, 'Laporan Juli selesai; Agustus journaling selesai (menunggu cek Accumulate)'),
    ('FA-3',  2026, 1,  100, 'Internal Audit Q1 2026 selesai'),
    ('FA-3',  2026, 2,  100, 'Internal Audit Q2 2026 selesai'),
    ('FA-6',  2026, 4,    5, 'BOM 5 produk teknologi selesai & diperbarui 9 Des 2026'),
    ('DM-1',  2026, 1, 1150, 'Tercapai penuh: IG 800 + LinkedIn 200 + FB 100 + TikTok 50'),
    ('DM-1',  2026, 2, 1050, 'Tercapai sebagian: IG 800 + LinkedIn 200 + TikTok 50'),
    ('DM-1',  2026, 3,  850, 'Tercapai sebagian: IG 800 + TikTok 50'),
    ('DM-5',  2026, 1,    1, 'Webinar Maret terlaksana'),
    ('AQ-3',  2026, 4,    1, 'Aquagrowth Serang closing & pengadaan 100% sesuai RAB'),
    ('BDS-7', 2026, 4,   18, 'Penjualan 18 pcs Krasty Food'),
    ('BDS-8', 2026, 3,    7, '7 proposal grant diajukan di Q3 2026')
)
insert into kpi_realizations (kpi_id, year, quarter, value, note, updated_at)
select k.id, d.year, d.quarter, d.value, d.note, now()
  from data d
  join kpi_items k on k.objective_code = d.objective_code
on conflict (kpi_id, year, quarter) do update
   set value = excluded.value,
       note = excluded.note,
       updated_at = now();

commit;

-- ---------- Pemeriksaan: lihat KPI yang sudah terisi setelah rekonsiliasi ----------
select
  k.dept_code,
  k.objective_code,
  k.is_done,
  r.year,
  r.quarter,
  r.value,
  k.target_value,
  k.target_unit
from kpi_items k
left join kpi_realizations r on r.kpi_id = k.id
where k.is_done = true
   or k.realization_note is not null
   or r.kpi_id is not null
order by k.dept_code, k.objective_code, r.year, r.quarter;
