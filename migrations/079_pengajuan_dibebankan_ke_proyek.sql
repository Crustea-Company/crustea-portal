-- 079: Pengajuan dibebankan ke proyek + pos anggaran; saat Dibayar otomatis menjadi baris jurnal proyek (audit I-1).
-- Jalankan di Supabase: SQL Editor > New query > tempel > Run. Aman dijalankan ulang. Tidak mengubah/menghapus data lama.
-- Jalankan SETELAH 078.
--
-- Masalah: reimburse, permintaan pembayaran, dan pengadaan tidak punya kolom proyek / pos anggaran. Biaya proyek
-- diketik dua kali (pengajuan + jurnal proyek), dan anggaran proyek tidak tahu uangnya sudah keluar.
--
-- Perbaikan:
-- 1. requests.project_id + requests.budget_line_id (boleh kosong = bukan biaya proyek), dipilih pemohon di form.
--    Jenis yang boleh dibebankan: request_charge_kinds() (reimburse, pembayaran, pengadaan).
-- 2. Trigger trg_request_project_check (BEFORE): pos anggaran wajib milik proyek yang dipilih dan bukan pos
--    pendapatan; proyek Batal/Selesai tidak bisa dipilih (hanya diperiksa saat pilihannya berubah).
-- 3. Trigger trg_request_project_cost (AFTER, security definer): saat status berubah menjadi Ditransfer/Dibayar
--    (paid), dibuat SATU baris jurnal proyek (project_transactions.request_id, unik): jenis Capex bila posnya Capex,
--    selain itu Biaya; kategori = kelompok pos (atau jenis pengajuan); uraian = nomor + judul pengajuan; Lunas;
--    tanggal = tanggal transfer. Pencatat = F&A yang menandai Dibayar. PIC proyek dikabari.
--    Baris jurnal itu sesudahnya boleh diubah di jurnal seperti baris lain (mis. pindah pos).

-- ---------- 1. Kolom ----------
alter table requests add column if not exists project_id uuid references aqua_projects on delete set null;
alter table requests add column if not exists budget_line_id uuid references project_budget_lines on delete set null;
create index if not exists requests_project_id_idx on requests (project_id) where project_id is not null;

alter table project_transactions add column if not exists request_id uuid references requests on delete set null;
create unique index if not exists project_transactions_request_id_key
  on project_transactions (request_id) where request_id is not null;

-- Jenis pengajuan yang boleh dibebankan ke proyek (ubah di sini bila jenis lain ikut).
create or replace function request_charge_kinds() returns text[]
language sql immutable as $$
  select array['reimburse', 'payment', 'procurement']
$$;

-- ---------- 2. Pemeriksaan pilihan proyek ----------
create or replace function check_request_project() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p    aqua_projects;
  v_line project_budget_lines;
begin
  if not (new.kind = any (request_charge_kinds())) then
    new.project_id := null;
    new.budget_line_id := null;
    return new;
  end if;
  if new.project_id is null then
    new.budget_line_id := null;
    return new;
  end if;
  -- Hanya diperiksa saat pilihannya berubah (proyek yang kemudian Selesai tidak membuat pengajuan lama gagal).
  if tg_op = 'UPDATE' and (new.project_id, new.budget_line_id) is not distinct from (old.project_id, old.budget_line_id) then
    return new;
  end if;
  select * into v_p from aqua_projects where id = new.project_id;
  if not found then raise exception 'Proyek tidak ditemukan.'; end if;
  if tg_op = 'INSERT' or new.project_id is distinct from old.project_id then
    if v_p.stage in ('cancelled', 'completed') then
      raise exception 'Proyek % sudah %; pilih proyek lain.', v_p.number,
        case when v_p.stage = 'cancelled' then 'batal' else 'selesai' end;
    end if;
  end if;
  if new.budget_line_id is not null then
    select * into v_line from project_budget_lines where id = new.budget_line_id;
    if not found or v_line.project_id <> new.project_id then
      raise exception 'Pos anggaran bukan milik proyek %.', v_p.number;
    end if;
    if v_line.kind = 'income' then
      raise exception 'Pos anggaran "%" adalah pos pendapatan; pilih pos biaya/capex.', v_line.item;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_request_project_check on requests;
create trigger trg_request_project_check
  before insert or update of project_id, budget_line_id, kind on requests
  for each row execute function check_request_project();

-- ---------- 3. Dibayar -> baris jurnal proyek ----------
create or replace function record_request_project_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_p    aqua_projects;
  v_line project_budget_lines;
  v_kind text := 'expense';
  v_cat  text;
begin
  if new.status <> 'paid' or old.status = 'paid' or new.project_id is null or coalesce(new.amount, 0) <= 0
     or not (new.kind = any (request_charge_kinds())) then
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
                                  when 'procurement' then 'Pengadaan' else 'Pengajuan' end);

  insert into project_transactions (project_id, tx_date, kind, category, budget_line_id, description, amount,
                                    status, note, request_id, revenue_sync)
  values (new.project_id, coalesce(new.paid_on, (now() at time zone 'Asia/Jakarta')::date), v_kind, v_cat,
          v_line.id, left(coalesce(new.number || ' · ', '') || new.title, 300), new.amount,
          'paid', 'Otomatis dari pengajuan ' || coalesce(new.number, '') || ' (Dibayar).', new.id, false)
  on conflict (request_id) where request_id is not null do nothing;

  if found then
    perform notify_people(array[v_p.pic_id], 'aqua',
      v_p.number || ' · Biaya dari ' || coalesce(new.number, 'pengajuan') || ' masuk jurnal: ' || v_p.name,
      '/projects/dashboard?proyek=' || v_p.id || '&bagian=jurnal');
  end if;
  return null;
end $$;

drop trigger if exists trg_request_project_cost on requests;
create trigger trg_request_project_cost
  after update of status on requests
  for each row execute function record_request_project_cost();

-- ---------- Pemeriksaan (hanya membaca) ----------
-- Pengajuan yang dibebankan ke proyek: nomor, status, proyek, pos, dan baris jurnalnya (kosong bila belum Dibayar).
select r.number, r.kind, r.status, r.amount, p.number as proyek, l.grp || ' / ' || l.item as pos_anggaran,
       t.tx_date as tanggal_jurnal, t.amount as nilai_jurnal
from requests r
join aqua_projects p on p.id = r.project_id
left join project_budget_lines l on l.id = r.budget_line_id
left join project_transactions t on t.request_id = r.id
order by r.created_at desc
limit 50;
