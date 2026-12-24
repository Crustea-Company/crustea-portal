// Mengisi/memperbarui SOP "panduan aplikasi" (kode APP-xx) di halaman Prosedur.
// node --env-file=.env.local scripts/isi-panduan-aplikasi.mjs
// Butuh SUPABASE_SECRET_KEY. Dicocokkan berdasarkan kode SOP; prosedur dengan judul di `replaces`
// (mis. "To-do list" lama) diganti isinya supaya tidak dobel. Boleh dijalankan ulang.
// Pola setiap SOP: link ke menu > Tujuan > Siapa > Langkah > Aturan penting > Kalau ada masalah > Kata kunci.
// Gambar: baris "![keterangan](/prosedur/gambar/<nama>)", file <nama>.png di panduan-gambar/ (lihat README di sana).

import { createClient } from "@supabase/supabase-js";

const PROCEDURES = [
  {
    code: "APP-01",
    title: "Panduan: Log Kerja (ATS)",
    sort: 101,
    dept: "CA",
    body: `> Buka menu **[Log Kerja](/log-kerja)**. Berlaku untuk semua karyawan yang wajib ATS.

**Tujuan:** mencatat pekerjaan harian sebagai dasar ketercapaian jam kerja (ATS). Ketercapaian yang sudah dikunci dipakai sebagai dasar remunerasi.

**Siapa:** semua karyawan. CEO, CTO, dan Head of Corporate Affairs tidak wajib ATS (tetap boleh mencatat, tetapi tidak masuk laporan ketercapaian).

### Mencatat pekerjaan

1. Buka menu **Log Kerja**. Di bagian **Catat pekerjaan**, isi:
   - **Tanggal**: hari pekerjaan dilakukan (bawaan: hari ini; tidak boleh tanggal yang akan datang).
   - **Durasi**: jam dan menit (menit 0–59; total harus lebih dari 0). Satu catatan maksimal 24 jam, dan **total semua log Anda pada satu tanggal juga maksimal 24 jam**.
   - **Aktivitas**: apa yang dikerjakan, singkat dan jelas. Contoh: *Rapat dengan BUMDES Amanah*.
   - **Tugas** dan **Proyek** (boleh kosong): hubungkan log dengan tugas Anda yang belum selesai dan/atau proyek yang masih berjalan, supaya terlihat berapa jam yang dipakai untuk apa.
   - **Bukti** (boleh kosong): link dokumen/foto atau keterangan singkat, plus bisa langsung **Unggah File / Ambil Foto** (foto, PDF, dokumen Office, atau video pendek hingga 25 MB/file) di bagian **Lampiran file** — berlaku juga di pop-up *Catat Log* cepat pada halaman **Tugas**.
2. Tekan **Simpan log**. Log langsung muncul di daftar **Log saya**. Kolom aktivitas, durasi, dan bukti dikosongkan lagi; tanggal tetap, jadi Anda bisa langsung mencatat pekerjaan berikutnya di hari yang sama.
3. Satu hari boleh berisi beberapa log. Catat sebaiknya setiap hari, jangan ditumpuk di akhir periode.

### Membaca kartu ringkasan

- **Sisa jam minggu ini** = jam mingguan Anda dikurangi jam yang sudah dicatat minggu ini (Senin–Minggu). Bila sudah terpenuhi, kartu menampilkan **Target tercapai**.
- **Ketercapaian periode berjalan** = total jam periode ini ÷ ekspektasi bulanan, lengkap dengan garis progres.
- **Estimasi gaji periode ini** (hanya untuk Anda sendiri, muncul bila Anda wajib ATS dan sudah punya log di periode berjalan) = gaji Anda ÷ ekspektasi menit bulanan × menit yang sudah tercatat, paling banyak sebesar gaji penuh (tidak ada lembur). Ini perkiraan, **bukan slip gaji resmi**.

| Status kerja | Jam mingguan | Ekspektasi bulanan (× 4) |
|---|---|---|
| PKWTT | 40 jam | 160 jam |
| PKWT | 20 jam | 80 jam |
| Intern | 10 jam | 40 jam |

### Mengubah, menghapus, melihat periode lain

1. Di **Log saya**, pilih **Periode** untuk melihat log periode lain.
2. Tekan **Ubah** pada sebuah log untuk memperbaiki isinya, lalu **Simpan perubahan**. Tekan **Hapus** untuk menghapusnya.
3. Tombol **Ubah**/**Hapus** hanya ada selama periodenya **belum ditutup**.
4. **Unduh Excel** (bagian bawah halaman) untuk mengunduh log per periode.
5. Bagian **Riwayat ketercapaian (periode ditutup)** menampilkan nilai yang sudah dikunci per periode.
6. Bagian **Jam per tugas/proyek di periode ini** merangkum jam yang Anda hubungkan ke tugas dan proyek.
7. Bagian **Slip gaji** muncul setelah admin menerbitkan slip Anda. Tekan **Unduh PDF**; slip resmi memuat kode verifikasi dan QR yang bisa dicek siapa saja di halaman Verifikasi slip.

### Aturan penting

- **Periode bulanan** berjalan dari **tanggal 29 bulan lalu sampai tanggal 28 bulan ini**. Log tanggal 29–31 masuk periode bulan berikutnya (otomatis).
- Setelah admin **menutup periode**, ketercapaian dikunci dan **tidak dihitung ulang**. Log yang ditambahkan untuk periode yang sudah ditutup diberi tanda **Koreksi** dan tidak mengubah nilai yang dikunci.
- Hanya admin yang boleh mengubah/menghapus log di periode yang sudah ditutup (atau log milik orang lain). Setiap perubahan admin wajib disertai alasan dan tercatat di riwayat perubahan. Karyawan hanya bisa menghapus log miliknya sendiri.
- Hari libur nasional **tidak mengurangi** jam mingguan Anda.
- Periode **hanya dihitung sejak tanggal masuk** Anda: periode sebelum tanggal masuk tidak muncul di rekap gaji.

### Kalau ada masalah

- **"Tanggal tidak boleh di masa depan"**: pilih tanggal hari ini atau sebelumnya.
- **"Durasi harus lebih dari 0"**: isi jam atau menit.
- **"Durasi tidak boleh lebih dari 24 jam"** atau log ditolak karena total tanggal itu melewati 24 jam: catat pekerjaan pada tanggal yang sebenarnya, jangan ditumpuk di satu hari.
- **Tugas atau proyek tidak ada di pilihan**: pilihan hanya memuat tugas Anda yang belum selesai dan proyek yang belum Selesai/Batal. Kosongkan bila log tidak terkait.
- **Salah isi di periode yang sudah ditutup**: hubungi admin (Corporate Affairs) dan sebutkan log mana serta alasannya.
- **"Sesi login berakhir"**: masuk lagi lewat link email, lalu ulangi.

Kata kunci: ATS, log harian, jam kerja, timesheet, catat pekerjaan, ketercapaian, periode, tutup periode, koreksi, unduh excel, estimasi gaji, slip gaji, tugas, proyek, 24 jam`,
  },
  {
    code: "APP-02",
    title: "Panduan: Menambahkan & mengelola Tugas",
    sort: 102,
    dept: "CA",
    replaces: "To-do list",
    body: `> Buka menu **[Tugas](/tugas)**. Semua karyawan bisa melihat semua tugas (transparansi lintas departemen).

**Tujuan:** mencatat, membagi, dan memantau pekerjaan (to-do & sprint) per departemen sampai selesai.

**Siapa:** semua karyawan. Hak mengubah:

| Peran | Tambah tugas | Ubah status & isi | Hapus |
|---|---|---|---|
| Staff | Di departemen sendiri | Tugas yang ia menjadi PIC-nya | — |
| Head | Di departemen sendiri | Semua tugas departemennya | Tugas departemennya |
| CEO | Semua departemen | Semua tugas | — |
| Admin | Semua departemen | Semua tugas | Semua tugas |

### Menambahkan tugas

1. Di halaman **Tugas**, tekan tombol bulat **+** (*Tambah tugas*).
2. Isi **Judul tugas**, **Departemen**, **Status**, **Tanggal mulai**, **Deadline**, dan **Sprint** (atau *Tanpa sprint*). Centang **Prioritas** bila mendesak.
3. Pilih **PIC (minimal satu)**: klik nama untuk memilih/melepas, lalu **Selesai memilih**. Tambahkan **Support** bila ada yang membantu.
4. Bila perlu, isi **Program** (bila tugas bagian dari sebuah program; lihat *Panduan: Program & Prioritas*), **Workstream**, **Output** (hasil yang diharapkan), dan **Keterangan**.
5. Tekan **Tambah tugas**. Kode tugas (mis. *CA-102*) dibuat otomatis. Tugas beserta PIC/support tersimpan **sekaligus**: bila ada yang gagal, seluruhnya dibatalkan, jadi tidak ada tugas setengah jadi.

### Mengelola tugas

1. **Ubah status** lewat pilihan status di kartu: **Belum Mulai → Berjalan → Pending → Selesai**.
2. **Pending**: saat status diubah ke Pending, panel **Pengingat** terbuka. Isi **Ingatkan saya pada** (tanggal & jam) lalu **Simpan pengingat**. Pengingat bersifat **pribadi**: hanya Anda yang menerimanya (di lonceng notifikasi).
3. **Catatan**: tekan **Catatan**, tulis, lalu **Tambahkan catatan**. Catatan terlihat oleh semua karyawan, dan semua **PIC** tugas itu (selain penulisnya) mendapat notifikasi **Komentar** di lonceng.
4. **Delegasikan**: tekan **Delegasikan**, pilih orang di **Delegasikan kepada**. Orang itu ditambahkan sebagai PIC (PIC lama tetap) dan mendapat notifikasi. Siapa pun yang ditambahkan sebagai PIC, lewat cara apa pun (form, Excel, ubah massal), otomatis mendapat notifikasi.
5. **Ubah**: mengganti judul, deadline, PIC/support, dll., lalu **Simpan perubahan**. **Hapus** hanya untuk head (departemennya) dan admin.
6. **Pilih banyak**: centang beberapa tugas sekaligus untuk mengubah status, sprint, prioritas, deadline, atau menambah PIC, lalu **Terapkan ke … tugas** (maksimal 500 tugas sekali jalan; tugas yang bukan wewenang Anda dilewati dan dilaporkan).
7. **Banyak tugas sekaligus lewat Excel**: bagian **Ubah banyak tugas lewat Excel** (lihat *Panduan: Ubah banyak data lewat Excel*).

### Tugas berulang (rutin) & duplikat tugas

1. **Membuat tugas berulang otomatis**: tekan **+ Tambah tugas**, lalu pilih jenis **↻ Berulang (Rutin)**. Pilih frekuensinya (*Tiap hari kerja*, *Mingguan*, *Tiap 2 minggu*, *Bulanan*, *Kuartalan*, atau *Setelah selesai*), pilih hari/tanggal, lalu simpan. Sistem akan menampilkan pratinjau 3 jadwal berikutnya sebelum disimpan.
2. **Cara kerjanya**: sistem **tidak** membuat 50 kartu sekaligus, melainkan melahirkan **1 kartu tugas baru setiap kali siklusnya tiba** (otomatis setiap pagi pukul 06.00 WIB, langsung masuk ke periode bi-weekly yang sesuai, dengan checklist bawaan dalam kondisi bersih). Dengan begitu riwayat selesai per siklus dan jam log kerja (ATS) tetap rapi.
3. **Kelola jadwal rutin**: tekan tombol **↻ Tugas Rutin** di kanan atas halaman Tugas untuk melihat daftar jadwal, **Jeda** sementara (mis. saat libur panjang), **Ubah** aturan siklus ke depan, **+ Buat sekarang** bila ingin memunculkan kartu lebih awal, atau **Hapus jadwal** (kartu lama tidak ikut terhapus).
4. **Filter & penanda**: kartu dari jadwal rutin bertanda **↻** (mis. *↻ Mingguan*). Gunakan filter **Semua | Sekali jalan | ↻ Rutin** untuk memisahkan tugas proyek sekali jalan dari rutinitas harian/mingguan.
5. **Duplikat tugas (1 klik)**: buka detail tugas mana pun lalu tekan **Duplikat** untuk menyalin isi tugas beserta sub-tugas (checklist bersih) menjadi tugas baru — cocok untuk pekerjaan semi-rutin yang jadwalnya tidak tetap.

### Mencari dan mengurutkan

- **Cari tugas**: ketik di kotak pencarian; daftar langsung tersaring (judul, kode, output, catatan, nama PIC/support). Huruf besar/kecil diabaikan, semua kata harus ada, kata yang cocok diberi warna.
- **Filter**: departemen, sprint/periode, jenis (*Semua / Sekali jalan / Rutin*), PIC (*Saya sebagai PIC* untuk tugas Anda), status, rentang deadline, **Hanya yang terlambat**, **Hanya prioritas**.
- **Urutkan**: Deadline, Prioritas, Judul A-Z, atau **Terbaru dibuat**; pilih arahnya di sebelahnya.
- **Tampilan**: Daftar, Grid, Kanban, atau Per PIC.
- Bawaan halaman memuat sprint berjalan + mendatang; pilih sprint lain di filter **Sprint** bila perlu.

### Aturan penting

- Tugas yang **lewat deadline dan belum Selesai** otomatis bertanda **Terlambat**.
- PIC menerima notifikasi deadline **H-3, H-2, dan H-1**.
- Setiap tambah/ubah/hapus tugas serta PIC/support tercatat di **[Riwayat](/tugas/riwayat)**.
- **Menambah atau melepas PIC/support** hanya bisa oleh yang boleh mengubah tugas itu (PIC-nya, head departemen tugas, CEO, admin). Pengecualian: orang yang baru membuat tugas boleh mengisi PIC saat membuatnya.
- Memindahkan tugas ke departemen lain hanya boleh admin/CEO.
- Anda bisa menautkan tugas ke log kerja harian (lihat *Panduan: Log Kerja*) dan ke **[Tanggung jawab](/tanggung-jawab)** Anda.
- Kode **SOP** di kartu tugas bisa diklik untuk membuka prosedurnya.

### Kalau ada masalah

- **Tombol Ubah/Delegasikan tidak muncul**: Anda bukan PIC tugas itu. Minta PIC atau head departemen untuk mengubahnya, atau minta didelegasikan.
- **Tugas tidak terlihat**: periksa filter (terutama **Sprint** dan **Status**), atau pilih *Semua sprint*.
- **Tidak bisa menambah tugas di departemen lain**: hanya admin/CEO yang bisa; minta head departemen tersebut.

Kata kunci: to-do, todo list, tugas, tugas rutin, tugas berulang, recurring, duplikat tugas, sprint, periode, kanban, PIC, support, delegasi, pengingat, pending, terlambat, deadline, catatan tugas, komentar, notifikasi, riwayat tugas, program, excel`,
  },

  // ---------- Bagian B: pengajuan & persetujuan ----------
  {
    code: "APP-03",
    title: "Panduan: Pengajuan (cara kerja umum)",
    sort: 103,
    dept: "CA",
    body: `> Buka menu **[Pengajuan](/pengajuan)**. Berlaku untuk reimburse, permintaan pembayaran, pengadaan, perjalanan dinas, dan klaim komisi.

**Tujuan:** memahami cara mengajukan, memantau status, dan memperbaiki pengajuan, apa pun jenisnya.

**Siapa:** semua karyawan (pemohon). Peninjau lihat *Panduan: Review F&A & persetujuan CEO*.

### Membuat pengajuan

1. Buka **Pengajuan**. Di bagian atas ada tombol untuk setiap jenis: **+ Ajukan reimburse**, **+ Permintaan pembayaran**, **+ Pengadaan barang/jasa**, **+ Perjalanan dinas**, **+ Klaim komisi**.
2. Isi formnya (lihat panduan per jenis), lalu tekan tombol kirim di bagian bawah.
3. Nomor pengajuan dibuat otomatis, mis. *RB-…* (reimburse), *PP-…* (pembayaran), *PD-…* (dinas). Peninjau langsung mendapat notifikasi.

### Biaya proyek (opsional)

Form reimburse, permintaan pembayaran, pengadaan, dan perjalanan dinas punya bagian **Biaya proyek? > Dibebankan ke proyek**. Bila pengajuan ini biaya sebuah proyek, pilih proyeknya (dan **Pos anggaran**-nya bila tahu). Saat F&A menandai pengajuan dibayar (dinas: saat uang muka dicairkan, atau saat selesai bila tanpa uang muka), nilainya **otomatis masuk jurnal proyek** di Dashboard realisasi: tidak perlu diketik ulang. Proyek yang sudah Selesai/Batal tidak bisa dipilih.

### Lampiran = unggah file langsung atau tempel link

Bukti nota, invoice, dan dokumen lain kini bisa **diunggah langsung** lewat tombol **📎 Unggah File / Ambil Foto** (foto, PDF, Word/Excel/PPT/CSV, atau video pendek, maks. 25 MB per file, hingga 10 lampiran per bagian). Foto dari kamera HP otomatis diperkecil agar cepat. Semua file disimpan **privat** di Google Drive perusahaan dan hanya bisa dibuka lewat portal oleh pihak yang berhak. Bila lebih dari 1 file diunggah, portal menyediakan tombol **📁 Buka Folder / Galeri** untuk melihat pratinjau semuanya sekaligus. Anda juga tetap bisa menempel **link** (Google Docs/Drive) bila diinginkan; pastikan izin link bisa dibuka Finance. Lihat detail lengkap di *Panduan: Unggah file lampiran (Google Drive perusahaan)*.

### Memantau status

- Halaman **Pengajuan** dibagi menjadi **Perlu tindakan Anda**, **Sedang berjalan**, dan **Selesai**.
- Klik sebuah pengajuan untuk melihat rincian, status, dan **riwayat** (siapa mengubah apa, kapan, dengan catatan apa).
- Status umum: **Belum di-review → Sedang di-review → Diterima → Ditransfer**. Jenis tertentu punya langkah tambahan (mis. *Menunggu CEO*, *Surat tugas terbit*, *PO terbit*). **Klaim komisi** tidak ditransfer F&A: setelah *Diterima*, komisinya dibayar lewat **slip gaji** (lihat *Panduan: Klaim komisi*).
- Setiap perubahan status dan catatan baru muncul di **lonceng notifikasi**.

### Batas waktu (SLA)

- Setiap status maksimal **2 hari kerja** (Sabtu, Minggu, dan hari libur tidak dihitung). Batasnya tampil sebagai **Batas SLA** di rincian.
- Bila terlewati, pengajuan bertanda **Lewat SLA** dan peninjau mendapat pengingat.

### Catatan, perbaikan, dan penolakan

1. Di halaman rincian, tulis di kolom catatan (*Tulis catatan untuk F&A*) lalu **Kirim catatan** untuk bertanya atau menambah informasi.
2. Bila status **Perlu perbaikan**: baca catatan peninjau, tekan **Perbaiki & kirim ulang**, ubah isinya, lalu **Simpan & kirim ulang**.
3. Bila status **Ditolak**: alasan penolakan ada di riwayat. Ajukan baru bila memang perlu.
4. **Tarik pengajuan**: bila statusnya *Perlu perbaikan* dan Anda tidak jadi mengajukannya, tekan **Tarik pengajuan** dan tulis alasannya. Status menjadi **Ditolak** dan tidak bisa dikirim ulang.
5. Selama berstatus *Belum di-review* atau sesudahnya, isi pengajuan tidak bisa diubah sendiri. Kirim catatan bila ada yang salah.

### Aturan penting

- Satu pengajuan = satu transaksi/kebutuhan.
- Anda tidak bisa memutuskan pengajuan milik Anda sendiri. Satu pengecualian yang disengaja: **admin** boleh menyetujui pengajuannya sendiri sampai tahap CEO.
- Bila sebuah tahap menunggu tindakan tetapi tidak ada orang lain yang berhak memutuskannya, **admin mendapat notifikasi "Perlu tindakan admin"**.
- Nilai **≥ Rp5.000.000**: CEO menerima notifikasi; untuk permintaan pembayaran dan pengadaan, CEO juga harus menyetujui.

### Kalau ada masalah

- **Lewat SLA tanpa kabar**: kirim catatan di pengajuan tersebut, atau hubungi Finance & Accounting.
- **Salah jenis form**: bila statusnya *Perlu perbaikan*, tekan **Tarik pengajuan**; selain itu kirim catatan ke F&A agar ditolak, lalu ajukan lagi dengan form yang benar.

Kata kunci: pengajuan, status, SLA, 2 hari kerja, perlu perbaikan, ditolak, catatan, notifikasi, nomor pengajuan, lampiran, link, tarik pengajuan, biaya proyek, dibebankan ke proyek`,
  },
  {
    code: "APP-04",
    title: "Panduan: Klaim reimburse",
    sort: 104,
    dept: "CA",
    body: `> Ajukan lewat **[Pengajuan > + Ajukan reimburse](/pengajuan/reimburse/baru)**. Cara kerja umum: *Panduan: Pengajuan (cara kerja umum)*.

**Tujuan:** mengganti uang pribadi yang Anda pakai untuk keperluan perusahaan.

**Siapa:** semua karyawan, nominal berapa pun. Ditinjau Finance & Accounting (F&A).

### Langkah

1. Buka **Pengajuan**, tekan **+ Ajukan reimburse**.
2. Isi form:
   - **Tanggal transaksi**: tanggal pembelian/pembayaran, **bukan** tanggal mengisi form.
   - **Uraian transaksi**: satu kalimat ringkas. Contoh: *Transport & konsumsi pameran ISEF 2026, 17–19 Okt*.
   - **Detail transaksi** (boleh kosong): rincian per item, satu baris per item.
   - **Kategori transaksi** (boleh lebih dari satu), mis. Biaya Transportasi, Biaya Konsumsi. Pilih **Lainnya** lalu tulis sendiri bila tidak ada yang cocok.
   - **Jumlah (Rp)**: total yang diminta, angka saja.
   - **Bukti nota**: klik **📎 Unggah File / Ambil Foto** untuk mengunggah foto/PDF nota langsung ke Drive perusahaan (boleh beberapa file sekaligus), atau tempel link bila sudah ada.
   - **Dibebankan ke proyek** (opsional): isi bila ini biaya sebuah proyek (lihat *Panduan: Pengajuan*, bagian Biaya proyek).
   - **Mission report**: isi **Kegiatan**, **Deskripsi kegiatan**, **Hasil kegiatan**, **Evaluasi dan rekomendasi**. Bila tidak ada, centang **Tidak ada mission report** dan isi **Alasan** (mis. *one-time purchase, pembelian meterai*).
3. Tekan **Kirim pengajuan**.
4. Pantau statusnya: **Belum di-review → Sedang di-review → Diterima → Ditransfer**. Saat ditransfer, F&A mencatat tanggal transfer (dan bisa melampirkan bukti transfer).

### Aturan penting

- Satu pengajuan = satu transaksi. Beberapa nota untuk satu transaksi = unggah beberapa file atau beberapa link bukti dalam satu pengajuan (otomatis dikelompokkan rapi ke 1 folder).
- Nilai ≥ Rp5.000.000: CEO mendapat notifikasi (tidak perlu persetujuan CEO).
- Setiap status maksimal 2 hari kerja.

### Reimburse ongkir kiriman

Bila Anda **menalangi ongkir** sebuah pengiriman alat (di kiriman, pembayarnya diisi *ditalangi karyawan*), buka halaman kiriman itu dan tekan **Ajukan reimburse ongkir**. Form terisi dari data kiriman. Satu kiriman hanya boleh punya satu reimburse ongkir yang masih berjalan, nilainya tidak boleh melebihi ongkir kiriman, dan bagian *Dibebankan ke proyek* dikosongkan (ongkir proyek sudah masuk jurnal lewat kirimannya).

### Kalau ada masalah

- **"Pilih minimal satu kategori transaksi"**: centang setidaknya satu kategori.
- **"Unggah bukti nota / tempel link bukti nota"**: bukti wajib diisi (minimal 1 file unggahan atau 1 link).
- **Perlu perbaikan**: buka pengajuan, tekan **Perbaiki & kirim ulang**, lalu **Simpan & kirim ulang**. Tidak jadi mengajukan: **Tarik pengajuan**.
- **Tombol Ajukan reimburse ongkir tidak ada**: kiriman batal, ongkirnya belum diisi, ongkirnya dibayar F&A langsung atau ditanggung customer, atau reimburse ongkir kiriman itu sudah ada.

Kata kunci: reimburse ongkir, reimburse, reimbursement, ganti uang, nota, kuitansi, bukti pembayaran, mission report, transfer`,
  },
  {
    code: "APP-05",
    title: "Panduan: Permintaan pembayaran",
    sort: 105,
    dept: "CA",
    body: `> Ajukan lewat **[Pengajuan > + Permintaan pembayaran](/pengajuan/pembayaran/baru)**. Cara kerja umum: *Panduan: Pengajuan (cara kerja umum)*.

**Tujuan:** meminta F&A membayar langsung ke vendor/pihak lain (bukan mengganti uang pribadi; untuk itu pakai reimburse).

**Siapa:** semua karyawan. Ditinjau F&A; nilai ≥ Rp5.000.000 juga disetujui CEO.

### Langkah

1. Buka **Pengajuan**, tekan **+ Permintaan pembayaran**.
2. Isi form:
   - **Prioritas pembayaran**: *Segera* (urgent / jatuh tempo hari ini), *Normal* (sesuai jadwal), atau *Tunda / terjadwal*.
   - **Tanggal pembayaran** yang diminta.
   - **Metode pembayaran**: QRIS, Virtual Account, Bank Transfer, atau Lainnya (tulis sendiri).
   - **Jumlah (Rp)**.
   - **Vendor / nama penerima dan wilayah**. Contoh: *PT Cahya Jaya Abadi Bandung*.
   - **Nomor rekening / VA / QRIS**, sertakan nama bank dan nama pemilik rekening.
   - **Tujuan pembayaran**. Contoh: *Pelunasan invoice pakan udang batch Oktober*.
   - **Invoice atau dokumen pendukung**: link.
   - **Terkait kontrak**: *Sesuai kontrak yang sudah ada dengan vendor* dan/atau *Pembayaran sekali*.
   - **Dibebankan ke proyek** (opsional): isi bila ini biaya sebuah proyek (lihat *Panduan: Pengajuan*, bagian Biaya proyek).
3. Tekan **Kirim permintaan**.

### Alur status

1. **Belum di-review → Sedang di-review** (F&A).
2. F&A menekan **Terima**:
   - di bawah Rp5 juta → **Diterima**;
   - **≥ Rp5 juta → Menunggu CEO**, lalu CEO menekan **Setujui (CEO)** → **Diterima**.
3. F&A membayar dan menekan **Tandai ditransfer** (dengan tanggal transfer) → **Ditransfer**.

### Aturan penting

- Prioritas **Segera** tampil paling atas di antrian F&A dan berlabel merah. Pakai hanya bila benar-benar jatuh tempo.
- Setiap status maksimal 2 hari kerja.
- Bila dibebankan ke proyek, saat F&A menandai **Tandai ditransfer**, nilainya masuk jurnal proyek sebagai biaya (atau Capex bila pos anggarannya Capex) dan PIC proyek diberi tahu.
- Admin boleh menyetujui permintaannya sendiri sampai tahap CEO; selain admin, pemohon tidak bisa memutuskan pengajuannya sendiri.

### Kalau ada masalah

- **"Centang minimal satu pilihan"**: isi bagian *Terkait kontrak*.
- **Menunggu CEO terlalu lama**: kirim catatan di pengajuan, atau hubungi F&A.

Kata kunci: permintaan pembayaran, bayar vendor, invoice, transfer, rekening, virtual account, QRIS, segera, urgent, persetujuan CEO`,
  },
  {
    code: "APP-06",
    title: "Panduan: Perjalanan dinas",
    sort: 106,
    dept: "CA",
    body: `> Ajukan lewat **[Pengajuan > + Perjalanan dinas](/pengajuan/dinas/baru)**. Tarif & aturan lengkap: prosedur *Penugasan perjalanan dinas*.

**Tujuan:** mengajukan penugasan dinas, mendapat surat tugas, uang muka (bila perlu), dan menyelesaikan laporannya.

**Hanya untuk tugas yang komersil bagi perusahaan**, misalnya client meeting, closing, visit calon investor, kunjungan partnership, signing agreement, pelatihan, atau negosiasi dengan klien. Perjalanan yang tidak punya nilai komersil bagi perusahaan tidak mendapat uang dinas.

**Siapa:** pemohon (karyawan yang berangkat), penugas (head/pimpinan yang menugaskan), Corporate Affairs (surat tugas), Finance (verifikasi & uang muka).

### Langkah pemohon

1. Buka **Pengajuan**, tekan **+ Perjalanan dinas**. Ajukan **minimal 3 hari kerja** sebelum berangkat.
2. Isi form:
   - **Ditugaskan oleh**: pilih penugas (head/pimpinan yang menugaskan).
   - **Tujuan / lokasi** dan **Target tugas**. Di Target tugas, tulis klien atau mitra yang dituju dan **nilai komersilnya bagi perusahaan**. Penugas dan Finance dapat menolak tugas yang tidak komersil.
   - **Tanggal berangkat** dan **Tanggal kembali**.
   - **Jarak (km)**: isi **jarak dari rumah Anda ke lokasi acara** (bukan dari kantor), sesuai Google Maps. Jarak ini menentukan zona (Lokal ≤ 30 km, Dalam provinsi ≤ 150 km, Luar provinsi). Di form tulisannya masih "Jarak dari kantor"; tetap isi dengan jarak dari rumah.
   - **Tiket pesawat/kereta/bus (estimasi)**, **Kendaraan pribadi (km pulang-pergi)**, **Estimasi representasi** (plafon per kegiatan: Direktur Rp700.000, Head dan Leader Rp500.000, lainnya Rp300.000).
   - **Uang muka diminta?** Ya/Tidak. Uang muka boleh diminta, termasuk untuk uang harian.
   - **Dibebankan ke proyek** (opsional): isi bila dinas ini biaya sebuah proyek. Estimasi biaya masuk jurnal proyek saat uang muka dicairkan (atau saat dinas selesai bila tanpa uang muka); sesuaikan dengan FPTD.
3. Periksa kotak **Perhitungan estimasi** (zona, jumlah hari, uang harian, hotel, transport, total). Angkanya dihitung otomatis dari golongan jabatan Anda. Perhitungan memakai semua hari kalender; **Sabtu, Minggu, dan libur hanya dibayar bila ada agenda tugas; Finance menyesuaikan saat verifikasi.**
4. Bila kurang dari 3 hari kerja sebelum berangkat, tulis **alasan darurat**.
5. Tekan **Kirim penugasan**.
6. Setelah kembali, buka pengajuan dan tempel link FPTD & **laporan misi** di bagian **FPTD & laporan misi**, lalu tekan **Kirim FPTD & laporan misi**. Batasnya **3 hari kerja** setelah kembali (tertulis di rincian). Dinas baru dinyatakan selesai dan diperhitungkan (selisih dengan uang muka) setelah laporan misi masuk.

### Alur status

1. **Diajukan** → penugas menekan **Setujui penugasan** → **Disetujui penugas**.
2. Corporate Affairs menekan **Terbitkan surat tugas** → **Surat tugas terbit** (nomor *ST-…* otomatis).
3. Finance menekan **Verifikasi Finance** → **Diverifikasi Finance**.
4. Bila uang muka diminta: Finance menekan **Tandai uang muka dicairkan** (dengan tanggal) → **Uang muka dicairkan**.
5. Setelah FPTD & laporan misi masuk, Finance menekan **Tandai selesai** → **Selesai**.

### Langkah penugas / Corporate Affairs / Finance

- Penugasan yang menunggu Anda muncul di **Pengajuan > Perlu tindakan Anda** dan di lonceng notifikasi.
- Buka pengajuannya, periksa isinya, lalu tekan tombol tahap Anda. **Perlu perbaikan** dan **Tolak** wajib disertai catatan.

### Aturan penting

- Golongan jabatan diatur admin (Admin > Karyawan); tarif per golongan di Admin > Tarif dinas.
- Angka estimasi di form hanya perkiraan: saat disimpan, **sistem menghitung ulang** dengan rumus dan tarif resmi, jadi angka di pengajuan bisa berbeda dari yang tampil di layar. **Penugas** harus head, CEO, atau admin yang aktif.
- Di atas form ada tautan **Baca SOP: …** ke prosedur dinas lengkap.
- Uang dinas hanya untuk tugas **komersil** bagi perusahaan, dengan surat tugas atau perintah dari atasan.
- Zona **Lokal** tidak mendapat uang harian: transport (Rp30.000–100.000) dan makan (Rp50.000–100.000) diganti sesuai nota.
- Sabtu, Minggu, dan libur hanya dibayar bila ada agenda tugas; Finance menyesuaikan saat verifikasi.
- Representasi tidak boleh melebihi plafon golongan, wajib ada bukti (struk/invoice), hanya untuk rapat atau kegiatan kerja resmi, dan tidak boleh untuk keperluan pribadi.
- Pengeluaran melebihi plafon menjadi tanggung jawab pribadi kecuali ada persetujuan khusus.
- FPTD & laporan misi yang lewat batas bertanda **Terlambat**.

### Kalau ada masalah

- **"Representasi melebihi plafon golongan Anda"**: kurangi nilai representasi sampai sesuai plafon.
- **Golongan/tarif tidak sesuai**: hubungi admin (Corporate Affairs).
- **"Tanggal kembali tidak boleh sebelum tanggal berangkat"**: periksa tanggal.

Kata kunci: dinas, perjalanan dinas, surat tugas, ST, uang muka, uang harian, hotel, FPTD, laporan misi, penugas, golongan`,
  },
  {
    code: "APP-07",
    title: "Panduan: Pengadaan barang & jasa",
    sort: 107,
    dept: "TO",
    body: `> Ajukan lewat **[Pengajuan > + Pengadaan barang/jasa](/pengajuan/pengadaan/baru)**. Aturan lengkap: prosedur *Permohonan pengadaan*.

**Tujuan:** setiap pembelian dibandingkan vendornya, disetujui sesuai wewenang, dan dibayar setelah barang/jasa diterima sesuai PO.

**Siapa:** pemohon, head departemen pemohon, TechOps (TO), Finance, Head F&A, CEO (nilai ≥ Rp5 juta).

### Langkah pemohon

1. Buka **Pengajuan**, tekan **+ Pengadaan barang/jasa**.
2. Isi **Judul kebutuhan** (mis. *Laptop untuk staf Digital Marketing*), **Spesifikasi** (merek/tipe, ukuran, kapasitas, atau lingkup jasa), **Jumlah** + **Satuan**, **Estimasi harga total (Rp)**, **Sudah dianggarkan?**, **Tanggal dibutuhkan**, lampiran (unggah file atau tempel link, boleh kosong), dan **Dibebankan ke proyek** (opsional; lihat *Panduan: Pengajuan*, bagian Biaya proyek).
3. Tekan **Kirim permohonan**. Head departemen Anda meninjau maksimal 1×24 jam.
4. Saat barang/jasa datang (status **PO terbit**), cek jumlah, spesifikasi, dan kondisi, lalu tekan **Diterima sesuai (GRN/BAST)**, atau **Retur ke vendor** (wajib catatan) bila tidak sesuai.

### Alur status & siapa yang menekan

| Tahap | Siapa | Tombol | Status sesudahnya |
|---|---|---|---|
| 1 | Head dept pemohon | **Setujui PR** | Disetujui head |
| 2 | TechOps | isi ≥ 3 vendor, pilih rekomendasi, **Kirim perbandingan ke Finance** | Vendor dibandingkan |
| 3 | Finance | **Verifikasi Finance** (cek kelengkapan, anggaran, duplikasi) | Diverifikasi Finance |
| 4 | Head F&A | pilih vendor & metode, **Setujui vendor & metode** | Disetujui Head F&A (≥ Rp5 jt: Menunggu CEO) |
| 5 | CEO (≥ Rp5 jt) | **Setujui (CEO)** | Disetujui CEO |
| 6 | Finance | **Terbitkan PO** (nomor *PO-…* otomatis) | PO terbit |
| 7 | TechOps / pemohon | **Diterima sesuai (GRN/BAST)** atau **Retur ke vendor** → **Pengganti diterima sesuai** | Barang/jasa diterima |
| 8 | Head F&A | **Setujui pembayaran (PO, GRN, invoice cocok)** | Pembayaran disetujui |
| 9 | Finance | **Tandai dibayar ke vendor** | Dibayar ke vendor |
| 10 | TechOps / Finance | Setelah barang diterima: bagian **Catat barang ke Stok / Aset / Stok proyek**, pilih **Masuk stok**, **Stok proyek** (bahan baku proyek yang dibebankan), **Jadi aset**, atau **Jasa / habis pakai** (jumlah boleh dibagi, total harus sama dengan jumlah PR), lalu **Simpan** | Barang tercatat |
| 11 | Finance / TechOps | **Selesai: aset/stok dicatat** (catatan wajib; tombol baru muncul setelah langkah 10) | Selesai |

### Aturan penting

- Minimal **3 vendor** dibandingkan, utamakan vendor di Approved Vendor List.
- PR sampai PO maksimal 5 hari kerja (dihitung dari pengiriman **terakhir** bila PR dikirim ulang); retur maksimal 1×24 jam.
- Harga setiap vendor wajib **lebih dari 0** saat dibandingkan dan saat Head F&A memilih vendor.
- **Batalkan PR**: setelah **PO terbit** atau saat **Retur**, Head F&A, admin, atau CEO bisa menekan **Batalkan PR** dan menulis alasan. Status menjadi **Ditolak**; pemohon dan TechOps diberi tahu.
- Bahan baku yang dicatat ke **Stok proyek** tampil di tab Stok Dashboard realisasi proyek (mutasi *Bahan masuk*), lengkap dengan nomor PR.
- Tahap **Selesai** tidak bisa dipilih sebelum barang dicatat (tombolnya disembunyikan dan database menolaknya).
- Barang dicatat ke **[Stok](/stok)** atau **[Aset](/aset)** langsung dari halaman pengadaan: stok bertambah dengan referensi nomor PR/PO, dan aset baru dibuat berstatus *Diterima* dengan nilai dari harga vendor terpilih (F&A mendapat notifikasi registrasi). Pencatatan hanya sekali; koreksi lewat stock opname atau halaman aset.
- Di setiap tahap, peninjau bisa **Perlu perbaikan** atau **Tolak** (wajib catatan).

### Kalau ada masalah

- **Tidak tahu sedang di tahap siapa**: lihat status dan riwayat di rincian pengajuan.
- **Barang rusak/tidak sesuai**: tekan **Retur ke vendor** dan jelaskan di catatan.

Kata kunci: pengadaan, PR, purchase request, PO, purchase order, vendor, perbandingan vendor, GRN, BAST, retur, TechOps, pembelian barang`,
  },
  {
    code: "APP-08",
    title: "Panduan: Review F&A & persetujuan CEO",
    sort: 108,
    dept: "FA",
    body: `> Buka **[Pengajuan > Review F&A](/pengajuan/review)**. Tombol ini hanya tampil untuk F&A, admin, dan CEO.

**Tujuan:** meninjau semua pengajuan tepat waktu (SLA 2 hari kerja per status) dan memberi keputusan yang jelas.

**Siapa:** departemen Finance & Accounting dan admin (peninjau); CEO (persetujuan ≥ Rp5 juta; selain itu hanya melihat).

### Langkah peninjau F&A

1. Buka **Pengajuan**, tekan **Review F&A**. Pilih tab status (mis. **Belum di-review**) dan filter **Jenis:** bila perlu.
2. Antrian diurutkan dari yang paling lama menunggu; permintaan pembayaran **Segera** selalu paling atas. Perhatikan label **Lewat SLA**.
3. Buka sebuah pengajuan, periksa isi dan link lampirannya.
4. Pilih tindakan di panel **Tindakan peninjau**:
   - **Mulai review**: tandai sedang diperiksa (Sedang di-review).
   - **Terima**: pengajuan disetujui F&A. Permintaan pembayaran ≥ Rp5 juta otomatis masuk **Menunggu CEO**.
   - **Perlu perbaikan**: kembali ke pemohon (tulis apa yang harus diperbaiki).
   - **Tolak**: wajib alasan.
   - **Kirim catatan saja**: bertanya tanpa mengubah status.
5. Setelah uang dikirim, tekan **Tandai ditransfer** dan isi **Tanggal transfer** (bukti transfer boleh dilampirkan). **Kecuali klaim komisi**: komisi tidak ditransfer dari sini, tetapi dibayar lewat slip gaji (lihat di bawah).
6. Antrian memuat **semua** pengajuan yang belum arsip. Tab arsip (Selesai, Ditolak, Ditransfer) hanya menampilkan 100 yang terbaru, tetapi jumlahnya tetap dihitung semua.

### Tahap khusus

- **Perjalanan dinas**: **Verifikasi Finance** setelah surat tugas terbit → **Tandai uang muka dicairkan** (bila diminta) → **Tandai selesai** setelah FPTD & laporan misi masuk.
- **Pengadaan**: **Verifikasi Finance** → **Terbitkan PO** → **Tandai dibayar ke vendor**. Head F&A memilih vendor (**Setujui vendor & metode**) dan **Setujui pembayaran (PO, GRN, invoice cocok)**.
- **Klaim komisi**: centang **Penjualan sudah lunas** (cek pembayaran customer) sebelum **Terima**. Setelah *Diterima*, tidak ada tombol Tandai ditransfer: komisinya otomatis muncul di **Admin > Rekap gaji** sebagai tambahan "Komisi <nomor>" dan dibayar saat admin menerbitkan slip gaji.
- **Paket kelayakan & RAB proyek** (nomor *RA-…*): tinjau di sini; setelah **Terima** selalu berlanjut ke CEO.
- **Pembatalan PR**: Head F&A, admin, dan CEO bisa menekan **Batalkan PR** pada PR berstatus PO terbit atau Retur (alasan wajib; status akhir Ditolak).
- **Dibebankan ke proyek**: saat Anda menandai dibayar/ditransfer, baris biaya otomatis masuk jurnal proyek (dinas: saat uang muka dicairkan atau dinas selesai).
- **Penjualan & pengiriman**: F&A juga menangani pembuatan **Quotation penjualan (target SLA 3 jam)**, **Invoice & pencatatan DP/Pelunasan (target SLA 3 jam setelah bayar)** di menu **Penjualan**, serta **persetujuan ongkir pengiriman** (kecuali ongkir ditanggung customer) di menu **Pengiriman alat**. Semuanya muncul otomatis di **Beranda > Menunggu saya**.

### Langkah CEO

1. Pengajuan yang menunggu Anda ada di tab **Menunggu CEO** (dan di lonceng notifikasi).
2. Buka, periksa, lalu tekan **Setujui (CEO)**, **Perlu perbaikan**, atau **Tolak** (dua terakhir wajib catatan).

### Aturan penting

- Anda tidak bisa memutuskan pengajuan milik Anda sendiri. Satu pengecualian yang disengaja: admin boleh menyetujui pengajuannya sendiri sampai tahap CEO.
- Bila tidak ada orang lain yang berhak memutuskan sebuah tahap, **admin mendapat notifikasi "Perlu tindakan admin"** dan pengingat SLA.
- Setiap status maksimal **2 hari kerja**; semua tindakan dan catatan tercatat di riwayat dan terlihat pemohon.
- Tulis catatan yang jelas: pemohon membacanya untuk memperbaiki pengajuan.

### Kalau ada masalah

- **"Tulis catatan/alasan dulu di kolom catatan"**: isi kolom catatan sebelum Perlu perbaikan/Tolak/Retur.
- **Tombol tindakan tidak muncul**: pengajuan sedang di tahap orang lain (lihat status), atau itu pengajuan Anda sendiri.

Kata kunci: review, review F&A, peninjau, finance, approval, persetujuan, CEO, menunggu CEO, terima, tolak, perlu perbaikan, tandai ditransfer, SLA, antrian`,
  },

  // ---------- Bagian C: penjualan & aset, aquaculture, komisi ----------
  {
    code: "APP-09",
    title: "Panduan: Pipeline penjualan (lead sampai purna jual)",
    sort: 109,
    dept: "CA",
    body: `> Buka menu **Penjualan & Aset > [Pipeline penjualan](/penjualan)**. Aturan lengkap: prosedur *Stock, supply, & demand teknologi*.

**Tujuan:** mencatat setiap lead penjualan teknologi (aerator, EBII, Smart Energy, panel surya) dan memantaunya sampai lunas, terpasang, dan mendapat feedback.

**Siapa:** semua karyawan boleh mencatat lead (mis. dari referral). Sales (BDS) mengelola prospek; **Finance** membuat quotation (target SLA 3 jam), menerbitkan invoice (target SLA 3 jam), dan mencatat DP/pelunasan; head BDS (CMO) menyetujui diskon/custom; TechOps memasang & membantu pengiriman.

### Mencatat lead

1. Tekan **+ Catat lead** (atau menu **Catat lead**). Catat paling lambat **1×24 jam** setelah lead masuk.
2. Isi **Tanggal lead masuk**, **Sumber lead** (Digital marketing, Referral, Event, Kunjungan, Lainnya), **Kode referral** (format *CRU-NAMA*, boleh kosong; wajib untuk sumber Referral), **Nama customer**, kontak (no. HP/WA), lokasi (tambak/kota), **PIC sales**, dan catatan kebutuhan. Untuk barangnya, isi **Produk**, **Unit**, dan nilai (Rp, excl. VAT) per baris; tekan **+ Tambah produk** bila lead meminta lebih dari satu produk (maksimal 20). Total unit dan total nilai tampil di bawahnya.
3. Tekan **Simpan lead**. Nomor lead dibuat otomatis.

### Menggerakkan tahap

Buka lead, lalu gunakan panel **Ubah tahap**: pilih **Pindah ke tahap** lalu **Simpan tahap**.

| Tahap | Siapa | Catatan |
|---|---|---|
| Lead masuk → Kontak awal → Site visit → Stok dicek | PIC sales | Site visit report ≤ 2 hari kerja; cek stok ke TechOps ≤ 1 hari kerja |
| Quotation (F&A) | PIC sales → Finance | Sales mengirim detail order ke Finance; Finance membuat quotation (**target SLA maks. 3 jam**). Centang *Perlu approval CMO* bila ada diskon, custom, atau nilai besar |
| Quotation siap | Finance (atau Head BDS) | Finance menekan **Quotation siap (kirim ke Sales)** (boleh tempel link/no. quotation di catatan); CMO menyetujui bila diskon/custom. Sales otomatis dinotifikasi untuk mengirim ke customer |
| Negosiasi → Kontrak | PIC sales | Follow-up ≤ 2×24 jam; kontrak lewat Corporate Affairs bila perlu |
| Closing (Sales Order) | PIC sales | **Closing: buat Sales Order**: isi no. SO/invoice/kontrak + tanggal closing, lalu **Tandai closing**. Customer dapat memilih **DP 50%** (atau DP 30%/termin) maupun **Lunas** |
| Pembayaran DP & Lunas | Finance | Finance menerbitkan invoice (**target SLA maks. 3 jam** setelah bayar) dan mencatat DP/termin di panel **Progres Pembayaran (DP & Pelunasan)** (langsung masuk KPI). Pengiriman barang **boleh diproses sejak DP 50%**; setelah barang diterima customer, Sales menagih pelunasan lalu Finance menekan **Tandai lunas** |
| Work order | PIC sales / TechOps | **Terbitkan work order instalasi** (stok keluar otomatis) |
| Terpasang (BAST) | PIC sales / TechOps | **Tandai terpasang** + tanggal instalasi & BAST |
| Feedback customer | PIC sales | Tulis hasil follow-up H+7 di catatan, lalu **Simpan feedback customer** |

### Catatan & keluhan

- Tulis di kolom **Catatan** lalu **Kirim catatan**.
- Untuk keluhan customer, centang **Ini keluhan customer** lalu **Catat keluhan**. Keluhan diteruskan ke TechOps (tangani ≤ 1×24 jam).

### Aturan penting

- Pastikan produk, unit, nilai, dan kode referral sudah final sebelum closing: lead yang **pernah** closing terkunci untuk keempat isian itu, juga bila kemudian ditandai Gagal lalu dibuka lagi.
- **Nama customer** otomatis dikelompokkan di **[Pelanggan](/pelanggan)** (lihat *Panduan: Pelanggan*): cukup ketik namanya; nama yang sama (huruf besar/kecil dan spasi tidak dibedakan) otomatis menjadi satu pelanggan.
- Lead yang sudah closing punya bagian **Pengiriman alat** > **+ Buat pengiriman** (lihat *Panduan: Pengiriman alat*). Pengiriman **boleh diproses sejak DP 50% (belum Lunas penuh)**: begitu kiriman ditandai **Diterima**, PIC Sales otomatis mendapat notifikasi dan pengingat di halaman lead untuk menindaklanjuti pelunasan. Bila leadnya kemudian ditandai Gagal, TechOps, F&A, dan peminta mendapat notifikasi untuk setiap kiriman aktifnya.
- **Tandai gagal** wajib alasan dan hanya bisa sebelum lunas. Head BDS/CEO/admin bisa **Buka lagi lead ini** atau memundurkan tahap (wajib alasan).
- Uang masuk (DP maupun pelunasan yang dicentang masuk) langsung dihitung ke realisasi **Target kuartal**, dan penjualan yang sudah lunas penuh bisa diklaim komisinya (lihat *Panduan: Klaim komisi*).

### Kalau ada masalah

- **"Kode tidak dikenal"**: periksa kode referral di halaman **Profil** pemiliknya, atau kosongkan.
- **"Tahap tidak bisa diubah …"**: tahap itu bukan wewenang Anda (mis. Lunas hanya Finance) atau urutannya belum sampai.
- **Produk/unit/nilai tidak bisa diubah**: lead sudah pernah closing (terkunci). Minta head BDS/admin bila ada kesalahan.
- **Tugas Anda menunggu di Beranda**: langkah lead yang menunggu Anda (Quotation = Finance dengan target SLA 3 jam & CMO/CEO bila diskon/custom, Closing = F&A untuk invoice & pembayaran, Lunas/Work order = TechOps) muncul di **Beranda > Menunggu saya**.

Kata kunci: penjualan, sales, lead, pipeline, quotation, CMO, closing, sales order, SO, lunas, work order, instalasi, BAST, feedback, keluhan, referral`,
  },
  {
    code: "APP-10",
    title: "Panduan: Stok & Aset",
    sort: 110,
    dept: "TO",
    body: `> Buka menu **Penjualan & Aset > [Stok](/stok)** dan **[Aset](/aset)**. Aturan lengkap: prosedur *Manajemen aset*.

**Tujuan:** tahu stok yang tersedia dibanding kebutuhan penjualan, dan mencatat setiap aset dari serah terima sampai penghapusan.

**Siapa:** semua karyawan bisa melihat. Stok dikelola TechOps, Finance, dan admin. Aset: TechOps (serah terima, penempatan, pemeliharaan), Finance (registrasi), siapa saja (lapor rusak/hilang, usul hapus), CEO + Head F&A (setujui penghapusan).

### Stok

1. Halaman **Stok** berupa daftar: satu baris per barang dengan **Tersedia**, **Kebutuhan** (dari lead di tahap quotation sampai lunas), dan label **Kondisi** (*Cukup*, *Menipis*, *Habis*, *Kurang …*). Angka di atas menunjukkan berapa barang yang kurang atau menipis.
2. Pakai tombol **Perlu perhatian**, **Produk jual**, **Komponen**, atau kolom pencarian untuk menyaring daftar.
3. Barang baru: tekan **+ Barang stok**, isi nama barang/komponen, kode, produk terkait, **Satuan**, **Stok minimal**, lalu **Simpan**.
4. Mencatat barang masuk/keluar: **klik baris barangnya**, lalu tekan **+ Masuk**, **− Keluar**, atau **Stock opname**; isi jumlah, **Tanggal**, **Referensi**, dan **Catatan**, lalu **Simpan mutasi stok**. Lima mutasi terakhir barang itu tampil di baris yang sama.
5. Barang dari pengadaan dicatat dari halaman pengadaannya (lihat *Panduan: Pengadaan barang & jasa*), bukan di sini, agar tertaut ke PR-nya.
6. Work order instalasi di Penjualan mengurangi stok **otomatis**; jangan dicatat dua kali. Alat di kiriman yang diberi tanda **Kurangi stok** dipotong otomatis saat kiriman masuk **Dalam perjalanan** (hanya untuk kiriman tanpa lead; kiriman dari lead sudah dipotong saat work order).
   - Catatan **Keluar** atau penyesuaian yang membuat stok tercatat **menjadi minus ditolak** oleh sistem. Bila fisik memang berbeda, catat **Stock opname**. Bila stok sebuah barang berubah dari nol/positif menjadi minus (mis. lewat potongan otomatis), TechOps dan F&A mendapat notifikasi *Aset & stok*.
7. Koreksi dilakukan lewat **Stock opname** (penyesuaian), bukan menghapus mutasi. Riwayat semua barang ada di bagian **Riwayat mutasi semua barang**.

### Aset

Daftar aset dibagi per tab: **Semua aktif**, **Perlu tindakan** (belum diregistrasi, rusak, hilang, usul hapus), **Ditempatkan**, **Terdaftar, belum ditempatkan**, dan **Dihapus**. Saring dengan **kategori**, **lokasi**, **pemegang** (aset apa saja yang dipegang seseorang), atau pencarian (kode, nama, penerima, nomor PR), lalu tekan **Terapkan**. Aset yang Anda pegang juga tampil di **[Tanggung jawab](/tanggung-jawab)** > *Aset yang dipegang*. Nama penerima/customer di detail aset adalah tautan ke halaman **Pelanggan**.

1. **Serah terima (TechOps):** aset dari pengadaan dibuat otomatis saat barang pengadaan dicatat. Untuk aset lain, tekan **+ Serah terima aset**, isi **Nama aset**, **Kategori**, **Tanggal serah terima (BAST)**, **Lokasi**, nilai perolehan, umur manfaat (bulan), referensi (No. PO/GRN/link BAST), serta unggah **Foto & dokumen aset** (foto unit, BAST, garansi, manual — boleh banyak file), lalu **Simpan serah terima**. Status: *Diterima (belum terdaftar)*. Foto & dokumen aset juga bisa ditambah/diubah kapan saja lewat tombol **+ Unggah / kelola foto & dokumen aset** di halaman detail aset.
2. **Registrasi (Finance, ≤ 5 hari kerja setelah BAST):** buka aset, isi bagian **Registrasi aset**, tekan **Registrasi & beri kode**. Kode unik dibuat otomatis. Status: *Terdaftar*.
3. **Penempatan (TechOps):** isi **Pemegang karyawan** (pilih dari daftar bila dipegang karyawan; boleh kosong), **Penerima** (nama pemegang di luar perusahaan atau keterangan) dan **Lokasi penempatan**, tekan **Tandai ditempatkan**. Bila Pemegang karyawan dipilih, nama penerima otomatis mengikuti namanya. Untuk menarik kembali: **Tarik kembali ke gudang**.
4. **Pemeliharaan & stock opname:** catat di riwayat aset dengan **Jenis catatan** *Pemeliharaan* atau *Stock opname*, unggah foto/dokumen bukti bila ada, lalu **Simpan**. Semua foto aset dan bukti opname bisa dilihat bersamaan di tombol **📁 Semua lampiran**.
5. **Rusak/hilang (siapa saja, ≤ 1 hari kerja):** tulis keterangan, tekan **Lapor rusak** atau **Lapor hilang**. Setelah diperbaiki, TechOps menekan **Sudah beres, kembali terdaftar**.
6. **Penghapusan:** tulis alasan, tekan **Usulkan penghapusan**. Aset baru *Dihapus* setelah **CEO dan Head F&A** sama-sama menekan **Setujui penghapusan**; salah satu boleh **Tolak penghapusan**.

### Aturan penting

- Lapor rusak/hilang, usul hapus, tolak, dan kembali terdaftar **wajib** keterangan di kolom catatan.
- Barang dari pengadaan yang sudah diterima dicatat ke Aset atau Stok lewat bagian **Catat barang ke Stok / Aset / Stok proyek** di halaman pengadaan; aset dan mutasi stoknya menampilkan nomor PR yang bisa diklik. Bahan baku proyek dicatat ke **Stok proyek** (bukan halaman Stok ini; lihat *Panduan: Dashboard realisasi proyek*).
- Aset yang ikut sebuah kiriman otomatis pindah lokasi dan penerima saat kiriman ditandai diterima.

### Kalau ada masalah

- **"Tulis keterangan/alasan dulu di kolom catatan"**: isi keterangan sebelum menekan tombol.
- **Tidak bisa mencatat mutasi stok**: hanya TechOps, Finance, dan admin; minta mereka mencatatnya.
- **Catatan Keluar ditolak karena stok akan minus**: periksa jumlah dan stok tercatat; koreksi dengan Stock opname.

Kata kunci: stok, inventaris, gudang, mutasi stok, opname, supply demand, aset, BAST, registrasi aset, kode aset, penempatan, pemeliharaan, rusak, hilang, penghapusan aset`,
  },
  {
    code: "APP-11",
    title: "Panduan: Project Management (Aquaculture, Grant, CSR)",
    sort: 111,
    dept: "AQ",
    body: `> Buka menu **Project Management > [Project berjalan](/projects)**.

**Tujuan:** mengelola proyek Aquagrowth, Mini RAS, Workshop, dan Pelatihan dari identifikasi peluang, kelayakan finansial & RAB, kontrak, sampai eksekusi dan panen; dana masuknya dicatat F&A (Aquagrowth: sebagai modal investor, lainnya sebagai pendapatan target kuartal). Proyek **Grant** dan **CSR** memakai alur yang lebih sederhana (bagian 5).

**Siapa:** semua karyawan bisa melihat dan memberi catatan. Tim Aquaculture (AQ), admin, dan CEO mengubah data & tahap (Grant/CSR: PIC proyek juga boleh update status). F&A meninjau paket RAB; CEO menyetujui. Corporate Affairs membantu kontrak. F&A/admin/CEO mencatat dana masuk.

### 1. Catat peluang

1. Tekan **+ Catat peluang** (atau menu **Catat peluang proyek**).
2. Isi **Jenis proyek**, **Nama proyek**, **Lokasi**, calon mitra/investor/peserta, kontak, asal peluang, deskripsi (latar belakang, potensi, skala), perkiraan nilai (Rp), **Perkiraan mulai**, dan **PIC proyek**.
3. Tekan **Simpan peluang**. Nomor *AQ-…* dibuat otomatis. Tahap: *Identifikasi peluang*.
4. Lewat Excel: tekan **Unduh template Excel**, isi kolom *Isi*, lalu **Isi dari Excel**. Form terisi otomatis; periksa lalu simpan. File hanya dibaca di browser, tidak disimpan.

### 2. Kelayakan finansial & RAB

1. Di halaman proyek, tekan **Susun kelayakan & RAB**.
2. Isi data umum, info komoditas (bila budidaya), baris biaya **A. CAPEX**, **B. Working capital**, **C. OPEX**, proyeksi pendapatan, asumsi bagi hasil & BEP, timeline, dan **Ringkasan kelayakan & asumsi**. Bisa mulai dari **Isi dari contoh template (RAB Aquagrowth Serang)**.
3. Angka laba, margin, ROI, payback, dan BEP dihitung otomatis. Tekan **Simpan draf** kapan saja.
   Bisa juga lewat Excel: **Unduh template Excel** (sheet Umum, Capex, Modal kerja, Opex, Pendapatan, Jadwal), isi, lalu **Isi dari Excel**. Semua baris di form diganti isi file.
4. Bila siap, tekan **Kirim ke F&A**. Isi terkunci sampai ada permintaan perbaikan.
5. F&A/CEO yang membuka **Lihat RAB lengkap (semua baris)** melihat baris dalam tabel ringkas dan bisa menekan **Export ke Excel**.
6. Alur paket (nomor *RA-…*): **Review F&A → Menunggu CEO → Disetujui CEO**. Tahap proyek ikut bergerak otomatis. Bila **Perlu perbaikan**, buka lagi RAB, perbaiki, lalu **Kirim ulang ke F&A**.
7. Review lintas tim (Finance, TechOps, DM): beri catatan di paket atau di proyek (≤ 3 hari kerja).

### 3. Negosiasi, kontrak, eksekusi

Gunakan panel **Ubah tahap** di halaman proyek:

1. **Mulai presentasi & negosiasi** (setelah Disetujui CEO).
2. **Ajukan kontrak ke CA** → isi form kontrak, **Simpan form kontrak** (tahap *Proses kontrak*).
3. **Tandai kontrak ditandatangani** dengan **Tanggal tanda tangan**:
   - **Aquagrowth**: daftar investor (**+ Investor**: nama, modal, persentase; total persentase harus **100%**);
   - **Mini RAS, Workshop, Pelatihan**: cukup nomor kontrak.
4. **Mulai eksekusi**. Setiap akhir bulan kirim laporan: tulis ringkasan, pilih **Bulan**, tempel **Link laporan**, centang **Ini laporan bulanan (dikirim ke Management)**, lalu **Kirim laporan bulanan**.
5. Aquagrowth & Mini RAS: **Masuk tahap panen & penjualan hasil**.
6. **Tandai selesai** (tulis ringkasan hasil di catatan).

### 4. Dana masuk (F&A / admin / CEO)

Begitu proyek masuk **Eksekusi & monitoring**, F&A otomatis mendapat notifikasi yang langsung membuka bagian **Dana masuk**. Setelah kontrak ditandatangani, catat setiap uang yang sudah masuk rekening di **Catat dana masuk**: **Nominal**, **Tanggal diterima**, keterangan, lalu **Simpan dana masuk**.

- **Aquagrowth**: dana masuk = **modal investor**, bukan penjualan. Ia tercatat di jurnal proyek sebagai *Modal investor* (Lunas) dan **tidak** masuk realisasi **[Target kuartal](/kpi/target)**; form tidak punya label alokasi. Bagian yang masuk target adalah **bagi hasil Crustea** (investor 70 : Crustea 30): F&A mencatatnya sebagai pendapatan biasa dengan alokasi *Aquagrowth* di Target kuartal.
- **Jenis lain**: dana tercatat sebagai pemasukan *Dana masuk* di jurnal proyek dan otomatis menjadi pendapatan di Target kuartal dengan **Label alokasi target** yang Anda pilih (mis. *Trading Ikan* untuk panen yang dijual lewat Busdev).
- Mengubah atau menghapus dana masuk tercatat di riwayat proyek dan PIC mendapat notifikasi.
- Pemasukan lain proyek (jurnal) diatur di **Dashboard realisasi proyek** (lihat *Panduan: Dashboard realisasi proyek*).

### 5. Grant, CSR & Proyek lain

1. Pilih jenis **Grant**, **CSR**, atau **Proyek lain** saat mencatat peluang. Tidak ada kelayakan finansial, RAB, atau kontrak. Proyek lain (Aquatour, Webinar, Smallholder, Event P4G, dll.) diberi **Kategori**.
2. Alur Grant/CSR: **Identifikasi peluang → Konsep & proposal → Proposal diajukan → Eksekusi & monitoring → Laporan & pertanggungjawaban → Selesai**. Proyek lain sama, tanpa *Proposal diajukan*.
3. Di panel **Update status**, tulis catatan (wajib; mis. keputusan, link dokumen), lalu tekan **Lanjut ke: …**. Bisa dilakukan tim AQ, admin, CEO, atau **PIC proyek**.
4. Laporan bulanan bisa dikirim mulai tahap Eksekusi.
5. Nomor proyek: Grant *GR-…*, CSR *CSR-…*, Proyek lain *PL-…* (jenis lain *AQ-…*). Dana masuk Grant/CSR dicatat mulai tahap Eksekusi.

### Aturan penting

- Batal, mundur tahap, buka lagi, dan selesai **wajib** catatan/alasan. Proyek tidak bisa dibatalkan saat paket sedang di F&A/CEO.
- Jenis proyek hanya bisa diganti di tahap *Identifikasi peluang* (dan sebelum ada paket RAB).
- **Dokumen & laporan proyek** (baik dokumen umum proyek maupun laporan bulanan) dapat langsung diunggah multi-file ke Google Drive perusahaan atau ditempel sebagai link, dan dapat dilihat di halaman galeri privat **📁 Semua lampiran proyek** (tertutup dari halaman investor). Pengadaan barang untuk proyek tetap lewat *Panduan: Pengadaan barang & jasa*; pilih proyeknya di **Dibebankan ke proyek** agar biayanya otomatis masuk jurnal.
- Proyek yang sudah **Batal** atau **Selesai** tidak bisa dipilih sebagai proyek biaya pengajuan baru.
- Realisasi dan anggaran harian proyek ada di **Project Management > Dashboard realisasi** (hanya dilihat/dicatat sesuai hak).
- Centang KPI departemen tetap dilakukan manual di **Monitoring KPI**.

### Kalau ada masalah

- **Tombol tahap tidak muncul**: hanya tim AQ, admin, dan CEO (Grant/CSR: juga PIC proyek) yang bisa mengubah tahap.
- **Isi dari Excel gagal**: pakai file dari tombol **Unduh template Excel** dan simpan sebagai *.xlsx*.
- **Total persentase investor bukan 100%**: periksa kembali persentase setiap investor.

Kata kunci: project management, proyek, aquaculture, akuakultur, grant, hibah, CSR, proposal, excel, template, aquagrowth, mini RAS, workshop, pelatihan, peluang proyek, RAB, kelayakan finansial, investor, kontrak, laporan bulanan, panen, dana masuk, target kuartal`,
  },
  {
    code: "APP-12",
    title: "Panduan: Klaim komisi (cara klaim & cara hitung)",
    sort: 112,
    dept: "CA",
    body: `> Ajukan lewat **[Pengajuan > + Klaim komisi](/pengajuan/komisi/baru)**. Master produk: **[Produk & Komisi](/produk)**. Kode referral Anda: **[Profil](/profil)**.

**Tujuan:** mengklaim komisi atas penjualan yang sudah **lunas**, dengan perhitungan yang sama untuk semua orang.

**Siapa:** pemilik kode referral pada penjualan tersebut, atau PIC sales bila penjualan tanpa kode referral. Ditinjau Finance & Accounting.

### Kode referral

- Setiap karyawan punya kode unik, mis. **CRU-NAMA**, di halaman **Profil** (bagian *Kode referral saya*).
- Bagikan kode ini dan pastikan dicantumkan saat lead dicatat di **Pipeline penjualan**. Kode inilah yang menentukan siapa yang berhak mengklaim.

### Langkah klaim

1. Buka **Pengajuan**, tekan **+ Klaim komisi**. (Dari halaman lead yang sudah closing juga ada tombol **Buat klaim komisi**.)
2. **Penjualan dari Pipeline penjualan** (disarankan): di bagian **Ambil dari modul Penjualan** muncul penjualan yang sudah closing dengan kode referral Anda (atau Anda PIC sales-nya). Tekan **+ Tambahkan**. Isinya terisi otomatis.
3. **Penjualan di luar modul Penjualan**: tekan **+ Tambah baris penjualan**, isi **Nama customer**, **No. Invoice / PO / Kontrak**, **Tanggal closing**, **Produk**, **Jumlah unit**, total penjualan (Rp, excl. VAT), justifikasi (unggah file bukti leads atau tempel link), dan kode referral. Anda juga bisa menambahkan **Lampiran pendukung komisi** (opsional) di bawah form.
4. Satu klaim boleh berisi beberapa baris penjualan. Periksa **Total komisi (perkiraan)**, lalu tekan **Kirim klaim komisi**.
5. Pantau statusnya: **Belum di-review → Sedang di-review → Diterima → Ditransfer**. Setelah **Diterima**, komisi **tidak ditransfer terpisah**: otomatis masuk **Admin > Rekap gaji** sebagai tambahan bernama "Komisi <nomor>" dan dibayar bersama gaji saat admin menerbitkan slip gaji. Statusnya menjadi **Ditransfer** (dengan tanggal terbit slip) saat slip diterbitkan; Anda juga diberi notifikasi.

### Cara hitung (per baris)

| Langkah | Rumus |
|---|---|
| HPP/unit dan % komisi | Dari master produk yang **berlaku pada tanggal closing** |
| HPP penjualan | Jumlah unit × HPP/unit |
| Profit | Total penjualan − HPP penjualan |
| **Komisi** | **Profit × % komisi** (bila profit ≤ 0, komisi = 0) |

Contoh: 2 unit Aerator Mini terjual Rp7.000.000, HPP/unit Rp2.750.000, komisi 5% (angka contoh; selalu cek master produk). HPP penjualan = 2 × 2.750.000 = Rp5.500.000 · Profit = 7.000.000 − 5.500.000 = Rp1.500.000 · Komisi = 1.500.000 × 5% = **Rp75.000**.

Angka di form adalah perkiraan; angka final dihitung sistem saat klaim disimpan.

### Aturan penting

- Komisi **diterima hanya bila penjualan sudah lunas**: untuk baris dari Pipeline penjualan, Finance sudah menandai *Lunas*; untuk baris manual, F&A mencentang **Penjualan sudah lunas** setelah mengecek pembayaran customer.
- Satu penjualan hanya bisa diklaim **sekali**: kombinasi **No. invoice + produk** tidak boleh muncul dua kali di klaim mana pun (selain yang Ditolak).
- Baris **manual** hanya boleh memakai **kode referral Anda sendiri** (atau dikosongkan). Penjualan yang nomor invoice-nya sudah ada sebagai No. SO di Pipeline penjualan **wajib** diklaim lewat lead, bukan baris manual.
- Komisi dibayar lewat slip gaji, bukan transfer terpisah (keputusan Athar 4 Des 2026).
- Harga jual di bawah harga minimal (melewati diskon maksimal) menurunkan profit, sehingga komisinya ikut turun.

### Kalau ada masalah

- **Penjualan tidak muncul di "Ambil dari modul Penjualan"**: lead belum closing, kode referral di lead bukan milik Anda, atau sudah pernah diklaim.
- **Klaim ditolak karena invoice sudah ada di Penjualan atau sudah diklaim**: ambil lewat lead, atau hubungi F&A.
- **"Produk ini belum/tidak berlaku pada tanggal closing tersebut"**: periksa tanggal closing, atau hubungi F&A untuk master produk.
- **"Profit ≤ 0: komisi baris ini 0"**: harga jual tidak di atas HPP.

Kata kunci: komisi, klaim komisi, referral, kode referral, CRU, HPP, profit, persen komisi, master produk, lunas, insentif penjualan, slip gaji, rekap gaji`,
  },
  {
    code: "APP-13",
    title: "Panduan: Ubah banyak data lewat Excel (Tugas, KPI, Milestone, Lead, Produk, Aset, Stok, Pengiriman)",
    sort: 113,
    dept: "CA",
    body: `> Tombolnya ada di bagian **"Ubah ... lewat Excel"** pada halaman **[Tugas](/tugas)**, **[Monitoring KPI](/kpi)**, **[Program](/program)** (dan detail program), **[Penjualan](/penjualan)**, **[Produk](/produk)**, **[Aset](/aset)**, **[Stok](/stok)**, dan **[Pengiriman alat](/pengiriman)**. Berlaku untuk semua karyawan, sesuai hak masing-masing.

**Tujuan:** mengubah banyak data sekaligus (mis. mundurkan deadline puluhan tugas, isi realisasi KPI satu kuartal) tanpa mengetik satu per satu. Alurnya: **unduh ke Excel, ubah, impor kembali, periksa pratinjau, terapkan.**

**Siapa:** semua karyawan. Hak mengubah tetap **sama seperti di aplikasi**: baris yang tidak boleh Anda ubah akan **dilewati** dan dilaporkan; sisanya tetap tersimpan.

### Langkah

1. Buka halaman yang dimaksud, atur filter dulu (file hanya berisi data yang sedang tampil), lalu buka bagian **Ubah ... lewat Excel**.
2. Tekan **Ekspor Excel**. File .xlsx terunduh (maks. 1.000 baris; bila lebih, persempit filter).
3. Buka di Excel atau Google Sheets, lalu ubah **lembar Data**:
   - Kolom **ID** (abu-abu) **jangan diubah**. **ID kosong = baris baru.**
   - Kolom **abu-abu** hanya untuk dibaca; perubahannya diabaikan.
   - Status, sprint, program, sumber, dan sejenisnya dipilih dari **dropdown**. Tanggal ditulis seperti **15-12-2026** (atau sel tanggal biasa).
   - Orang ditulis dengan **nama lengkap**; beberapa orang dipisah titik koma (**;**). Nama yang tidak dikenal atau kembar ditolak, tidak ditebak.
   - Untuk menghapus (hanya Tugas dan Milestone): isi kolom **Hapus** dengan kata **HAPUS**. Menghapus baris dari Excel **tidak** menghapus data di aplikasi.
4. Simpan sebagai **.xlsx**, kembali ke aplikasi, tekan **Impor Excel**, dan pilih file.
5. Periksa **pratinjau**: daftar **Tambah / Ubah / Hapus / Bentrok / Salah isi**, dengan nilai sebelum dan sesudah per sel. **Belum ada yang tersimpan** sampai Anda menekan **Terapkan**. Hilangkan centang pada baris yang tidak jadi diubah.
6. Bila ada yang dihapus, ketik **jumlah baris yang dihapus** untuk konfirmasi, lalu tekan **Terapkan**.
7. Lihat hasil akhir (**Berhasil / Dilewati / Gagal** beserta alasannya). Tombol **Unduh hasil** menyimpannya ke Excel. Halaman dimuat ulang setelah ditutup.

### Yang bisa diubah di tiap halaman

| Halaman | Tambah | Ubah | Hapus | Catatan |
|---|---|---|---|---|
| Tugas | ya | judul, status, deadline, PIC, sprint, dll. | ya (admin/head) | Aturan sama dengan form tugas; riwayat tercatat otomatis |
| Monitoring KPI | tidak | realisasi, keterangan, selesai, catatan (satu kuartal) | tidak | Mengosongkan Realisasi = menghapus realisasi kuartal itu |
| Program / detail program | ya | judul, tenggat, PIC, selesai | ya | Program milestone baru wajib dipilih; milestone lama tidak bisa dipindah program |
| Penjualan | ya | data lead | tidak | **Tahap tidak bisa diubah lewat file**; produk/unit/nilai/kode referral terkunci setelah lead pernah closing atau bila lebih dari satu produk |
| Produk (admin/F&A) | ya | harga, HPP, % komisi, dll. | tidak | Satu baris = satu versi harga. Baris baru dengan **Kode produk yang sama** = versi harga baru (versi lama ditutup otomatis); Kode kosong = produk baru |
| Aset (TechOps/Finance/admin) | ya | data aset | tidak | **Status aset tidak bisa diubah lewat file** (ada alur persetujuan sendiri) |
| Stok (TechOps/Finance/admin) | ya | data barang | tidak | Kolom **Hitung fisik** = stok opname: selisih dengan Stok tercatat dicatat otomatis sebagai penyesuaian. Dilewati bila stok sudah bergerak sejak ekspor |
| Tarif ongkir (TechOps/F&A/admin/CEO, di halaman Cek ongkir) | ya | harga, diskon (%), estimasi, kesimpulan | ya (tulis HAPUS) | Bagian **Ubah banyak tarif lewat Excel** |
| Pengiriman (TechOps/F&A/admin/CEO) | ya (jadi permintaan, Menunggu ongkir) | data kiriman, ekspedisi, resi, ongkir, nota | tidak | Satu baris = satu kiriman; kolom **Alat** dipisah titik koma, jumlah pakai x: *EBII x1 Unit; Mini Aerator x4 Unit*. **Tahap tidak bisa diubah lewat file**; kiriman Selesai/Batal dilewati |

### Aturan penting

- File membawa **salinan nilai saat diekspor** (lembar tersembunyi **_asal**; jangan dihapus atau diubah). Bila sel yang sama sudah diubah orang lain di aplikasi sejak ekspor, barisnya ditandai **Bentrok** dan **dilewati**, jadi perubahan orang lain tidak tertimpa. Ekspor ulang lalu ulangi perubahan Anda.
- Bila lembar **_asal** hilang, impor tetap bisa, tetapi bentrok **tidak terdeteksi**: periksa pratinjau dengan sangat teliti.
- File dari halaman lain, atau dari kuartal KPI lain, **ditolak**.
- File dibaca di browser dan **tidak disimpan** di server.

### Meminta Claude mengubah file

Anda boleh menyerahkan file ekspor ke Claude dengan instruksi biasa, lalu mengimpor hasilnya sendiri dan memeriksa pratinjau. Contoh instruksi:

- *"Di file ini, mundurkan semua deadline departemen BDS satu minggu. Jangan sentuh kolom ID dan lembar _asal, jangan hapus baris."*
- *"Ubah status semua tugas PIC Budi yang deadline-nya sudah lewat menjadi Pending. Jangan ubah kolom lain."*
- *"Tambahkan dua baris tugas baru di bawah (kosongkan ID) untuk departemen CA, PIC Siti Aminah."*

Pratinjau tetap wajib Anda periksa sebelum menekan **Terapkan**.

### Kalau ada masalah

- **"File ini untuk ..., bukan untuk ..."**: file berasal dari halaman atau kuartal lain. Ekspor dari halaman yang benar.
- **Baris "Bentrok"**: data sudah diubah orang lain. Ekspor ulang dan ulangi perubahannya.
- **Baris "Salah isi"**: baca alasannya (tanggal tidak dikenal, nama tidak dikenal, kolom wajib kosong, kolom terkunci). Perbaiki di Excel lalu impor lagi.
- **Baris "Dilewati: tidak berhak"**: Anda tidak punya hak mengubah data itu; minta PIC atau head-nya.
- **Impor terasa lama**: perubahan dikirim bertahap (sekitar 10 baris per kiriman); tunggu sampai hasil akhir muncul.

Kata kunci: excel, ekspor, impor, unggah, unduh, ubah massal, bulk, xlsx, tugas, deadline, realisasi KPI, milestone, lead, produk, harga, komisi, aset, stok, pengiriman, ongkir, resi, opname, hitung fisik, bentrok, pratinjau, hapus massal, Claude`,
  },
  {
    code: "APP-14",
    title: "Panduan: Beranda, Reminder & pencarian",
    sort: 114,
    dept: "CA",
    body: `> Ada di bagian atas **[Beranda](/)**, dan versi penuhnya di **[Reminder](/reminder)**. Berlaku untuk semua karyawan; versi departemen dan seluruh perusahaan hanya untuk head, CEO, dan admin.

**Tujuan:** melihat pekerjaan yang tenggatnya **paling lambat 3 hari lagi** (dan yang baru lewat), lalu, bagi pimpinan, menyalinnya sebagai **morning brief** ke WhatsApp.

**Siapa:**
- **Semua karyawan**: tab **Saya** (pekerjaan milik sendiri).
- **Head**: tambahan tab departemen sendiri.
- **CEO dan admin**: tab departemen sendiri dan tab **Semua** (seluruh departemen).

### Membaca Reminder

1. Pekerjaan dikelompokkan per departemen, lalu per tenggat: **Terlambat** (1-7 hari lewat), **Hari ini**, **Besok**, dan **2-3 hari lagi**.
2. Yang masuk: **tugas** (belum selesai), **milestone program**, **program** (tenggat = tanggal selesai), **pengajuan** (tenggat = batas SLA), dan **pengiriman** yang sudah punya tanggal kirim tetapi belum berangkat (diingatkan ke peminta).
3. Ketuk sebuah baris untuk membuka datanya. Beranda menampilkan 8 baris pertama; sisanya ada di **Lihat semua**.
4. Pekerjaan yang terlambat **lebih dari 7 hari** tidak ditulis satu per satu, hanya jumlahnya (*+4 pekerjaan terlambat lebih dari 7 hari*).
5. Lead penjualan dan proyek tidak punya tenggat, jadi hanya ada **tautan** di bawahnya sebagai pengingat untuk mengecek.

### Menyalin ke WhatsApp (head, CEO, admin)

1. Pilih tab **departemen** atau **Semua**.
2. Tekan **Salin untuk WhatsApp**, lalu tempel di WhatsApp. Huruf tebal dan miring akan tampil otomatis.
3. Bila teks panjang, tombolnya menjadi **Salin pesan 1/3**, **2/3**, dan seterusnya: salin dan kirim satu per satu.
4. Bila browser menolak menyalin, teks muncul di kotak; pilih dan salin manual.
5. Di halaman **Reminder** ada **pratinjau teks WhatsApp** sebelum disalin.

### Aturan penting

- Tugas ditulis **tanpa kode**, hanya judul dan nama PIC. Pengajuan ditulis dengan **nomornya** (mis. PP-0012) dan tahap yang ditunggu, **tanpa judul bebas dan tanpa nilai rupiah**.
- Nama departemen memakai nama singkat (Busdev & Sales, Finance, Aquaculture, DigiMar, Corporate, TechOps, Management).
- Karyawan biasa tidak bisa membuka versi departemen atau seluruh perusahaan, walau mengubah alamat halaman.
- Reminder bukan **pengingat pribadi** di tugas; itu fitur lain.

### Menunggu saya (di Beranda)

Di bagian **Perlu perhatian saya** ada tiga tab: **Tugas saya**, **Menunggu saya**, dan **Pengajuan saya** (di HP berupa tab). **Menunggu saya** menggabungkan semua antrian yang menunggu tindakan Anda:

- pengajuan yang menunggu Anda (sesuai peran: peninjau, penugas, head, CEO, TechOps, dan sebagainya);
- persetujuan ongkir pengiriman (F&A/CEO; kecuali ongkir ditanggung customer; lewat 24 jam bertanda lewat SLA);
- usul penghapusan aset yang belum Anda setujui (CEO atau Head F&A);
- masukan baru (Corporate Affairs; tanpa isi dan pengirim);
- langkah lead penjualan (Quotation = F&A dengan target SLA 3 jam & CMO/CEO bila diskon/custom, Closing = F&A untuk invoice & konfirmasi bayar, Lunas/Work order = TechOps);
- proyek yang sudah Eksekusi tetapi belum ada dana masuk (F&A).

Admin tidak dihitung di antrian ini. Bila salah satu antrian gagal dimuat, Beranda memberi pesan, bukan menampilkannya sebagai kosong.

### Pencarian di semua modul

Kotak **Cari nomor / nama...** di bilah atas (di HP: ikon kaca pembesar) mencari sekaligus di **pengajuan, tugas, lead penjualan, pelanggan, pengiriman, aset, stok, proyek, program, dan prosedur** (ketik lalu tekan Enter; hasilnya di halaman **Cari**, maksimal 8 per modul, tekan satu untuk membukanya). Yang tidak boleh Anda lihat tidak muncul. Bila satu modul gagal dicari, pesannya tampil di bagian modul itu saja. Karyawan tidak bisa dicari di sini.

### Susunan Beranda dan Dashboard

- **Beranda** = pekerjaan saya hari ini: Reminder, Perlu perhatian saya, Catat pekerjaan, pintasan, dan target kuartal satu baris.
- **Dashboard tim** = gambaran tim: tugas per departemen dan ketercapaian ATS. Form log kerja ada di Beranda dan halaman Log Kerja.

### Kalau ada masalah

- **Tab Departemen/Semua tidak ada**: tab itu hanya untuk head, CEO, dan admin.
- **Pekerjaan tidak muncul**: pastikan tugas punya tenggat dan Anda tercatat sebagai PIC (untuk tab Saya). Tenggat lebih dari 3 hari lagi tidak ditampilkan.
- **Tombol salin tidak bereaksi**: pakai kotak teks yang muncul, lalu salin manual.
- **Kartu Reminder menulis "gagal dimuat"**: data Reminder tidak terbaca saat itu (bukan berarti kosong); muat ulang halaman. Email ringkasan pagi tidak dikirim bila datanya gagal dibaca.

Kata kunci: reminder, morning brief, whatsapp, salin, tenggat, terlambat, hari ini, besok, beranda, dashboard tim, pengingat, menunggu saya, cari, pencarian, cari nomor`,
  },
  {
    code: "APP-15",
    title: "Panduan: Pengiriman alat (permintaan kirim, ongkir, serah terima)",
    sort: 115,
    dept: "CA",
    body: `> Buka menu **Penjualan & Aset > [Pengiriman alat](/pengiriman)** (menggantikan file Excel *Delivery Recap*).

**Tujuan:** setiap alat/produk yang dikirim (dari gudang Crustea maupun **workshop vendor** ke pelanggan, pameran, workshop, atau lokasi proyek) tercatat dari permintaan sampai diterima, jelas penanggung ongkirnya (F&A, karyawan, atau customer), dipesan dalam target **1×24 jam**, dan bukti serah terima serta notanya lengkap.

**Siapa:** semua karyawan bisa melihat dan meminta pengiriman. Operasional / TechOps (dan peminta) mengurus koordinasi vendor, booking ekspedisi, pengiriman, dan penerimaan. **F&A** menyetujui dan membayar ongkir yang ditanggung perusahaan serta melengkapi nota. Admin dan CEO bisa semuanya.

### Langkah

| Tahap | Siapa | Yang dilakukan |
|---|---|---|
| 1. Permintaan kirim | Peminta / TechOps | **+ Minta pengiriman**: isi keperluan, alat & jumlah, berat, **pengirim / titik jemput** (gudang Crustea atau **workshop vendor**), penerima (nama, no. HP, lokasi, alamat), dan pilih **Penanggung ongkir** (*Dibayar F&A langsung*, *Ditalangi karyawan*, atau *Ditanggung customer*). Bila ditanggung perusahaan, ajukan opsi ongkir lewat kotak **Cek ongkir** ke F&A; bila ditanggung customer, info biaya ongkir ke Sales/customer lalu langsung ke Booking |
| 2. Ongkir disetujui *(khusus ongkir perusahaan)* | F&A | Pilih satu opsi, tekan **Setujui ongkir**. Bisa **Kembalikan: revisi ongkir** (wajib alasan). *(Dilewati otomatis bila ongkir ditanggung customer)* |
| 3. Booking / Dalam perjalanan | Peminta / TechOps | Target pemesanan ekspedisi **maks. 1×24 jam**. Isi ekspedisi, no. resi (berikan ke Sales → customer), tanggal kirim, lalu **Tandai booking** atau **Sudah dikirim** |
| 4. Diterima | Peminta / TechOps | Isi tanggal (& jam) terima, kondisi barang, unggah **bukti serah terima** (foto/PDF/video, boleh lebih dari 1 file atau tempel link), lalu **Tandai diterima**. Bila terkait penjualan yang masih DP, Sales otomatis dinotifikasi untuk menagih pelunasan |
| 5. Selesai | F&A / TechOps | Pastikan penanggung ongkir (**F&A langsung**, **Ditalangi karyawan + nama**, atau **Ditanggung customer**), ongkir akhir & biaya tambahan, serta unggah **nota ongkir** (khusus pengelola pengiriman; opsional bila ditanggung customer), lalu tekan **Selesai**. Lampiran susulan juga bisa ditambah di halaman detail kiriman |

- Dari halaman lead penjualan: bagian **Pengiriman alat > + Buat pengiriman** mengisi penerima dan alat dari lead. Di form, pilihan **Lead penjualan** berisi lead yang sudah closing; pengiriman **boleh tetap diproses saat baru DP 50% (belum Lunas penuh)**, dan setelah barang diterima customer, Sales menindaklanjuti pelunasan.
- Setiap alat punya **sumber**: **Barang stok**, **Aset Crustea**, atau **Lainnya**. Alat dari lead otomatis tertaut ke barang stok produknya.
- Nama dan lokasi pengirim/penerima (termasuk alamat **workshop vendor**) bisa dipilih dari **buku alamat** yang terisi otomatis dari kiriman sebelumnya.
- **Cek ongkir** (tombol di halaman daftar): semua tarif tersimpan (saring per wilayah Jawa/Luar Jawa, kota asal, atau cari tujuan/ekspedisi), kalkulator **berat volume**, dan prosedur pengiriman.
- **Kelola tarif** (TechOps, F&A, admin, CEO): di halaman Cek ongkir, **+ Tarif** untuk menambah; **Ubah** di setiap baris untuk mengubah harga, diskon (%), estimasi, kesimpulan (Rekomendasi/Termurah), tanggal dicek, atau **Hapus tarif**. Banyak tarif sekaligus: bagian **Ubah banyak tarif lewat Excel** (tulis HAPUS di kolom Hapus untuk menghapus).
- **Urutkan** (kanan atas daftar): nomor terbaru/terlama, tanggal kirim, tanggal terima, ongkir terbesar/terkecil, atau tahap.
- Daftar dibuat rapat: **klik satu baris** untuk melihat tanggal kirim/terima, PIC (yang meminta), pengirim & penerima lengkap dengan alamat, ekspedisi, resi, dan link nota/serah terima.
- **Catat banyak sekaligus** (TechOps, F&A, admin, CEO): bagian **Catat / ubah banyak pengiriman lewat Excel** di bawah daftar. Ekspor, isi/ubah di Excel (mis. resi, ongkir, link nota), lalu impor; ada pratinjau dulu. Baris baru menjadi permintaan (Menunggu ongkir). Lihat juga panduan *Ubah banyak data lewat Excel*.

### Aturan penting

- Alat yang dipilih sebagai **aset Crustea** (unit demo, alat kantor) otomatis pindah lokasi & penerima saat kiriman ditandai diterima, dan tercatat di riwayat aset.
- Kiriman untuk penjualan **tidak** mengurangi stok lagi: stok sudah berkurang saat work order di lead.
- Kiriman **bukan penjualan** (sampel, hibah, ganti unit): centang **Kurangi stok saat dikirim** pada barang stok. Stok berkurang sekali saat **Sudah dikirim**, dan mutasinya di halaman Stok bertuliskan nomor K-… yang bisa diklik. Jangan dicentang untuk pindah gudang atau pameran yang barangnya kembali.
- Kondisi selain *Baik* (rusak ringan, rusak berat, kurang jumlah) wajib dijelaskan di catatan.
- Ongkir yang ditalangi karyawan: di halaman kiriman tekan **Ajukan reimburse ongkir** (lihat *Panduan: Klaim reimburse*, bagian Reimburse ongkir kiriman). Satu kiriman satu reimburse aktif.
- **Ongkir ditanggung customer**: tidak perlu menunggu persetujuan ongkir F&A (bisa langsung **Tandai booking** / **Sudah dikirim**), link nota saat Selesai bersifat opsional, tidak masuk tab *Nota belum lengkap*, tidak bisa diajukan reimburse, dan tidak dicatat sebagai biaya perusahaan di jurnal proyek.
- **Kiriman untuk proyek** (dipilih saat meminta): saat kiriman **Selesai** dan ongkirnya ditanggung perusahaan (> Rp0), ongkir otomatis masuk jurnal proyek sebagai biaya *Ongkir pengiriman* (Lunas bila dibayar F&A langsung, atau bila reimburse ongkirnya sudah Ditransfer).
- Peminta boleh memilih **Penanggung ongkir** saat permintaan dibuat (tahap *Menunggu ongkir*); namun **nominal ongkir akhir, biaya tambahan, nama penanggung talangan, dan link nota** tetap hanya bisa diisi TechOps, F&A, admin, dan CEO. Ekspedisi, resi, dan serah terima boleh diisi peminta.
- Setelah stok sebuah alat **sudah dipotong** (kiriman berangkat), alat itu tidak bisa dihapus dari kiriman dan barang/jumlahnya terkunci; selisih dikoreksi TechOps/F&A lewat halaman Stok. Tanda **Kurangi stok** dan tautan ke aset hanya bisa diatur TechOps, F&A, dan admin.
- Kiriman yang tertaut lead hanya boleh berangkat bila leadnya sudah **closing** dan tidak Gagal.
- Kiriman yang punya tanggal kirim tetapi belum berangkat muncul di **Reminder** dan **Kalender** peminta.
- Opsi ongkir terkunci setelah disetujui F&A. Kiriman yang sudah selesai atau batal tidak bisa diubah.

### Kalau ada masalah

- **Tombol Setujui ongkir tidak ada**: hanya untuk F&A, admin, dan CEO pada kiriman yang ongkirnya ditanggung perusahaan (F&A/karyawan) dan sudah diisi opsi ongkir. Untuk kiriman dengan ongkir *Ditanggung customer*, langsung tekan **Tandai booking** atau **Sudah dikirim**.
- **Tarif tujuan tidak ditemukan**: cek di rajaongkir.com / berdu.id / cek-ongkir.com, lalu isi lewat **+ Opsi manual**.
- **Tab Nota belum lengkap**: kiriman yang sudah diterima dengan ongkir perusahaan tetapi notanya belum dilengkapi F&A (kiriman dengan ongkir *Ditanggung customer* tidak masuk tab ini).

Kata kunci: pengiriman, kirim alat, delivery, ekspedisi, kargo, travel, ongkir, ongkir customer, vendor, workshop vendor, cek ongkir, resi, booking, serah terima, nota, reimburse ongkir, berat volume, volumetrik, J&T, JNE, Lion, buku alamat, SLA 24 jam`,
  },
  {
    code: "SOP-PENGIRIMAN",
    title: "SOP Proses Pengiriman Produk kepada Customer",
    sort: 10,
    dept: "TO",
    body: `> Dijalankan di menu **[Pipeline penjualan](/penjualan)** (pesanan, quotation, pembayaran) dan **[Pengiriman alat](/pengiriman)** (ekspedisi, resi, serah terima).

**Tujuan:** memastikan proses penjualan, pembayaran, dan pengiriman produk kepada customer berjalan tertib, tepat waktu, dan terdokumentasi di Crustea Portal.

**Cakupan:** seluruh kegiatan mulai dari diterimanya pesanan (PO/konfirmasi) dari customer hingga produk diterima customer dan pelunasan selesai.

**Departemen terkait:** Sales (BDS), Finance (F&A), dan Operasional / TechOps (TO).

### Rincian Prosedur & Target SLA

| No | Langkah | PIC | Pelaksanaan di Web & Target SLA |
|---|---|---|---|
| 1 | Terima PO / konfirmasi pesanan | Sales | Catat di **[Penjualan](/penjualan/baru)**: pastikan data lengkap (nama customer, alamat pengiriman, no. HP, nama produk, jumlah, harga, dan kesepakatan penanggung ongkir). |
| 2 | Pembuatan Quotation | Finance | Sales memindahkan lead ke tahap **Quotation (F&A)** → Finance otomatis dinotifikasi dan membuat quotation (**target SLA maks. 3 jam**), lalu klik **Quotation siap (kirim ke Sales)**. *(Bila ada diskon/custom, centang approval CMO).* |
| 3 | Pembayaran (DP 50% atau Lunas) | Sales & Finance | Sales mengirim quotation ke customer dan memindahkan lead ke **Closing (Sales Order)**. Customer memilih **DP 50%** atau **Lunas**. |
| 4 | Pembuatan Invoice & catat bayar | Finance | Finance mengecek mutasi rekening, membuat invoice (**target SLA maks. 3 jam** dari pembayaran/pelunasan), lalu mencatat uang masuk di panel **Progres Pembayaran (DP & Pelunasan)** (otomatis masuk KPI Target Kuartal). |
| 5 | Permintaan Pengiriman | Sales | Dari halaman detail lead (sudah boleh sejak **DP 50%**), klik **+ Buat pengiriman**: isi detail produk, alamat & kontak penerima, **pengirim / titik jemput** (gudang Crustea atau **workshop vendor**), serta pilihan **Penanggung ongkir** (*F&A langsung*, *Ditalangi karyawan*, atau *Ditanggung customer*). |
| 6 | Persiapan Produk | Operasional / TechOps | Menghubungi vendor atau gudang, memastikan produk disiapkan sesuai pesanan, foto packing, dan konfirmasi siap kirim. |
| 7 | Pemesanan Ekspedisi | Operasional / TechOps (& Finance) | Target pemesanan ekspedisi **maks. 1×24 jam**:<br>• **Ongkir ditanggung perusahaan (F&A / karyawan):** ajukan opsi ongkir di menu Pengiriman → F&A memilih & menyetujui ongkir → F&A membayar (atau karyawan menalangi lalu ajukan reimburse).<br>• **Ongkir ditanggung customer:** pilih *Ditanggung customer* (tanpa perlu approval F&A) → info biaya ongkir ke Sales → Sales info ke customer → langsung **Tandai booking**. |
| 8 | Pengiriman Barang & Resi | Operasional / TechOps & Sales | Ekspedisi menjemput barang di workshop vendor / gudang dan mengirim ke alamat customer. Operasional mencatat ekspedisi, **nomor resi**, dan tanggal kirim (**Sudah dikirim**); Sales meneruskan nomor resi ke customer. |
| 9 | Penerimaan & Pelunasan (untuk DP 50%) | Operasional / TechOps, Sales & Finance | Setelah barang sampai, tandai **Diterima** (+ kondisi barang & link bukti serah terima). Untuk pesanan **DP 50%**, Sales otomatis mendapat notifikasi untuk mengonfirmasi penerimaan dan meminta bukti pelunasan ke customer → Finance mencatat pelunasan & menandai **Lunas** → Operasional/F&A menutup kiriman (**Selesai**; link nota opsional bila ongkir ditanggung customer). |

### Aturan penting

- **Target SLA:** pembuatan Quotation **maks. 3 jam**, pembuatan Invoice **maks. 3 jam** setelah pembayaran masuk, dan pemesanan ekspedisi **maks. 1×24 jam**.
- **Pengiriman saat DP 50%:** diperbolehkan setelah lead masuk tahap *Closing (Sales Order)*. Pastikan Sales menindaklanjuti pelunasan segera setelah barang diterima customer.
- **Titik jemput vendor:** gunakan bagian *Pengirim / titik jemput* di form pengiriman untuk alamat workshop vendor (otomatis tersimpan di Buku Alamat untuk kiriman berikutnya).

Kata kunci: SOP pengiriman, pengiriman produk, customer, quotation, finance, SLA 3 jam, SLA 24 jam, DP 50%, pelunasan, invoice, ongkir perusahaan, ongkir customer, workshop vendor, ekspedisi, resi`,
  },
  {
    code: "APP-16",
    title: "Panduan: Kalender, acara, dan langganan Google Calendar",
    sort: 116,
    dept: "CA",
    body: `> Buka menu **[Kalender](/kalender)**, atau **Lihat kalender** di kartu Reminder Beranda. Berlaku untuk semua karyawan.

**Tujuan:** melihat semua tenggat dan jadwal di satu tempat (tugas, milestone, program, pengajuan, pengiriman, hari libur, dan acara), membuat acara sendiri, dan menampilkan jadwal pribadi di Google Calendar.

**Siapa:** semua karyawan. Acara dibuat oleh siapa saja; mengubah/menghapus acara hanya pembuatnya, admin, dan CEO.

### Membaca kalender

1. Pilih cakupan: **Saya** (pekerjaan saya + acara untuk semua karyawan + acara yang saya buat/ikuti), **departemen saya**, atau **Semua**.
2. Ganti bulan dengan tombol **‹** dan **›**; **Hari ini** kembali ke bulan berjalan.
3. Saring jenis dengan tombol **Tugas, Milestone, Program, Pengajuan, Pengiriman, Dinas, Pengingat, Proyek, Periode ATS, Acara, Libur** (ketuk untuk mematikan/menyalakan). **Dinas** = tanggal berangkat-pulang perjalanan dinas (pemohon dan penugas); **Pengingat** = pengingat pribadi dari tugas (hanya cakupan *Saya*); **Proyek** = perkiraan mulai proyek (PIC); **Periode ATS** = akhir periode log kerja tanggal 28 (semua karyawan).
4. Di HP kalender tampil sebagai daftar per hari (hari ini di atas); di komputer sebagai kotak bulan (maks. 3 item per tanggal + **n lagi**).
5. Ketuk item untuk membuka halaman asalnya. Tanggal diubah di halaman asal itu, bukan di kalender.
6. Pengajuan hanya ditulis **nomor dan tahapnya**, tanpa nilai rupiah. Tenggat pengajuan = batas SLA.

### Membuat acara

1. Tekan **+ Tambah acara**.
2. Isi **judul**, tanggal, dan jam (atau centang **Sepanjang hari**). Boleh lebih dari satu hari.
3. Isi **lokasi** dan/atau **Link meeting** (Google Meet/Zoom) bila ada.
4. Pilih siapa yang melihat:
   - **Semua karyawan**: semua orang.
   - **Departemen**: anggota departemen itu, admin/CEO, dan peserta.
   - **Pribadi**: hanya Anda dan peserta.
5. Tambahkan **peserta**: mereka mendapat notifikasi lonceng *Undangan acara* yang membuka acaranya.
6. Tekan **Tambah acara**. Ketuk acara di kalender untuk melihat detail, **Ubah**, atau **Hapus**.

### Menampilkan jadwal di Google Calendar

1. Di halaman Kalender tekan **Tampilkan di Google Calendar** (atau buka **[Profil](/profil)**).
2. Tekan **Buat alamat langganan**, lalu **Salin alamat**. Alamat ini **hanya tampil sekali**.
3. Tekan **Buka Google Calendar** (sebaiknya di komputer), atau buka calendar.google.com > **+** di samping *Kalender lain* > **Dari URL**.
4. Tempel alamat, lalu **Tambahkan kalender**. Kalender *Crustea · nama Anda* muncul di Google Calendar komputer dan HP (akun Google yang sama).

Isinya: tenggat tugas Anda (PIC/support), milestone Anda, acara (untuk semua karyawan, departemen Anda, atau yang Anda buat/ikuti), dan hari libur (jenis Dinas, Pengingat, Proyek, dan Periode ATS belum ikut di langganan Google), dari 60 hari lalu sampai setahun ke depan. Tanpa nilai rupiah dan tanpa catatan.

### Aturan penting

- Langganan Google **hanya-baca**: mengubah atau menghapus di Google tidak mengubah aplikasi.
- Google mengambil ulang isinya sendiri, **biasanya beberapa jam sekali**; perubahan di aplikasi tidak langsung tampil di Google.
- **Jangan bagikan alamat langganan**: siapa pun yang memegangnya bisa melihat jadwal Anda. Bila tersebar atau hilang, tekan **Cabut & buat alamat baru** (alamat lama langsung berhenti), lalu tambahkan alamat baru di Google dan hapus kalender lama.
- Karyawan yang dinonaktifkan otomatis berhenti mendapat isi langganan.

### Kalau ada masalah

- **Item tidak muncul**: cek cakupan (Saya/departemen/Semua) dan saringan jenis. Tugas hanya muncul bila punya tenggat.
- **Tombol Ubah/Hapus acara tidak ada**: hanya pembuat acara, admin, dan CEO.
- **Google Calendar kosong / "tidak dapat menambahkan"**: pastikan alamat disalin utuh (berakhiran .ics) dan belum dicabut; tunggu beberapa jam untuk pembaruan pertama.
- **Alamat langganan lupa disalin**: tekan **Cabut & buat alamat baru**.

Kata kunci: kalender, calendar, jadwal, agenda, acara, event, rapat, meeting, undangan, peserta, tenggat, deadline, libur, google calendar, langganan, ics, ical, sinkron, outlook`,
  },
  {
    code: "APP-17",
    title: "Panduan: Notifikasi di HP dan komputer",
    sort: 117,
    dept: "CA",
    body: `> Buka **[Profil](/profil)** > **Notifikasi di HP / komputer**, atau tekan lonceng 🔔 di kanan atas. Berlaku untuk semua karyawan.

**Tujuan:** pemberitahuan aplikasi (pengingat tugas, deadline H-3 sampai H-1, pengajuan, lewat SLA, delegasi, komentar, undangan dan pengingat acara, dll.) muncul di layar HP atau komputer **walau aplikasi tidak sedang dibuka**.

**Siapa:** semua karyawan, di setiap perangkat yang dipakai. Tidak perlu install aplikasi.

### Pop-up perkenalan

Saat Anda membuka aplikasi di browser yang mendukung notifikasi (dan belum pernah menolak izinnya), sekitar 1,5 detik kemudian muncul pop-up **"Baru: notifikasi langsung di HP / komputer"**. Tekan **Nyalakan notifikasi** (lalu pilih **Izinkan / Allow** saat browser bertanya) atau **Nanti saja**. Jawaban Anda diingat di browser itu, jadi pop-up **hanya muncul satu kali** per browser; tombol di lonceng dan Profil tetap bisa dipakai kapan saja. Pop-up tidak muncul di perangkat yang notifikasinya sudah aktif.

### Mengaktifkan

1. Buka aplikasi di browser perangkat itu (Chrome di Android, Chrome/Edge di komputer).
2. Tekan lonceng 🔔 > **Aktifkan notifikasi di perangkat ini**, atau buka **Profil** > **Aktifkan notifikasi di perangkat ini**.
3. Browser bertanya izin: pilih **Izinkan** / **Allow**.
4. Di Profil tekan **Kirim notifikasi uji**. Dalam beberapa detik muncul pemberitahuan *Notifikasi uji*; ketuk untuk membuka aplikasi.
5. Ulangi di setiap perangkat lain (HP dan laptop diaktifkan masing-masing).

### iPhone / iPad

Notifikasi hanya bisa bila aplikasi ditambahkan ke Layar Utama: buka alamat aplikasi di **Safari** > tombol **Bagikan** > **Tambah ke Layar Utama**, buka aplikasi dari ikon itu, lalu aktifkan seperti langkah di atas.

### Aturan penting

- Pemberitahuan **sama dengan isi lonceng**; mengetuknya membuka halaman terkait (tugas, pengajuan, acara, ...).
- Pengingat dibuat otomatis **tiap 5 menit**, jadi bisa terlambat beberapa menit.
- **Jam tenang 21.00–06.00 WIB**: pemberitahuan ditahan sampai pukul 06.00, kecuali pengingat acara yang mulai 30 menit lagi. Pengingat H-1 yang tertahan dikirim pagi harinya dengan awalan **"Hari ini:"**, dan tidak dikirim bila acaranya sudah mulai.
- Notifikasi hanya dikirim lewat layanan push resmi browser (Google, Mozilla, Microsoft, Apple); perangkat dengan layanan lain ditolak saat diaktifkan.
- Karyawan yang dinonaktifkan tidak lagi menerima notifikasi dan email.
- Bila lebih dari 3 pemberitahuan datang sekaligus, digabung menjadi satu: *Anda punya N pemberitahuan baru*.
- **Pengingat acara**: untuk pembuat dan peserta acara, sehari sebelumnya (H-1) dan 30 menit sebelum mulai (acara berjam).
- Pemberitahuan yang sudah Anda baca di lonceng tidak dikirim lagi ke perangkat.
- Tekan **Keluar** di aplikasi = notifikasi di perangkat itu ikut dimatikan (aman untuk perangkat bersama).

### Kalau ada masalah

- **Tombol Aktifkan tidak ada / "diblokir"**: izin pernah ditolak. Ketuk ikon gembok/pengaturan di samping alamat situs > **Notifikasi** > **Izinkan**, lalu muat ulang halaman.
- **Notifikasi uji tidak muncul**: cek pengaturan HP/komputer (Pengaturan > Aplikasi > Chrome > Notifikasi aktif; mode Jangan Ganggu mati), lalu tekan **Matikan** dan **Aktifkan** lagi.
- **"Belum diaktifkan di server"**: hubungi admin.
- **Tidak ingin lagi**: Profil > **Matikan** (hanya untuk perangkat itu).

### Email ringkasan pagi

Selain notifikasi di perangkat, ada **satu email tiap hari kerja pukul 07.00 WIB** berisi pekerjaan yang bertenggat sampai 3 hari ke depan (isinya sama dengan kartu Reminder di Beranda) dan acara hari ini.

- Sakelar ada di **[Profil](/profil)** > **Email ringkasan pagi** (aktif secara bawaan). Email dikirim ke alamat email akun Anda.
- **Tidak dikirim** bila: tidak ada pekerjaan/acara untuk Anda, hari itu Sabtu/Minggu/libur, atau Anda **sudah mengaktifkan notifikasi** di HP/komputer (supaya tidak dobel; dihitung aktif bila perangkat berhasil menerima notifikasi dalam 14 hari terakhir).
- Mau tetap menerima email padahal notifikasi aktif? Tidak bisa; matikan notifikasi perangkat di Profil bila ingin kembali ke email.
- Email tidak memuat nominal rupiah. Tombol **Buka Crustea Portal** membuka aplikasi.
- Tidak ingin lagi: matikan sakelar di Profil.
- **Email masuk ke tab Promosi (Gmail)**: buka emailnya > titik tiga > **Pindahkan ke** > **Utama** (di laptop: seret ke tab **Utama**), lalu jawab **Ya** saat Gmail bertanya untuk email berikutnya. Cukup sekali.
- **Email tidak masuk**: cek folder Spam, lalu tandai *Bukan spam*. Bila tetap tidak ada, hubungi admin.

Kata kunci: notifikasi, notification, push, pemberitahuan, pengingat, reminder, HP, android, iphone, browser, izin, allow, lonceng, jam tenang, email, ringkasan pagi, surel`,
  },
  // ---------- Bagian D: KPI, program, proyek, data master, organisasi, admin ----------
  {
    code: "APP-18",
    title: "Panduan: Monitoring KPI & Target kuartal",
    sort: 118,
    dept: "CA",
    body: `> Buka menu **[Monitoring KPI](/kpi)** dan **[Target kuartal](/kpi/target)**. Semua karyawan bisa melihat; yang boleh mengisi mengikuti peran (lihat *Siapa*).

**Tujuan:** memantau KPI tiap departemen (centang selesai, angka realisasi per kuartal) dan membandingkan target pendapatan kuartal dengan realisasinya per divisi.

**Siapa:**
- **Mencentang, mengisi angka, dan menulis catatan KPI:** PIC item (bila PIC-nya orang), seluruh anggota departemen (bila PIC-nya "Departemen"), head departemen itu, admin, dan CEO.
- **Tambah, ubah, hapus item KPI:** admin, CEO, dan head departemen item tersebut.
- **Ubah target kuartal dan membuat kuartal baru:** admin dan CEO.
- **Mencatat pendapatan lain:** F&A, admin, dan CEO.

### Mengisi KPI departemen

1. Buka **Monitoring KPI**. Pilih kuartal dengan panah **←** **→** (mis. *Realisasi Q4 2026*), lalu saring dengan tombol departemen, **Status**, atau pilihan **PIC** (*KPI saya* = item yang jadi tanggung jawab Anda).
2. Pada item milik Anda, tekan kotak centang untuk **Tandai selesai** / **Tandai belum selesai**.
3. Untuk KPI bertarget angka, tekan **Isi angka** pada baris *Realisasi Qn tahun*, ketik nilainya (dan keterangan bila perlu), lalu simpan. Capaian tampil sebagai persen: **realisasi ÷ target**. Mengosongkan angka berarti menghapus realisasi kuartal itu.
4. Tekan **Update progres** (atau **Isi realisasi**) untuk mengisi angka realisasi kuartal, mencentang selesai, menulis catatan/link bukti, sekaligus **mengunggah file bukti KPI** (foto, PDF, dokumen Office, atau video) ke Drive perusahaan, lalu tekan **Simpan perubahan**.
5. Item yang punya **Realisasi otomatis dari target** menampilkan angka otomatis (*otomatis dari target*) bila Anda belum mengisi angka sendiri. Tekan **Ganti dengan angka manual** untuk menimpanya; angka manual selalu menang.
6. **Isi banyak sekaligus:** bagian **Isi realisasi banyak item lewat Excel** (lihat *Panduan: Ubah banyak data lewat Excel*; file hanya untuk satu kuartal dan tidak bisa menambah/menghapus item).

### Menambah dan mengubah item (admin, CEO, head)

1. Tekan **+ Tambah item KPI** (atau **Ubah item** pada barisnya).
2. Isi **Departemen**, **Kode objective** (mis. BDS-A.1) dan **Objective**, **Item KPI**, **PIC** (satu orang, atau *Departemen … (semua anggota)*), **Target** dan **Satuan**, **Periode target** (*Per kuartal*), **Minggu target** (bentuk bulan-minggu, mis. 9-W1;9-W2), **Program terkait** (boleh kosong; item tampil di halaman program itu), dan **Realisasi otomatis dari target** (untuk KPI pendapatan; boleh kosong).
3. Tekan **Tambah item** / **Simpan perubahan**. Tombol **Hapus item** (dengan konfirmasi) ada di formulir ubah.

### Target kuartal

1. Buka **Target kuartal** (tombol di kanan atas halaman KPI). Pilih kuartal; saring per divisi (**Bisdev**, **Aquaculture**, **TechOps**; Open Project termasuk TechOps).
2. Bagian **Target per divisi** menunjukkan setiap **sumber target** (mis. penjualan teknologi, proyek, trading): bobot atau target alokasi, proyeksi, dan strategi. Klik ringkasan divisi untuk melihat rincian dan progres strategi.
3. **Realisasi per divisi** = pendapatan yang **sudah Lunas**, dihitung pada **bulan lunasnya**. Penjualan teknologi masuk **otomatis** dari lead yang ditandai Lunas di Pipeline penjualan.
4. Pendapatan lain (proyek, trading, grant, dan sebagainya) dicatat di bagian **Pendapatan lain**: **F&A, admin, atau CEO** menekan tombol tambah, lalu mengisi **Keterangan**, **Tanggal**, **Status** (*Lunas (PAID)* atau *Belum lunas*), **Nilai**, dan **Alokasi (sumber target)**. Hanya yang Lunas dihitung. Alokasi harus sama persis dengan label salah satu sumber; bila tidak, uangnya masuk **Alokasi lain / belum dipilih**.
5. Kotak kuning **"Masuk Alokasi lain, bukan ke sumber target"** memberi tahu pendapatan Lunas yang labelnya kosong atau tidak cocok. Perbaiki dengan **Ubah** pada baris pendapatannya, atau samakan label sumber di **Ubah target**.
6. **Ubah target (admin/CEO):** tekan **Ubah target**, ubah total, **+ Sumber** (nama, **Divisi PIC**, **Bobot (%)** atau **Target alokasi tetap**, label alokasi, centang *Realisasi otomatis dari Pipeline penjualan* untuk penjualan teknologi), serta **+ Strategi** (nama, catatan, proyeksi, realisasi manual), lalu **Simpan**. Bila label sumber yang masih dipakai pendapatan diganti, ada peringatan bahwa pendapatan itu akan pindah ke Alokasi lain.
7. **Kuartal baru (admin/CEO):** isi **Tahun**, **Kuartal**, dan total target di kotak *Target kuartal baru*, tekan **Buat**. Sumber, bobot, dan strategi disalin dari kuartal terakhir; proyeksi diisi ulang lewat Ubah target.

### Aturan penting

- Kuartal mengikuti **kalender** (Q1 = Jan–Mar, dan seterusnya), bukan periode ATS.
- Dana masuk **Aquagrowth** adalah **modal investor**, bukan penjualan: **tidak** masuk realisasi target. Yang masuk target adalah **bagi hasil Crustea** (investor 70 : Crustea 30), dicatat F&A sebagai pendapatan biasa dengan alokasi *Aquagrowth*.
- Pendapatan yang dibuat otomatis dari pemasukan jurnal proyek (Dashboard realisasi) hanya boleh diubah alokasi dan statusnya di sini; keterangan, tanggal, dan nilainya mengikuti jurnal, dan barisnya tidak bisa dihapus dari sini. Pemasukan itu **Lunas** bila dicatat F&A/admin/CEO atau berasal dari penjualan stok; selain itu *Belum lunas* sampai F&A menandainya Lunas.
- Lead yang punya pendapatan tertaut dihitung dari pendapatan Lunas-nya; bila semua pendapatannya belum lunas, lead dihitung dari nilainya sendiri.
- Capaian KPI per departemen = rata-rata capaian item bertarget angka yang sudah terisi, **maksimal 100% per item**.

### Kalau ada masalah

- **Kotak centang atau Isi angka tidak ada**: Anda bukan PIC item, anggota departemennya, head, admin, atau CEO.
- **"Alokasi lain" membesar**: periksa kotak kuning di bagian Pendapatan lain; biasanya label alokasi salah ketik.
- **Realisasi kuartal sudah lewat tidak muncul**: ganti kuartal dengan panah di atas, atau lewat alamat \`/kpi?kuartal=2026-Q4\`.

Kata kunci: kpi, monitoring kpi, realisasi, capaian, objective, target kuartal, pendapatan, divisi, bisdev, aquaculture, techops, alokasi, sumber target, strategi, proyeksi, lunas, paid, kuartal baru, alokasi lain`,
  },
  {
    code: "APP-19",
    title: "Panduan: Program & Prioritas",
    sort: 119,
    dept: "CA",
    body: `> Buka menu **[Program](/program)**. Semua karyawan bisa melihat; yang boleh mengubah mengikuti peran (lihat *Siapa*).

**Tujuan:** satu daftar program lintas departemen dengan urutan prioritas, anggota dan peran, milestone, serta laporan status, supaya pimpinan tahu mana yang berisiko dan permintaan pekerjaan tambahan masuk ke program yang tepat.

**Siapa:**
- **Membuat program dan mengubah prioritas/urutan:** admin, CEO, CTO (head TechOps), dan CMO (head BDS).
- **Mengubah isi program dan anggota:** ketua program (anggota yang ditandai *ketua*), dan yang berhak mengatur prioritas.
- **Menambah milestone dan menulis laporan status:** semua anggota program.
- **Melihat:** semua karyawan.

### Membaca daftar program

1. Program berjalan dikelompokkan menurut **Prioritas** (*Tinggi*, *Sedang*, *Rendah*), urut menurut posisinya di dalam kelompok.
2. Tiap kartu menampilkan nama, PIC (ketua) dan jumlah anggota, label **Sesuai jadwal** / **Berisiko** / **Terlambat**, garis waktu mulai-selesai, jumlah milestone selesai, tugas selesai dari tugas yang tertaut, dan milestone berikutnya.
3. Di bagian bawah ada **Kalender milestone (90 hari ke depan)**, yang terlambat ditulis lebih dulu. Tekan nama program di barisnya untuk membuka programnya.

### Membuat program (admin, CEO, CTO, CMO)

1. Tekan tombol tambah program di kanan atas.
2. Isi **Nama program**, **Deskripsi, tujuan, dan risiko**, **Prioritas**, **Status** (*Direncanakan*, *Berjalan*, *Ditunda*, *Selesai*, *Batal*), **Mulai**, dan **Selesai**.
3. Di **PIC & anggota**, pilih orang lewat **+ Tambah anggota**, isi **Peran** (bebas, mis. WE, CB) dan centang bila ia **ketua/PIC utama**.
4. Tekan **Buat program**. Anggota otomatis mendapat notifikasi.

### Mengatur prioritas dan urutan (admin, CEO, CTO, CMO)

Di kartu program pakai panah **Naikkan urutan** / **Turunkan urutan** atau pilihan **Prioritas**. Daftar ini memuat program berstatus Direncanakan, Berjalan, dan Ditunda; pengaturan urutan hanya untuk program-program itu.

### Mengelola satu program

1. Buka program dari daftar. Ketua dan pengatur prioritas melihat tombol ubah untuk isi, status, tanggal, dan anggota (**Simpan perubahan**; memindahkan atau mengeluarkan anggota hanya bisa oleh ketua atau pengatur prioritas).
2. **Timeline & milestone**: anggota mengisi judul, **Tenggat**, dan **PIC** (boleh kosong) lalu **Tambah**; centang untuk **Tandai selesai**; milestone bisa dihapus. PIC milestone yang baru atau berganti otomatis mendapat notifikasi. Banyak milestone sekaligus: **Ubah milestone lewat Excel** (lihat *Panduan: Ubah banyak data lewat Excel*).
3. **Tugas terkait**: tugas yang memilih program ini di form Tugas. **KPI terkait**: item KPI yang memilih program ini.
4. **Laporan status**: pilih **Sesuai jadwal**, **Berisiko**, atau **Terlambat**, tulis progres minggu ini, kendala, dan keputusan yang dibutuhkan, lalu **Kirim laporan status**. Label di kartu program ikut berubah dan anggota lain diberi notifikasi.

### Aturan penting

- Permintaan pekerjaan tambahan dicatat sebagai **tugas di program terkait** (pilih **Program** di form Tugas), bukan di luar program.
- Label kesehatan program berasal dari laporan status terakhir, bukan dihitung otomatis dari tanggal.
- Karyawan yang keluar: keanggotaan program dan milestone-nya dipindahkan lewat **Serah terima** (lihat *Panduan: Admin, karyawan & periode ATS*).

### Kalau ada masalah

- **Tombol buat program tidak ada**: hanya admin, CEO, CTO, dan CMO.
- **Tidak bisa mengeluarkan atau memindahkan anggota**: hanya ketua atau pengatur prioritas; bila gagal, seluruh perubahan dibatalkan.
- **Tidak bisa menambah milestone**: Anda bukan anggota program itu; minta ketua menambahkan Anda.

Kata kunci: program, prioritas, program & prioritas, milestone, laporan status, ketua program, anggota, peran, sesuai jadwal, berisiko, terlambat, cto, cmo, tenggat`,
  },
  {
    code: "APP-20",
    title: "Panduan: Dashboard realisasi proyek & kode investor",
    sort: 120,
    dept: "CA",
    body: `> Buka menu **Project Management > [Dashboard realisasi](/projects/dashboard)**, atau tekan **Buka halaman proyek** lalu dashboard dari proyeknya. Berlaku untuk semua proyek (Aquagrowth, Mini RAS, Workshop, Pelatihan, Grant, CSR, Proyek lain).

**Tujuan:** satu tempat untuk anggaran, jurnal transaksi, stok, laba rugi, dan saldo kas setiap proyek, plus alamat khusus untuk investor memantau proyeknya tanpa login.

**Siapa:**
- **Melihat:** semua karyawan.
- **Mencatat jurnal, anggaran, dan stok:** tim Aquaculture, F&A, admin, CEO, dan PIC proyek.
- **Membuat atau mencabut kode investor:** tim Aquaculture, admin, CEO, dan PIC proyek.

### Membaca dashboard

1. Pilih proyek di daftar atau di pilihan proyek paling atas. Halaman **memperbarui diri tiap 30 detik**.
2. Tab **Ringkasan**: kartu ringkasan, kinerja investor, grafik laba/rugi, pemasukan vs biaya per siklus dan per bulan, saldo kas, komposisi biaya, anggaran vs realisasi, laba rugi, dan saldo stok.
3. **Laba rugi** menghitung semua transaksi. **Saldo kas** hanya menghitung transaksi berstatus **Lunas**; yang belum tampil sebagai piutang (pemasukan belum diterima) atau utang (biaya belum dibayar).

### Jurnal transaksi

1. Buka tab **Jurnal transaksi**, tekan **+ Tambah transaksi**.
2. Isi **Tanggal**, **Jenis** (*Pemasukan (penjualan)*, *Biaya operasional*, *Investasi awal / peralatan*, *Modal masuk*), **Kategori**, **Uraian**, **Pos anggaran** (kosong = di luar anggaran), **Volume**, **Satuan**, **Harga satuan**, atau langsung **Jumlah (Rp)**, dan **Status** (*Lunas* / *Belum dibayar*). Proyek budidaya punya isian tambahan (siklus, ID kolam, kg per sak, ekor per kg).
3. Unggah **bukti transaksi** (foto struk, PDF nota, atau tempel link — boleh beberapa file) dan tulis **catatan internal** bila perlu, lalu **Simpan**. Setiap perubahan tercatat di riwayat proyek.
4. **Uraian terlihat oleh investor.** Jangan menulis nama pembeli atau hal pribadi; catatan internal dan seluruh file/link bukti **100% tidak terlihat oleh investor** (hanya karyawan login yang bisa membukanya).
5. **Impor dari file** (proyek budidaya): simpan template budidaya sebagai .xlsx lalu pilih filenya (sheet *DATA_BIAYA_OPERASIONAL*) atau file hasil **Export**; ada pratinjau sebelum disimpan. File dibaca di browser dan tidak disimpan di server.
6. Biaya dari **pengajuan** yang dibebankan ke proyek (reimburse, pembayaran, pengadaan, dinas) dan **ongkir pengiriman** masuk ke jurnal secara **otomatis**; jangan diketik ulang.
7. Pemasukan di proyek selain Aquagrowth otomatis menjadi pendapatan di **Target kuartal** (Lunas bila dicatat F&A/admin/CEO atau berasal dari penjualan stok; selain itu menunggu F&A menandai Lunas). **Aquagrowth**: dana masuk adalah modal investor, tidak ke target.

### Anggaran

1. Tab **Anggaran** berisi pos per kelompok: jumlah × harga = anggaran, dibandingkan dengan realisasi jurnal.
2. Bila anggaran masih kosong dan proyek punya paket RAB, tekan **Ambil dari RAB proyek** (menyalin Capex, Modal kerja, Opex, dan Pendapatan).
3. Setelah itu, bagian **Selisih dengan RAB proyek** menunjukkan beda antara anggaran dan RAB terbaru. **Perbarui dari RAB** menambah pos baru dan menyamakan jumlah/satuan/harga; pos yang tidak ada di RAB hanya ditampilkan, tidak dihapus. Bila selisihnya berubah sejak halaman dibuka, pembaruan ditolak: muat ulang dulu.

### Stok proyek

1. Tab **Stok**: tambahkan barang (**Bahan baku** atau **Produk jadi**; produk jadi bisa ditautkan ke **kode produk** master).
2. Catat gerakan di **Catat transaksi stok**: *Bahan masuk*, *Packing* (menghasilkan produk jadi dan memakai kg bahan), *Terjual* (boleh sekaligus membuat pemasukan di jurnal), *Sampel / tester*, *Rusak / hilang*, *Retur masuk*, dan *Penyesuaian (opname)*. Seluruh log tampil di **Log transaksi stok**.
3. Bahan baku dari pengadaan dicatat lewat halaman pengadaannya (pilihan **Stok proyek**), bukan di sini.

### Kode investor

1. Buka tab **Akses investor** (hanya untuk yang berhak). Isi **Label** (mis. *Bapak Budi (investor Tuban)*) dan **Berlaku sampai** (opsional), tekan **Buat kode**.
2. **Kode hanya tampil sekali.** Salin dan kirim ke investor. Yang tersimpan hanya sidik kode, jadi tidak bisa dilihat lagi.
3. Investor membuka alamat **/investor** (tanpa login) dan memasukkan kode. Ia hanya melihat data proyek itu, tanpa catatan internal, link bukti, dan nama pencatat. Setelah 10 kode salah dalam 15 menit dari satu jaringan, akses dikunci sementara.
4. Kode yang bocor atau tidak dipakai lagi dicabut dari daftar **Kode yang sudah dibuat**; ia langsung tidak berlaku.

### Aturan penting

- Bonus, zakat, dan bagi hasil dihitung dari persen di RAB proyek; laba kotor negatif dihitung sebagai nol untuk bonus dan zakat.
- Proyek yang sudah Batal/Selesai tidak bisa menerima biaya pengajuan baru.
- Krasty Food adalah proyek *Proyek lain* kategori *Krasty Food*.

### Kalau ada masalah

- **Tombol tambah tidak ada**: Anda hanya punya hak lihat.
- **Impor jurnal gagal**: pastikan formatnya .xlsx dan sheet-nya bernama *DATA_BIAYA_OPERASIONAL*.
- **Perbarui dari RAB ditolak**: ada perubahan sejak halaman dibuka; muat ulang halaman.
- **Investor "kode tidak dikenal"**: kode dicabut, kedaluwarsa, atau salah ketik.

Kata kunci: dashboard realisasi, jurnal, laba rugi, saldo kas, anggaran, rab, stok proyek, packing, siklus, fcr, sr, investor, kode investor, krasty food, budidaya, capex, opex, modal investor`,
  },
  {
    code: "APP-21",
    title: "Panduan: Produk & komisi (master produk)",
    sort: 121,
    dept: "CA",
    body: `> Buka menu **Penjualan & Aset > [Produk](/produk)**. Semua karyawan bisa melihat; **admin dan Finance & Accounting** yang mengubah.

**Tujuan:** satu daftar produk dengan harga jual acuan, HPP, persen komisi, dan diskon maksimal, yang dipakai Pipeline penjualan, klaim komisi, dan stok proyek. Versi harga disimpan berurutan, sehingga klaim lama tetap memakai harga yang berlaku saat closing.

**Siapa:** semua karyawan (lihat); admin dan F&A (tambah/ubah).

### Membaca daftar produk

1. Daftar utama memuat produk yang **berlaku hari ini**; versi yang sudah berakhir atau belum berlaku ada di bagian terpisah.
2. Setiap produk menampilkan **harga jual acuan** (excl. VAT), **HPP per unit**, **% komisi**, **diskon maksimal**, dan **harga minimal** (= harga acuan × (1 − diskon maksimal)). Menjual di bawah harga minimal memperkecil profit, sehingga komisinya ikut turun.
3. Komisi = (total penjualan − HPP) × % komisi; profit ≤ 0 berarti komisi 0 (lihat *Panduan: Klaim komisi*).
4. Bagian **Stok produk di proyek** muncul bila ada produk jadi di stok proyek yang ditautkan ke kode produk; tekan nama proyeknya untuk membuka tab Stok dashboard proyek itu.

### Menambah dan mengubah (admin, F&A)

1. **Produk baru:** tekan **+ Tambah produk**. Isi **Nama produk**, **Tipe** (*Satuan* atau *Bundle*), **Harga jual acuan (excl. VAT)**, **HPP per unit**, **% komisi**, **Diskon maksimal (%)**, **Harga promo brosur** (boleh 0), **Komposisi bundle** (untuk bundle), **Berlaku mulai**, dan **Catatan**. Tekan simpan.
2. **Harga berubah:** pakai **Versi harga baru** pada produknya, bukan mengubah angka lama. Isi **Berlaku mulai**; versi lama otomatis berakhir sehari sebelumnya. Klaim dengan tanggal closing sebelumnya tetap memakai harga lama.
3. **Ubah** hanya untuk membetulkan salah ketik pada versi yang sama.
4. **Banyak produk sekaligus:** bagian **Ubah banyak produk lewat Excel** (lihat *Panduan: Ubah banyak data lewat Excel*). Satu baris = satu versi harga; baris baru dengan Kode produk yang sudah ada menjadi versi baru, kode kosong menjadi produk baru. Tanpa hapus.

### Aturan penting

- Jangan menimpa harga lama: pakai versi baru, karena riwayat komisi bergantung pada harga yang berlaku pada tanggal closing.
- Produk jadi di stok proyek bisa ditautkan ke kode produk di **Dashboard realisasi > Stok**; kodenya harus ada di master produk.
- Penjualan proyek tetap dicatat lewat jurnal proyek, bukan lewat halaman ini.

### Kalau ada masalah

- **Tombol tambah/ubah tidak ada**: hanya admin dan F&A.
- **Klaim komisi menolak produk ("belum/tidak berlaku pada tanggal closing")**: tanggal closing di luar masa berlaku; minta F&A memeriksa **Berlaku mulai**.

Kata kunci: produk, master produk, harga, hpp, komisi, persen komisi, diskon maksimal, harga minimal, harga promo, bundle, versi harga, aerator, ebii, smart energy`,
  },
  {
    code: "APP-22",
    title: "Panduan: Pelanggan (daftar & penggabungan nama ganda)",
    sort: 122,
    dept: "CA",
    body: `> Buka menu **Penjualan & Aset > [Pelanggan](/pelanggan)**. Semua karyawan bisa melihat.

**Tujuan:** satu daftar pelanggan dari seluruh modul, supaya nama yang diketik beda-beda tetap terhitung satu pelanggan dan riwayatnya (lead, proyek, kiriman, aset) mudah dilihat.

**Siapa:** semua karyawan (lihat). Mengganti nama, mengubah catatan, dan menggabungkan nama ganda: **CMO (head BDS), CEO, admin, TechOps, dan F&A**.

### Cara daftar terisi

Anda **tidak menambah pelanggan di sini**. Daftar terisi otomatis dari nama yang diketik di:

- **Nama customer** pada lead penjualan,
- **Mitra/klien** pada proyek,
- **Penerima** pada kiriman alat (atau pelanggan dari lead yang tertaut),
- **Pemegang aset** di luar perusahaan (pemegang yang karyawan dilewati).

Nama yang sama (huruf besar/kecil dan spasi tidak dibedakan) otomatis menjadi satu pelanggan; nama yang benar-benar baru menjadi pelanggan baru. Nama lead diubah = kiriman dan aset lead itu ikut mengikuti.

### Mencari dan membaca

1. Pilih kelompok di kartu atas: **Semua**, **Sudah beli** (punya pembelian sah yang sudah closing dan bukan gagal), **Prospek** (lead aktif masih berjalan, belum pernah closing), **Mitra proyek**, **Kiriman & aset**, atau **Gagal / Kosong** (hanya punya lead gagal atau belum ada riwayat aktif). Angka di kartu ikut menyesuaikan filter; lead berstatus **Gagal** tidak pernah dihitung ke nilai pembelian maupun prospek.
2. Ketik di kotak **Cari** untuk menyaring nama, kontak, lokasi, nomor lead, proyek, kiriman, atau kode aset. Saring juga menurut **PIC sales**, **tahap lead**, dan **aktivitas terakhir** (mis. *Tidak aktif > 1 tahun* untuk pelanggan yang perlu disapa lagi). Tekan **Reset filter** untuk mengulang.
3. Ganti urutan lewat kotak **Urut** (aktivitas terbaru, nama A–Z, nilai pembelian terbesar, nilai prospek terbesar, riwayat terbanyak, dll.), dan pilih tampilan **Tabel** atau **Kartu** (di HP otomatis Kartu).
4. **Klik baris** pelanggan untuk membuka rinciannya langsung di daftar: kontak, lokasi, PIC sales, total pembelian, prospek berjalan, nama lain yang pernah dipakai, serta daftar lead aktif, proyek, kiriman, dan aset. Lead yang gagal/dibatalkan dipisahkan dalam bagian terlipat tersendiri (nominal dicoret) agar tidak tercampur dengan pembelian sah. Tekan **Buka semua rincian** untuk membuka semuanya sekaligus.
5. Tanda **mirip** muncul bila dua pelanggan namanya sama setelah tanda baca dibuang (mis. *PT. Maju Jaya* dan *PT Maju Jaya*): kandidat untuk digabung. Yang berhak bisa menekan tombol **Nama mirip** untuk menampilkan hanya pelanggan tersebut.

### Mengganti nama atau menggabungkan (yang berhak)

1. Buka rincian pelanggan lalu tekan **Kelola: ganti nama, catatan & gabungkan** (atau tautan **Kelola →** di ujung baris). Di bagian **Kelola pelanggan**, ubah nama atau **Catatan** (mis. *tambak di Lamongan, kontak utama Pak …*), lalu **Simpan**. Nama lama tetap dikenali: bila seseorang masih mengetik nama lama, ia tetap masuk ke pelanggan ini.
2. **Gabungkan nama ganda:** di **Gabungkan ke pelanggan lain**, ketik lalu pilih pelanggan tujuan, tekan **Gabungkan**, dan setujui konfirmasi. Semua lead, proyek, kiriman, dan aset pindah ke pelanggan tujuan. Penggabungan **tidak bisa dibatalkan otomatis**.
3. Setiap penggantian nama dan penggabungan tercatat di **Admin > Riwayat perubahan**.

### Aturan penting

- Ini hanya **daftar ringan**: tidak ada data kontak lengkap. Buku alamat pengiriman (nama, lokasi, alamat) tetap ada di form Pengiriman.
- Periksa dua kali sebelum menggabungkan: pastikan memang pelanggan yang sama.

### Kalau ada masalah

- **Tombol Kelola pelanggan tidak ada**: hanya untuk CMO, CEO, admin, TechOps, dan F&A.
- **Pelanggan baru muncul padahal sudah ada**: ejaannya berbeda; gabungkan ke yang lama.
- **Nama tidak ditemukan**: bisa dicari juga lewat pencarian global (bilah atas).

Kata kunci: pelanggan, customer, klien, nama ganda, gabung, gabungkan, mirip, duplikat, riwayat pelanggan, mitra`,
  },
  {
    code: "APP-23",
    title: "Panduan: Masukan & Komunitas",
    sort: 123,
    dept: "CA",
    body: `> Buka menu **[Komunitas](/komunitas)**: **Papan komunitas**, **Kirim masukan**, **Masukan saya**, dan (khusus Corporate Affairs dan admin) **Tinjauan CA**.

**Tujuan:** tempat aman menyampaikan saran, keluhan, dan apresiasi kepada perusahaan, termasuk secara **anonim**, dan melihat bagaimana ditindaklanjuti.

**Siapa:** semua karyawan mengirim dan membaca papan. **Isi asli masukan hanya terlihat oleh pengirimnya dan Corporate Affairs/admin.** Meninjau: Corporate Affairs (CA) dan admin.

### Mengirim masukan

1. Buka **Kirim masukan**. Pilih **Masukan ini tentang**: *Seorang karyawan* (lalu pilih orangnya), *Tim / departemen* (lalu pilih departemennya), atau *Perusahaan secara umum*.
2. Pilih **Kategori** (*Saran*, *Keluhan*, *Apresiasi*, *Lainnya*), tulis **Judul singkat** (maksimal 150 huruf) dan **Isi masukan** (situasi, dampak, saran).
3. Centang **Kirim sebagai anonim** bila tidak ingin namanya terlihat. Nama Anda tidak ditampilkan kepada Corporate Affairs; Anda tetap bisa melihat masukannya dan menerima kabar statusnya. Hindari menulis hal yang menunjukkan identitas Anda di isi masukan.
4. Tekan **Kirim masukan**. Nomor masukan (*MS-…*) dibuat otomatis.

### Memantau masukan Anda

Buka **Masukan saya**: setiap masukan menampilkan status, catatan CA yang ditujukan kepada Anda, dan riwayatnya. Setiap perubahan status memberi Anda notifikasi.

### Papan komunitas

1. Hanya masukan yang **ditindaklanjuti** CA yang tampil di papan, dengan **judul dan ringkasan yang ditulis CA** serta progresnya (*Ditindaklanjuti → Sedang diproses → Selesai*). Isi asli, sasaran, dan pengirim **tidak pernah** tampil.
2. Pilih tab **Sedang berjalan**, **Selesai**, atau **Semua**; tekan sebuah postingan untuk melihat progres dan **Komentar**.
3. Tulis komentar lalu **Kirim komentar** (tampil dengan nama Anda dan terlihat semua karyawan). Komentar Anda sendiri bisa dihapus.

### Meninjau (Corporate Affairs, admin)

1. Buka **Tinjauan CA**, pilih masukan, baca isinya.
2. Di **Tindak lanjut (Corporate Affairs)**, pilih status berikutnya: Baru → **Ditinjau** → **Ditindaklanjuti** (atau **Ditolak** / **Tidak ditindaklanjuti**); Ditindaklanjuti → **Sedang diproses** → **Selesai**; yang ditolak, tidak ditindaklanjuti, atau selesai bisa dibuka lagi.
3. Saat **Ditindaklanjuti**, tulis **Judul publik** dan **Ringkasan publik** (wajib): inilah yang tampil di papan. Isi **Catatan progres publik** (opsional) untuk kabar bagi semua karyawan.
4. **Ditolak**, **Tidak ditindaklanjuti**, dan **membuka lagi** wajib disertai catatan untuk pengirim. Catatan juga bisa ditandai **internal** (hanya CA).
5. Jangan menulis hal yang bisa membongkar identitas pengirim anonim di judul, ringkasan, atau progres publik.

### Aturan penting

- Aplikasi tidak menampilkan pengirim masukan anonim kepada siapa pun, termasuk CA dan admin.
- Masukan tentang seorang karyawan tidak menampilkan nama orang itu di papan.

### Kalau ada masalah

- **Tab Tinjauan CA tidak ada**: hanya untuk Corporate Affairs dan admin.
- **Masukan saya tidak muncul di papan**: papan hanya memuat yang sudah ditindaklanjuti CA.

Kata kunci: masukan, komunitas, saran, keluhan, apresiasi, anonim, papan komunitas, corporate affairs, tinjauan, tindak lanjut, komentar, feedback`,
  },
  {
    code: "APP-24",
    title: "Panduan: Struktur Organisasi",
    sort: 124,
    dept: "CA",
    body: `> Buka menu **[Struktur Organisasi](/struktur-organisasi)**. Semua karyawan bisa melihat; **admin dan CEO** yang mengubah tampilan.

**Tujuan:** bagan organisasi Crustea yang selalu mengikuti data karyawan, bisa diunduh sebagai gambar atau PDF satu halaman.

**Siapa:** semua karyawan (lihat dan unduh); admin dan CEO (ubah tampilan).

### Membaca dan mengunduh

1. Kartu **CEO** di atas, lalu kolom (pilar) di bawahnya berisi kartu departemen. Anggota kartu diambil otomatis dari karyawan **aktif** menurut departemennya, diurutkan: Chief/Founder, Head, staf, intern.
2. Tekan **Unduh PNG** atau **Unduh PDF** untuk menyimpan bagan satu halaman.

### Mengubah tampilan (admin, CEO)

1. Tekan **Ubah struktur**. Perubahan baru tersimpan setelah **Simpan**.
2. **1. Kolom di bawah CEO**: ubah judul kolom (boleh kosong), urutan dengan panah, **+ Tambah kolom**, atau **Hapus** kolom (kartunya menjadi "Tidak ditampilkan").
3. **2. Kartu departemen**: pilih **kolom** tiap departemen, urutan di dalam kolom, **nama tampilan**, **Warna utama**, **Fokus kerja (satu baris)**, dan **Warna lainnya di dalam kartu**.
4. **3. Pemimpin kartu & jabatan tampilan**: pilih siapa pemimpin kartu dan jabatan yang ditampilkan.
5. Tekan **Simpan**. Perubahan tercatat di Riwayat perubahan Admin.

### Aturan penting

- Struktur hanya mengatur **tampilan**; departemen, peran, dan data karyawan tetap diatur di Admin > Karyawan.
- Bila ada orang lain yang menyimpan struktur lebih dulu, penyimpanan Anda ditolak dengan pesan agar memuat ulang: muat ulang halaman lalu ulangi perubahan.
- Admin/CEO melihat peringatan untuk karyawan aktif yang **belum masuk kartu mana pun**; masukkan departemennya ke sebuah kolom atau jadikan orangnya pemimpin kartu.

### Kalau ada masalah

- **Tombol Ubah struktur tidak ada**: hanya admin dan CEO.
- **Karyawan baru tidak tampil**: departemennya belum masuk kolom; atur di langkah 2.
- **Unduhan kosong atau terpotong**: tunggu halaman selesai dimuat sebelum menekan Unduh.

Kata kunci: struktur organisasi, bagan, org chart, kolom, pilar, kartu departemen, pemimpin, jabatan, unduh png, pdf, ceo`,
  },
  {
    code: "APP-25",
    title: "Panduan: Tanggung jawab & jobdesc",
    sort: 125,
    dept: "CA",
    body: `> Buka menu **Tugas > [Tanggung jawab](/tanggung-jawab)**, atau tautan **Lihat tanggung jawab & jobdesc** di **[Profil](/profil)**.

**Tujuan:** satu halaman per karyawan yang menggabungkan uraian jobdesc dengan semua yang sedang dipegangnya: program, proyek, KPI, aset, dan tugas.

**Siapa:** semua karyawan melihat. **Admin dan CEO** menyunting jobdesc dan melihat bagian "Di luar jobdesc".

### Membaca

1. Pilih karyawan di **Pilih karyawan**, tekan **Lihat**. Bawaan adalah diri Anda sendiri.
2. Setiap bagian bisa dibuka-tutup:
   - **Jobdesc**: uraian lingkup tanggung jawab.
   - **Program & peran**: program yang diikuti, perannya, dan apakah ketua.
   - **Proyek & KPI**: proyek berjalan yang ia PIC dan item KPI yang ia PIC.
   - **Aset yang dipegang**: aset yang tercatat atas nama karyawan itu.
   - **Tugas berjalan** dan **Riwayat tugas selesai**: tugas sebagai PIC atau support (tekan untuk membuka di halaman Tugas).
3. **Di luar jobdesc (hanya admin & CEO)**: penugasan aktif (tugas sebagai PIC, program, proyek PIC, KPI) yang **tidak memuat kata kunci** jobdesc. Gunanya mendeteksi beban kerja yang menyimpang dari uraian jabatannya.

### Menyunting jobdesc (admin, CEO)

1. Di bagian **Jobdesc**, tekan tombol ubah. Setiap baris berisi **Lingkup tanggung jawab** dan **Kata kunci** (dipisah koma, mis. *paten, HKI, DJKI, merek*).
2. **+ Tambah baris** untuk baris baru, tombol hapus untuk membuang baris, lalu **Simpan jobdesc** (maksimal 100 baris; disimpan sekaligus, tidak setengah-setengah).

### Aturan penting

- Bila **Kata kunci kosong**, sistem memakai kata (minimal 5 huruf) dari uraian untuk mencocokkan. Isi kata kunci yang jelas agar "Di luar jobdesc" akurat.
- Daftar ini mengikuti data asli: tugas harus punya Anda sebagai PIC/support, bukan sekadar disebut di judul.
- Halaman ini bukan alat penilaian otomatis; gunakan untuk percakapan dengan atasan.

### Kalau ada masalah

- **Jobdesc kosong**: admin/CEO belum mengisinya.
- **Aset yang dipegang tidak tampil**: aset belum diberi pemegang karyawan (lihat *Panduan: Stok & Aset*).
- **Karyawan keluar masih terlihat memegang pekerjaan**: admin memindahkannya lewat **Serah terima**.

Kata kunci: tanggung jawab, jobdesc, uraian jabatan, kata kunci, di luar jobdesc, beban kerja, program, kpi, aset yang dipegang`,
  },
  {
    code: "APP-26",
    title: "Panduan Admin: karyawan, periode ATS (tutup periode) & serah terima",
    sort: 126,
    dept: "CA",
    body: `> Buka menu **[Admin](/admin)**. Khusus **admin**. Tab: **Karyawan**, **Periode ATS**, **Tarif dinas**, **Gaji**, **Rekap gaji**, **Riwayat perubahan**. Gaji dan rekap gaji ada di *Panduan Admin: gaji, rekap gaji & slip*.

**Tujuan:** mengelola data karyawan, mengunci ketercapaian ATS tiap periode sebagai dasar remunerasi, memindahkan pekerjaan karyawan yang keluar, dan mengatur tarif dinas.

**Siapa:** admin (Corporate Affairs).

### Menambah dan mengubah karyawan

1. Tab **Karyawan**, tekan **+ Tambah karyawan**. Isi **Email** (dipakai untuk login), **Nama lengkap**, **Departemen**, **Jabatan**, **Tanggal masuk** (wajib untuk karyawan baru), **Status kerja** (PKWTT, PKWT, INTERN), **Golongan jabatan (tarif dinas)** (kosong = otomatis dari peran dan status), **Peran aplikasi** (admin, ceo, head, staff), dan **Wajib ATS**.
2. Tekan **Tambah karyawan**. Hanya email yang ada di daftar ini dan berstatus aktif yang bisa masuk aplikasi.
3. **Ubah** pada baris karyawan untuk mengganti data; gunakan kolom pencarian dan saringan departemen/status aktif untuk menemukannya.
4. Peran **CEO, CTO, dan Head of Corporate Affairs** tidak wajib ATS: hilangkan centang **Wajib ATS** untuk mereka.

### Menonaktifkan karyawan yang keluar

1. **Pindahkan pekerjaannya dulu** lewat tombol **Serah terima** (lihat bawah).
2. Tekan **Nonaktifkan**, **isi Tanggal keluar** (wajib: dipakai menentukan periode gaji terakhir dan snapshot), lalu **Nonaktifkan <nama>**.
3. Karyawan nonaktif tidak bisa login dan tidak tampil di laporan ATS; log, tugas, dan snapshot lamanya tetap tersimpan. Notifikasi untuknya berhenti. **Aktifkan kembali** kapan saja.

### Serah terima pekerjaan karyawan keluar

1. Di baris karyawan tekan **Serah terima** (alamat \`/admin/serah-terima?orang=…\`).
2. Pilih penerima di **Pindahkan ke** (harus karyawan aktif) dan centang bagian yang dipindahkan: tugas belum selesai (PIC/support), lead penjualan aktif (PIC sales), proyek berjalan (PIC proyek), item KPI belum tercentang, milestone program belum selesai, keanggotaan program berjalan, acara kalender mendatang, dan dinas yang menunggu persetujuannya.
3. Tekan **Pindahkan pekerjaan**, setujui konfirmasi. Semuanya dipindah dalam satu transaksi; penerima mendapat **satu** notifikasi ringkasan (bukan satu per item), dan satu baris **riwayat** tercatat.
4. **Kode referral tidak dipindah**: komisi referral tetap hak pemiliknya.

### Menutup periode ATS

1. Tab **Periode ATS** memuat setiap periode (tanggal 29 sampai 28). Periode yang **masih berjalan** belum bisa ditutup.
2. Pada periode yang sudah berakhir tekan **Tutup periode**; kotak konfirmasi terbuka (catatan boleh kosong), lalu tekan **Tutup periode** lagi. Sistem menyimpan **snapshot** ketercapaian tiap karyawan wajib ATS yang aktif. Karyawan nonaktif ikut dibuatkan snapshot bila tanggal keluarnya di periode itu atau sesudahnya, atau bila ia punya log di periode itu. Karyawan yang **tanggal masuknya sesudah periode itu** tidak dibuatkan.
3. Nilai snapshot **dikunci dan tidak pernah dihitung ulang**: dipakai sebagai dasar remunerasi. Log yang ditambahkan sesudahnya otomatis bertanda **Koreksi** dan tidak mengubah snapshot.
4. **Buka ulang** (alasan wajib; tercatat di riwayat) membuat karyawan bisa kembali mengubah log periode itu. Bila periode dikunci lagi (**Kunci ulang**), snapshot lama tetap dipakai; snapshot baru hanya untuk yang belum punya.
5. Snapshot Juli–September 2026 adalah **data impor** dan ditampilkan apa adanya.

### Mengoreksi log karyawan (admin)

Di **Log Kerja**, pilih karyawan di bagian atas, lalu ubah atau hapus log dengan **alasan wajib**. Perubahan tercatat (data lama, data baru, alasan, siapa, kapan) dan snapshot tidak ikut berubah. Admin tidak bisa mengubah log orang lain tanpa alasan, termasuk lewat jalur lain.

### Tarif dinas

Tab **Tarif dinas**: per golongan isi **Uang harian/hari**, **Hotel/malam (maks)**, **Transport lokal/hari (maks)**, dan **Representasi/kegiatan (maks, 0 = tidak ada)**. Perubahan berlaku untuk pengajuan dinas berikutnya (rumus di *Panduan: Perjalanan dinas*). Golongan tiap karyawan diatur di form karyawan.

### Riwayat perubahan

Tab **Riwayat perubahan** memuat jejak audit: koreksi log, penutupan dan pembukaan periode, serah terima, perubahan struktur organisasi, penggantian nama dan penggabungan pelanggan, dan sejenisnya, lengkap dengan alasan.

### Aturan penting

- **Tanggal keluar wajib** saat menonaktifkan, dan **tanggal masuk wajib** saat menambah karyawan; keduanya menentukan siapa masuk rekap gaji dan snapshot.
- Jangan menutup periode sebelum log semua orang masuk; koreksi sesudahnya harus lewat alasan dan tidak mengubah snapshot.
- Admin boleh menyetujui pengajuannya sendiri sampai tahap CEO; admin juga mendapat notifikasi **Perlu tindakan admin** bila sebuah tahap tidak punya orang lain yang berhak.

### Kalau ada masalah

- **Tombol Tutup periode tidak ada**: periodenya belum berakhir.
- **Karyawan tidak masuk snapshot**: ia tidak wajib ATS, atau tanggal masuknya sesudah periode itu; cek form karyawan.
- **Serah terima menolak**: penerima harus karyawan aktif; centang minimal satu bagian.

Kata kunci: admin, karyawan, tambah karyawan, nonaktif, tanggal keluar, tanggal masuk, serah terima, tutup periode, snapshot, buka ulang, kunci ulang, ats, tarif dinas, riwayat perubahan, audit, golongan, wajib ats`,
  },
  {
    code: "APP-27",
    title: "Panduan Admin: gaji, rekap gaji & slip gaji",
    sort: 127,
    dept: "CA",
    body: `> Buka **[Admin](/admin?bagian=gaji)** > **Gaji** dan **[Rekap gaji](/admin?bagian=rekap-gaji)**. Khusus **admin**.

**Tujuan:** menghitung gaji dibayar tiap periode dari ketercapaian ATS yang sudah dikunci, menambah potongan atau tambahan (termasuk komisi), lalu menerbitkan slip gaji yang bisa diunduh karyawan.

**Siapa:** admin. Karyawan hanya melihat slip miliknya di **Log Kerja > Slip gaji**.

### 1. Isi gaji bulanan (tab Gaji)

1. Tab **Gaji** memuat semua karyawan aktif dengan kolom gaji. Ketik **gaji bulanan** (angka), tekan **Simpan** pada barisnya.
2. Di bawah nama tampil jam ekspektasi bulanan dan **upah per menit** (gaji ÷ menit ekspektasi).
3. Gaji hanya dilihat admin dan pemiliknya (kartu *Estimasi gaji* di Log Kerja). Gaji tersimpan = gaji **saat ini** (tanpa riwayat), jadi periode lama yang dihitung ulang memakai gaji sekarang.

### 2. Rekap gaji per periode

1. Tab **Rekap gaji**: pilih **Periode** lalu **Tampilkan**. Hanya periode yang **sudah ditutup** (punya snapshot) yang muncul. Urutkan menurut Departemen, Nama, Gaji bersih/dibayar/bulanan terbesar, Ketercapaian, atau Potongan.
2. Baris ditandai jenisnya: wajib ATS = **gaji × ketercapaian snapshot** (maksimal gaji penuh); **tidak wajib ATS** = gaji penuh; wajib ATS tanpa snapshot = **belum dihitung** (tutup periode dulu).
3. Karyawan aktif ikut tampil; karyawan nonaktif hanya bila punya snapshot, dan tanggal masuk sesudah periode itu tidak ikut.
4. Tekan **Export ke Excel** untuk menyimpan rekap.

### 3. Potongan, tambahan, dan komisi

1. Pada baris karyawan pilih **Potongan** atau **Tambahan**, isi nama (mis. *BPJS, kasbon* atau *tunjangan, bonus*), jumlah, dan keterangan (opsional), tekan **Tambah**. **Hapus** untuk membuang.
2. **Gaji bersih = gaji dibayar + tambahan − potongan.**
3. **Komisi** yang sudah *Diterima* muncul otomatis sebagai tambahan **"Komisi <nomor>"** (dengan tautan *Lihat klaim*) pada rekap periode diterima atau sesudahnya; tidak ada tombol Hapus. Menerbitkan slip otomatis menandai klaim itu **Ditransfer** (tanggal terbit) dan memberi tahu pemohonnya. Menarik slip mengembalikannya ke *Diterima*.

### 4. Menerbitkan slip

1. Periksa angkanya, lalu tekan **Terbitkan slip**. Slip dibuat sebagai **salinan beku** per karyawan; karyawan melihatnya di **Log Kerja** dan mengunduh PDF-nya.
2. Slip resmi memuat **kode verifikasi 12 karakter dan QR** ke halaman *Verifikasi slip* (publik; menampilkan nama, jabatan, departemen, bulan, take home pay, dan tanggal terbit; maksimal 10 kode salah per 15 menit per jaringan). Tidak ada tanda tangan.
3. Bila angka berubah sesudah terbit (mis. potongan baru), slip itu ditandai **berubah**, dan PDF-nya berupa **DRAF** tanpa kode sampai Anda memilih **Terbitkan ulang**. Kode verifikasi tetap sama saat terbit ulang.
4. **Slip PDF** (per karyawan) dan **Semua slip (PDF)** (satu halaman A4 per orang) tersedia di rekap.
5. **Tarik slip** membuat karyawan tidak lagi melihatnya; potongan dan tambahan tetap tersimpan, dan slip bisa diterbitkan lagi.

### Aturan penting

- Di slip, ketercapaian maksimal 100% dan jam tercatat maksimal jam ekspektasi (belum ada lembur).
- **Gaji Juli–Oktober 2026 adalah hasil impor** (87 slip, *Final Salary* apa adanya; selisih tampil sebagai baris *Penyesuaian*). Rekap periode itu ditampilkan apa adanya: potongan, terbit ulang, dan tarik slip **ditolak**.
- Nilai snapshot tidak dihitung ulang; yang bisa berubah hanya gaji tersimpan, potongan, dan tambahan.
- Komisi dibayar lewat slip gaji (keputusan Athar 4 Des 2026).

### Kalau ada masalah

- **Periode tidak ada di daftar**: belum ditutup (lihat *Panduan Admin: karyawan, periode ATS & serah terima*).
- **Karyawan "belum dihitung"**: ia wajib ATS tetapi belum punya snapshot; tutup atau kunci ulang periodenya.
- **Slip tampil DRAF di PDF**: ada angka yang berubah sejak terbit; **Terbitkan ulang**.
- **Karyawan keluar tidak masuk rekap**: tanggal keluarnya belum diisi; isi dulu di Admin > Karyawan.

Kata kunci: gaji, rekap gaji, slip gaji, potongan, tambahan, komisi, take home pay, terbitkan slip, tarik slip, verifikasi slip, ats, ketercapaian, remunerasi, impor gaji, export excel`,
  },
  {
    code: "APP-28",
    title: "Panduan: Unggah file lampiran (Google Drive perusahaan)",
    sort: 128,
    dept: "CA",
    body: `> Fitur unggah file tersedia langsung di formulir **Pengajuan**, **Pengiriman**, **Project Management**, **Log Kerja (ATS)**, **Aset**, dan **KPI**. Pengaturan akun Google Drive pusat ada di **[Admin > Google Drive](/admin?bagian=drive)** (khusus admin).

**Tujuan:** memudahkan karyawan mengunggah foto nota, dokumen PDF/Office, atau video pendek langsung dari HP maupun laptop tanpa harus mengunggah manual ke Google Drive pribadi dan mengatur izin berbagi satu per satu.

**Siapa:** seluruh karyawan aktif dapat mengunggah dan membuka lampiran sesuai hak akses masing-masing modul. **Admin** menghubungkan akun Gmail pusat perusahaan dan memantau kuota penyimpanan.

### Cara mengunggah file lampiran

1. Di formulir mana pun yang mendukung lampiran (Pengajuan, Pengiriman, Jurnal/Laporan Proyek, Log Kerja & Quick Log Tugas, Aset, atau KPI), klik tombol **📎 Unggah File / Ambil Foto**.
2. Pilih satu atau beberapa file sekaligus (di HP bisa langsung memotret lewat kamera).
   - **Jenis file didukung:** foto (JPG, PNG, WebP, GIF, HEIC), dokumen kerja (PDF, Word, Excel, PowerPoint, CSV, TXT), dan video pendek (MP4, MOV, WebM, 3GP).
   - **Batas ukuran:** maksimal **25 MB per file**, dan maksimal **10 lampiran per bagian**. Foto kamera HP otomatis diperkecil terlebih dahulu agar unggahan cepat dan hemat kuota.
3. Tunggu bilah progres selesai sampai **100%** (muncul nama file + tombol **Lihat** dan **Hapus**), lalu klik tombol **Simpan / Kirim** pada formulir seperti biasa.
4. Anda tetap bisa menggabungkan file unggahan dengan **tempel link** (mis. Google Docs/Sheets) di kotak tautan di bawahnya.

### Membuka Folder / Galeri privat & Unduh

- Setiap file unggahan disimpan **privat** di Google Drive perusahaan (tidak ada link publik bebas). File hanya bisa dibuka melalui Crustea Portal oleh karyawan yang sedang login dan berhak melihat modul tersebut:
  - **Pengajuan:** hanya pemohon, peninjau/F&A, CEO, dan pihak terkait sesuai alur.
  - **Nota ongkir Pengiriman:** khusus pengelola pengiriman (TechOps, F&A, Admin, CEO).
  - **Bukti Jurnal & Laporan Proyek:** khusus karyawan aktif — **100% tertutup dari halaman publik /investor**.
  - **Log Kerja (ATS):** mengikuti hak baca log kerja (staf melihat log sendiri, Head melihat departemennya, Admin/CEO semua).
- Bila satu transaksi/bagian memiliki **lebih dari 1 lampiran**, portal otomatis menampilkan tombol **📁 Buka Folder / Galeri (N file)** untuk melihat pratinjau foto, PDF, dan video langsung di satu halaman beserta tombol **Unduh**. Di Google Drive perusahaan, file-file tersebut juga otomatis dikelompokkan rapi ke dalam 1 sub-folder khusus.

### Pengaturan Admin (menu Admin > Google Drive)

1. Buka **[Admin > Google Drive](/admin?bagian=drive)**, lalu tekan **Hubungkan Google Drive** dan login memakai akun Gmail pusat perusahaan.
2. Portal hanya meminta izin terbatas (\`drive.file\`): portal **hanya** bisa menyentuh folder **Crustea Portal** yang dibuatnya sendiri dan tidak dapat melihat file pribadi lain di akun Google tersebut.
3. Pantau sisa penyimpanan lewat grafik **Pemakaian Kuota Google Drive** (peringatan kuning muncul saat ≥ 80%, merah saat ≥ 90%). Gunakan tombol **Cek Kuota Terbaru** dan **Uji Koneksi** bila perlu.
4. Gunakan tombol **Ganti / Sambung Ulang Akun** bila ingin memindahkan penyimpanan ke akun Gmail lain atau saat sambungan perlu diperbarui.

### Aturan penting

- Jangan menutup halaman sebelum bilah progres unggah mencapai 100% dan tombol **Simpan / Kirim** ditekan.
- Jika Anda menghapus lampiran dari formulir (atau menghapus transaksi/draf), file di Google Drive otomatis dipindahkan ke **Sampah (Trash) Google Drive** (bisa dipulihkan selama 30 hari sebelum dihapus otomatis oleh Google).
- File yang sempat diunggah tetapi formulirnya batal disimpan (**file sementara > 24 jam**) akan otomatis dibersihkan ke **Sampah Google Drive** setiap malam (pukul 02.00 WIB), dan Admin juga bisa menekannya kapan saja lewat tombol **Bersihkan File Sementara (> 24 Jam)**.

### Kalau ada masalah

- **"Ukuran melebihi batas 25 MB"**: perkecil ukuran PDF/video terlebih dahulu, atau unggah ke Drive lalu tempel sebagai link.
- **"Jenis file belum didukung"**: gunakan format foto, PDF, Office (Word/Excel/PPT/CSV/TXT), atau video MP4/MOV/WebM.
- **"Google Drive perusahaan belum dihubungkan"** atau sambungan bermasalah: hubungi Admin untuk menyambungkan ulang lewat **Admin > Google Drive**.
- **Tombol Simpan tidak bisa diklik**: tunggu seluruh bilah progres unggahan selesai 100% dulu.

Kata kunci: unggah, upload, lampiran, file, foto, pdf, video, google drive, folder, galeri, unduh, kuota, sampah, trash, pending, privat, nota, bukti`,
  },
];

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});

const { data: existing, error } = await supabase.from("procedures").select("id, title, sop_code");
if (error) throw error;

for (const p of PROCEDURES) {
  const found =
    existing.find((e) => e.sop_code === p.code) ??
    (p.replaces && existing.find((e) => e.title.toLowerCase() === p.replaces.toLowerCase()));
  const row = { sop_code: p.code, title: p.title, dept_code: p.dept ?? null, sort_order: p.sort, body: p.body };
  const res = found
    ? await supabase.from("procedures").update(row).eq("id", found.id).select("id")
    : await supabase.from("procedures").insert(row).select("id");
  if (res.error) throw res.error;
  console.log(found ? `diperbarui (${found.title})` : "ditambahkan", "-", p.code, p.title, `(${p.body.length} karakter)`);
}
