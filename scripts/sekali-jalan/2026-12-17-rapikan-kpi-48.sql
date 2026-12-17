-- Perapihan KPI 6 Departemen menjadi 48 KPI Padu (disepakati Athar, 17 Des 2026).
-- Jalankan SEKALI di Supabase SQL Editor SETELAH migrasi 098.
--
-- Keamanan data:
--   1. Seluruh KPI lama beserta catatan realisasinya dicadangkan otomatis ke tabel audit_log sebelum diganti.
--   2. Berjalan dalam satu transaksi (berhasil semua atau batal semua).
--   3. Semua KPI baru disetel PIC = departemen agar langsung bisa dipakai seluruh tim; PIC per orang bisa
--      diatur kapan saja dari halaman /kpi.

begin;

-- 1. Cadangkan seluruh KPI lama & realisasi lama ke audit_log
insert into audit_log (table_name, row_id, action, old_data, new_data)
values (
  'kpi_items',
  '2026-12-17-restructure',
  'kpi_restructure_backup',
  jsonb_build_object(
    'kpi_items', coalesce((select jsonb_agg(to_jsonb(k) order by k.id) from kpi_items k), '[]'::jsonb),
    'kpi_realizations', coalesce((select jsonb_agg(to_jsonb(r)) from kpi_realizations r), '[]'::jsonb)
  ),
  jsonb_build_object('note', 'Perapihan KPI 6 departemen menjadi 48 KPI padu (17 Des 2026)')
);

-- 2. Hapus KPI lama pada 6 departemen operasional
delete from kpi_items
 where dept_code in ('CA', 'FA', 'DM', 'TO', 'AQ', 'BDS');

-- 3. Masukkan 48 KPI Padu
insert into kpi_items (dept_code, objective_code, objective, item, pic_type, target_value, target_unit, target_period, is_done)
values
  -- ==================== CA: Corporate Affairs (9 KPI) ====================
  ('CA', 'CA-1', 'Legal, HKI & Kepatuhan Korporasi',
   'Perlindungan HKI: produk & merek resmi terdaftar di DJKI (4 paten + 2 merek)',
   'department', 6, 'HKI', null, false),
  ('CA', 'CA-2', 'Legal, HKI & Kepatuhan Korporasi',
   'Legalitas badan usaha: perubahan akta hingga izin berusaha seluruh KBLI terbit di OSS',
   'department', 100, '%', null, false),
  ('CA', 'CA-3', 'Legal, HKI & Kepatuhan Korporasi',
   'Kepatuhan korporasi & dokumen legal wajib tepat waktu (RUPS, AHU, LKPM, Peraturan Perusahaan Disnaker, database legal)',
   'department', 100, '%', 'quarter', false),
  ('CA', 'CA-4', 'SDM & Organisasi',
   'Pemenuhan kebutuhan rekrutmen posisi prioritas sesuai Manpower Plan tepat waktu',
   'department', 90, '%', 'quarter', false),
  ('CA', 'CA-5', 'SDM & Organisasi',
   'Pelatihan & pengembangan karyawan sesuai Training & Development Plan (min. 1 sesi per departemen)',
   'department', 6, 'departemen', 'quarter', false),
  ('CA', 'CA-6', 'SDM & Organisasi',
   'Evaluasi kinerja kuartalan (Performance Review) selesai untuk seluruh karyawan & intern',
   'department', 100, '%', 'quarter', false),
  ('CA', 'CA-7', 'Sistem, SOP & Standar Mutu',
   'Kelengkapan SOP prioritas HR & Korporasi yang disahkan dan tayang di menu Prosedur',
   'department', 6, 'SOP', null, false),
  ('CA', 'CA-8', 'Sistem, SOP & Standar Mutu',
   'Kesiapan & kelulusan audit ISO IMS (9001:2015 & 14001:2015) tanpa temuan mayor',
   'department', 100, '%', null, false),
  ('CA', 'CA-9', 'Sistem, SOP & Standar Mutu',
   'Operasional sistem kerja internal: ketepatan waktu tutup periode ATS & penerbitan slip gaji bulanan',
   'department', 100, '%', 'quarter', false),

  -- ==================== FA: Finance & Accounting (8 KPI) ====================
  ('FA', 'FA-1', 'Pelaporan, Akuntansi & Kepatuhan',
   'Ketepatan laporan keuangan bulanan, kuartalan, dan pembaruan dashboard akuntansi',
   'department', 100, '%', 'quarter', false),
  ('FA', 'FA-2', 'Pelaporan, Akuntansi & Kepatuhan',
   'Kepatuhan pelaporan & rekonsiliasi pajak perusahaan (PPh, PPN, SPT Badan) tepat waktu tanpa denda',
   'department', 100, '%', 'quarter', false),
  ('FA', 'FA-3', 'Pelaporan, Akuntansi & Kepatuhan',
   'Penyelesaian audit internal pengeluaran & kas per kuartal serta audit eksternal tahunan oleh KAP',
   'department', 100, '%', 'quarter', false),
  ('FA', 'FA-4', 'Pengendalian Anggaran, Arus Kas & Costing',
   'Akurasi anggaran (selisih realisasi vs anggaran di bawah 10%) & rencana anggaran disetujui CEO',
   'department', 100, '%', 'quarter', false),
  ('FA', 'FA-5', 'Pengendalian Anggaran, Arus Kas & Costing',
   'Kesehatan arus kas: proyeksi arus kas 3 bulan diperbarui tiap bulan & piutang jatuh tempo tertagih',
   'department', 100, '%', 'quarter', false),
  ('FA', 'FA-6', 'Pengendalian Anggaran, Arus Kas & Costing',
   'Pemutakhiran perhitungan biaya produksi (BOM) & margin kotor seluruh lini produk teknologi',
   'department', 5, 'produk', 'quarter', false),
  ('FA', 'FA-7', 'Dukungan Bisnis, Proyek & SOP Keuangan',
   'Review & konsolidasi RAB proyek (Aquagrowth & proyek lain) serta dokumen strategi finansial tepat waktu',
   'department', 100, '%', 'quarter', false),
  ('FA', 'FA-8', 'Dukungan Bisnis, Proyek & SOP Keuangan',
   'Kelengkapan SOP keuangan prioritas yang disahkan dan tayang di menu Prosedur',
   'department', 100, '%', 'quarter', false),

  -- ==================== DM: Digital Marketing & Content Creator (6 KPI) ====================
  ('DM', 'DM-1', 'Pertumbuhan & Kualitas Audiens Media Sosial',
   'Pertumbuhan followers baru media sosial gabungan (IG 800, LinkedIn 200, FB 100, TikTok 50)',
   'department', 1150, 'followers', 'quarter', false),
  ('DM', 'DM-2', 'Pertumbuhan & Kualitas Audiens Media Sosial',
   'Kualitas interaksi bulanan di kanal utama (ER IG >= 3%, min. 10 interaksi mitra/investor di LinkedIn, views TikTok > 4.000)',
   'department', 100, '%', 'quarter', false),
  ('DM', 'DM-3', 'Konversi, Iklan & Dukungan Penjualan',
   'Produksi konten hard selling produk (min. 8 konten/bulan) & minimal 30% konten memuat ajakan inquiry',
   'department', 24, 'konten', 'quarter', false),
  ('DM', 'DM-4', 'Konversi, Iklan & Dukungan Penjualan',
   'Kampanye iklan berbayar (min. 4 kampanye/bulan di IG & FB) menghasilkan minimal 50 klik/bulan ke WA/marketplace',
   'department', 150, 'klik', 'quarter', false),
  ('DM', 'DM-5', 'Komunitas & Website',
   'Pelaksanaan webinar atau acara komunitas bulanan (minimal 1 sesi per bulan)',
   'department', 3, 'sesi', 'quarter', false),
  ('DM', 'DM-6', 'Komunitas & Website',
   'Kelengkapan & pembaruan berkala konten website Crustea (produk, testimoni, foto petambak, berita)',
   'department', 100, '%', 'quarter', false),

  -- ==================== TO: Technology Operations (8 KPI) ====================
  ('TO', 'TO-1', 'Produksi, Instalasi & Layanan Purna Jual',
   'Pemenuhan target produksi & pengadaan unit teknologi sesuai standar kualitas dan branding Crustea',
   'department', 100, '%', 'quarter', false),
  ('TO', 'TO-2', 'Produksi, Instalasi & Layanan Purna Jual',
   'Ketepatan instalasi & deployment teknologi di lokasi mitra/pelanggan tepat waktu',
   'department', 100, '%', 'quarter', false),
  ('TO', 'TO-3', 'Produksi, Instalasi & Layanan Purna Jual',
   'Penyelesaian backlog repair perangkat lapangan (EBII, Smart Energy, PLTS) & monitoring dampak teknologi (min. 3 pengguna aktif)',
   'department', 100, '%', 'quarter', false),
  ('TO', 'TO-4', 'Rantai Pasok, Aset & Sistem Operasional',
   'Akurasi manajemen aset (100% tercatat di menu Aset), tracking pending order, & rekap leadtime bulanan',
   'department', 100, '%', 'quarter', false),
  ('TO', 'TO-5', 'Rantai Pasok, Aset & Sistem Operasional',
   'Evaluasi vendor scorecard per kuartal, pembaruan rolling forecast 3 bulan, & pengesahan SOP/SLA vendor utama',
   'department', 100, '%', 'quarter', false),
  ('TO', 'TO-6', 'Produk Digital, Sertifikasi & Riset',
   'Rilis fitur prioritas produk digital (Website, Aplikasi Crustea di Play Store & AI, Dashboard Grafana) tepat waktu',
   'department', 100, '%', 'quarter', false),
  ('TO', 'TO-7', 'Produk Digital, Sertifikasi & Riset',
   'Kelengkapan sertifikasi wajib (SDPPI), gambar isometri HKI, & dokumentasi produk (spec sheet, nameplate, sparepart, manual book, buku saku)',
   'department', 100, '%', null, false),
  ('TO', 'TO-8', 'Produk Digital, Sertifikasi & Riset',
   'Riset & pengembangan teknologi baru (konsep, konfigurasi, atau prototipe inovasi per kuartal)',
   'department', 1, 'inisiatif', 'quarter', false),

  -- ==================== AQ: Aquaculture (6 KPI) ====================
  ('AQ', 'AQ-1', 'Trading & Ekspor Hasil Budidaya',
   'Volume trading ikan & udang terjual (termasuk penyerapan hasil panen Aquagrowth)',
   'department', 5000, 'kg', 'quarter', false),
  ('AQ', 'AQ-2', 'Trading & Ekspor Hasil Budidaya',
   'Realisasi pengiriman ekspor udang bersama mitra ekspor (PT FIR / mitra lain)',
   'department', 1, 'pengiriman', 'quarter', false),
  ('AQ', 'AQ-3', 'Proyek Budidaya & Kemitraan',
   'Pendanaan (PKS investor), pengadaan sesuai RAB, & eksekusi siklus budidaya Aquagrowth (Serang, Magelang, Kendal/Tuban/Jepara)',
   'department', 3, 'lokasi', null, false),
  ('AQ', 'AQ-4', 'Proyek Budidaya & Kemitraan',
   'Pengembangan uji coba hingga operasional mitra RAS rumahan',
   'department', 38, 'mitra', null, false),
  ('AQ', 'AQ-5', 'Edukasi & Standar Operasional',
   'Pelaksanaan workshop budidaya bersama partner',
   'department', 3, 'workshop', 'quarter', false),
  ('AQ', 'AQ-6', 'Edukasi & Standar Operasional',
   'Pengesahan & penerapan SOP Pendamping Aquagrowth dan alur proses budidaya di seluruh lokasi aktif',
   'department', 100, '%', null, false),

  -- ==================== BDS: Business Development & Sales (11 KPI) ====================
  ('BDS', 'BDS-1', 'Penjualan Teknologi',
   'Penjualan Panel Surya (PLTS)',
   'department', 40, 'unit', 'quarter', false),
  ('BDS', 'BDS-2', 'Penjualan Teknologi',
   'Penjualan Brush Aerator',
   'department', 120, 'unit', 'quarter', false),
  ('BDS', 'BDS-3', 'Penjualan Teknologi',
   'Penjualan Mini Aerator',
   'department', 245, 'unit', 'quarter', false),
  ('BDS', 'BDS-4', 'Penjualan Teknologi',
   'Penjualan EBII System',
   'department', 50, 'unit', 'quarter', false),
  ('BDS', 'BDS-5', 'Penjualan Teknologi',
   'Penjualan Smart Energy',
   'department', 140, 'unit', 'quarter', false),
  ('BDS', 'BDS-6', 'Penjualan Non-Teknologi',
   'Kemitraan aktif Crustagenik',
   'department', 75, 'mitra', 'quarter', false),
  ('BDS', 'BDS-7', 'Penjualan Non-Teknologi',
   'Penjualan Krasty Food',
   'department', 300, 'toples', 'quarter', false),
  ('BDS', 'BDS-8', 'Pendanaan Grant & CSR',
   'Pengajuan proposal grant (target kumulatif pendanaan disetujui US$2 juta)',
   'department', 6, 'proposal', 'quarter', false),
  ('BDS', 'BDS-9', 'Pendanaan Grant & CSR',
   'Pengajuan proposal CSR (dengan target minimal 1 program disetujui)',
   'department', 4, 'proposal', 'quarter', false),
  ('BDS', 'BDS-10', 'Strategi Pasar, Jaringan & Pembiayaan',
   'Jaringan champion farmers aktif, didukung riset pasar (200 responden) & proyeksi penjualan tahunan',
   'department', 25, 'champion farmers', 'quarter', false),
  ('BDS', 'BDS-11', 'Strategi Pasar, Jaringan & Pembiayaan',
   'Skema pembiayaan / cicilan teknologi Crustea disepakati bersama lembaga keuangan',
   'department', 1, 'skema', null, false);

commit;

-- ---------- Pemeriksaan (hanya membaca): pastikan jumlah per departemen tepat 48 ----------
select dept_code, count(*) as jumlah_kpi
  from kpi_items
 group by dept_code
 order by dept_code;
