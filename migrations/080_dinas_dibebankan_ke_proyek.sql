-- 080: Perjalanan dinas boleh dibebankan ke proyek + pos anggaran; biayanya otomatis masuk jurnal proyek (audit I-9).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 079.
--
-- Masalah: perjalanan dinas tidak tersambung ke proyek. Tujuan dinas dan biayanya tidak terlihat di proyek.
--
-- Perbaikan (memakai sambungan 079):
-- 1. request_charge_kinds() ikut 'travel': form penugasan dinas punya pilihan "Dibebankan ke proyek" + pos anggaran
--    (pemeriksaan pilihan = check_request_project 079, tidak berubah).
-- 2. record_request_project_cost (= 079 + [080]): dinas membuat SATU baris jurnal proyek saat uang muka dicairkan
--    (status paid, tanggal pencairan) atau, bila tanpa uang muka, saat dinas Selesai (tanggal hari itu); yang lebih
--    dulu. Nilai = total estimasi dinas (requests.amount); kategori = kelompok pos atau "Perjalanan dinas";
--    uraian = nomor + "Dinas ke <tujuan>". Bila biaya akhir di FPTD berbeda, F&A mengubah baris itu di jurnal.

create or replace function request_charge_kinds() returns text[]
language sql immutable as $$
  select array['reimburse', 'payment', 'procurement', 'travel']
$$;

create or replace function record_request_project_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p    aqua_projects;
  v_line project_budget_lines;
  v_kind text := 'expense';
  v_cat  text;
  v_note text;
begin
  if new.project_id is null or coalesce(new.amount, 0) <= 0 or not (new.kind = any (request_charge_kinds()))
     or new.status is not distinct from old.status then
    return null;
  end if;
  -- [080] Dinas: saat uang muka dicairkan atau saat Selesai (baris kedua dilewati karena request_id unik).
  if not (new.status = 'paid' or (new.kind = 'travel' and new.status = 'completed')) then
    return null;
  end if;
  select * into v_p from aqua_projects where id = new.project_id;
  if not found then return null; end if;
  if new.budget_line_id is not null then
    select * into v_line from project_budget_lines where id = new.budget_line_id and project_id = new.project_id;
    if found and v_line.kind = 'capex' then v_kind := 'capex'; end if;
  end if;
  v_cat := coalesce(v_line.grp,
                    case new.kind when 'reimburse' then 'Reimburse' when 'payment' then 'Pembayaran'
                                  when 'procurement' then 'Pengadaan' when 'travel' then 'Perjalanan dinas'
                                  else 'Pengajuan' end);
  v_note := case
    when new.kind = 'travel' and new.status = 'paid' then
      'Otomatis dari ' || coalesce(new.number, 'penugasan dinas') || ' (uang muka dicairkan). Nilai = estimasi; sesuaikan dengan FPTD.'
    when new.kind = 'travel' then
      'Otomatis dari ' || coalesce(new.number, 'penugasan dinas') || ' (dinas selesai). Nilai = estimasi; sesuaikan dengan FPTD.'
    else 'Otomatis dari pengajuan ' || coalesce(new.number, '') || ' (Dibayar).'
  end;

  insert into project_transactions (project_id, tx_date, kind, category, budget_line_id, description, amount,
                                    status, note, request_id, revenue_sync)
  values (new.project_id,
          case when new.status = 'paid' then coalesce(new.paid_on, (now() at time zone 'Asia/Jakarta')::date)
               else (now() at time zone 'Asia/Jakarta')::date end,
          v_kind, v_cat, v_line.id, left(coalesce(new.number || ' · ', '') || new.title, 300), new.amount,
          'paid', v_note, new.id, false)
  on conflict (request_id) where request_id is not null do nothing;

  if found then
    perform notify_people(array[v_p.pic_id], 'aqua',
      v_p.number || ' · Biaya dari ' || coalesce(new.number, 'pengajuan') || ' masuk jurnal: ' || v_p.name,
      '/projects/dashboard?proyek=' || v_p.id || '&bagian=jurnal');
  end if;
  return null;
end $$;

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Harus berisi 'travel'.
select request_charge_kinds() as jenis_yang_boleh_dibebankan;
