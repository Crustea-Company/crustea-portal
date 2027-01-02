# Catatan Backlog UI & Aksesibilitas (Tunda / Jalankan Nanti)

Catatan ini menyimpan sisa temuan non-mendesak dari audit `/unslop-anything` (Jan 2027) yang sengaja ditunda setelah **Klaster 1–7** dan **Batch 1, Batch 2, serta Batch 3 Mini** selesai.

## Kelompok B — Boleh Dikerjakan Nanti Saat Ada Waktu Luang

1. **Hubungkan `<label>` ke `<input>` di modul Survei & tambah label/aria-label pada input placeholder (Noticeable #4)**
   - **Lokasi utama:**
     - `src/app/(app)/survei/FieldCalculator.tsx` (baris ~196–345): bungkus `<input>` di dalam `<label>` atau hubungkan lewat `htmlFor` + `id` supaya ketuk teks judul di HP langsung membuka keyboard.
     - `src/app/(app)/survei/SurveyBoard.tsx` (baris ~1554–1715): sama seperti di atas (~87 kolom).
     - Input yang baru memakai `placeholder` tanpa `<label>` / `aria-label` (mis. `src/components/requests/FileOrLinkInput.tsx`, `src/components/requests/RupiahInput.tsx`, `src/app/(app)/tugas/QuickAddCard.tsx`, dan form lainnya).
   - **Alasan ditunda:** Tidak menghambat pekerjaan harian (pengguna tetap bisa mengetuk kotak isian langsung), namun menyentuh sangat banyak baris form sehingga lebih aman dicicil saat sedang menyentuh modul Survei.

2. **Penerjemah `friendlySupabaseError` untuk sisa file server action (opsional)**
   - Sudah terpasang pada modul tersering dipakai (`pengajuan/actions.ts`, `log-kerja/page.tsx`, `projects/workspace-actions.ts`, `kpi/actions.ts`, `admin/actions.ts`).
   - Sisa file action lain bisa dicicil sambil jalan setiap kali modul terkait disentuh.

## Kelompok C — Sengaja Diabaikan (Risiko Regresi > Manfaat Harian)

- Mengubah 16 modal `<div>` ke `<dialog>` (Noticeable #8) — rawan bentrok top-layer dengan dropdown `SearchableSelect` dan tombol `Esc`.
- Mengubah seluruh baris tabel `<tr>` & kartu menjadi `<button>`/`<Link>` di 14 papan utama (Noticeable #6) — rawan merusak checkbox massal dan tombol aksi di dalam baris.
