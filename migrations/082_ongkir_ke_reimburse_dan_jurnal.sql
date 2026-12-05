-- 082: Ongkir pengiriman tersambung ke reimburse dan jurnal proyek (audit I-3).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 081.
--
-- Masalah: ongkir yang ditalangi karyawan diajukan reimburse terpisah tanpa tautan ke kiriman (bisa dobel, F&A
-- mencocokkan manual), dan ongkir kiriman untuk proyek tidak masuk jurnal proyek.
--
-- Perbaikan (satu sumber biaya = kiriman):
-- 1. requests.shipment_id: reimburse "Ajukan reimburse ongkir" dari halaman kiriman. Satu reimburse aktif per kiriman
--    (indeks unik selain yang Ditolak). Trigger trg_request_shipment_check: hanya jenis reimburse, kiriman tidak
--    Batal, ongkirnya ditalangi karyawan (paid_by = employee), ongkir > 0, nilai reimburse <= ongkir kiriman. Reimburse
--    ongkir tidak dibebankan ke proyek lewat 079 (project_id dikosongkan), karena biayanya masuk jurnal lewat kiriman.
-- 2. project_transactions.shipment_id (unik). Trigger trg_shipment_project_cost: saat kiriman yang punya proyek dan
--    ongkir > 0 menjadi Selesai, dibuat satu baris jurnal Biaya "Ongkir pengiriman" (tanggal diterima / kirim).
--    Status Lunas bila dibayar F&A langsung atau reimburse ongkirnya sudah Ditransfer; selain itu Belum lunas
--    (utang ke karyawan yang menalangi). Bila ongkir/pembayar diubah setelah Selesai, nilai & status baris itu ikut.
-- 3. record_request_project_cost (= 080 + [082]): reimburse ongkir yang Ditransfer menandai baris jurnal ongkirnya Lunas.

-- ---------- 1. Kolom ----------
alter table requests add column if not exists shipment_id uuid references shipments on delete set null;
create unique index if not exists requests_shipment_open_key
  on requests (shipment_id) where shipment_id is not null and status <> 'rejected';

alter table project_transactions add column if not exists shipment_id uuid references shipments on delete set null;
create unique index if not exists project_transactions_shipment_id_key
  on project_transactions (shipment_id) where shipment_id is not null;

-- ---------- 2. Pemeriksaan reimburse ongkir ----------
create or replace function check_request_shipment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_s shipments;
begin
  if new.shipment_id is null then return new; end if;
  if new.kind <> 'reimburse' then raise exception 'Hanya reimburse yang bisa ditautkan ke kiriman.'; end if;
  -- Biaya ongkir masuk jurnal proyek lewat kiriman, bukan lewat pilihan proyek pengajuan (tidak dobel).
  new.project_id := null;
  new.budget_line_id := null;
  if tg_op = 'UPDATE' and (new.shipment_id, new.amount, new.kind) is not distinct from (old.shipment_id, old.amount, old.kind) then
    return new;
  end if;
  select * into v_s from shipments where id = new.shipment_id;
  if not found then raise exception 'Kiriman tidak ditemukan.'; end if;
  if v_s.stage = 'cancelled' then raise exception 'Kiriman % sudah batal.', v_s.number; end if;
  if v_s.paid_by is distinct from 'employee' then
    raise exception 'Ongkir kiriman % tidak tercatat ditalangi karyawan; ubah dulu "Dibayar" di kiriman.', v_s.number;
  end if;
  if coalesce(v_s.total_cost, 0) <= 0 then raise exception 'Ongkir kiriman % belum diisi.', v_s.number; end if;
  if new.amount > v_s.total_cost then
    raise exception 'Nilai reimburse melebihi ongkir kiriman % (Rp%).', v_s.number,
      replace(to_char(v_s.total_cost, 'FM999G999G999G999'), ',', '.');
  end if;
  return new;
end $$;

drop trigger if exists trg_request_shipment_check on requests;
create trigger trg_request_shipment_check
  before insert or update of shipment_id, amount, kind, project_id, budget_line_id on requests
  for each row execute function check_request_shipment();

-- ---------- 3. Kiriman Selesai -> jurnal proyek ----------
create or replace function record_shipment_project_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p      aqua_projects;
  v_status text;
begin
  if new.stage <> 'done' or new.project_id is null or coalesce(new.total_cost, 0) <= 0 then return null; end if;
  v_status := case when new.paid_by = 'finance'
                     or exists (select 1 from requests r where r.shipment_id = new.id and r.status in ('paid', 'completed'))
                   then 'paid' else 'unpaid' end;

  if old.stage is distinct from 'done' then
    select * into v_p from aqua_projects where id = new.project_id;
    if not found then return null; end if;
    insert into project_transactions (project_id, tx_date, kind, category, description, amount, status, note,
                                      shipment_id, revenue_sync)
    values (new.project_id, coalesce(new.received_on, new.ship_date, (now() at time zone 'Asia/Jakarta')::date),
            'expense', 'Ongkir pengiriman', left(coalesce(new.number || ' · ', '') || 'Ongkir: ' || new.purpose, 300),
            new.total_cost, v_status,
            'Otomatis dari kiriman ' || coalesce(new.number, '') ||
            case when new.paid_by = 'employee'
                 then ' (ditalangi ' || coalesce(new.payer_name, 'karyawan') || '; Lunas setelah reimburse ongkir ditransfer).'
                 else ' (dibayar F&A).' end,
            new.id, false)
    on conflict (shipment_id) where shipment_id is not null do nothing;
    if found then
      perform notify_people(array[v_p.pic_id], 'aqua',
        v_p.number || ' · Ongkir ' || coalesce(new.number, 'kiriman') || ' masuk jurnal: ' || v_p.name,
        '/projects/dashboard?proyek=' || v_p.id || '&bagian=jurnal');
    end if;
  elsif (new.total_cost, new.paid_by) is distinct from (old.total_cost, old.paid_by) then
    -- Ongkir / pembayar diubah setelah Selesai: baris jurnalnya ikut (proyek tidak dipindah).
    update project_transactions
       set amount = new.total_cost, status = v_status
     where shipment_id = new.id and project_id = new.project_id
       and (amount, status) is distinct from (new.total_cost, v_status);
  end if;
  return null;
end $$;

drop trigger if exists trg_shipment_project_cost on shipments;
create trigger trg_shipment_project_cost
  after update on shipments
  for each row execute function record_shipment_project_cost();

-- ---------- 4. Dibayar -> jurnal proyek (salinan 080 + [082]) ----------
create or replace function record_request_project_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p    aqua_projects;
  v_line project_budget_lines;
  v_kind text := 'expense';
  v_cat  text;
  v_note text;
begin
  -- [082] Reimburse ongkir yang Ditransfer: baris jurnal ongkir kirimannya menjadi Lunas.
  if new.shipment_id is not null and new.status = 'paid' and old.status is distinct from 'paid' then
    update project_transactions set status = 'paid'
     where shipment_id = new.shipment_id and status <> 'paid';
    return null;
  end if;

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
-- Kiriman LAMA yang sudah Selesai, punya proyek dan ongkir, tetapi belum ada di jurnal proyek (trigger hanya untuk
-- kiriman yang Selesai setelah migrasi ini). Bila perlu, ongkirnya dicatat manual di jurnal proyek.
select s.number, s.purpose, p.number as proyek, s.total_cost, s.paid_by, s.payer_name, s.received_on
from shipments s
join aqua_projects p on p.id = s.project_id
where s.stage = 'done' and coalesce(s.total_cost, 0) > 0
  and not exists (select 1 from project_transactions t where t.shipment_id = s.id)
order by s.received_on nulls last;
